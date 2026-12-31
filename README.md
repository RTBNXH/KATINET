# KATINET — Katinternet (KATI)

**Katinternet** is the long name. **KATI** is the shorty. **KATINET** is the
product/repo name. Home domain: `katinet.xyz` (Ivan registering 2026-12-29,
multi-year; deploy only after his confirmation — this repo does not claim the
domain is live until then).

KATINET is a browser for KAT dot-domains. Type `something.kat`,
`something.nexthustle`, `something.kom`, `something.exchange` (KAT testnet registry namespaces:
`.kat .kom .rom .8ie .company .nexthustle .katordinals .enterprise
.hiphop .rap .rnb .music .video .movie .sexy .kati .katinet .katinternet
.audio .cooperation .katordi .k .r .exchange .wiki .info .news .storage
.broadcast .newspaper .dictionary .collection .wtf .app` — 34 namespaces; `.rnb` is R&B,
`.r&b` is invalid (`&` is not a label character) and is rejected with a
hint, never silently mapped) and the
site opens full-screen like a normal web page — inscription details stay
behind the Inspect button.

## Join the KAT testnet
Ivan has approved outside joiners on the **KAT testnet** — light wallet,
full testnet node, or witness gateway (Pi/Linux). In KATINET tap
**Join Network** (header or home tile) for the tiers, live gateway
height/peers, and a copyable node config snippet. Full guide:
[docs/JOIN.md](docs/JOIN.md). Testnet coins have **no value**; **Phase 2
mainnet is NO-GO**; Block 1, the premine, and public runnable node source
stay closed Ivan gates — joining opens none of them.

## KAT App Node add-on (2026-12-29)
- **Settings (⚙)** in the installed app: **Enable KAT Local Node & Wallet**
  toggle, **OFF by default**, strict opt-in — the node daemon never
  auto-starts, even with a saved config. Storage target Desktop/Local
  AppData, USB flash drive (portable, zero host-PC leftovers), or external
  drive (full/archive), with Browse/Select Drive + drive auto-detect, live
  Disabled/Connecting/Syncing/Active status, active path, disk usage/limit.
- Safe disconnect/eject flushes and stops `katd` cleanly; preference + path
  persist in `kati-node-config.json` beside the launch location. Trusted
  `katd` from Ivan / KAT Portable only — never downloaded, none bundled
  (node source stays closed before Block 1); Android reports unavailable
  until an Android katd exists. Guide: [docs/NODE-ADDON.md](docs/NODE-ADDON.md). Desktop (Tauri v2) vs web portal boundary, consent modal, caps (peers 8 / 2048 kbps / 2048 MB, RPC 127.0.0.1:8332), atomic config, portable zero-footprint: [docs/DESKTOP-WEB-ARCHITECTURE.md](docs/DESKTOP-WEB-ARCHITECTURE.md). Web portal is lightweight gateway-only — no daemon, no node settings UI.

## Honest scope
- KAT TLDs are a **KAT testnet registry — not ICANN, not DNS**. They resolve
  inside KATINET / KAT gateways / the portal, not in Chrome/Safari directly.
  That includes **`.exchange`** (added 2026-12-29, 24th namespace): a
  `name.exchange` here is a KAT registry name only — claiming it in the
  portal/Forge does **not** register an ICANN/DNS `.exchange` domain, and
  KATINET never falls back to ICANN DNS for it. Claim/resolution still go
  through the KAT gateways/portal registry, so a gateway that has not
  enabled `.exchange` claims yet can still refuse or 404 a claim there.
- **`.exchange` claim fee: 1000 KAT** (Ivan 2026-12-30). New first
  claims from height **5337** must pay 1000 KAT (testnet: 1000 tKAT)
  to Ivan's designated recipient in the same reveal tx; names claimed
  at height <= 5336 are grandfathered and owner updates/transfers are
  free. **Fail-closed:** Ivan has not designated the recipient yet, so
  payment is locked and gateways reject (never index) unpaid new
  .exchange claims — KATINET quotes the fee and the lock, invents no
  recipient. Gateway v2.10 enforces it; portal/Forge + gateway1 must
  quote/enforce the same before claims reopen.
- **Marketplace/swap is not a full DEX**: Buy/Swap show marketplace listings
  at seller prices only — no AMM, order book, or liquidity pool, and no fake
  liquidity. **No USD/penny valuation is shown**: testnet KAT has no market
  price, so no penny reference is presented as a price or valuation.
