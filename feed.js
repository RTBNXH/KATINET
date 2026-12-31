/* KATI Feed & Media — native shell feed layer (Ivan, 2026-12-30).
 *
 * Security model (unchanged sandbox): KAT sites keep connect-src 'none'.
 * Only the KATINET *shell* fetches feeds, and only from this curated
 * catalog. Feed XML is parsed as text, never executed; excerpts are
 * stripped to plain text and rendered with textContent by the shell.
 * Headline + excerpt + attribution + link to the original article only —
 * full articles are never republished here.
 *
 * Fetch paths, in order per feed:
 *   direct  — publisher sends CORS `Access-Control-Allow-Origin: *`
 *             (verified 2026-12-30); shell CSP allowlists those hosts.
 *   proxy   — GET <gateway>/feed/<catalog-id> on the RAK witness
 *             gateways (gateway v2.12+). The id is catalog-only: the
 *             gateway never fetches a caller-supplied URL, so there is
 *             no SSRF surface. Until v2.12 is installed on the RAKs,
 *             proxy feeds fail honestly in the UI — never faked.
 *
 * Monetization is adapter-based: provider integrations live in
 * FEED_ADAPTERS and stay inert ("not-approved") until Ivan approves a
 * provider agreement. Sponsored/affiliate placements are always
 * labeled; live placements are an RTBNXH house card and Ivan's own
 * Coinbase + Coinbase Wallet referral links (supplied 2026-12-30).
 *
 * Loadable in browser (window.KatFeed) and Node (module.exports) so
 * tests exercise the exact code the page runs.
 */
