# KAT App Node add-on — KATI Browser × KAT local node (portable & desktop)

Ivan add-on spec, 2026-12-29. The installed KATINET app (Windows EXE,
Raspberry Pi, Android) can run a local KAT testnet node (`katd`) plus its
wallet datastore — **only if you explicitly turn it on**.

**Testnet only.** Testnet coins have **no value**. **Mainnet is NO-GO**
(Phase 2 has not passed). Block 1, the premine, and public runnable node
source stay closed Ivan gates — this add-on opens none of them.

## 1. Disabled by default (strict opt-in)

- The local node and wallet sync are **OFF by default** on every fresh
  install and every launch.
- The node daemon **never auto-starts** — not on install, not on first
  launch, and not even if a saved config says `enabled: true`. You enable
  it for the session inside **KATINET Settings → Enable KAT Local Node &
  Wallet**, every time.
- KATINET **never downloads** a node binary and bundles none. Trusted
  `katd` only, from Ivan / KAT Portable (runnable node source is not
  public before Block 1). Place `katd.exe` (Windows) or `katd` (Pi/Linux)
  beside KATINET or inside the storage folder; Settings tells you if it
  was found. If it is missing, toggling on shows an honest error and
  nothing runs.
- Android: there is no Android `katd` build yet. Settings persist, but
  enabling honestly reports unavailable instead of faking a node.

## 2. Storage targets (portable node support)

Pick in Settings, or use **Browse / Select Drive** / **Detect drives**:

| Target | Where node data, keys and config live |
|---|---|
| Desktop / Local AppData | Windows `%LOCALAPPDATA%\KATINET\node`; Pi `~/.katinet-node`; Android app files |
| USB Flash Drive (portable) | Inside the selected drive folder (default `KATINET-Portable`) — node data, encrypted wallet datastore and config strictly on the drive, **zero host-PC leftovers** |
| External Hard Drive | Selected folder, high-capacity full/archive mode (default `KATINET-Node`) |

Removable drives are auto-detected (Windows drive letters with
removable/fixed type + free space; Pi `/media`, `/run/media`, `/mnt`;
Android internal + SD/USB app storage). A disk usage limit
(2–100 GB, pruned) or no limit (full/archive) can be set; Settings shows
live status (**Disabled (Default) / Connecting / Syncing / Active**), the
active drive path, disk used / limit / free, local height and peers.

Portable Windows: if `kati-node-config.json` or `katd.exe` sits beside
`KATINET.exe` (e.g. on a USB drive), or you launch with `--portable`, the
EXE serves in place and installs nothing on the host PC.

## 3. Safe disconnect & persistence

- Toggling off, **Safe disconnect / eject**, closing the KATINET console
  window (Windows), or Ctrl-C (Pi) flushes wallet state and stops the
  daemon cleanly: RPC `stop` via the datadir cookie, wait for exit, force
  only as a last resort — so the chain database does not corrupt. Wait
  for "Safe to eject the drive" before pulling a USB drive.
- Your opt-in preference, storage target/path and disk limit persist in
  **`kati-node-config.json` beside the launch location** (EXE folder on
  Windows, launch folder on Pi, app files dir on Android).

## Safety rails (always on)

- `chain=test` locked; seed peer `testnet-seed.8ie8ieengine.xyz:19333`.
- RPC bound to `127.0.0.1` only, `rpcallowip=127.0.0.1`; listening
  `listen=0`; mining off (opt-in elsewhere, never here).
- The Settings API (`/local/node/*`) is loopback-only and requires a
  custom header, so websites cannot toggle your node (CSRF guard). Safe
  eject is the one exception — it only ever stops the node.
- The built-in web wallet vault stays encrypted in the browser/app
  origin as before; the node wallet datastore lives under the storage
  folder's `kat-node-data/wallets`. Never share seed words with anyone.

## Desktop shell vs web portal (locked 2026-12-29)

Tauri v2 desktop shell (`src-tauri/`, Rust IPC) is the full-featured
native target: fail-closed `enabled:false`/`consent_accepted:false`,
consent modal, double-gated `node_set_opt_in`/`node_start`, caps
`max_peers:8` / `max_bandwidth_kbps:2048` / `max_storage_mb:2048`, RPC
`127.0.0.1:8332`, atomic `.tmp`+rename persistence for
`kati_node_config.json`/`extensions_registry.json`, portable profile +
bookmarks + wallet on the removable drive (zero host footprint), clean
stop on exit. The web portal is strictly lightweight: no daemon, no
listening ports, no background sync, no persistent node config, no Tauri
APIs, and node settings/sliders/consent UI omitted. Full spec:
[DESKTOP-WEB-ARCHITECTURE.md](DESKTOP-WEB-ARCHITECTURE.md).

## Honest limits

- Windows/Android/Pi hardware proof is Ivan's device test; the Pi server
  lifecycle (start → Active → safe eject) is verified locally with a
  stand-in daemon, the EXE compiles clean, the APK signs/verifies.
- A pruned node cannot serve full history; choose no-limit/external for
  archive. Switching storage targets does not copy chain data — the new
  location syncs fresh (your old folder is left untouched).