- **KAT token icon = transparent KAT emblem** everywhere the main KAT token
  is represented (Web Wallet + extension wallet balance, Send/Buy/Swap,
  receive payment card, KAT asset card, KAT-wallet extension icon) — the
  old plain "K" letter disc is gone; other assets keep their own marks.
- Testnet only. Mainnet, Block 1, and the premine are separate Ivan gates,
  unchanged by this repo.
- No token. An earlier uploaded draft simulated a "KATI•INTERNET•COIN"
  KatRune; that was **not approved and is not in this build**.

## How it works
1. Address bar: any claimable name in all 34 namespaces (`name.kat`, `name.exchange`,
   `name.hiphop`, `kati://name.nexthustle`, `www.name.kat`) opens full-screen.
   The **only traditional domain allowed is Ivan's `8ie8ieengine.xyz`**
   (`www.` normalizes to the apex; subdomains are internal services and do
   not open from the address bar). Every other traditional domain, IP,
   localhost, credential/port form, and non-web scheme is **blocked** with
   an honest message — nothing opens, no DNS fallback. Free text and blocked
   labels fall back to **internal KAT-name search only** (gateway `/domains`,
   filtered to claimable names); there is no traditional web search.
2. Resolver queries gateway + gateway2 + gateway3 in parallel and
   cross-checks genesis, owner, inscription id, and SHA-256 of the site HTML.
   **VERIFIED** (≥2 agree incl. a signed-witness RAK gateway) /
   **DEGRADED** (1 answered, amber, wallet blocked) /
   **CONFLICT** (disagreement — fail-closed, site not rendered) /
   **NOT FOUND** (≥2 agree unclaimed).
3. Sites render in `<iframe sandbox="allow-scripts">` with an injected CSP
   (`connect-src 'none'`, no forms/popups/same-origin). Site JS cannot reach
   the shell, storage, wallet, or network. 2 MB site cap.
4. Bookmarks/history are local to the device. No account, no telemetry.
5. **Wallet: two options.** (a) Extension provider (stronger). (b) Built-in
   web wallet (`wallet.js`, same lib as the portal): Create/Import → 12/24 →
   words once → "I've saved these" → words disappear → confirm 3 random
   positions → password+confirm → straight in. Vault is AES-GCM +
   PBKDF2-600k ciphertext in localStorage; seed never stored plain, never
   sent. Testnet `tkat` only, protected UTXOs never spent as plain KAT,
   signing blocked on DEGRADED/CONFLICT. Sites in the sandbox still get no
   wallet/storage/network access either way.
   **KATINET extensions (2026-12-29):** nothing is preinstalled or
   prepped — the Extensions tab starts empty, no catalog wallet. The user
   imports an extension folder (Manage extensions → Developer mode →
   Load unpacked → select folder with `manifest.json`). Importing the KAT
   wallet extension folder adds its native wallet panel (own encrypted
   vault, separate from Web Wallet); other unpacked code runs sandboxed
   (`allow-scripts`, CSP `connect-src 'none'`, bridge-only, permission
   prompt, never seed/password/vault).
   **Extension clean slate (2026-12-30):** example/demo/sample entries
   and orphan leftovers from old builds are purged from storage on load;
   only extensions the user imported and installed remain. Developer
   mode → **Remove all** returns Extensions to empty (wallet vaults are
   not deleted; re-import the folder to restore its panel).
   **Pi/RAK wallet extension (2026-12-30):** the KAT wallet extension
   packaged for Raspberry Pi / RAK — import its folder in KATINET on the
   Pi, or load unpacked in Chromium/Firefox on Pi OS. See
   `docs/PI-EXTENSION.md`. Testnet only, local node on `127.0.0.1`.

## Run / test
- Open `index.html` from an allowed origin (portal origin today;
  `https://katinet.xyz` + `https://www.katinet.xyz` after the gateway CORS
  allowlist ships — see `docs/CORS-DEPLOY.md`). Elsewhere it shows an honest
  CORS error, never fake data.
- Tests: `node tests/test-kati.js` (parser, record shapes, cross-check
  verdicts, CSP/sandbox posture, banned-pattern scan).