(function (global) {
"use strict";

var FEED_CATEGORIES = ["All", "Following", "Music", "Hip-Hop", "Blockchain",
  "AI", "Technology", "Business", "Entertainment"];

/* direct:true  = CORS-open publisher feed, shell may fetch it directly.
 * direct:false = fetched via the gateway catalog proxy (v2.12+). */
var FEED_CATALOG = [
  { id: "pitchfork",  name: "Pitchfork",        cat: "Music",        url: "https://pitchfork.com/feed/feed-news/rss",        home: "https://pitchfork.com",        direct: true },
  { id: "billboard",  name: "Billboard",        cat: "Music",        url: "https://www.billboard.com/feed/",                 home: "https://www.billboard.com",    direct: false },
  { id: "rollingstone", name: "Rolling Stone",  cat: "Music",        url: "https://www.rollingstone.com/feed/",              home: "https://www.rollingstone.com", direct: false },
  { id: "xxl",        name: "XXL",              cat: "Hip-Hop",      url: "https://www.xxlmag.com/feed/",                    home: "https://www.xxlmag.com",       direct: false },
  { id: "vibe",       name: "VIBE",             cat: "Hip-Hop",      url: "https://www.vibe.com/feed/",                      home: "https://www.vibe.com",         direct: false },
  { id: "allhiphop",  name: "AllHipHop",        cat: "Hip-Hop",      url: "https://allhiphop.com/feed/",                     home: "https://allhiphop.com",        direct: false },
  { id: "coindesk",   name: "CoinDesk",         cat: "Blockchain",   url: "https://www.coindesk.com/arc/outboundfeeds/rss/", home: "https://www.coindesk.com",     direct: false },
  { id: "cointelegraph", name: "Cointelegraph", cat: "Blockchain",   url: "https://cointelegraph.com/rss",                   home: "https://cointelegraph.com",    direct: false },
  { id: "decrypt",    name: "Decrypt",          cat: "Blockchain",   url: "https://decrypt.co/feed",                         home: "https://decrypt.co",           direct: false },
  { id: "theblock",   name: "The Block",        cat: "Blockchain",   url: "https://www.theblock.co/rss.xml",                 home: "https://www.theblock.co",      direct: false },
  { id: "openai",     name: "OpenAI",           cat: "AI",           url: "https://openai.com/news/rss.xml",                 home: "https://openai.com/news",      direct: false },
  { id: "huggingface", name: "Hugging Face",    cat: "AI",           url: "https://huggingface.co/blog/feed.xml",            home: "https://huggingface.co/blog",  direct: false },
  { id: "mittr",      name: "MIT Tech Review",  cat: "AI",           url: "https://www.technologyreview.com/feed/",          home: "https://www.technologyreview.com", direct: false },
  { id: "wired",      name: "WIRED",            cat: "Technology",   url: "https://www.wired.com/feed/rss",                  home: "https://www.wired.com",        direct: true },
  { id: "techcrunch", name: "TechCrunch",       cat: "Technology",   url: "https://techcrunch.com/feed/",                    home: "https://techcrunch.com",       direct: false },
  { id: "verge",      name: "The Verge",        cat: "Technology",   url: "https://www.theverge.com/rss/index.xml",          home: "https://www.theverge.com",     direct: false },
  { id: "arstechnica", name: "Ars Technica",    cat: "Technology",   url: "https://feeds.arstechnica.com/arstechnica/index", home: "https://arstechnica.com",      direct: false },
  { id: "androidauthority", name: "Android Authority", cat: "Technology", url: "https://www.androidauthority.com/feed/",    home: "https://www.androidauthority.com", direct: true },
  { id: "devto",      name: "DEV Community",    cat: "Technology",   url: "https://dev.to/feed",                             home: "https://dev.to",               direct: true },
  { id: "fastcompany", name: "Fast Company",    cat: "Business",     url: "https://www.fastcompany.com/latest/rss",          home: "https://www.fastcompany.com",  direct: true },
  { id: "bbc",        name: "BBC News",         cat: "Business",     url: "https://feeds.bbci.co.uk/news/rss.xml",           home: "https://www.bbc.com/news",     direct: false },
  { id: "npr",        name: "NPR",              cat: "Business",     url: "https://feeds.npr.org/1001/rss.xml",              home: "https://www.npr.org",          direct: false },
  { id: "guardian",   name: "The Guardian",     cat: "Business",     url: "https://www.theguardian.com/world/rss",           home: "https://www.theguardian.com",  direct: false },
  { id: "variety",    name: "Variety",          cat: "Entertainment", url: "https://variety.com/feed/",                      home: "https://variety.com",          direct: false },
  { id: "deadline",   name: "Deadline",         cat: "Entertainment", url: "https://deadline.com/feed/",                     home: "https://deadline.com",         direct: false },
  { id: "thr",        name: "Hollywood Reporter", cat: "Entertainment", url: "https://www.hollywoodreporter.com/feed/",       home: "https://www.hollywoodreporter.com", direct: false },
  { id: "screenrant", name: "Screen Rant",      cat: "Entertainment", url: "https://screenrant.com/feed/",                   home: "https://screenrant.com",       direct: false }
];

var FEED_GATEWAYS = ["https://gateway2.8ie8ieengine.xyz",
                     "https://gateway3.8ie8ieengine.xyz"];
var FEED_MAX_BYTES = 2 * 1024 * 1024;
var FEED_MAX_ITEMS = 50;
var FEED_CACHE_TTL_MS = 15 * 60 * 1000;
var FEED_EXCERPT_MAX = 240;

/* Monetization adapters. status stays "not-approved" until Ivan signs
 * off on that provider; the engine renders nothing for inert adapters.
 * No third-party ad script ever runs in the shell or the site sandbox:
 * approved providers plug in as labeled native cards / tracked links. */
var FEED_ADAPTERS = {
  house:       { status: "live",         kind: "house",     label: "House — RTBNXH" },
  coinbase:    { status: "live",         kind: "affiliate", label: "Affiliate link — Coinbase referral" },
  coinbasewallet: { status: "live",      kind: "affiliate", label: "Affiliate link — Coinbase Wallet referral" },
  revcontent:  { status: "not-approved", kind: "native-ad", label: "Sponsored" },
  coinzilla:   { status: "not-approved", kind: "native-ad", label: "Sponsored" },
  bitmedia:    { status: "not-approved", kind: "native-ad", label: "Sponsored" },
  aads:        { status: "not-approved", kind: "native-ad", label: "Sponsored" },
  newsbox:     { status: "not-approved", kind: "syndication", label: "Sponsored" },
  newstex:     { status: "not-approved", kind: "syndication", label: "Sponsored" },
  tokenwire:   { status: "not-approved", kind: "syndication", label: "Sponsored" },
  affiliate:   { status: "not-approved", kind: "affiliate", label: "Affiliate link" }
};

/* Live placements. Ivan's own referral links (supplied 2026-12-30):
 * Coinbase first, Coinbase Wallet second as its OWN card/adapter (so
 * users can disable either independently in Add-ons), house third.
 * cats limits placements to relevant categories — no clutter in
 * Music/Hip-Hop/Entertainment, and the Wallet card is Blockchain-only
 * so All/Business never stack two Coinbase cards. No bonus amount is
 * promised: Coinbase sets referral terms and they change. */
var FEED_PLACEMENTS = [
  { adapter: "coinbase", title: "Coinbase — Ivan's referral link",
    body: "Open a Coinbase account through RTBNXH's referral link. Ivan " +
          "may earn a referral reward if you join — check Coinbase's " +
          "current terms. Crypto is volatile; not financial advice.",
    url: "https://coinbase.com/join/WS34PWE?src=ios-link", katName: null,
    cta: "Join Coinbase ↗", cats: ["All", "Blockchain", "Business"] },
  { adapter: "coinbasewallet", title: "Coinbase Wallet — Ivan's referral link",
    body: "Get Coinbase Wallet, the self-custody wallet app, through " +
          "RTBNXH's referral link. Ivan may earn a referral reward if " +
          "you join — check Coinbase's current terms. Your keys, your " +
          "coins: back up your recovery phrase offline, never share it.",
    url: "https://wallet.coinbase.com/invite/nexthustle/ZNBDPQNQ?utm_source=base_app_share&utm_medium=referral&utm_content=referral-hub",
    katName: null, cta: "Get Coinbase Wallet ↗", cats: ["Blockchain"] },
  { adapter: "house", title: "KATEX — trade KAT, KatRunes & Katordinals",
    body: "The KAT exchange inside Katinternet. Testnet — coins have no value.",
    url: null, katName: "katex.exchange" }
];

function feedById(id) {
  for (var i = 0; i < FEED_CATALOG.length; i++)
    if (FEED_CATALOG[i].id === id) return FEED_CATALOG[i];
  return null;
}
function feedsForCategory(cat, follows) {
  if (cat === "All") return FEED_CATALOG.slice();
  if (cat === "Following")
    return FEED_CATALOG.filter(function (f) { return (follows || []).indexOf(f.id) >= 0; });
  return FEED_CATALOG.filter(function (f) { return f.cat === cat; });
}

/* Only https, no credentials, no local/private hosts. Used for article
 * links and thumbnails coming out of untrusted feed XML. */
function safeHttpsUrl(u) {
  if (typeof u !== "string" || u.length > 2048) return null;
  var m = /^https:\/\/([^\/:?#@\s]+)(?::(\d+))?(\/[^\s]*)?$/.exec(u.trim());
  if (!m) return null;
  var host = m[1].toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;      /* no IP literals */
  if (host.indexOf(".") < 0) return null;
  if (m[2] && m[2] !== "443") return null;
  return "https://" + host + (m[3] || "/");
}

function decodeEntities(s) {
  return String(s)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (_, d) { return String.fromCodePoint(parseInt(d, 10)); })
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}
function stripHtml(s) {
  return decodeEntities(String(s || ""))
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ").trim();
}
function excerptOf(s) {
  var t = stripHtml(s);
  if (t.length > FEED_EXCERPT_MAX) t = t.slice(0, FEED_EXCERPT_MAX - 1).trim() + "…";
  return t;
}
function tagText(block, names) {
  for (var i = 0; i < names.length; i++) {
    var re = new RegExp("<" + names[i] + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + names[i] + ">", "i");
    var m = re.exec(block);
    if (m && m[1].trim()) return decodeEntities(m[1]).trim();
  }
  return "";
}
function attrOf(block, tag, attr) {
  var re = new RegExp("<" + tag + "\\b[^>]*\\b" + attr + "\\s*=\\s*\"([^\"]+)\"", "i");
  var m = re.exec(block);
  return m ? decodeEntities(m[1]).trim() : "";
}
function atomLink(block) {
  var links = block.match(/<link\b[^>]*>/gi) || [];
  for (var i = 0; i < links.length; i++) {
    if (/rel\s*=\s*"(alternate|self)"/i.test(links[i]) && /rel\s*=\s*"self"/i.test(links[i])) continue;
    var href = /href\s*=\s*"([^"]+)"/i.exec(links[i]);
    if (href) return decodeEntities(href[1]).trim();
  }
  return "";
}
function thumbOf(block) {
  var u = attrOf(block, "media:thumbnail", "url") ||
          attrOf(block, "media:content", "url") ||
          attrOf(block, "itunes:image", "href") ||
          attrOf(block, "enclosure", "url");
  if (!u) {
    var img = /<img\b[^>]*\bsrc\s*=\s*"([^"]+)"/i.exec(decodeEntities(block));
    if (img) u = img[1];
  }
  return safeHttpsUrl(u);
}

