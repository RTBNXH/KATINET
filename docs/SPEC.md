# KATI / KATINTERNET — browser & resolver structure (2026-12-29)

Status: **repo RTBNXH/KATINET created 2026-12-29. Ivan registering katinet.xyz multi-year; deploy after his confirmation.** Brand: Katinternet long, KATI shorty, KATINET product.
Testnet only. Mainnet/Block 1/premine gates unchanged. KAT TLDs are a KAT testnet registry — **not ICANN, not DNS**; they resolve only inside KATI / KAT gateways / portal. Say so in-product, always. Registry = 30 namespaces incl. `.exchange` (2026-12-29) and the 2026-12-30 knowledge/media batch `.wiki .info .news .broadcast .newspaper .dictionary` (encyclopedia/reference = KATIPEDIA, news/broadcasting/papers): a KAT `.exchange`/`.wiki`/`.info`/`.news` name/claim is registry-only and never registers or resolves via ICANN/DNS. Marketplace/swap = listings only, **not a full DEX** (no AMM/order book/liquidity pool); no USD/penny valuation is shown for testnet KAT. Main KAT token icon = transparent KAT emblem, never a plain "K" disc.

## What Ivan wants
Type `something.kat` / `something.nexthustle` / `something.kom` in an address bar and it opens like a normal web page. Own browser for all KAT dot-domains, more TLDs later. Short brand **KATI** (KATINTERNET long form). Note: `kati.xyz` was listed for sale at $17,888 (checked 2026-12-29) — alternatives seen likely-open at RDAP level: `katinet.xyz`, `getkati.xyz`, `kati8ie.xyz`, `katinternet.xyz` unconfirmed. Registrar checkout is the only price/availability proof. A normal `.xyz` (or Unstoppable) domain is just the landing/download/update home; it does not make `.kat` resolve in Chrome/Safari — KATI itself does that.

## Uploaded prototype assessment (text-only inspection, not executed)
`438BC936-…-KATINTERNET.html`, 183 KB, single file. Good shell ideas: boot screen, speed dial, sidebar (wallet/domains/Guardians/settings), dark red/cyan, `iframe sandbox="allow-scripts"`, localStorage prefs/shortcuts, mainnet shown locked.
Gaps vs real browser: **zero network** (no `fetch`), resolver is a localStorage registry anyone can tamper, sample names only, no gateway/witness cross-check, no CSP inside site frame, `innerHTML` rendering, extra `.kot`/`.hub` TLDs not in live registry. It also simulates a "KATI•INTERNET•COIN" KatRune (cap/pre-mine/vesting/team numbers) — **not approved, not carried into this build**; token claims need Ivan sign-off and must never ship as implied fact. "Cordy" asset question inside it stays Ivan's call. Clean-room rebuild below keeps the shell ideas, none of its code.

## Live ground truth (2026-12-29 ~18:56 EST)
- gateway (AWS anchor): h4802, peers 5, 53 domains, `/domain/<name>` + `/domains` live, no `/witness` (404, unsigned), pagination offset ignored.
- gateway2/gateway3 (RAK v2.1): h4802, peers 2, 7 domains (domain-parity fix in v2.2 pending install), signed `/witness`, `/routes` ok, registry TLDs: `.kat .kom .rom .8ie .company .nexthustle .katordinals .enterprise`.
- Domain record shape (both): `{name, owner, inscription_id|inscriptionId, height, records:{kat:"tkat1…", site:"<html>" | {contentType:"text/html", data:"<html>"}}}`. Verified live: `killahstore-20261225.kat` (inscription …507, h2434) agrees owner/inscription across gateway + gateway2.
- **CORS:** gateways reflect `Access-Control-Allow-Origin` only for portal origins (`8ie8ieengine.xyz`, `www.…`). A KATI web build on a new domain **will be blocked** until that origin is added to the gateway CORS allowlist (config change in next gateway package), or KATI ships as extension/desktop (host permissions / native fetch, no CORS). Prototype therefore works hosted on the portal origin today; elsewhere it shows an honest CORS error, never fake data.

