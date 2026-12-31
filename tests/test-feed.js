// KATI Feed & Media engine tests. Run: node tests/test-feed.js
const assert = require("assert");
const F = require("../feed.js");
let n = 0; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const ok = (v, m) => { assert.ok(v, m); n++; };

// catalog sanity
ok(F.FEED_CATALOG.length >= 24, "catalog size");
eq(new Set(F.FEED_CATALOG.map(f => f.id)).size, F.FEED_CATALOG.length, "unique ids");
for (const f of F.FEED_CATALOG) {
  ok(F.FEED_CATEGORIES.includes(f.cat), "category " + f.id);
  ok(F.safeHttpsUrl(f.url), "https feed url " + f.id);
  ok(F.safeHttpsUrl(f.home), "https home " + f.id);
}
for (const c of ["Music", "Hip-Hop", "Blockchain", "AI", "Technology", "Business", "Entertainment"])
  ok(F.feedsForCategory(c).length >= 3, "feeds in " + c);
eq(F.feedsForCategory("Following", ["wired"]).map(f => f.id), ["wired"]);
eq(F.proxyUrl("https://gateway2.8ie8ieengine.xyz", F.feedById("xxl")),
   "https://gateway2.8ie8ieengine.xyz/feed/xxl");

// URL safety
eq(F.safeHttpsUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
for (const bad of ["http://example.com/", "javascript:alert(1)", "https://127.0.0.1/x",
  "https://localhost/x", "https://user:pass@example.com/", "https://example.com:8443/",
  "https://intranet/x", "data:text/html,x", "", null, 42])
  eq(F.safeHttpsUrl(bad), null, "reject " + bad);

// RSS parse + sanitize
const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
<item><title><![CDATA[Big <b>News</b> &amp; More]]></title>
<link>https://example.com/story1</link>
<description>&lt;p&gt;Hello &lt;script&gt;alert(1)&lt;/script&gt; world&lt;/p&gt;</description>
<pubDate>Wed, 30 Dec 2026 21:27:25 +0000</pubDate>
<media:thumbnail url="https://cdn.example.com/a.jpg"/></item>
<item><title>Bad link</title><link>javascript:alert(1)</link><description>x</description></item>
<item><title>Second</title><link>https://example.com/story2</link>
<description>Plain excerpt</description><pubDate>Wed, 30 Dec 2026 20:00:00 +0000</pubDate></item>
</channel></rss>`;
const items = F.parseFeed(rss, F.feedById("wired"));
eq(items.length, 2, "unsafe-link item dropped");
eq(items[0].title, "Big News & More");
ok(!items[0].excerpt.includes("alert") && !items[0].excerpt.includes("<"), "excerpt stripped: " + items[0].excerpt);
eq(items[0].thumb, "https://cdn.example.com/a.jpg");
eq(items[0].source, "WIRED"); ok(items[0].ts > 0, "timestamp parsed");

// Atom parse
const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>Atom One</title><link rel="self" href="https://example.com/feed"/>
<link rel="alternate" href="https://example.com/atom1"/>
<summary>Atom summary</summary><published>2026-12-30T12:00:00Z</published><id>urn:1</id></entry></feed>`;
const ai = F.parseFeed(atom, F.feedById("devto"));
eq(ai.length, 1); eq(ai[0].link, "https://example.com/atom1");

// XXE / DTD / oversize rejection
assert.throws(() => F.parseFeed('<!DOCTYPE x [<!ENTITY e "boom">]><rss></rss>', F.feedById("wired")), /DTD/); n++;
assert.throws(() => F.parseFeed("x".repeat(F.FEED_MAX_BYTES + 1), F.feedById("wired")), /too large/); n++;
assert.throws(() => F.parseFeed("<rss><channel></channel></rss>", F.feedById("wired")), /no items/); n++;

// dedupe / sort / search / relTime
const dup = F.dedupeItems([items[0], { ...items[0], link: items[0].link + "?utm=1" }, items[1]]);
eq(dup.length, 2, "dedupe by canonical link+title");
eq(F.sortItems(items)[0].title, items[0].title);
eq(F.searchItems(items, "second").length, 1);
eq(F.relTime(Date.now() - 5 * 60000), "5m ago");
eq(F.relTime(null), "");

// placements: coinbase + coinbase wallet referrals + house live + labeled; inert never render
const many = Array.from({ length: 16 }, (_, i) => ({ title: "t" + i, link: "https://example.com/" + i }));
const placed = F.withPlacements(many, F.FEED_PLACEMENTS, 8, "Blockchain");
eq(placed.length, 18); eq(placed[8].sponsored, true);
ok(/Affiliate link/.test(placed[8].label), "coinbase affiliate labeled");
eq(placed[8].adapter, "coinbase"); eq(placed[8].kind, "affiliate");
eq(placed[8].url, "https://coinbase.com/join/WS34PWE?src=ios-link");
ok(!/Wallet/.test(placed[8].title), "coinbase card is exchange-only now");
// separate Coinbase Wallet card, own adapter + Ivan's wallet invite link
eq(placed[17].adapter, "coinbasewallet"); eq(placed[17].kind, "affiliate");
ok(/Coinbase Wallet referral/.test(placed[17].label), "wallet affiliate labeled");
eq(placed[17].url, "https://wallet.coinbase.com/invite/nexthustle/ZNBDPQNQ?utm_source=base_app_share&utm_medium=referral&utm_content=referral-hub");
// All: coinbase + house only (wallet is Blockchain-only, no stacking)
const allPlaced = F.withPlacements(many, F.FEED_PLACEMENTS, 8, "All");
eq(allPlaced.length, 18);
ok(!allPlaced.some(p => p.adapter === "coinbasewallet"), "wallet hidden in All");
ok(/House/.test(allPlaced[17].label), "house labeled second in All");
eq(allPlaced[17].katName, "katex.exchange");
// coinbase cards are category-scoped: no clutter in Music, house still shows
const musicPlaced = F.withPlacements(many, F.FEED_PLACEMENTS, 8, "Music");
eq(musicPlaced.length, 17);
ok(!musicPlaced.some(p => p.adapter && p.adapter.startsWith("coinbase")), "coinbase cards hidden in Music");
ok(musicPlaced.some(p => p.adapter === "house"), "house shows in Music");
const inert = F.withPlacements(many,
  [{ adapter: "revcontent", title: "ad", body: "x", url: "https://example.com" }], 8);
eq(inert.length, 16, "not-approved adapter renders nothing");
eq(F.FEED_ADAPTERS.revcontent.status, "not-approved");

// curation: no clutter — per-publisher cap + total cap, order kept
const flood = Array.from({length:40},(_,i)=>({source:"S"+(i%4),title:"t"+i}));
eq(F.curateItems(flood,3,24).length,12);
eq(F.curateItems(flood,10,5).length,5);
eq(F.curateItems(flood,3,24)[0].title,"t0");
eq(F.curateItems([],3,24).length,0);

// fetchFeed: proxy fallback + content-type guard, no caller URL surface
(async () => {
  const feed = F.feedById("xxl");
  const calls = [];
  const fakeFetch = (url) => {
    calls.push(url);
    if (url.includes("gateway2")) return Promise.resolve({ ok: false, status: 404, headers: { get: () => "application/json" }, text: () => Promise.resolve("{}") });
    if (url.includes("gateway3")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => "application/rss+xml" }, text: () => Promise.resolve(rss) });
    return Promise.reject(new Error("CORS"));
  };
  const got = await F.fetchFeed(feed, fakeFetch);
  eq(got.length, 2); eq(calls[0], "https://gateway2.8ie8ieengine.xyz/feed/xxl");
  ok(calls.every(u => !u.includes("?")), "proxy takes catalog id only, no query URL");
  await assert.rejects(() => F.fetchFeed(feed, () => Promise.reject(new Error("down"))), /down/); n++;
  const prefs = F.sanitizeFeedPrefs({ disabledFeeds: ["wired", "evil-id"],
    adapters: { house: false, revcontent: true } });
  eq(prefs.disabledFeeds, ["wired"]);
  eq(prefs.adapters.house, false, "user can disable house add-on");
  eq(prefs.adapters.revcontent, false, "not-approved adapter cannot be enabled by prefs");
  ok(!F.enabledFeeds("Technology", [], prefs).some(f => f.id === "wired"), "disabled feed excluded");
  ok(F.enabledFeeds("Technology", [], null).some(f => f.id === "wired"), "default enabled");
  eq(F.livePlacements(F.FEED_PLACEMENTS, prefs).length, 2, "house off = coinbase+wallet only");
  eq(F.livePlacements(F.FEED_PLACEMENTS, null).length, 3, "coinbase+wallet+house on by default");
  const noCb = F.sanitizeFeedPrefs({ adapters: { coinbase: false } });
  eq(noCb.adapters.coinbase, false, "user can disable coinbase add-on");
  eq(noCb.adapters.coinbasewallet, true, "wallet stays on when coinbase off");
  eq(F.livePlacements(F.FEED_PLACEMENTS, noCb).length, 2, "coinbase off = wallet+house");
  const noWallet = F.sanitizeFeedPrefs({ adapters: { coinbasewallet: false } });
  eq(noWallet.adapters.coinbasewallet, false, "user can disable wallet add-on independently");
  eq(F.livePlacements(F.FEED_PLACEMENTS, noWallet).length, 2, "wallet off = coinbase+house");
  console.log("feed tests PASS (" + n + " assertions)");
})().catch(e => { console.error(e); process.exit(1); });

// add-on manager prefs: unknown ids dropped, inert adapters unenableable
