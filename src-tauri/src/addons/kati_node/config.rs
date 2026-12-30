//! Persisted local-node configuration: fail-closed load, hard caps,
//! atomic writes, portable launch-directory storage.
//!
//! Invariants (Ivan spec, 2026-12-29):
//! - Defaults are `enabled: false` and `consent_accepted: false`.
//! - A missing OR corrupt `kati_node_config.json` loads as those
//!   defaults. Corruption never enables anything; the parse error is
//!   surfaced in status instead of being silently swallowed.
//! - Caps are ceilings, not suggestions: max_peers <= 8,
//!   max_bandwidth_kbps <= 2048, max_storage_mb <= 2048. Out-of-range values
//!   from disk or IPC are clamped down (never up).
//! - RPC is not configurable: 127.0.0.1:8332, forced on every load and
//!   every save, whatever the file or the frontend claims.
//! - Portable mode (`portable.flag` beside the exe, or `--portable`):
//!   ALL state lives under `<launch>/KATINET-Portable/{profile,
//!   bookmarks,wallet,extensions,node,config}` — zero host footprint,
//!   no AppData/home writes by this code. Installed mode uses the
//!   same layout under the OS app-data folder. See
//!   src-tauri/PORTABLE.md for the WebView platform limits.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub const CONFIG_FILE: &str = "kati_node_config.json";
pub const REGISTRY_FILE: &str = "extensions_registry.json";
pub const PORTABLE_FLAG: &str = "portable.flag";
pub const PORTABLE_DIR_NAME: &str = "KATINET-Portable";

/// Bump when the consent text changes materially; a stored consent for
/// an older version no longer counts (fail-closed re-consent).
pub const CONSENT_VERSION: u32 = 1;

pub const MAX_PEERS_CAP: u32 = 8;
pub const BANDWIDTH_KBPS_CAP: u32 = 2048;
pub const STORAGE_MB_CAP: u32 = 2048;
/// Bitcoin-family prune floor; a storage cap below this cannot be
/// honoured by katd, so the accepted range starts here.
pub const STORAGE_MB_MIN: u32 = 550;

/// RPC endpoint is fixed by spec. NOTE: 8332 is also Bitcoin Core
/// mainnet's default RPC port, and the existing KAT testnet installers
/// (Pi/Windows) use 19332. The spec for this shell says 8332, so 8332
/// it is — but process.rs preflights the port and refuses to start if
/// something already listens there, so we never RPC a foreign daemon.
pub const RPC_BIND: &str = "127.0.0.1";
pub const RPC_PORT: u16 = 8332;

/// The only outbound peer katd is told about; listen=0, no DNS seeds,
/// no discovery (see process.rs). Testnet P2P port.
pub const SEED_PEER: &str = "testnet-seed.8ie8ieengine.xyz:19333";
pub const CHAIN: &str = "test";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NodeConfig {
    /// Persisted preference only. Even when true, the daemon never
    /// auto-starts: a fresh process still needs a session opt-in
    /// (node_set_opt_in) before node_start will run.
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub consent_accepted: bool,
    #[serde(default)]
    pub consent_version: u32,
    /// UI compatibility fields (shared settings panel). Accepted and
    /// persisted, but storage location is NOT user-redirectable in
    /// this shell: sanitize forces the portable/installed layout, so
    /// a tampered path cannot make the shell write outside its root.
    #[serde(default = "default_storage_target", rename = "storageTarget")]
    pub storage_target: String,
    #[serde(default, rename = "storagePath")]
    pub storage_path: String,
    #[serde(default, rename = "diskLimitGB")]
    pub disk_limit_gb: u32,
    #[serde(default = "default_max_peers")]
    pub max_peers: u32,
    #[serde(default = "default_bandwidth_kbps")]
    pub max_bandwidth_kbps: u32,
    #[serde(default = "default_storage_mb")]
    pub max_storage_mb: u32,
    /// Informational echo of the fixed endpoint. Ignored on load —
    /// `sanitize` forces the constants — so a tampered file cannot
    /// move RPC off loopback or onto another port.
    #[serde(default = "default_rpc_bind")]
    pub rpc_bind: String,
}

