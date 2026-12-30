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
