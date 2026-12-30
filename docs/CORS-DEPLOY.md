# CORS + domain deploy prep — katinet.xyz

Status 2026-12-29: **prep only. Do not deploy until Ivan confirms
katinet.xyz registration.**

## Gateway change (prepped in phasec gateway package source)
Add to the CORS allowlist (exact origins, never `*`):
- `https://katinet.xyz`
- `https://www.katinet.xyz`

Where: `KAT_CORS_ORIGINS` default in `bin/kat-gateway.py` +
`config/gateway.env.example`, with a CORS test asserting the katinet origin
is reflected and unknown origins are not. Ships with the next gateway
package install on gateway2/gateway3 (and gateway1 in its AWS window).
Until then KATINET works from the portal origin and shows an honest CORS
error elsewhere.

## Domain deploy checklist (after Ivan confirmation)
1. Confirm registrar + expiry (multi-year) from Ivan's confirmation.
2. DNS: apex + www to the static host serving this repo's `index.html`
   (GitHub Pages or Cloudflare — Ivan's call), HTTPS enforced.
3. Install gateway package with CORS origins on gateway2, verify
   `Origin: https://katinet.xyz` reflected, then gateway3. Never both down.
4. Verify live: home gateway line, `killahstore-20261225.kat` VERIFIED,
   unknown name NOT FOUND, wallet button with/without extension.
5. Record dates/results in README paper trail.

## GitHub Pages origin (2026-12-29 check)
- `https://rtbnxh.github.io/KATINET/` returned 404: Pages not yet enabled.
- MCP has no Pages tool; pushing `.github/workflows/pages.yml` got
  `403 Resource not accessible by integration` (App lacks workflows permission).
  Workflow saved locally in repo; Ivan enables Pages in Settings (branch main, /root)
  or grants workflows permission, then push it.
- CORS live check with `Origin: https://rtbnxh.github.io`: gateway1 reflects it
  (allowlisted), gateway2/gateway3 return no ACAO header (portal apex only).
  Add exact origin `https://rtbnxh.github.io` to RAK gateway CORS allowlist in
  next gateway package; until then Pages build runs DEGRADED (gateway1 only,
  wallet blocked), never fake-verified.

## v2.3 gateway package (2026-12-29)
- `kat-gateway-rak-v2.3.tar.gz` SHA256 `0b448806d57f33d59209ade562a350fa402213332190b16df6528b1ab107ccfa`
- Adds exact origin `https://rtbnxh.github.io` (Ivan's Pages account origin;
  read-only gateway, no `*`) plus katinet origins. Installer merges required
  origins into the preserved `gateway.env` idempotently — preserved env would
  otherwise keep blocking Pages.
- Ivan installs Node1 gateway2 first, verify Origin reflected + KATINET
  VERIFIED, then Node2 gateway3. Never both down.
- Pages is live: https://rtbnxh.github.io/KATINET/ (DEGRADED until v2.3 on RAKs).
