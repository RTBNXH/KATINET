//! KAT local-node add-on: Tauri IPC surface and consent gates.
//!
//! Double gate (both required, every session):
//! 1. `node_set_opt_in(enabled: true, consent_accepted: true)` — the
//!    consent modal's explicit confirmation. Enabling without consent
//!    is refused and persists nothing. This also arms the *session*
//!    opt-in; it is never restored from disk.
//! 2. `node_start()` — refuses unless the persisted config says
//!    enabled + valid consent AND this process received gate 1.
//!    A saved `enabled: true` therefore never auto-starts the daemon
//!    on launch, and a bare `node_start` from a compromised frontend
//!    on a fresh launch does nothing.
//!
//! Disabling (`node_set_opt_in(enabled: false)`) stops the daemon
//! cleanly, persists `enabled: false`, and resets
//! `consent_accepted: false`, so the next enable shows the modal
//! again. Testnet only; mainnet is NO-GO; Block 1 / premine / public
//! node source gates are untouched by this add-on.

pub mod config;
pub mod process;
pub mod registry;

use config::{
    dir_size, load_config, save_config, AppPaths, NodeConfig, BANDWIDTH_KBPS_CAP,
    CONSENT_VERSION, MAX_PEERS_CAP, RPC_BIND, RPC_PORT, STORAGE_MB_CAP,
};
use registry::{load_registry, save_registry, ExtensionsRegistry};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Child;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;
use tauri::State;

