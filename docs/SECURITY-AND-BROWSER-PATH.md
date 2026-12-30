# KATINET security: web vs desktop/Pi, domain launch, own browser path

Plain-English explainer for Ivan, 2026-12-30. Testnet only, mainnet NO-GO.

## 1. The three ways people run KATINET today

### A. Web version (GitHub-hosted) — https://rtbnxh.github.io/KATINET/
- **What it is:** one web page served by GitHub Pages. Anyone with the link
  can open it on phone/desktop, nothing to install.
- **Who you trust:** GitHub (serves the exact files from the RTBNXH/KATINET
  repo), the browser on the device, and the 3 KAT gateways for chain data.
  If GitHub or the repo account were compromised, a bad page could be
  served — that is why GitHub 2FA matters and why the wallet never sends
  seed/password anywhere: the vault is encrypted (AES-GCM + PBKDF2-600k)
  in that browser's local storage, and signing happens on the device.
- **Built-in protections:** KAT sites run in a sandbox (`allow-scripts`
  only, CSP `connect-src 'none'` — a site cannot phone home, read storage,
  or touch the wallet). Every name is cross-checked across 3 gateways
  with pinned RAK witness keys: VERIFIED / DEGRADED / CONFLICT, and
  wallet actions fail closed unless VERIFIED. The address bar only opens
  KAT namespaces plus `8ie8ieengine.xyz` — no random traditional sites.
- **Limits:** it lives inside somebody else's browser (Firefox/Chrome/
  Safari). We cannot control that browser's new-tab page, its own
  extensions, or its updates. Vault is per-browser/per-origin: clearing
  site data deletes that copy (seed words recover it). No local node.

### B. Desktop app (Windows/Pi/Android installers + Tauri shell)
- **What it is:** KATINET packaged as an app; it serves itself from
  `http://127.0.0.1:19888` on the user's own machine (loopback only —
  not reachable from the network). Tauri v2 native shell is the target
  going forward (source done, needs Rust toolchain build + device proof).
- **Who you trust:** the user's own computer and the installer file.
  No GitHub in the loop at runtime. This is where our own tabs, our own
  new-tab page, and the opt-in local node live.
- **Built-in protections:** same sandbox/cross-check/fail-closed rules,
  plus: node add-on is OFF by default, strict opt-in, never auto-starts,
  RPC localhost-only, consent modal for CPU/storage/bandwidth, portable
  mode keeps everything in its folder (zero host leftovers). Extension
  wallet vault is separate from the Web Wallet.
- **Limits/risks:** installers are unsigned today (Windows SmartScreen
  may warn — code-signing certificate is a later, paid step). If the
  computer itself is infected, no browser can save the wallet; that is
  true for every wallet on every chain. Updates are notify-only, never
  auto-update, so a bad update can't silently replace the app.

### C. Pi / RAK edition
- **What it is:** the desktop model on Ivan's own hardware: KATINET +
  gateway + katd on the Pi/RAK, wallet extension imported from its folder
  (unzip → Manage Extensions → Load unpacked → select the whole folder).
- **Who you trust:** Ivan's hardware, his LAN, his SD card. The extension
  talks only to the local node/gateway on `127.0.0.1` and to KATINET/
  portal origins (exact allowlist; Pi-local KATINET at
  `127.0.0.1:19888` included, every other local port fail-closed).
- **Why it matters:** this is the most decentralized seat — his node
  verifies the chain himself instead of trusting gateways. Two RAK
  gateways already sign witness answers the whole network cross-checks.
- **Limits/risks:** SD-card wear/power loss (backups, SSD later), LAN
  exposure if ports are forwarded carelessly (RPC stays localhost-only,
  SSH key-only), 2GB RAM performance (Pi perf mode + guide shipped).

**Bottom line:** web = easiest reach, trust GitHub+browser; desktop =
our own house, trust the device; Pi = Ivan's own node, most sovereign.
Same wallet rules everywhere: seed never leaves the device, protected
inscription UTXOs never spent, fail closed on disagreement.

## 2. Domain launch path (katinet.xyz — not bought yet)
Honest state: **katinet.xyz is not purchased** (gift-card attempt failed
2026-12-29; `katnet.live` in a Dynadot cart is a different spelling and
not bought either). Nothing is live on it and we never present it as owned.
When Ivan buys it, launch is already prepped:
1. Buy at Porkbun or Cloudflare Registrar (cheapest renewals found;
   checkout is the only real price/availability proof). Multi-year if
   the price is right. Turn on registrar 2FA + auto-renew.
2. DNS on Cloudflare (same account as 8ie8ieengine.xyz): apex + www
   point at GitHub Pages (CNAME file in repo), HTTPS certificate issued
   by Pages automatically. Or point it at a Cloudflare Tunnel to a RAK.
3. Gateways already allow the origin: gateway v2.8 CORS includes
   `https://katinet.xyz` + `https://www.katinet.xyz`, so wallet/connect
   works day one. Verify one gateway at a time, never both RAKs down.
4. Update links (portal More card, READMEs) from the github.io address
   to katinet.xyz; github.io keeps working as fallback.
5. A traditional domain is only the landing/download home. It does not
   make `.kat` names resolve in Chrome/Safari — KATINET itself does that.

## 3. Own browser: tabs + search engine path
**Tabs — done in our house, impossible in theirs.** KATINET now has its
own internal tab bar (+ / close / switch, persisted) and a tailored
new-tab home. In the desktop/Pi app, KATINET owns the window, so Ctrl+T
opens our new tab. In the web version, the + button belongs to Firefox/
Chrome and opens their new tab — no website can change that; the honest
options are: use the desktop/Pi app, set KATINET as the browser homepage,
or install a new-tab-override extension. We say so in-product.

**Search — ours is a KAT-namespace search, not a web search.** Typing a
name resolves it through the gateways; search fallback queries the
gateway domain index and only returns claimable KAT names (`.kat`,
`.exchange`, `.kom`, … 24 namespaces). No Google, no traditional DNS
fallback, by Ivan's rule. Path to a real KAT search engine:
1. Now: name search + live lists (KatRunes, listings, inscriptions).
2. Next: gateway indexer search endpoint (names, inscriptions, runes,
   KATLAS, collections) cross-checked like everything else.
3. Later: full-text index of inscribed sites, ranked, still testnet-
   labeled, still fail-closed on gateway disagreement.

**Browser engine — phased, no fake claims.** Today: web app + packaged
loopback app + Tauri/WebView shell (uses the OS web engine). That gives
our tabs, our new tab, our wallet, our rules. Forking Chromium or
Firefox into a standalone engine is a multi-year, security-patch-forever
commitment (that's what Brave/Opera spend teams on); the sane path is
Tauri shell first, hardware-proof it, and only revisit an engine fork
after mainnet gates + audit. We never claim to be a from-scratch engine
while we ride WebView — and we don't need to be to own the experience.