/* Parse RSS 2.0 / Atom as text. Rejects DTDs outright (XXE / entity
 * expansion), caps size and item count, drops items without a safe
 * https article link. Returns {items:[...]} or throws Error(reason). */
function parseFeed(xml, feed) {
  if (typeof xml !== "string" || !xml.trim()) throw new Error("empty feed");
  if (xml.length > FEED_MAX_BYTES) throw new Error("feed too large");
  if (/<!DOCTYPE/i.test(xml) || /<!ENTITY/i.test(xml)) throw new Error("DTD rejected");
  var blocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) ||
               xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  var items = [];
  for (var i = 0; i < blocks.length && items.length < FEED_MAX_ITEMS; i++) {
    var b = blocks[i];
    var title = stripHtml(tagText(b, ["title"]));
    var link = safeHttpsUrl(tagText(b, ["link"]) || atomLink(b));
    if (!title || !link) continue;
    var dateRaw = tagText(b, ["pubDate", "published", "updated", "dc:date"]);
    var ts = dateRaw ? Date.parse(dateRaw) : NaN;
    items.push({
      feedId: feed.id, source: feed.name, category: feed.cat,
      title: title.slice(0, 300),
      excerpt: excerptOf(tagText(b, ["description", "summary", "content:encoded", "content"])),
      link: link, thumb: thumbOf(b),
      ts: isNaN(ts) ? null : ts,
      guid: tagText(b, ["guid", "id"]).slice(0, 300)
    });
  }
  if (!items.length) throw new Error("no items parsed");
  return items;
}

