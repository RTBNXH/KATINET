# KATINTERNET Desktop Shell vs Web Portal — Architecture (2026-12-29)

Ivan architecture update, locked. KATINET has two strictly separated
execution boundaries. Testnet only; testnet coins have no value; mainnet
is NO-GO; Block 1 / premine / public runnable node source stay closed.

## Desktop app (Tauri v2 shell)

- Native executable; optional local node daemon managed only through Rust
  IPC in `src-tauri/src/addons/kati_node/mod.rs`.
- Fail-closed defaults: `enabled: false`, `consent_accepted: false`.
  Missing or corrupted `kati_node_config.json` resets to disabled.
- Activation requires **Settings → Run Local Node (Opt-In)** plus the
  explicit consent modal disclosing CPU, storage, and bandwidth caps.
- Double-gated IPC: `node_set_opt_in` and `node_start` reject startup
  unless both `enabled` and `consent_accepted` are true. The daemon never
  auto-starts on install, first launch, or relaunch.
- Loopback + caps: RPC binds exclusively to `127.0.0.1:8332`;
  `max_peers: 8`, `max_bandwidth_kbps: 2048`, `max_storage_mb: 2048`
  (configurable downward in Settings; values above the caps clamp).
- Clean shutdown on toggle-off, Safe eject, and
  `RunEvent::ExitRequested`.
- Atomic persistence: `kati_node_config.json` and
  `extensions_registry.json` write to a `.tmp` sibling, then rename into
  place — no partial-write corruption.
- Portable mode: triggered by a `portable.flag` file beside the
  executable **or** the `--portable` launch argument. Data layout on the
  removable drive, zero host footprint:
  `KATINET-Portable/{profile,bookmarks,wallet,extensions,node,config}/`
  plus `kati_node_config.json`/`extensions_registry.json` (atomic
  `.tmp`+rename). The WebView profile is overridden to the portable
  `profile/` folder (`data_directory` / `--user-data-dir` browser arg
  where the platform webview supports it), so localStorage wallet vault,
  bookmarks, and history stay on the drive. Safe removal = toggle off /
  Safe eject / quit: flush state, clean-stop the daemon, wait for the
  stop ladder, then eject — never pull the drive mid-write.
- Network isolation: extension management and UI preferences never read
  or modify the node's testnet-only join-network configuration.
- No daemon is bundled or downloaded. Trusted `katd` from Ivan / KAT
  Portable only; missing binary = honest error, nothing runs.

## Web portal (browser access)

- Strictly lightweight read/browse gateway client: custom-TLD/content
  requests route through the gateway resolver with 3-gateway cross-check.
- Zero local daemon execution, zero listening ports, zero background
  sync, and no persistent node config storage.
- Never bundles, downloads, or spawns `kati-node-daemon`; never invokes
  Tauri APIs. The web bundle contains no `@tauri-apps/api/core` import.
- Feature-gated UI: local-node settings, resource sliders, and the
  consent modal are omitted from the DOM in web mode (the Settings button
  itself is removed); they exist only in the packaged/Tauri runtime.

## Existing packaged builds (Windows EXE / Pi / Android)

The v0.2.0 packaged wrappers keep the same opt-in rules (OFF default,
consent-gated in the shared UI, caps, safe eject, portable node data).
The Tauri v2 shell in `src-tauri/` is the native desktop target going
forward; building it requires the Rust/Tauri toolchain and Ivan's device
proof. Android has no `katd` yet and reports unavailable honestly.

## KATEX wallet pairing (2026-12-30)
KAT Portable v48 Assets → OPEN KATEX opens KATINET at `?open=katex.exchange` (allowlisted deep-link: katex.exchange / katexswap.exchange only); PAIR WATCH-ONLY copies the tkat1 address only. No seed/keys leave Portable and Portable never signs for a site. Signing stays in the unlocked KATINET Web/Extension wallet (desktop Tauri shell uses the same UI); a site `requestSign` only opens the prefilled review, plain KAT only, protected UTXOs excluded, non-KAT fail-closed. Closing the page or locking either wallet ends the site session.
