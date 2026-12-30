# KATINET desktop shell — portable mode & local-node add-on

Tauri v2 shell source. Testnet only; testnet coins have no value;
mainnet is NO-GO. Block 1 / premine / public runnable node source
stay closed Ivan gates — nothing here opens them.

## Portable detection

Portable mode is ON when either is true:

- a file named **`portable.flag`** sits beside the executable, or
- the app is launched with **`--portable`**.

Otherwise the app is in installed mode and uses the OS app-data
folder (Windows `%LOCALAPPDATA%\KATINET`, macOS
`~/Library/Application Support/KATINET`, Linux
`$XDG_DATA_HOME/katinet` or `~/.local/share/katinet`).

## Layout (both modes, same shape)

Portable root is `<launch folder>/KATINET-Portable/`; installed root
is the app-data folder above. Under the root:

```
profile/     WebView profile (see platform limits)
bookmarks/   reserved for shell bookmark store
wallet/      katd wallet datastore (-walletdir)
extensions/  extensions_registry.json (atomic tmp+rename)
node/        katd datadir (-datadir), katd.log
config/      kati_node_config.json (atomic tmp+rename)
```

In portable mode this code writes **nowhere else** — no AppData, no
home, no registry. Directories are created at launch (the WebView
profile must exist before the window opens); the config/registry
*files* appear only when the user opts in / changes something.
Storage location is layout-fixed: a persisted or IPC-supplied
`storagePath` is accepted for UI compatibility and ignored, so
nothing can redirect writes outside the root.

## WebView profile override — honest platform limits

The main window is built programmatically in `src/lib.rs` (hence
`"windows": []` in `tauri.conf.json`) so the profile can be pointed
at `<root>/profile`:

| Platform | Mechanism | Portable zero-footprint? |
|---|---|---|
| Windows (WebView2) | `WebviewWindowBuilder::data_directory(profile)` **and** `additional_browser_args("--user-data-dir=<profile>")` | Yes for app + webview, assuming WebView2 honours the user-data dir (verify on Ivan's Windows device; `additional_browser_args` can replace wry's default browser args — check autoplay/PDF behaviour in device proof) |
| Linux (WebKitGTK) | `data_directory(profile)` | Yes for app + webview data dir; WebKitGTK may still use `~/.cache` for some caches depending on version — verify on Pi/Linux device |
| macOS (WKWebView) | **No override in Tauri v2** — no `data_directory` support; WebKit keeps its website data store under `~/Library/WebKit/<bundle id>` | **No.** Node/config/wallet/extensions/bookmarks stay portable; the webview cache/profile is host-side. Do not claim zero-footprint on macOS |

`additional_browser_args` is Windows-only in Tauri v2 and is
`#[cfg(windows)]`-gated here; it is never passed on other platforms.

## Local node: consent, caps, isolation

- Defaults `enabled: false`, `consent_accepted: false`. Missing or
  corrupt `config/kati_node_config.json` (bad JSON, wrong types,
  unknown fields, stale consent version) loads as those defaults —
  fail-closed, error surfaced in status, file not rewritten.
- Double gate, every session: `node_set_opt_in` with
  `enabled + consent_accepted` (consent modal) arms the session;
  `node_start` refuses unless persisted enabled+consent **and** the
  session opt-in both hold. A saved `enabled: true` never
  auto-starts. Opt-out stops the daemon, persists `enabled: false`,
  and resets consent so the modal shows again.
- Caps (clamped downward, never up): `max_peers` ≤ 8,
  `max_bandwidth_kbps` ≤ 2048, `max_storage_mb` ≤ 2048
  (floor 550 MB = Bitcoin-family prune minimum). Bandwidth maps to
  katd `-maxuploadtarget` (daily upload budget) — katd has no hard
  kbps throttle; the UI says so.
- RPC fixed at `127.0.0.1:8332`, forced on load/save/IPC; a tampered
  `rpc_bind` cannot move it. **Conflict note:** 8332 is Bitcoin Core
  mainnet's default RPC port and existing KAT testnet tooling
  (Pi/Windows wrappers) uses 19332. Per Ivan's spec this shell uses
  8332, but preflights the port and refuses to start if anything
  already listens there, then verifies cookie-authenticated
  `getblockchaininfo` reports chain `test` before calling the node
  active — it never RPCs a daemon it did not spawn.
- Network isolation: `-chain=test -listen=0 -discover=0 -dnsseed=0`,
  one `-addnode=testnet-seed.8ie8ieengine.xyz:19333`,
  `-rpcbind/-rpcallowip=127.0.0.1`, capped `-maxconnections`,
  `-prune`, mining never enabled. Child environment is cleared
  (HOME = layout root; SystemRoot kept on Windows).
- **No bundled or downloaded katd.** Trusted local binary only,
  named exactly `katd`/`katd.exe`, inside the launch tree or layout
  root; PATH is not searched and symlinks escaping are rejected.
  Missing binary = honest error, nothing runs.

## Atomic persistence & safe removal

- `kati_node_config.json` and `extensions_registry.json` write to a
  `.<name>.tmp.<pid>` sibling in the same directory, fsync, rename
  over the target, fsync the directory (unix); 0600 on unix.
- `node_eject` (Safe disconnect / eject) = clean-stop ladder
  (RPC `stop` → wait → SIGTERM on unix → kill last resort), then
  fsync of config/registry files and layout directories, then
  confirmation that no child remains. Only an Ok result means
  "safe to eject the drive". `node_stop`, opt-out, and
  `RunEvent::ExitRequested`/`Exit` run the same stop path
  (ExitRequested also flushes).

## IPC surface

`node_status` (+ `node_get_status` alias), `node_set_opt_in`
(`{config:{enabled,consent_accepted,max_peers,max_bandwidth_kbps,
max_storage_mb,…}}`), `node_start`, `node_stop`, `node_eject`,
`node_pick_folder` (returns the layout root — no dialog plugin,
storage is layout-fixed), `extensions_get_registry`,
`extensions_set_enabled` (known ids only; registry records state,
the shell does not execute extension code). No shell/fs/http/
updater plugins; capabilities are `core:default` only.
`withGlobalTauri` is enabled because `index.html` feature-detects
`window.__TAURI__.core.invoke` for the desktop/web boundary. CSP
allows inline script/style because the current frontend is a
single file with inline handlers; inscribed site content still
runs in the sandboxed, CSP-locked iframe.

## Build / proof limits

- Frontend build must produce `../dist` (index.html + wallet.js +
  extensions.js; `src/components/LocalNodeSettings.tsx` needs a
  React + `@tauri-apps/api` v2 build if wired in — the single-file
  UI already carries equivalent settings/consent wiring).
- Icons in `icons/` are generated placeholders (RTBNXH palette);
  replace with the official emblem set via `tauri icon` (also
  produces `.ico`/`.icns` needed for Windows/macOS bundles).
- Unit tests cover defaults, corrupt/missing fail-closed load, cap
  clamping, RPC forcing, consent voiding, atomic round-trip,
  portable detection, layout paths, gate logic, katd args, and
  base64. They need `cargo test` on a machine with the Rust/Tauri
  toolchain; Windows/Pi/macOS hardware proof is Ivan's device test.