function dedupeItems(items) {
  var seen = {}, out = [];
  items.forEach(function (it) {
    var key = it.link.replace(/[?#].*$/, "").toLowerCase() + "|" +
              it.title.toLowerCase().replace(/\s+/g, " ");
    if (seen[key]) return;
    seen[key] = 1; out.push(it);
  });
  return out;
}
function sortItems(items) {
  return items.slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
}
function searchItems(items, q) {
  q = String(q || "").trim().toLowerCase();
  if (!q) return items;
  return items.filter(function (it) {
    return (it.title + " " + it.excerpt + " " + it.source).toLowerCase().indexOf(q) >= 0;
  });
}
function relTime(ts, now) {
  if (!ts) return "";
  var s = Math.max(0, Math.floor(((now || Date.now()) - ts) / 1000));
  if (s < 3600) return Math.max(1, Math.floor(s / 60)) + "m ago";
  if (s < 86400) return Math.floor(s / 3600) + "h ago";
  return Math.floor(s / 86400) + "d ago";
}

/* Insert labeled placements every `every` items. Inert adapters and
 * placements without a safe destination are skipped, never faked. */
function withPlacements(items, placements, every, cat) {
  every = every || 8;
  var live = (placements || []).filter(function (p) {
    var a = FEED_ADAPTERS[p.adapter];
    if (cat && p.cats && p.cats.indexOf(cat) < 0) return false;
    return a && a.status === "live" && (p.katName || safeHttpsUrl(p.url));
  });
  if (!live.length || items.length < 4) return items.slice();
  var out = [], pi = 0;
  items.forEach(function (it, i) {
    out.push(it);
    if ((i + 1) % every === 0 && pi < live.length) {
      var p = live[pi++];
      out.push({ sponsored: true, adapter: p.adapter,
                 label: FEED_ADAPTERS[p.adapter].label,
                 kind: FEED_ADAPTERS[p.adapter].kind,
                 title: p.title, body: p.body, cta: p.cta || null,
                 url: safeHttpsUrl(p.url), katName: p.katName || null });
    }
  });
  return out;
}


/* Professional curation (Ivan 2026-12-30): no clutter — at most
 * perSource headlines from any one publisher, total cap overall,
 * newest-first order preserved. Search bypasses curation in the UI
 * only when the user typed a query (they asked for everything). */
function curateItems(items, perSource, total) {
  perSource = perSource || 3; total = total || 24;
  var seen = {}, out = [];
  (items || []).forEach(function (it) {
    if (out.length >= total) return;
    var k = it.source || it.feedId || "?";
    seen[k] = (seen[k] || 0) + 1;
    if (seen[k] <= perSource) out.push(it);
  });
  return out;
}

/* Feed add-on manager prefs (Ivan 2026-12-30): catalog publishers and
 * monetization adapters are add-ons the user can enable/disable.
 * Unknown ids are dropped; not-approved adapters can never be enabled
 * by prefs — approval is Ivan's contract decision, not a toggle. */
function sanitizeFeedPrefs(prefs) {
  prefs = prefs && typeof prefs === "object" ? prefs : {};
  var ids = {};
  FEED_CATALOG.forEach(function (f) { ids[f.id] = 1; });
  var disabled = Array.isArray(prefs.disabledFeeds) ? prefs.disabledFeeds : [];
  var adapters = {};
  Object.keys(FEED_ADAPTERS).forEach(function (k) {
    adapters[k] = FEED_ADAPTERS[k].status === "live" &&
      !(prefs.adapters && prefs.adapters[k] === false);
  });
  return {
    disabledFeeds: disabled.filter(function (id) { return ids[id]; }),
    adapters: adapters
  };
}
function enabledFeeds(cat, follows, prefs) {
  var dis = sanitizeFeedPrefs(prefs).disabledFeeds;
  return feedsForCategory(cat, follows).filter(function (f) {
    return dis.indexOf(f.id) < 0;
  });
}
function livePlacements(placements, prefs) {
  var ad = sanitizeFeedPrefs(prefs).adapters;
  return (placements || []).filter(function (p) { return ad[p.adapter]; });
}

function proxyUrl(gateway, feed) { return gateway + "/feed/" + feed.id; }

/* Fetch one catalog feed. fetchFn(url, opts) -> Promise<Response-like>.
 * Direct feeds try the publisher first; proxy feeds try each witness
 * gateway. Any failure is reported, never masked with stale invention. */
function fetchFeed(feed, fetchFn, gateways) {
  var attempts = [];
  if (feed.direct) attempts.push(feed.url);
  (gateways || FEED_GATEWAYS).forEach(function (g) { attempts.push(proxyUrl(g, feed)); });
  if (!feed.direct) attempts.push(feed.url); /* last resort; CORS will usually block */
  var i = 0, lastErr = null;
  function next() {
    if (i >= attempts.length) throw lastErr || new Error("feed unreachable");
    var url = attempts[i++];
    return Promise.resolve()
      .then(function () { return fetchFn(url, { credentials: "omit", referrerPolicy: "no-referrer" }); })
      .then(function (r) {
        if (!r || !r.ok) throw new Error("HTTP " + (r ? r.status : "?"));
        var ct = (r.headers && r.headers.get && r.headers.get("content-type")) || "";
        if (ct && !/(xml|rss|atom|text\/plain)/i.test(ct)) throw new Error("bad content-type " + ct);
        return r.text();
      })
      .then(function (xml) { return parseFeed(xml, feed); })
      .catch(function (e) { lastErr = e; return next(); });
  }
  return next();
}

var KatFeed = {
  FEED_CATEGORIES: FEED_CATEGORIES, FEED_CATALOG: FEED_CATALOG,
  FEED_GATEWAYS: FEED_GATEWAYS, FEED_ADAPTERS: FEED_ADAPTERS,
  FEED_PLACEMENTS: FEED_PLACEMENTS, FEED_CACHE_TTL_MS: FEED_CACHE_TTL_MS,
  FEED_MAX_BYTES: FEED_MAX_BYTES, FEED_MAX_ITEMS: FEED_MAX_ITEMS,
  feedById: feedById, feedsForCategory: feedsForCategory,
  safeHttpsUrl: safeHttpsUrl, stripHtml: stripHtml, parseFeed: parseFeed,
  dedupeItems: dedupeItems, sortItems: sortItems, searchItems: searchItems,
  relTime: relTime, withPlacements: withPlacements,
  sanitizeFeedPrefs: sanitizeFeedPrefs, enabledFeeds: enabledFeeds,
  livePlacements: livePlacements, curateItems: curateItems,
  proxyUrl: proxyUrl, fetchFeed: fetchFeed
};
if (typeof module !== "undefined" && module.exports) module.exports = KatFeed;
global.KatFeed = KatFeed;
})(typeof window !== "undefined" ? window : globalThis);