## Architecture
```
address bar ──parse──► KAT name? ──► resolver ──► gateway + gateway2 + gateway3 (parallel, timeout)
                    │                                   │ /status + /domain/<name> (+/witness RAK)
                    │                                   ▼
                    │                            cross-check ──► VERIFIED / DEGRADED / CONFLICT / NOT FOUND
                    │                                   │ records.site
                    │                                   ▼
                    │                            sandboxed iframe (CSP-locked srcdoc)
                    └── search text ──► gateway /search + domain list filter
```
1. **Address bar**: accepts `name.kat`, `kati://name.kat`, `kat://…`, pasted `https://name.kat/path` (path kept for site-internal use later), bare label + chosen TLD, or free text → search. Normalizes case/whitespace/trailing dot; label regex `[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?`; TLD allowlist = live registry 8; unknown TLD → honest "not a KAT TLD (yet)" + search offer, never silent DNS fallback. Homograph/unicode labels rejected in v1 (punycode decision later).
2. **Gateway cross-check** (the trust core): query all 3 gateways in parallel, 6 s timeout, 1 retry. Compare genesis hash, height (tolerate ≤2 block skew), owner, inscription id, SHA-256 of site HTML. **VERIFIED** = ≥2 agree incl. ≥1 RAK witness gateway; **DEGRADED** = only 1 answered (render with amber banner, wallet actions blocked); **CONFLICT** = owners/inscriptions/site hashes disagree (**do not render**, show evidence table — fail-closed); **NOT FOUND** = ≥2 say unclaimed → claimability page (no claim action in browser v1; portal/Forge does claims). Witness: pinned RAK pubkeys (gw2 `de61b690…8433`, gw3 `2892389f…4992`), check witness height/bestHash vs status; Ed25519 signature verify via WebCrypto where supported, else label "witness present, signature unverified in this browser" — never claim verified when it isn't.
3. **Site records**: `records.site` string or `{contentType,data}` → HTML. Future record types (spec now, build later): `records.inscription` (content by inscription id via `/content/<id>`), `records.redirect` (KAT name only, loop-capped), `records.kat` payment address shown in inspect, never auto-paid. Size cap (e.g. 2 MB) with honest truncation refusal.
4. **Sandbox**: `<iframe sandbox="allow-scripts">` — no `allow-same-origin`, no forms/popups/top-navigation/downloads. Injected CSP meta: `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'`. Site JS runs isolated (opaque origin), cannot reach KATI shell, storage, wallet, or network. Trade-off stated in-product: external images/fonts/APIs in inscribed sites won't load in v1 — that's the security posture, relax per-permission later (site asks, user grants, remembered per name).
5. **Bookmarks/history**: local only (`kati.bookmarks`, `kati.history`, capped 200), star toggle, history panel, clear-all. No sync, no account, no telemetry in v1.
6. **Wallet connect (optional, no seed ever)**: detect injected KAT extension provider (`window.kat` / EIP-1193-style) only on user click; show address; signing requests display exact KAT name + action + amount before forwarding to extension; absent provider → "install KAT extension" state. Browser itself holds **no keys, no seed, no vault** — same rule as TV watch-only. Blocked entirely in DEGRADED/CONFLICT states.
7. **Search**: free text → gateway2 `/search?q=` (gateway1 `/search` 404 today) + local filter of `/domains`; results show TLD, owner short, height; click navigates through same cross-check path.
8. **Update notify**: signed manifest (Ivan offline key, same blocker as other clients), check on launch + daily, banner only, user clicks through to download, checksum shown. **No auto-update, ever.** Disabled until manifest + key custody exist; prototype shows "not configured" honestly.
9. **Shell UX**: back/forward/reload/home, trust badge (VERIFIED green / DEGRADED amber / CONFLICT red / SEARCH neutral), inspect panel (owner, inscription, claim height, per-gateway answers, site hash), speed-dial home with known live sites, dark/light, black/red/cyan RTBNXH theme. No fake balances, no simulated token.

## Delivery ladder
- **v0 prototype (this folder)**: single-file `kati.html`, works on portal origin / after CORS allowlist add. Tests for parser/cross-check/CSP.
- **v1 PWA**: manifest + service worker caching **shell only** (never site content, never wallet), installable on iPhone Safari (Ivan Apple-only), offline shell with honest "gateways unreachable" state.
- **v2 extension**: Chromium omnibox keyword `kati`, host permissions solve CORS, side-panel browser; Firefox later. This is the real "type .kat in my normal browser" answer.
- **v3 desktop**: Tauri wrapper, `kati://` protocol handler, same shell code; Windows first (Ivan's PC), signed builds via update manifest.
- Gateway work needed: CORS allowlist + KATI origin, v2.2 domain parity install (7→53), gateway1 `/witness` signing + pagination (already in Phase 2 runbook), `/search` on gateway1.

## Open decisions (Ivan)
1. Domain: Unstoppable result vs `katinet.xyz`/`getkati.xyz`/`kati8ie.xyz` — price at checkout decides; no purchase without his tap.
2. Brand lock: KATI short / KATINTERNET long — confirm spelling everywhere.
3. KATI token simulation in uploaded file: drop, or separate approved design? Default: dropped.
4. `.kot`/`.hub` TLDs from prototype: add to registry or drop? Default: drop until Ivan says.
5. Site permission relaxations (external images etc.): later, per-site grant.