/// Status shape shared with the packaged UI (index.html nodeRender):
/// snake_case node fields plus camelCase storage fields, exactly as
/// the Pi/Windows wrappers report them, plus portable/session extras.
#[derive(Debug, Clone, Serialize)]
pub struct NodeStatus {
    pub enabled: bool,
    pub consent_accepted: bool,
    pub consent_version: u32,
    /// True only after node_set_opt_in in THIS process run.
    pub session_opt_in: bool,
    pub portable: bool,
    pub running: bool,
    /// UI label key: disabled|connecting|syncing|active|stopping|error
    pub status: String,
    pub message: String,
    pub chain: String,
    pub testnet_only: bool,
    pub rpc_bind: String,
    pub max_peers: u32,
    pub max_bandwidth_kbps: u32,
    pub max_storage_mb: u32,
    #[serde(rename = "storageTarget")]
    pub storage_target: String,
    /// Effective node data folder (layout-fixed; see AppPaths).
    #[serde(rename = "storagePath")]
    pub storage_path: String,
    #[serde(rename = "customStoragePath")]
    pub custom_storage_path: String,
    #[serde(rename = "diskLimitGB")]
    pub disk_limit_gb: u32,
    #[serde(rename = "diskUsedBytes")]
    pub disk_used_bytes: u64,
    #[serde(rename = "diskFreeBytes")]
    pub disk_free_bytes: Option<u64>,
    pub drives: Vec<DriveInfo>,
    #[serde(rename = "launchDir")]
    pub launch_dir: String,
    #[serde(rename = "rootDir")]
    pub root_dir: String,
    #[serde(rename = "configPath")]
    pub config_path: String,
    #[serde(rename = "katdFound")]
    pub katd_found: bool,
    #[serde(rename = "katdPath")]
    pub katd_path: Option<String>,
    pub height: Option<u64>,
    pub peers: Option<u64>,
    pub uptime_secs: Option<u64>,
    pub last_error: Option<String>,
    pub config_error: Option<String>,
    pub registry_error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DriveInfo {
    pub path: String,
    pub label: String,
    pub kind: String,
    #[serde(rename = "freeBytes")]
    pub free_bytes: Option<u64>,
    #[serde(rename = "suggestedPath")]
    pub suggested_path: String,
}

/// node_set_opt_in payload: `{ config: { ... } }` as sent by the
/// shared settings panel. Storage fields are accepted for UI
/// compatibility and then layout-forced (see NodeConfig::sanitize).
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OptInRequest {
    pub enabled: bool,
    #[serde(default)]
    pub consent_accepted: bool,
    #[serde(default, rename = "storageTarget")]
    pub storage_target: Option<String>,
    #[serde(default, rename = "storagePath")]
    pub storage_path: Option<String>,
    #[serde(default, rename = "diskLimitGB")]
    pub disk_limit_gb: Option<u32>,
    #[serde(default)]
    pub max_peers: Option<u32>,
    #[serde(default)]
    pub max_bandwidth_kbps: Option<u32>,
    #[serde(default)]
    pub max_storage_mb: Option<u32>,
    #[serde(default)]
    pub rpc_bind: Option<String>,
}

struct Inner {
    config: NodeConfig,
    config_error: Option<String>,
    registry: ExtensionsRegistry,
    registry_error: Option<String>,
    session_opt_in: bool,
    child: Option<Child>,
    starting: bool,
    stopping: bool,
    started_at: Option<Instant>,
    height: Option<u64>,
    peers: Option<u64>,
    last_error: Option<String>,
}

pub struct NodeState {
    paths: AppPaths,
    inner: Mutex<Inner>,
}

impl NodeState {
    /// Load persisted state fail-closed. Creates nothing on disk and
    /// never starts the daemon, whatever the config says.
    pub fn new() -> Self {
        let paths = AppPaths::resolve();
        let loaded = load_config(&paths.config_file);
        let reg = load_registry(&paths.registry_file);
        Self {
            paths,
            inner: Mutex::new(Inner {
                config: loaded.config,
                config_error: loaded.error,
                registry: reg.registry,
                registry_error: reg.error,
                session_opt_in: false,
                child: None,
                starting: false,
                stopping: false,
                started_at: None,
                height: None,
                peers: None,
                last_error: None,
            }),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        // A poisoned lock means another thread panicked mid-update;
        // recover the guard rather than wedging the shell — the
        // config in memory is still sanitized on every save/start.
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn paths(&self) -> &AppPaths {
        &self.paths
    }

    fn config_path(&self) -> PathBuf {
        self.paths.config_file.clone()
    }

    fn registry_path(&self) -> PathBuf {
        self.paths.registry_file.clone()
    }

    fn status_locked(&self, inner: &mut Inner) -> NodeStatus {
        // Reap a daemon that exited on its own so status never
        // claims "running" for a dead child.
        if let Some(child) = inner.child.as_mut() {
            if let Ok(Some(exit)) = child.try_wait() {
                inner.child = None;
                inner.started_at = None;
                inner.height = None;
                inner.peers = None;
                inner.last_error = Some(format!(
                    "katd exited ({exit}); see node/katd.log in the KATINET folder."
                ));
            }
        }
        let running = inner.child.is_some();
        let katd = process::find_katd(&self.paths);
        let status = if inner.starting {
            "connecting"
        } else if inner.stopping {
            "stopping"
        } else if running {
            "active"
        } else if inner.last_error.is_some() || inner.config_error.is_some() {
            "error"
        } else {
            "disabled"
        };
        let message = inner
            .last_error
            .clone()
            .or_else(|| inner.config_error.clone())
            .unwrap_or_else(|| {
                if running {
                    "Local KAT testnet node active.".to_string()
                } else if inner.config.enabled && !inner.session_opt_in {
                    "Saved preference is ON, but the node never auto-starts:                      confirm opt-in for this session."
                        .to_string()
                } else if self.paths.portable {
                    "Portable mode: all KATINET data stays in KATINET-Portable                      beside the app. Safe to eject after stopping the node."
                        .to_string()
                } else {
                    String::new()
                }
            });
        NodeStatus {
            enabled: inner.config.enabled,
            consent_accepted: inner.config.consent_valid(),
            consent_version: CONSENT_VERSION,
            session_opt_in: inner.session_opt_in,
            portable: self.paths.portable,
            running,
            status: status.to_string(),
            message,
            chain: config::CHAIN.to_string(),
            testnet_only: true,
            rpc_bind: format!("{RPC_BIND}:{RPC_PORT}"),
            max_peers: inner.config.max_peers,
            max_bandwidth_kbps: inner.config.max_bandwidth_kbps,
            max_storage_mb: inner.config.max_storage_mb,
            storage_target: inner.config.storage_target.clone(),
            storage_path: self.paths.node_dir.display().to_string(),
            custom_storage_path: String::new(),
            disk_limit_gb: inner.config.disk_limit_gb,
            disk_used_bytes: dir_size(&self.paths.node_dir) + dir_size(&self.paths.wallet_dir),
            disk_free_bytes: None,
            drives: Vec::new(),
            launch_dir: self.paths.launch_dir.display().to_string(),
            root_dir: self.paths.root.display().to_string(),
            config_path: self.config_path().display().to_string(),
            katd_found: katd.is_some(),
            katd_path: katd.map(|p| p.display().to_string()),
            height: inner.height,
            peers: inner.peers,
            uptime_secs: inner.started_at.map(|t| t.elapsed().as_secs()),
            last_error: inner.last_error.clone(),
            config_error: inner.config_error.clone(),
            registry_error: inner.registry_error.clone(),
        }
    }

    pub fn status(&self) -> NodeStatus {
        let mut inner = self.lock();
        self.status_locked(&mut inner)
    }

    /// Gate 1. Enabling requires fresh consent in this call; the
    /// caps are clamped to their ceilings before persisting.
    pub fn set_opt_in(&self, request: OptInRequest) -> Result<NodeStatus, String> {
        if request.enabled && !request.consent_accepted {
            return Err(
                "Consent required: review the local-node consent dialog and confirm \
                 before enabling. Nothing was changed."
                    .to_string(),
            );
        }
        let mut should_stop = false;
        {
            let mut inner = self.lock();
            if inner.child.is_some() && request.enabled {
                return Err(
                    "Local node is already running; stop it before changing caps or \
                     re-confirming consent."
                        .to_string(),
                );
            }
            let mut cfg = inner.config.clone();
            if let Some(v) = request.max_peers {
                cfg.max_peers = v.min(MAX_PEERS_CAP);
            }
            if let Some(v) = request.max_bandwidth_kbps {
                cfg.max_bandwidth_kbps = v.min(BANDWIDTH_KBPS_CAP);
            }
            if let Some(v) = request.max_storage_mb {
                cfg.max_storage_mb = v.min(STORAGE_MB_CAP);
            }
            if request.enabled {
                cfg.enabled = true;
                cfg.consent_accepted = true;
                cfg.consent_version = CONSENT_VERSION;
            } else {
                // Opt-out resets consent: next enable re-shows the modal.
                cfg.enabled = false;
                cfg.consent_accepted = false;
                cfg.consent_version = 0;
                should_stop = inner.child.is_some() || inner.starting;
            }
            let cfg = cfg.sanitize();
            // Persist first (atomic tmp+rename in config/);
            // only arm the session gate after the write succeeds.
            save_config(&self.config_path(), &cfg)?;
            inner.config = cfg;
            inner.config_error = None;
            inner.session_opt_in = request.enabled;
            if request.enabled {
                inner.last_error = None;
            }
        }
        if should_stop {
            self.stop_blocking()?;
        }
        Ok(self.status())
    }

    /// Gate 2 + spawn. See module docs for the double-gate rule.
    pub fn start(&self) -> Result<NodeStatus, String> {
        let (cfg, katd) = {
            let mut inner = self.lock();
            check_start_gates(&inner.config, inner.session_opt_in)?;
            if inner.child.is_some() {
                return Ok(self.status_locked(&mut inner));
            }
            if inner.starting || inner.stopping {
                return Err("Local node is already starting or stopping.".to_string());
            }
            let katd = process::find_katd(&self.paths).ok_or_else(|| {
                format!(
                    "Trusted katd not found. Place {} from Ivan / KAT Portable beside \
                     KATINET (in {}) and enable again. KATINET bundles no node binary \
                     and never downloads one.",
                    process::katd_file_name(),
                    self.paths.launch_dir.display()
                )
            })?;
            // Storage cap: refuse to grow past it. Prune keeps the
            // chain inside the cap once running; this catches a data
            // dir already over budget (logs, wallet, old chain).
            let used = dir_size(&self.paths.node_dir) + dir_size(&self.paths.wallet_dir);
            let cap_bytes = u64::from(inner.config.max_storage_mb) * 1024 * 1024;
            if used > cap_bytes {
                return Err(format!(
                    "Node data already uses {} MiB, over the {} MiB storage cap. \
                     Raise the cap (max {STORAGE_MB_CAP} MiB) or clear \
                     the KATINET-Portable/node folder, then start again.",
                    used / (1024 * 1024),
                    inner.config.max_storage_mb
                ));
            }
            process::rpc_port_free()?;
            inner.starting = true;
            inner.last_error = None;
            (inner.config.clone(), katd)
        };

        let datadir = process::data_dir(&self.paths);
        let spawn_result = process::spawn_katd(&katd, &cfg, &self.paths)
            .and_then(|mut child| match process::wait_for_testnet_rpc(&datadir, &mut child) {
                Ok(height) => Ok((child, height)),
                Err(e) => {
                    let _ = process::stop_katd(&mut child, &datadir);
                    Err(e)
                }
            });

        let mut inner = self.lock();
        match spawn_result {
            Ok((mut child, height)) => {
                // The user may have opted out while we were starting;
                // honour that over the completed spawn. `starting`
                // stays true until the child is disposed so a
                // concurrent stop_blocking waits for the real exit
                // instead of reporting "safe to eject" early.
                if !inner.session_opt_in || !inner.config.enabled {
                    drop(inner);
                    let _ = process::stop_katd(&mut child, &datadir);
                    self.lock().starting = false;
                    return Ok(self.status());
                }
                inner.starting = false;
                inner.child = Some(child);
                inner.started_at = Some(Instant::now());
                inner.height = Some(height);
                inner.peers = process::rpc_call(
                    &datadir,
                    "getnetworkinfo",
                    std::time::Duration::from_secs(2),
                )
                .and_then(|v| v.get("connections").and_then(|c| c.as_u64()));
                Ok(self.status_locked(&mut inner))
            }
            Err(e) => {
                inner.starting = false;
                inner.last_error = Some(e.clone());
                Err(e)
            }
        }
    }

    /// Clean stop (RPC stop -> SIGTERM -> kill). Used by node_stop,
    /// opt-out, and RunEvent::ExitRequested. Safe to call when
    /// nothing is running.
    pub fn stop_blocking(&self) -> Result<NodeStatus, String> {
        // If a start is in flight on another thread, let it settle
        // first so we stop the child it produces (bounded by the
        // 30s RPC wait inside start()).
        for _ in 0..200 {
            if !self.lock().starting {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
        let child = {
            let mut inner = self.lock();
            if inner.stopping {
                return Ok(self.status_locked(&mut inner));
            }
            inner.stopping = true;
            inner.child.take()
        };
        let mut stopped = true;
        if let Some(mut child) = child {
            stopped = process::stop_katd(&mut child, &self.paths.node_dir);
        }
        let mut inner = self.lock();
        inner.stopping = false;
        inner.started_at = None;
        inner.height = None;
        inner.peers = None;
        if !stopped {
            let msg = "katd did not confirm exit; do not eject the drive yet — \
                       check node/katd.log in the KATINET folder."
                .to_string();
            inner.last_error = Some(msg.clone());
            return Err(msg);
        }
        Ok(self.status_locked(&mut inner))
    }

    /// Safe removal/eject: clean-stop the daemon, then flush
    /// persisted config/registry to disk (fsync files + dirs) and
    /// confirm no child remains. Only after this returns Ok is it
    /// safe to pull a USB/portable drive.
    pub fn eject_blocking(&self) -> Result<NodeStatus, String> {
        let mut status = self.stop_blocking()?;
        self.paths.flush_persisted()?;
        if self.lock().child.is_some() {
            return Err(
                "katd is still running; do not eject the drive yet.".to_string()
            );
        }
        status.message =
            "Node stopped and state flushed. Safe to eject the drive.".to_string();
        Ok(status)
    }

    pub fn registry(&self) -> ExtensionsRegistry {
        self.lock().registry.clone()
    }

    /// Toggle a KNOWN registry entry only; IPC cannot add entries.
    pub fn set_extension_enabled(
        &self,
        id: &str,
        enabled: bool,
    ) -> Result<ExtensionsRegistry, String> {
        let mut inner = self.lock();
        if !inner.registry.extensions.iter().any(|e| e.id == id) {
            return Err(format!("Unknown extension id \"{id}\"; nothing changed."));
        }
        // Persist the new registry first; only commit to memory
        // after the atomic write succeeds.
        let mut snapshot = inner.registry.clone();
        for entry in snapshot.extensions.iter_mut() {
            if entry.id == id {
                entry.enabled = enabled;
            }
        }
        save_registry(&self.registry_path(), &snapshot)?;
        inner.registry = snapshot.clone();
        inner.registry_error = None;
        Ok(snapshot)
    }
}

impl Default for NodeState {
    fn default() -> Self {
        Self::new()
    }
}

/// The double gate, as a pure function so it is unit-testable without
/// Tauri or a daemon.
pub fn check_start_gates(config: &NodeConfig, session_opt_in: bool) -> Result<(), String> {
    if !config.consent_valid() {
        return Err(
            "Consent not accepted. Open Settings, review the local-node consent \
             dialog, and confirm before starting."
                .to_string(),
        );
    }
    if !config.enabled {
        return Err(
            "Local node is disabled. Enable it in Settings (consent dialog) \
             before starting."
                .to_string(),
        );
    }
    if !session_opt_in {
        return Err(
            "Local node never auto-starts. Re-confirm opt-in in Settings for \
             this session, then start."
                .to_string(),
        );
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Tauri IPC commands. Async + spawn_blocking so spawn/stop waits never
// freeze the UI thread; ExitRequested calls stop_blocking directly.
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn node_status(state: State<'_, Arc<NodeState>>) -> Result<NodeStatus, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state.status())
        .await
        .map_err(|e| format!("Status task failed: {e}"))
}

/// Alias kept for the React settings component.
#[tauri::command]
pub async fn node_get_status(state: State<'_, Arc<NodeState>>) -> Result<NodeStatus, String> {
    node_status(state).await
}

#[tauri::command]
pub async fn node_set_opt_in(
    state: State<'_, Arc<NodeState>>,
    config: OptInRequest,
) -> Result<NodeStatus, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state.set_opt_in(config))
        .await
        .map_err(|e| format!("Opt-in task failed: {e}"))?
}

#[tauri::command]
pub async fn node_start(state: State<'_, Arc<NodeState>>) -> Result<NodeStatus, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state.start())
        .await
        .map_err(|e| format!("Start task failed: {e}"))?
}

#[tauri::command]
pub async fn node_stop(state: State<'_, Arc<NodeState>>) -> Result<NodeStatus, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state.stop_blocking())
        .await
        .map_err(|e| format!("Stop task failed: {e}"))?
}

/// Safe disconnect/eject: clean stop + flush; Ok means safe to pull
/// the portable drive.
#[tauri::command]
pub async fn node_eject(state: State<'_, Arc<NodeState>>) -> Result<NodeStatus, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || state.eject_blocking())
        .await
        .map_err(|e| format!("Eject task failed: {e}"))?
}

#[derive(Debug, Clone, Serialize)]
pub struct PickFolderResult {
    pub path: String,
    pub kind: String,
}

/// No native folder dialog plugin (least privilege): storage is
/// layout-fixed, so "Browse / Select Drive" honestly returns the
/// effective portable/installed root instead of pretending a picked
/// folder would be used.
#[tauri::command]
pub async fn node_pick_folder(
    state: State<'_, Arc<NodeState>>,
) -> Result<PickFolderResult, String> {
    Ok(PickFolderResult {
        path: state.paths().root.display().to_string(),
        kind: if state.paths().portable {
            "usb".to_string()
        } else {
            "external".to_string()
        },
    })
}

#[tauri::command]
pub async fn extensions_get_registry(
    state: State<'_, Arc<NodeState>>,
) -> Result<ExtensionsRegistry, String> {
    Ok(state.registry())
}

#[tauri::command]
pub async fn extensions_set_enabled(
    state: State<'_, Arc<NodeState>>,
    id: String,
    enabled: bool,
) -> Result<ExtensionsRegistry, String> {
    state.set_extension_enabled(&id, enabled)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn consented_enabled() -> NodeConfig {
        NodeConfig {
            enabled: true,
            consent_accepted: true,
            consent_version: CONSENT_VERSION,
            ..NodeConfig::default()
        }
        .sanitize()
    }

    #[test]
    fn start_refused_by_default() {
        assert!(check_start_gates(&NodeConfig::default(), false).is_err());
        assert!(check_start_gates(&NodeConfig::default(), true).is_err());
    }

    #[test]
    fn saved_enabled_still_needs_session_opt_in() {
        // Persisted enabled+consent, fresh process: gate 2 refuses.
        assert!(check_start_gates(&consented_enabled(), false).is_err());
        assert!(check_start_gates(&consented_enabled(), true).is_ok());
    }

    #[test]
    fn session_opt_in_without_consent_is_refused() {
        let cfg = NodeConfig {
            enabled: true,
            consent_accepted: false,
            consent_version: CONSENT_VERSION,
            ..NodeConfig::default()
        }
        .sanitize();
        assert!(check_start_gates(&cfg, true).is_err());
    }
}
