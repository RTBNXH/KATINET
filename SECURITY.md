# KATINET security posture & audit (2026-12-29)

Goal (Ivan): safe, no leaks, no cracks, no hacks — browser wallet integrated
like Five Guardians, domains first.

## Rules that do not bend
- **No seed, no keys, no vault in KATINET — ever.** Wallet access is the
  injected KAT extension provider only (`window.kat` / `window.katWallet`),
  on explicit user click, `kat_requestAccounts` only in v0. Signing is
  confirmed inside the extension. Malformed providers are refused.
- **Wallet blocked unless VERIFIED** (or from home). DEGRADED/CONFLICT names
  cannot trigger wallet connect.
- **Fail-closed rendering.** Gateway disagreement on owner/inscription/site
  hash = CONFLICT = site not rendered, evidence in Inspect.
- **Sandboxed sites.** `sandbox="allow-scripts"` only — no
  `allow-same-origin`, forms, popups, top-navigation, downloads. Injected
  CSP: `default-src 'none'; connect-src 'none'; form-action 'none';
  base-uri 'none'` (+ inline script/style, data:/blob: media). Inscribed
  site JS runs on an opaque origin: no shell, storage, wallet, or network.
- **Shell CSP** restricts connections to the three KAT gateways only;
  `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`,
  `referrer: no-referrer`.
- **No telemetry, no account, no sync.** History/bookmarks local only,
  capped, clearable. No secrets in localStorage (names only).
- **No auto-update.** Notify-only signed manifest later; disabled until Ivan
  key custody exists, and the UI says so.
- **No fake data.** Unreachable/CORS/not-found states are labeled honestly.
- 2 MB site-record cap; label/TLD allowlist validation; unicode/homograph
  labels rejected in v1; all gateway-derived strings rendered via
  `textContent` (no untrusted `innerHTML`).

## Audit performed before first push
- Source scan for secrets/keys/tokens/passwords: none present (only public
  gateway URLs and pinned RAK witness **public** keys).
- Banned-pattern test assertions: `allow-same-origin`, `allow-popups`,
  `allow-forms`, `allow-top-navigation`, `eval(`, `document.write`,
  seed/mnemonic/privateKey handling — all absent, enforced by
  `tests/test-kati.js`.
- Uploaded draft assessed text-only (not executed); its localStorage
  resolver and simulated token were dropped, none of its code reused.
- Tests: `node tests/test-kati.js` — see README. GitHub secret scanning to
  be run on the repo after push and result recorded in the paper trail.

## Known limits (labeled, not hidden)
- Witness Ed25519 signature verification in-browser is pending WebCrypto
  support checks; until then witness presence/height is cross-checked and
  the badge never claims more than was verified.
- External images/fonts/APIs inside inscribed sites do not load (CSP
  posture). Per-site permission grants are a later, explicit feature.
- CORS: gateways allowlist origins; `katinet.xyz` origins are prepped in
  the next gateway package, not deployed until Ivan confirms the domain.