fn default_max_peers() -> u32 {
    MAX_PEERS_CAP
}
fn default_bandwidth_kbps() -> u32 {
    BANDWIDTH_KBPS_CAP
}
fn default_storage_mb() -> u32 {
    STORAGE_MB_CAP
}
fn default_rpc_bind() -> String {
    format!("{RPC_BIND}:{RPC_PORT}")
}
fn default_storage_target() -> String {
    "usb".to_string()
}

impl Default for NodeConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            consent_accepted: false,
            consent_version: 0,
            storage_target: default_storage_target(),
            storage_path: String::new(),
            disk_limit_gb: 2,
            max_peers: MAX_PEERS_CAP,
            max_bandwidth_kbps: BANDWIDTH_KBPS_CAP,
            max_storage_mb: STORAGE_MB_CAP,
            rpc_bind: default_rpc_bind(),
        }
    }
}

impl NodeConfig {
    /// Clamp caps to their ceilings and force the fixed RPC endpoint.
    /// Consent recorded against an older consent text is voided, and
    /// `enabled` without valid consent is forced off — the persisted
    /// state can never represent "on without consent".
    pub fn sanitize(mut self) -> Self {
        self.max_peers = self.max_peers.clamp(1, MAX_PEERS_CAP);
        self.max_bandwidth_kbps = self.max_bandwidth_kbps.clamp(1, BANDWIDTH_KBPS_CAP);
        self.max_storage_mb = self.max_storage_mb.clamp(STORAGE_MB_MIN, STORAGE_MB_CAP);
        self.rpc_bind = default_rpc_bind();
        // Storage is layout-fixed (portable or installed root);
        // never honour a persisted/foreign path.
        self.storage_target = "usb".to_string();
        self.storage_path = String::new();
        self.disk_limit_gb = (self.max_storage_mb + 1023) / 1024;
        if self.consent_version != CONSENT_VERSION {
            self.consent_accepted = false;
        }
        if !self.consent_accepted {
            self.enabled = false;
        }
        self
    }

    pub fn consent_valid(&self) -> bool {
        self.consent_accepted && self.consent_version == CONSENT_VERSION
    }
}

/// Result of loading a config file: always a usable (sanitized) config,
/// plus a human-readable error when the file existed but was corrupt.
pub struct LoadedConfig {
    pub config: NodeConfig,
    pub error: Option<String>,
}

