# Join the KAT testnet

Ivan has approved outside joiners on the **KAT testnet**. Pick the tier that
fits you — light wallet, full testnet node, or witness gateway. All three
join the same testnet.

## Honest labels first

- **Testnet only.** Testnet coins (`tkat`) have **no value** — they are for
  testing, not money, not an investment, and not redeemable for anything.
- **Mainnet is NO-GO.** Phase 2 mainnet readiness has not passed; public
  mainnet value is blocked until it does and an independent review signs
  off. Joining the testnet does not join, reserve, or promise anything on a
  future mainnet.
- **Closed gates stay closed.** Block 1, the premine, and public runnable
  node source are separate Ivan gates. Nothing here opens them, and no
  joiner should expect them to move because they joined.
- **No token sale, no listing, no yield.** Anyone offering to sell you
  testnet KAT as an investment is not us.

## Network facts (verify before you trust)

- Genesis hash:
  `00000000099973128de7aa365e79c0ef1493fd8f1e7ece02b0d7e3ed18f4d878`
  If your node or gateway reports a different genesis, you are on the
  wrong chain — stop and do not send anything.
- Seed peer: `testnet-seed.8ie8ieengine.xyz:19333`
- Gateways (read APIs, cross-checked by KATINET):
  - `https://gateway.8ie8ieengine.xyz`
  - `https://gateway2.8ie8ieengine.xyz` (signed-witness RAK gateway)
  - `https://gateway3.8ie8ieengine.xyz` (signed-witness RAK gateway)
- Addresses are testnet `tkat1…`. A `kat1…` mainnet address does not exist
  yet — never send real funds anywhere claiming to be KAT mainnet.

## Tier 1 — Light wallet (easiest, most people)

Use a wallet; run no node.

- **KATINET built-in Web Wallet** — open KATINET, tap **Web Wallet**,
  Create or Import. Words are shown once, you confirm 3 positions, set a
  password, and you are in. The vault is encrypted on your device; your
  seed is never sent anywhere.
- **KAT wallet extension** — import the extension folder inside KATINET
  (Extensions → Developer mode → Load unpacked → select the folder with
  `manifest.json`). It has its own encrypted vault, separate from the Web
  Wallet.

Light wallets read balances through the gateways above and cross-check
them. Signing is blocked when gateways disagree (CONFLICT) or only one
answers (DEGRADED). Get free testnet coins from the wallet's faucet button
(Buy tab) — never pay anyone for testnet coins.

Safety: write your recovery words down offline. KATINET will never ask for
them after setup, and no website, admin, or "support" account ever needs
them. Anyone who asks is stealing.

## Tier 2 — Full testnet node

Run `katd` and hold your own copy of the testnet chain.

- **Trusted binary only.** Use a `katd` build handed to you by Ivan / the
  KAT Portable package. Runnable node source is **not** public yet (closed
  gate above), so there is no official source build to compile — do not
  download `katd` from random mirrors, forks, or chat links. If you did
  not get it from Ivan, do not run it.
- **Connect to the seed** with the config snippet below.
- **RPC stays on localhost.** Never bind RPC to a public interface or
  forward its port. RPC access is full control of the node and any wallet
  loaded in it.
- **Listening is opt-in.** `listen=0` (outbound-only) is the safe default.
  Only set `listen=1` and forward P2P port `19333` if you understand you
  are publishing a reachable peer and your firewall/router is set up for
  it. Inbound peers help the network; they are never required to join.
- **Mining is opt-in and off by default.** Testnet mining earns valueless
  testnet coins and costs real electricity/CPU heat. Only enable it
  deliberately, thread-capped, on hardware you own. Mobile mining, where
  offered, is opt-in only — never automatic.
- Keep the node updated when Ivan ships a new Portable build, and back up
  any wallet file separately from the chain data.

Example `katd.conf`-style snippet (check your build's own options — names
follow the Bitcoin-family convention katd inherits):

```ini
# KAT testnet — join config (testnet coins have no value)
# Genesis: 00000000099973128de7aa365e79c0ef1493fd8f1e7ece02b0d7e3ed18f4d878
addnode=testnet-seed.8ie8ieengine.xyz:19333
listen=0
# RPC: localhost only — never expose RPC to the internet
rpcbind=127.0.0.1
rpcallowip=127.0.0.1
# Mining is opt-in and off by default — leave it off unless you mean it
```

After starting, verify: peers ≥ 1, height climbing toward the gateway
height, and genesis matching the hash above. If height stalls far behind
the gateways or genesis differs, stop and ask before trusting balances.

## Tier 3 — Witness gateway (Pi / Linux, gateway v2.6)

For operators who want to serve read APIs and signed witness answers that
KATINET cross-checks (this is what gateway2/gateway3 do on RAK Pi nodes).

- Hardware: Raspberry Pi-class board or any always-on Linux box; the
  reference deployment is a Pi 4 with ~32 GB storage, wired Ethernet
  preferred (WiFi works to start).
- Software: a synced Tier 2 `katd` (trusted binary, same rule) plus the
  **gateway v2.6** package from Ivan. Do not improvise a gateway from
  scraped code — witness answers are signed, and a wrong gateway gets
  cross-checked out and labeled, not trusted.
- Same safety limits as Tier 2: RPC localhost-only, mining off unless
  deliberately enabled, listening only if you mean to be a public peer.
- A witness gateway serves reads; it never holds user keys and must never
  ask for seeds. If your gateway cannot keep up or falls behind, say so —
  honest DEGRADED beats fake VERIFIED.

Ask Ivan for the current v2.6 package and onboarding check before
announcing a gateway; new gateways are added to KATINET's cross-check set
deliberately, not automatically.

## Safety limits (all tiers)

- Testnet coins have no value. Never buy, sell, or accept them as payment.
- Never type recovery words into a website or send them to anyone.
- Only run node/gateway binaries from Ivan / KAT Portable.
- RPC localhost-only; P2P listening opt-in; mining opt-in, thread-capped,
  your hardware, your electricity bill.
- Verify the genesis hash before trusting any balance or site.
- Expect resets, stalls, and breaking changes — it is a testnet, and
  Phase 2 mainnet is NO-GO until Ivan says otherwise.

RTBNXH ecosystem. Build functional technology that lasts.
