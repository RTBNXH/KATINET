# KATINET — Katinternet (KATI)

**Katinternet** is the long name. **KATI** is the shorty. **KATINET** is the
product/repo name. Home domain: `katinet.xyz` (Ivan registering 2026-12-29,
multi-year; deploy only after his confirmation — this repo does not claim the
domain is live until then).

KATINET is a browser for KAT dot-domains. Type `something.kat`,
`something.nexthustle`, `something.kom` (live testnet registry TLDs:
`.kat .kom .rom .8ie .company .nexthustle .katordinals .enterprise
.hiphop .rap .rnb .music .video .movie .sexy .kati .katinet .katinternet
.audio .cooperation .katordi .k .r` — 23 namespaces; `.rnb` is R&B,
`.r&b` is invalid (`&` is not a label character) and is rejected with a
hint, never silently mapped) and the
site opens full-screen like a normal web page — inscription details stay
behind the Inspect button.

## Honest scope
- KAT TLDs are a **KAT testnet registry — not ICANN, not DNS**. They resolve
  inside KATINET / KAT gateways / the portal, not in Chrome/Safari directly.
- Testnet only. Mainnet, Block 1, and the premine are separate Ivan gates,
  unchanged by this repo.
- No token. An earlier uploaded draft simulated a "KATI•INTERNET•COIN"
  KatRune; that was **not approved and is not in this build**.

## How it works
1. Address bar parses `name.kat`, `kati://name.kat`, pasted `https://…`, or
   free text → search. Unknown TLDs get an honest message, never a silent
   DNS fallback.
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
   Connect happens only on user click via the injected KAT extension
   provider (`window.katordinals`, `isKatordinalsWallet` — other wallets are
   ignored); signing is confirmed inside the extension, never here; wallet
   connect is blocked on DEGRADED/CONFLICT names (install panel still opens).
   The Wallet button shows Get/Connect/Connected/Blocked states and a
   one-minute download + Chrome/Edge load-unpacked install panel. Extension
   zip SHA-256 `ae4eefe8…bae51`, testnet/pre-audit, no real funds; store
   listing + final icon are future work.

## Run / test
- Open `index.html` from an allowed origin (portal origin today;
  `https://katinet.xyz` + `https://www.katinet.xyz` after the gateway CORS
  allowlist ships — see `docs/CORS-DEPLOY.md`). Elsewhere it shows an honest
  CORS error, never fake data.
- Tests: `node tests/test-kati.js` (parser, record shapes, cross-check
  verdicts, CSP/sandbox posture, banned-pattern scan).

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

RTBNXH ecosystem. Build functional technology that lasts.