/// Fail-closed load: missing file -> defaults, no error, and the file
/// is NOT created (zero footprint until opt-in). Corrupt file (bad
/// JSON, wrong types, unknown fields) -> defaults + error. A file
/// that parses is still sanitized, so caps/RPC/consent rules hold
/// even against hand-edited values.
pub fn load_config(path: &Path) -> LoadedConfig {
    match fs::read_to_string(path) {
        Ok(text) => match serde_json::from_str::<NodeConfig>(&text) {
            Ok(cfg) => LoadedConfig {
                config: cfg.sanitize(),
                error: None,
            },
            Err(e) => LoadedConfig {
                config: NodeConfig::default(),
                error: Some(format!(
                    "{CONFIG_FILE} is corrupt ({e}); local node stays OFF with default caps. \
                     Fix or delete the file, then opt in again."
                )),
            },
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => LoadedConfig {
            config: NodeConfig::default(),
            error: None,
        },
        Err(e) => LoadedConfig {
            config: NodeConfig::default(),
            error: Some(format!(
                "Could not read {CONFIG_FILE} ({e}); local node stays OFF."
            )),
        },
    }
}

/// Atomic write: serialize to a temp file in the SAME directory,
/// fsync it, rename over the target, then fsync the directory (unix)
/// so a power cut / drive pull cannot leave a torn config. The temp
/// name carries the pid so concurrent writers cannot interleave.
pub fn atomic_write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    let dir = path
        .parent()
        .ok_or_else(|| format!("No parent directory for {}", path.display()))?;
    fs::create_dir_all(dir)
        .map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
    let text = serde_json::to_string_pretty(value)
        .map_err(|e| format!("Cannot serialize {}: {e}", path.display()))?;
    let tmp = dir.join(format!(
        ".{}.tmp.{}",
        path.file_name().unwrap_or_default().to_string_lossy(),
        std::process::id()
    ));
    let write_tmp = || -> Result<(), String> {
        let mut f = fs::File::create(&tmp)
            .map_err(|e| format!("Cannot create {}: {e}", tmp.display()))?;
        f.write_all(text.as_bytes())
            .and_then(|_| f.write_all(b"\n"))
            .map_err(|e| format!("Cannot write {}: {e}", tmp.display()))?;
        f.sync_all()
            .map_err(|e| format!("Cannot fsync {}: {e}", tmp.display()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
        }
        Ok(())
    };
    if let Err(e) = write_tmp() {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    // std::fs::rename replaces an existing destination on both unix
    // and Windows (MoveFileEx with REPLACE_EXISTING).
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(format!(
            "Cannot rename {} -> {}: {e}",
            tmp.display(),
            path.display()
        ));
    }
    #[cfg(unix)]
    {
        if let Ok(d) = fs::File::open(dir) {
            let _ = d.sync_all();
        }
    }
    Ok(())
}

pub fn save_config(path: &Path, config: &NodeConfig) -> Result<(), String> {
    atomic_write_json(path, &config.clone().sanitize())
}

/// Portable launch directory: the folder containing the running
/// executable. Config, registry, node data, wallet datastore and logs
/// all live under it — zero host-PC footprint from this code. Falls
/// back to the current directory only if the exe path is unavailable.
///
/// Honest limit: the OS webview (WebView2 / WKWebView / WebKitGTK)
/// keeps its own cache/profile in OS locations; Tauri v2 exposes no
/// portable webview data dir. Everything KATINET itself writes is
/// launch-dir only.
pub fn launch_dir() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if !dir.as_os_str().is_empty() {
                return dir.to_path_buf();
            }
        }
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

/// Total bytes under a directory (0 when absent). Used for the
/// storage-cap status readout and the pre-start over-cap refusal.
pub fn dir_size(path: &Path) -> u64 {
    let mut total = 0u64;
    let mut stack = vec![path.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    stack.push(p);
                } else if let Ok(meta) = entry.metadata() {
                    total += meta.len();
                }
            }
        }
    }
    total
}


/// Portable detection: `portable.flag` beside the executable OR a
/// `--portable` command-line argument. Pure function for tests.
pub fn is_portable(flag_beside_exe: bool, args: &[String]) -> bool {
    flag_beside_exe || args.iter().any(|a| a == "--portable")
}

/// Every path the shell writes to, resolved once at startup.
///
/// Portable: root = `<launch>/KATINET-Portable`. Installed: root =
/// OS app-data/KATINET (Windows %LOCALAPPDATA%, macOS
/// ~/Library/Application Support, Linux $XDG_DATA_HOME or
/// ~/.local/share). Both use the same layout:
/// `{profile,bookmarks,wallet,extensions,node,config}`.
/// In portable mode nothing under the host AppData/home is touched
/// by this code (WebView caveats: src-tauri/PORTABLE.md).
#[derive(Debug, Clone)]
pub struct AppPaths {
    pub portable: bool,
    pub launch_dir: PathBuf,
    pub root: PathBuf,
    pub profile_dir: PathBuf,
    pub bookmarks_dir: PathBuf,
    pub wallet_dir: PathBuf,
    pub extensions_dir: PathBuf,
    pub node_dir: PathBuf,
    pub config_dir: PathBuf,
    pub config_file: PathBuf,
    pub registry_file: PathBuf,
}

