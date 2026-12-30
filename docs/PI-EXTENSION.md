# KAT Wallet Extension — Raspberry Pi / RAK

Packaged 2026-12-30 for Ivan's Pi / RAK nodes. Same KAT wallet extension
as desktop (v0.4.0, pre-audit, **testnet only, no real funds**), talking
only to the local Pi node/gateway on `127.0.0.1`. Protected inscription
UTXOs are never spent as plain KAT.

## Install (recommended: inside KATINET on the Pi)
1. Get `kat-wallet-extension-pi.tar.gz` (or `.zip`), extract it on the Pi.
2. Run `./KAT-Wallet-Extension-Pi/install-pi.sh` — copies the folder to
   `~/KAT-Wallet-Extension-Pi`, no sudo, no network.
3. Open KATINET → Extensions → Developer mode ON → **Load unpacked** →
   select `~/KAT-Wallet-Extension-Pi` (folder containing `manifest.json`).
4. Approve permissions; the KAT wallet panel opens with its own encrypted
   vault, separate from the Web Wallet. Create/import 12/24 words there.

## Chromium / Firefox on Pi OS
- Chromium: `chrome://extensions` → Developer mode → Load unpacked →
  select the folder. Extra `katinet*` manifest keys may warn; safe.
- Firefox: copy `manifest.firefox.json` over `manifest.json` in a copy of
  the folder, then `about:debugging` → Load Temporary Add-on. Unsigned
  temporary add-ons unload when Firefox closes (Firefox rule); prefer the
  KATINET import for a permanent install.

## Clean slate
Nothing is preinstalled and there are no example extensions. Example/
demo/sample entries and orphan leftovers from old builds are purged from
storage on load. Developer mode → **Remove all** empties Extensions;
wallet vaults are not deleted by removing an extension entry.

Never paste your seed into chat or any website — only into the wallet's
own create/import screen on your device.

## KATEX / Portable pairing
Open KATEX inside KATINET (`katex.exchange`, or the Portable v48 OPEN KATEX deep-link `?open=katex.exchange`) and connect this extension wallet or the Web Wallet. Session ends when the page closes or the wallet locks. Portable/Desktop pairing is watch-only (tkat1 address copy) — signing never leaves the unlocked wallet on this device.
