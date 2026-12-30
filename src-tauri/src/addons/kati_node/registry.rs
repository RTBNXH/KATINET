//! Extensions registry (`extensions_registry.json`, launch directory).
//!
//! Same fail-closed rules as the node config: missing or corrupt file
//! means an empty registry with nothing enabled; unknown fields are
//! rejected; writes are atomic (tmp + fsync + rename). This shell only
//! records which known extensions the user enabled — it does not load
//! or execute extension code, and IPC cannot invent new entries:
//! `extensions_set_enabled` only toggles ids already in the registry.

use super::config::{atomic_write_json, REGISTRY_FILE};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

pub const REGISTRY_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExtensionEntry {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub version: String,
    /// Disabled by default, like everything else in this add-on.
    #[serde(default)]
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExtensionsRegistry {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub extensions: Vec<ExtensionEntry>,
}

fn default_version() -> u32 {
    REGISTRY_VERSION
}

impl Default for ExtensionsRegistry {
    fn default() -> Self {
        Self {
            version: REGISTRY_VERSION,
            extensions: Vec::new(),
        }
    }
}

pub struct LoadedRegistry {
    pub registry: ExtensionsRegistry,
    pub error: Option<String>,
}

/// Fail-closed load; a missing file is not created (zero footprint
/// until the user actually changes something).
pub fn load_registry(path: &Path) -> LoadedRegistry {
    match fs::read_to_string(path) {
        Ok(text) => match serde_json::from_str::<ExtensionsRegistry>(&text) {
            Ok(mut reg) => {
                // Duplicate ids: keep the first, drop the rest, so a
                // tampered file cannot shadow an entry.
                let mut seen = std::collections::HashSet::new();
                reg.extensions.retain(|e| seen.insert(e.id.clone()));
                reg.version = REGISTRY_VERSION;
                LoadedRegistry {
                    registry: reg,
                    error: None,
                }
            }
            Err(e) => LoadedRegistry {
                registry: ExtensionsRegistry::default(),
                error: Some(format!(
                    "{REGISTRY_FILE} is corrupt ({e}); all extensions stay disabled."
                )),
            },
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => LoadedRegistry {
            registry: ExtensionsRegistry::default(),
            error: None,
        },
        Err(e) => LoadedRegistry {
            registry: ExtensionsRegistry::default(),
            error: Some(format!(
                "Could not read {REGISTRY_FILE} ({e}); all extensions stay disabled."
            )),
        },
    }
}

pub fn save_registry(path: &Path, registry: &ExtensionsRegistry) -> Result<(), String> {
    atomic_write_json(path, registry)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_registry_is_empty_and_disabled() {
        let loaded = load_registry(Path::new("/nonexistent-katinet-dir/extensions_registry.json"));
        assert!(loaded.registry.extensions.is_empty());
        assert!(loaded.error.is_none());
    }

    #[test]
    fn corrupt_registry_fails_closed() {
        let dir = std::env::temp_dir().join(format!("katinet-reg-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(REGISTRY_FILE);
        fs::write(&path, "[{\"id\":\"x\",\"enabled\":true}]").unwrap();
        let loaded = load_registry(&path);
        assert!(loaded.registry.extensions.is_empty());
        assert!(loaded.error.is_some());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn entries_default_disabled_and_round_trip_atomically() {
        let dir =
            std::env::temp_dir().join(format!("katinet-reg-rt-test-{}", std::process::id()));
        let path = dir.join(REGISTRY_FILE);
        let reg: ExtensionsRegistry = serde_json::from_str(
            r#"{"version":1,"extensions":[{"id":"a","name":"A"}]}"#,
        )
        .unwrap();
        assert!(!reg.extensions[0].enabled);
        save_registry(&path, &reg).unwrap();
        let loaded = load_registry(&path);
        assert_eq!(loaded.registry, reg);
        let _ = fs::remove_dir_all(&dir);
    }
}