impl AppPaths {
    pub fn from_root(portable: bool, launch_dir: PathBuf, root: PathBuf) -> Self {
        Self {
            portable,
            config_file: root.join("config").join(CONFIG_FILE),
            registry_file: root.join("extensions").join(REGISTRY_FILE),
            profile_dir: root.join("profile"),
            bookmarks_dir: root.join("bookmarks"),
            wallet_dir: root.join("wallet"),
            extensions_dir: root.join("extensions"),
            node_dir: root.join("node"),
            config_dir: root.join("config"),
            launch_dir,
            root,
        }
    }

    pub fn resolve() -> Self {
        let launch = launch_dir();
        let args: Vec<String> = std::env::args().collect();
        let portable = is_portable(launch.join(PORTABLE_FLAG).is_file(), &args);
        let root = if portable {
            launch.join(PORTABLE_DIR_NAME)
        } else {
            installed_root().unwrap_or_else(|| launch.join(PORTABLE_DIR_NAME))
        };
        Self::from_root(portable, launch, root)
    }

    /// Create the layout directories (never the config/registry
    /// files themselves — those appear only on opt-in/change).
    pub fn ensure_layout(&self) -> Result<(), String> {
        for dir in [
            &self.profile_dir,
            &self.bookmarks_dir,
            &self.wallet_dir,
            &self.extensions_dir,
            &self.node_dir,
            &self.config_dir,
        ] {
            fs::create_dir_all(dir)
                .map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
        }
        Ok(())
    }

    /// Safe-removal flush: fsync persisted files and their
    /// directories so an eject/power-cut after node_eject cannot
    /// resurrect a torn config. Missing files are fine.
    pub fn flush_persisted(&self) -> Result<(), String> {
        for file in [&self.config_file, &self.registry_file] {
            sync_file_and_dir(file)?;
        }
        for dir in [&self.root, &self.node_dir, &self.wallet_dir] {
            if let Ok(d) = fs::File::open(dir) {
                let _ = d.sync_all();
            }
        }
        Ok(())
    }
}

pub fn sync_file_and_dir(path: &Path) -> Result<(), String> {
    if path.is_file() {
        let f = fs::File::open(path)
            .map_err(|e| format!("Cannot open {} for flush: {e}", path.display()))?;
        f.sync_all()
            .map_err(|e| format!("Cannot fsync {}: {e}", path.display()))?;
    }
    #[cfg(unix)]
    {
        if let Some(parent) = path.parent() {
            if let Ok(d) = fs::File::open(parent) {
                let _ = d.sync_all();
            }
        }
    }
    Ok(())
}

