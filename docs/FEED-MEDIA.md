# KATI Feed & Media — architecture, security, monetization

Ivan, 2026-12-30. Native feed layer inside the KATINET shell at
katinet.xyz. Function over fluff: working MVP first, provider revenue
only after Ivan approves each agreement. No binding signup has been
made with any provider; research + draft applications live outside the
repo with the RTBNXH working files.

## What shipped (MVP)

- Header **📰 Feed** (behind **⋯** on phones — mobile stays decluttered).
- Categories: All / Following / Music / Hip-Hop / Blockchain / AI /
  Technology / Business / Entertainment. 27 curated publishers.
- Cards: publisher + category, headline, excerpt (≤240 chars, plain
  text), thumbnail, relative time, **Read at source ↗** (original
  article, new tab, `noopener`). Full articles are never republished.
- **🧩 Add-ons manager**: enable/disable catalog publishers by
  category + house placement (on-device prefs); provider placements
  show Locked — prefs can never enable a not-approved adapter.
- Professional curated, no clutter (Ivan 2026-12-30): max 3 headlines
  per publisher, 24 total, single-row category chips, icon-only
  refresh/add-ons/close, publisher follow inside 🧩 Add-ons, 3-line
  excerpt clamp. Search shows all matches (user asked).
- Follow/unfollow publishers (☆/★ in Add-ons, on-device), headline search,
  refresh (bypasses cache), 15-minute on-device cache, duplicate
  detection across publishers, newest-first.
- Labeled placement slot every 8 cards. Live placements: Ivan's own
  Ivan's **Coinbase referral** card (first slot, All/Blockchain/
  Business) and his separate **Coinbase Wallet referral** card
  (Blockchain only, so All/Business never stack two Coinbase cards) —
  each its own adapter, labeled "Affiliate link",
  `rel="sponsored noopener noreferrer"`, independently disableable in
  🧩 Add-ons, no bonus amount promised — plus an RTBNXH **house**
  card (KATEX).
  Provider adapters render nothing until approved — no fake ads, no
  invented revenue.
- Engine: `feed.js` (UMD, same pattern as `wallet.js`/`extensions.js`),
  tests `node tests/test-feed.js`. Installers (Windows/Pi/Android)
  serve `feed.js` like the other shell modules.

## Architecture

```
Publisher RSS/Atom ──┬─ direct (CORS-open only) ──────────────┐
                     └─ gateway2/3 GET /feed/<catalog-id> ────┤
                                                              ▼
KATINET shell (feed.js): parse as text → sanitize → dedupe → cards
KAT sites (sandbox iframe): connect-src 'none' — unchanged, no access
```

- **Direct path** — only publishers verified (2026-12-30) to send
  `Access-Control-Allow-Origin: *`: Pitchfork, WIRED, DEV Community,
  Android Authority, Fast Company. Shell CSP `connect-src` allowlists
  exactly those five hosts plus the three gateways.
- **Proxy path** — most publishers send no CORS header, so browsers
  cannot fetch them directly. Witness gateways (v2.12+) expose
  `GET /feed/<id>` and `GET /feed` (catalog list). The shell tries
  gateway2, then gateway3. Packaged apps reach the same route through
  the existing `/gw/gatewayN/` local proxy shim.
- **Catalog is the contract.** `feed.js` `FEED_CATALOG` and gateway
  `FEED_CATALOG` must match (gateway test asserts parity). Adding a
  publisher = one catalog row in each + CSP host if direct.

## Security review

- **Sandbox preserved.** Site iframe CSP stays `connect-src 'none'`;
  feeds never enter the sandbox and sites cannot reach the feed layer.
- **No SSRF.** The gateway route takes a catalog id only; a
  caller-supplied URL is never fetched. Unknown id → 404 with catalog.
- **Redirect abuse.** Gateway: max 3 redirects, https only, same host
  family as the catalog URL (cross-host/http/IP-literal rejected).
- **Malicious XML.** DTD/ENTITY rejected at gateway *and* shell
  (XXE/entity-expansion), 2 MB cap, 50-item cap, content-type must be
  XML/RSS/Atom, document must contain RSS/Atom/RDF root.
- **Script injection.** Feed HTML is stripped to plain text; the shell
  renders every feed string with `textContent`. No feed markup, script,
  or embedded content ever executes.