## Installers (2026-12-29)
Official packaged builds, browser-CD style: **Windows**
`KATINET-Setup-0.2.0.exe` (unsigned — SmartScreen may warn, verify the
SHA-256), **Raspberry Pi** `katinet_0.2.0_arm64.deb` /
`katinet-pi-0.2.0.tar.gz`, **Android** `KATINET-0.2.0.apk` (signed
sideload, INTERNET permission only). Each serves the app on
127.0.0.1 and proxies only the three fixed gateways; cross-check +
witness verification unchanged. Downloads, checksums, install steps and
the periodic release process: [docs/INSTALLERS.md](docs/INSTALLERS.md).
Source: `installers/` (`python3 installers/build.py`).

## Roadmap
v0 single-file → v1 PWA (shell-only cache) → v2 Chromium extension (omnibox
`kati`, solves CORS, real "type .kat in my normal browser") → v3 desktop
(Tauri, `kati://` handler). Update checks are notify-only via signed
manifest; **no auto-update, ever**.

## Paper trail
- 2026-12-29: Ivan + another agent draft `KATINTERNET.html` (183 KB shell;
  localStorage resolver + token simulation assessed and dropped, shell ideas
  kept, none of its code). Clean-room prototype + spec built same day.
- 2026-12-29: `kati.xyz` found listed for sale at $17,888; Ivan chose
  **KATINET.xyz** — "The main name is Katinternet… KATI became the shorty."
- 2026-12-29: this repo created; security audit in `SECURITY.md`.
- 2026-12-29: GitHub Pages live https://rtbnxh.github.io/KATINET/ ; wallet
  install/connect panel added; gateway v2.3 CORS package prepped for RAKs.
- 2026-12-29: Ivan address-bar rule — claimable names open full-screen like
  a browser; no traditional domains besides `8ie8ieengine.xyz`; blocked
  input falls back to internal KAT-name search only.

RTBNXH ecosystem. Build functional technology that lasts.

- 2026-12-29: KATI web wallet rebuilt mobile-style (clean-room): account switcher/name, Spendable KAT + Katoshi (no fake USD), Send (Katoshi/vB fee tiers, RBF + Accelerate) / Receive (QR+copy, payment + Taproot) / Swap+Buy disabled honest, asset cards KAT/KATRUNES/Katordinals/KATLAS/Domains, activity with block times, collectibles, settings lock/backup warning, exact onboarding. Extension install made foolproof: visual steps, inner-folder/manifest warning, copy chrome://extensions, live provider detection, troubleshooting, desktop-only honesty (phones use built-in Web Wallet). Zip manifest/icons verified (MV3 v0.4.0).
- 2026-12-29: imported-seed funds fix — Ivan imported a testnet seed and saw no funds. Root causes: wallet only checked account 0 index 0 (payment+Taproot), no BIP39 passphrase field, protected-only balance hidden behind spendable, and `addressToScript` did not recognize `tkat1…` (sends broken). Now: read-only derivation scan (canonical coin 1' BIP84/86 accounts 0–4, gap 20; then legacy coin 3001'/314'/0' and BIP44/49), found path shown + included in balance/send, optional passphrase on import (vault ciphertext only), total incl. protected shown, gateway conflict/incomplete scan never shown as zero. Balance is single-gateway until RAK gateways serve `/address`. Tests 205/205.

## 2026-12-29 wallet fix (Ivan screenshot)
- Web wallet is a right-side pop-up panel on desktop, full sheet on mobile.
- Main wallet decluttered: balance + Send/Receive/Swap/Buy + pending only;
  path/gateway/protected/update details live in Settings → Wallet details
  and Home → Network details.