fn installed_root() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("KATINET"))
    }
    #[cfg(target_os = "macos")]
    {
        std::env::var_os("HOME")
            .map(|h| PathBuf::from(h).join("Library/Application Support/KATINET"))
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(x) = std::env::var_os("XDG_DATA_HOME") {
            if !x.is_empty() {
                return Some(PathBuf::from(x).join("katinet"));
            }
        }
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share/katinet"))
    }
    #[cfg(not(any(windows, unix)))]
    {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_off_and_unconsented() {
        let c = NodeConfig::default();
        assert!(!c.enabled);
        assert!(!c.consent_accepted);
        assert_eq!(c.max_peers, 8);
        assert_eq!(c.max_bandwidth_kbps, 2048);
        assert_eq!(c.max_storage_mb, 2048);
        assert_eq!(c.rpc_bind, "127.0.0.1:8332");
    }

    #[test]
    fn missing_file_loads_defaults_without_error() {
        let loaded = load_config(Path::new("/nonexistent-katinet-dir/kati_node_config.json"));
        assert!(!loaded.config.enabled);
        assert!(!loaded.config.consent_accepted);
        assert!(loaded.error.is_none());
    }

    #[test]
    fn corrupt_file_fails_closed() {
        let dir = std::env::temp_dir().join(format!("katinet-cfg-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(CONFIG_FILE);
        fs::write(&path, "{not json, enabled: true").unwrap();
        let loaded = load_config(&path);
        assert!(!loaded.config.enabled);
        assert!(!loaded.config.consent_accepted);
        assert!(loaded.error.is_some());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sanitize_clamps_caps_and_forces_rpc() {
        let c = NodeConfig {
            enabled: true,
            consent_accepted: true,
            consent_version: CONSENT_VERSION,
            max_peers: 10_000,
            max_bandwidth_kbps: 1_000_000,
            max_storage_mb: 1_000_000,
            rpc_bind: "0.0.0.0:9999".to_string(),
            ..NodeConfig::default()
        }
        .sanitize();
        assert_eq!(c.max_peers, MAX_PEERS_CAP);
        assert_eq!(c.max_bandwidth_kbps, BANDWIDTH_KBPS_CAP);
        assert_eq!(c.max_storage_mb, STORAGE_MB_CAP);
        assert_eq!(c.rpc_bind, "127.0.0.1:8332");
        assert!(c.enabled && c.consent_valid());
    }

    #[test]
    fn enabled_without_consent_is_forced_off() {
        let c = NodeConfig {
            enabled: true,
            consent_accepted: false,
            consent_version: CONSENT_VERSION,
            ..NodeConfig::default()
        }
        .sanitize();
        assert!(!c.enabled);
    }

    #[test]
    fn stale_consent_version_is_voided() {
        let c = NodeConfig {
            enabled: true,
            consent_accepted: true,
            consent_version: CONSENT_VERSION + 99,
            ..NodeConfig::default()
        }
        .sanitize();
        assert!(!c.consent_accepted);
        assert!(!c.enabled);
    }

    #[test]
    fn atomic_write_round_trips_and_leaves_no_tmp() {
        let dir = std::env::temp_dir().join(format!("katinet-atomic-test-{}", std::process::id()));
        let path = dir.join(CONFIG_FILE);
        let cfg = NodeConfig {
            enabled: true,
            consent_accepted: true,
            consent_version: CONSENT_VERSION,
            ..NodeConfig::default()
        };
        save_config(&path, &cfg).unwrap();
        save_config(&path, &cfg).unwrap(); // rename over existing file
        let loaded = load_config(&path);
        assert!(loaded.config.enabled && loaded.config.consent_valid());
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp."))
            .collect();
        assert!(leftovers.is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn portable_flag_or_arg_enables_portable() {
        assert!(is_portable(true, &[]));
        assert!(is_portable(false, &["katinet".into(), "--portable".into()]));
        assert!(!is_portable(false, &["katinet".into()]));
        assert!(!is_portable(false, &["--portablex".into()]));
    }

    #[test]
    fn portable_layout_is_under_launch_dir() {
        let launch = PathBuf::from("/media/usb/KATINET");
        let paths = AppPaths::from_root(true, launch.clone(), launch.join(PORTABLE_DIR_NAME));
        for dir in [
            &paths.profile_dir,
            &paths.bookmarks_dir,
            &paths.wallet_dir,
            &paths.extensions_dir,
            &paths.node_dir,
            &paths.config_dir,
        ] {
            assert!(dir.starts_with("/media/usb/KATINET/KATINET-Portable"), "{dir:?}");
        }
        assert_eq!(
            paths.config_file,
            PathBuf::from("/media/usb/KATINET/KATINET-Portable/config/kati_node_config.json")
        );
        assert_eq!(
            paths.registry_file,
            PathBuf::from(
                "/media/usb/KATINET/KATINET-Portable/extensions/extensions_registry.json"
            )
        );
    }

    #[test]
    fn ensure_layout_and_flush_create_dirs_not_files() {
        let dir = std::env::temp_dir().join(format!("katinet-layout-test-{}", std::process::id()));
        let paths = AppPaths::from_root(true, dir.clone(), dir.join(PORTABLE_DIR_NAME));
        paths.ensure_layout().unwrap();
        assert!(paths.profile_dir.is_dir() && paths.node_dir.is_dir());
        assert!(!paths.config_file.exists() && !paths.registry_file.exists());
        paths.flush_persisted().unwrap();
        let _ = fs::remove_dir_all(&dir);
    }
}