- **Links/thumbnails.** Only https, no credentials, no IP literals, no
  localhost/private hosts, port 443 only. Thumbnails load lazily with
  `referrerPolicy="no-referrer"`; shell `img-src` allows https images
  (trade-off: a publisher CDN sees the image request; no referrer, no
  cookies — `credentials:"omit"` on feed fetches). Broken/hostile
  thumbnails remove themselves.
- **Tracking/abuse.** No analytics, no per-user identifiers sent to
  publishers or gateways beyond the request itself. Gateway cache
  (15 min) + existing per-IP rate limit protect publishers and RAKs;
  stale-on-error ≤6 h is labeled (`X-KAT-Feed-Stale`). Kill switch:
  `KAT_FEED_PROXY=0`.
- **Copyright/licensing.** Headline + short excerpt + attribution +
  original link only (standard RSS syndication practice). Takedown:
  remove the catalog row — one-line change in `feed.js` + gateway.
  Respect publisher terms; premium/licensed content only under a
  signed provider agreement.

## Monetization plan (adapters, all inert until Ivan approves)

`FEED_ADAPTERS` in `feed.js`: `house` (live), `coinbase` +
`coinbasewallet` (live — Ivan's own referral links, supplied
2026-12-30), `revcontent`,
`coinzilla`, `bitmedia`, `aads`, `newsbox`, `newstex`, `affiliate`
(all `not-approved`). Rules for every adapter:

1. Labeled native cards / tracked links only — **no third-party ad
   script in the shell or sandbox, ever.** If a provider only offers
   JS tags, it does not ship; server-side/native/API inventory only.
2. Sponsored = "Sponsored" label; affiliate = "Affiliate link" label +
   `rel="sponsored noopener"`. House = "House — RTBNXH".
3. One placement per 8 cards max; user can close the Feed anytime;
   placements never block wallet/site flows.
4. Tracking plan: count placement impressions/clicks locally in
   aggregate (no user IDs) for provider reporting; reconcile against
   provider dashboards; payout details/tax/banking are Ivan-only steps
   after he approves a contract.

Provider findings (full research with sources + draft applications in
RTBNXH working files; nothing submitted):

- **None of the researched providers monetizes third-party RSS.**
  Revenue comes from ads on *our* pages, syndicating *our own*
  original content outward, or paying for press-release distribution.
- First ad candidate: **RevContent** (no official traffic minimum,
  per-domain review, CPC + viewable CPM; crypto is restricted —
  testnet/no-value framing required; W-9/W-8 + payout threshold are
  Ivan steps). Crypto ad networks **Coinzilla / Bitmedia / A-ADS**
  are the natural second wave for a crypto-native browser.
- **NewsBox / Newstex** unlock once RTBNXH publishes its own original
  RSS feed (headline+excerpt listing / non-exclusive syndication,
  keep IP). That original feed is the key prerequisite — see roadmap.
- **Newsworthy.ai / TokenWire-style** services are pay-to-publish
  distribution, not income; use only when Ivan wants a release pushed.
- **NewsBreak**: deprioritized (local-news contributor model, broad
  license, terms not publicly verifiable).

## Deployment

1. Shell: push `index.html` + `feed.js` (+ installer wiring) to
   `RTBNXH/KATINET` main → GitHub Pages → katinet.xyz (hard-refresh).
   Direct feeds work immediately; proxy publishers show an honest
   "needs gateway v2.12" status until step 2.
2. Gateway: Ivan installs **v2.12** tarball on both RAKs, one at a
   time, SHA-256 verify first, never both down (supersedes uninstalled
   v2.11; witness identity preserved by installer). Verify:
   `curl https://gateway2.8ie8ieengine.xyz/feed` lists the catalog,
   `/feed/xxl` returns RSS, Feed status line shows all publishers.
3. Ivan device proof: phone → katinet.xyz → ⋯ → 📰 Feed → categories,
   follow, search, Read at source, house card labeled.

## Roadmap

1. **Original RTBNXH RSS feed** (`.news`/`.broadcast` publishing +
   portal milestones) — unlocks NewsBox/Newstex syndication and gives
   RevContent/crypto networks original inventory to review.
2. Ivan approves first ad provider → flip that adapter live with
   labeled native cards + aggregate impression/click counting.
3. Press-release placement product (paid, labeled) once traffic is
   measured honestly — never sell reach we cannot prove.
4. Licensed premium feeds + publisher marketplace, only under signed
   agreements. Personalization stays on-device (follows/search);
   no account, no tracking profile.