- Balance bug fixed: a funded imported path (e.g. m/86'/3001'/0'/0/0) is no
  longer zeroed when other address fetches fail; partial balance is labeled
  in details, conflict still fails closed. Scan retries with backoff
  (2 workers) instead of counting 429/timeouts as errors.
- Multiple wallets: import/create another without overwriting, one-tap
  switch in Wallets & accounts (password unlock per wallet).
- Buy: free testnet faucet claim + real market listings at seller prices.
  Swap: pay-KAT quote against real listings. No fake USD/liquidity;
  settlement fails closed until gateway1 exposes the seller PSBT.
- RAK gateway v2.5 adds /address/<addr> (scantxoutset + protected
  inscription/KatRune/immature-coinbase exclusion) + github.io CORS;
  install on Node1 then Node2 to end single-gateway balance.


## Extensions manager (2026-12-29)

🧩 Extensions button opens a dropdown of installed plugins + **Manage
extensions**, which opens the full manager screen: search, Developer mode
toggle, **Load unpacked** (select the extension **folder** containing
`manifest.json` — folder only, no .zip/file picker, manifest validated, permissions mapped onto the KATINET bridge set — anything else
dropped and reported), **Pack extension** (portable JSON export, no
keys/grants inside), **Update** check, filters All / Updates / Under
development / Enabled / Disabled, cards with icon/version/description,
Details / Disable / Remove / Update, enable toggle, Allow in private
windows + Allow access to search page results, My extensions / Keyboard
shortcuts / Get more extensions.

Unpacked code runs only in a sandboxed iframe (`allow-scripts`, CSP
`connect-src 'none'`, opaque origin): no keys, no network, no storage,
bridge-only with permission prompt. The KAT Wallet extension is standalone
with its own encrypted vault/unlock, independent of the built-in Web
Wallet — the user chooses which to open.

## Extension wallet parity + Taproot-first (2026-12-29)
- Extensions start empty; user imports the extension folder. A KAT wallet
  folder (manifest name/description or `katinetKind:"kat-wallet"`) opens
  the native wallet panel; legacy prepped catalog install is dropped.
- Extension wallet matches the Web Wallet clean-room mobile layout:
  account header, total Spendable KAT/Katoshi (no fake USD),
  Send/Receive/Swap/Buy, asset cards, Receive QR/copy, Activity,
  Collectibles, Settings, bottom nav.
- Both wallets launch on **Taproot** every time, with a Taproot/SegWit
  switch; selected type drives primary/receive/faucet/bridge address and
  send change. Balance/send still include both types + scanned paths.
- Extension import: 12/24 words + optional BIP39 passphrase, then the
  same all-paths read-only scan as the Web Wallet (canonical coin 1'
  BIP84/86 accounts 0–4 gap 20, legacy 3001'/314'/0', BIP44/49), found
  paths included in balance/send, protected UTXOs never spent.
- Tests 363/363.

## Join Network (2026-12-29)
- Ivan approved testnet joiners. **Join Network** entry (header + home
  tile) opens a panel with the 3 tiers (light wallet / full testnet node /
  witness gateway Pi-Linux v2.6), live gateway height/peers from `/status`
  (genesis mismatch = do not trust), and a copyable `addnode` config
  snippet (seed `testnet-seed.8ie8ieengine.xyz:19333`, RPC localhost-only,
  listen/mining opt-in). Guide: [docs/JOIN.md](docs/JOIN.md). Honest
  labels in panel, guide, and README: testnet coins no value, Phase 2
  mainnet NO-GO, Block 1/premine/public node source closed. No external
  links added — address-bar lock and CSP unchanged.
- 2026-12-30: knowledge/media namespaces added (Ivan): `.wiki .info .news .broadcast .newspaper .dictionary` — 31 namespaces total. Encyclopedia/reference publishing is **KATIPEDIA** (our name, not Wikipedia); `.news/.broadcast/.newspaper` for news, broadcasting and papers. Claim in portal/Forge, publish a site, open in KATINET. Registry-only, not ICANN/DNS; gateway claim/index support must enable the same six before claims resolve everywhere.
- 2026-12-30: home explainer moved behind a mini circle **i** info icon in the header (tap to read, ✕/Done/Esc/backdrop to close) — no wall of text on the home screen. Circled controls verified functional: **Go** opens/searches the typed KAT name, **☰** opens history/bookmarks as a proper overlay (was buried in the home view, invisible over an open site), **Web Wallet** and **Extensions** open their panels; mobile touch targets enlarged, Web Wallet/Extensions share the row without clipping.
- 2026-12-29: K token icon replaced with the transparent KAT emblem everywhere the main KAT token is represented (wallet/extension/asset cards); `.exchange` added as 24th KAT testnet registry namespace (address bar + claim, honest not-ICANN/DNS); marketplace/swap labeled not a full DEX, no USD/penny valuation shown.

## Pi performance (2026-12-30)
Ivan asked to optimize the Pi editions for animated KAT Web3 sites
and share it in-repo. Shipped: Pi server pre-compressed gzip + ETag
app cache (reloads near-free; **gateway/witness answers never
cached**), status poll no longer walks the node datadir every 5 s
(cached disk/drive stats), shell **Pi perf mode** (ARM/low-core
auto-detect, `?perf=pi` / `?perf=full`, cheaper paint, animations
and polls pause on hidden tabs, reduced-motion respected), and a
read-only `installers/pi/kat-pi-check.sh` diagnostic (throttling,
temp, storage, link — no sudo, no secrets). Full shared guide —
Ethernet/SSD/cooling, `dbcache` by RAM, zram, GPU mem, animation
budget for .kat/.exchange builders, and what never to cache/weaken:
[docs/PI-PERFORMANCE.md](docs/PI-PERFORMANCE.md). No consensus,
genesis, reward, RandomX, witness or cross-check change. Tests:
`python3 tests/test-pi-perf.py` 16/16, `node tests/test-kati.js`
574/574. Real-Pi speed verdict is Ivan's device test.

## KATEX milestone — classified Rare KAT moment (2026-12-30)
**KATEX** (`katex.exchange`, alias `katexswap.exchange`) is live on the KAT
testnet: a clean-room PancakeSwap-interface-inspired exchange in KAT
black/red/cyan, opened inside KATINET. Swap/TWAP/Limit/NFT Market tabs, real
KatRunes (KILLAH `2512:1`, USD `2678:1`) and real listings, collection
launchpad (100 KAT testnet fee, payment fail-closed until Ivan designates
the fee recipient), normal inscribing with multi-format uploads and optional
65 KB compression. Wallet connect: Web Wallet or Extension Wallet direct
(no double chooser), TV watch-only; session stays connected while page +
wallet stay open and ends on close/lock (both wallets). Desktop/Portable
pairing is watch-only: KAT Portable v48 Assets → OPEN KATEX deep-links here
(`?open=katex.exchange`, allowlisted) and PAIR WATCH-ONLY copies the tkat1
address only — no seed/keys, nothing signs from Portable; signing stays in
the unlocked KATINET Web/Extension wallet, and a site `requestSign` only
opens that wallet's prefilled review (plain KAT, protected UTXOs excluded,
non-KAT fail-closed). Pi uses the same in-KATINET extension wallet
(docs/PI-EXTENSION.md). Live data reaches the
sandboxed site through the KATINET shell bridge (`getLiveData`, allowlisted
read-only gateway endpoints) — site CSP stays `connect-src 'none'`.
Settlement is honestly fail-closed in-page until verified seller PSBT / a
reviewed AMM exists; portal settles today. No fake liquidity/TVL/APR/USD.
This launch is recorded as a **classified Rare KAT milestone moment**
(achievement paper trail, testnet only, no value implied; milestone tier is
not sat rarity). KATI/KATEX native currencies are proposed, not etched —
Ivan's supply approval first.

## Internal windows + tabs (2026-12-30, v0.3.1)
KATINET windows only (Ivan: "when i add new window in the katinternet
browser it opens another browser. i only want katinternet windows
nothing else" + "EXE still uses another browser supposed own browser
native"). The Windows EXE is now KATINET's OWN native Win32 window
hosting a WebView2 control — no Edge/Chrome/Firefox window/tab strip/
address bar; new-window requests denied natively, main-frame navigation
locked to the shell (app-mode/default-browser fallback only if the
WebView2 runtime is missing, labeled). Inside, ⧉/Ctrl+N opens an
internal KATINET window (its own tab set, window switcher in the tab
bar), +/Ctrl+T an internal tab, Ctrl+W close tab, Ctrl+Shift+W close
window; `window.open`, target=_blank, Ctrl/middle-click all route to
internal KATINET windows/tabs or block with the reason — nothing spawns
another browser. Pi opens a standalone Chromium app window; Android
WebView denies popup/multiple windows and external main-frame
navigation; Tauri denies new windows. Web honest limit: Firefox/Chrome
reserve Ctrl+N/Ctrl+T for themselves, so on the web use the ⧉/+ buttons
(or set KATINET as homepage); the installed app owns every window.
New tab/window is the tailored KATINET home (emblem, speed-dial tiles,
Join Network), persisted on-device. Switching tabs reloads the
site; wallet session re-checks per verified site.

## Settings + active wallet (2026-12-30)
⚙ Settings is tabbed sections (Wallet / Security / Decentralized / Tabs /
Node) — no doomscroll. Wallet tab combines Web Wallet + Extension Wallet:
one is **active/focused**, the other stays **off** until switch/close; sites
connect to the active wallet (explicit site preference honored). Security
section explains sandbox CSP, 3-gateway witness cross-check, fail-closed
verdicts, address-only site access; Decentralized explains gateways/join/
opt-in local node. KATEX v5 (connect fix, live-data bridge, 65,536 B
compression modal auto/manual + mini preview + save/use-for-inscribe,
~64,000 B envelope target) verified on gateway2+3, reconciliation exact.

## Pin to home screen / install as app (2026-12-30)
katinet.xyz is an installable PWA: `manifest.webmanifest` + `sw.js`
(network-first shell, gateway traffic never cached/intercepted) + KATI
official logo icons (`icons/kati.svg`, `icons/kati-maskable.svg`, 180px
PNG apple-touch icon). Header **📲 Install** button: Android/desktop
Chrome get the one-tap native install prompt when the browser offers it;
iPhone/iPad (Safari Share → Add to Home Screen), Firefox (⋮ → Add to
Home Screen) and Android Chrome (⋮ → Install and create shortcut →
Create shortcut) get exact steps in the modal. Installed, KATINET opens
standalone full-screen from the KATI-logo shortcut and the Install
button hides itself. One-tap install needs HTTPS (secure context);
manual Add to Home Screen works either way. PNG icon exports
(144/180/192/512 + maskable) are kept locally for a future binary
drag-upload — the GitHub connector pushes text only, so the live icons
ship as SVG wrapping the exact KATI logo.

## Mobile header declutter (2026-12-30)
On phones (≤640px) the header is two slim rows: emblem / back / address /
Go / **⋯**, then **Web Wallet** + **Extensions**. Forward, reload, home,
info **i**, TESTNET badge, bookmark, history ☰, Join Network, Settings,
📲 Install and Inspect live behind the **⋯** tap — same real buttons, one
tap away, sheet auto-closes on selection. Desktop header unchanged.

- 2026-12-30: webpage shortcuts are square cards with an actual sandboxed preview of the claimed site (gateway cross-checked; conflict/not-claimed shows an honest placeholder, never a fake preview). Users add/remove shortcuts (persisted on-device, max 24) and can reset to defaults. New namespaces `.collection` (collections), `.app` (apps), `.wtf` (fun/meme) — 34 total, KAT testnet registry only, not ICANN/DNS; gateway v2.11 carries the same three before claims resolve everywhere.

## KATI Feed & Media (2026-12-30)
Native shell feed layer — **📰 Feed** in the header (behind **⋯** on
phones). Headlines + summaries + publisher attribution + thumbnail +
timestamp, full story always at the source ("Read at source ↗").
Categories: Music, Hip-Hop, Blockchain, AI, Technology, Business,
Entertainment, Following (tap ☆ to follow a publisher, persisted
on-device), plus search and a 15-minute cache. Engine is modular
`feed.js` (catalog, RSS/Atom parser, dedupe, adapters); tests
`node tests/test-feed.js`.

Security model unchanged: KAT sites keep `connect-src 'none'` — only the
shell fetches, and only the curated catalog. CORS-open publishers
(Pitchfork, WIRED, DEV, Android Authority, Fast Company — verified
2026-12-30) are fetched directly under a shell-CSP host allowlist; the
rest go through the witness-gateway catalog proxy `GET /feed/<id>`
(gateway **v2.12**, catalog-id only — a caller-supplied URL is never
fetched, so no SSRF surface). Until v2.12 is installed on the RAKs
(one at a time, SHA verify, supersedes uninstalled v2.11), proxy
publishers show an honest unavailable note in the Feed status line —
direct feeds work today. Feed XML is parsed as text, never executed;
excerpts are stripped to plain text and rendered with `textContent`;
DTD/XXE payloads are rejected at gateway and shell.

Monetization is adapter-based (`FEED_ADAPTERS` in `feed.js`): every
provider adapter stays `not-approved` and renders nothing until Ivan
approves that agreement; live placements are a labeled RTBNXH house
card and Ivan's own Coinbase + Coinbase Wallet referral links (each
its own card/adapter, labeled "Affiliate link", `rel="sponsored"`;
Coinbase in All/Blockchain/Business, Wallet Blockchain-only so they
never stack; independently user-disableable in 🧩 Add-ons; no bonus
amount promised — Coinbase sets referral terms).
Sponsored/affiliate placements are always labeled, and no
third-party ad script ever runs in the shell or the site sandbox.
Provider research + architecture/security/monetization plan:
`docs/FEED-MEDIA.md`.
Feed **🧩 Add-ons** manager: enable/disable catalog publishers by
category and the house placement, persisted on-device; provider
placements show Locked until Ivan approves that provider (a toggle can
never enable an unapproved adapter). Catalog only — arbitrary feed
URLs are never fetched.
