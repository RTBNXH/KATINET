// Extract pure-logic script from index.html and test it. Run: node test-kati.js
const fs = require("fs"), assert = require("assert");
const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
const m = { exports: {} };
new Function("module", "exports", js)(m, m.exports);
const { parseAddress, extractSite, normalizeDomain, crossCheck, injectCSP, katProvider, walletButtonState, TLDS, tldDisplay, TRADITIONAL_ALLOWED_HOST } = m.exports;
let n = 0; const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); n++; };

// parser
eq(parseAddress("killah.kat").kind, "name");
eq(parseAddress("KATI://KillahStore-20261225.KAT/store").name, "killahstore-20261225.kat");
eq(parseAddress("https://studio.nexthustle/").tld, "nexthustle");
eq(parseAddress("x.8ie").kind, "name"); eq(parseAddress("x.kom").kind, "name");
eq(parseAddress("x.rom").kind, "name"); eq(parseAddress("x.company").kind, "name");
eq(parseAddress("x.enterprise").kind, "name"); eq(parseAddress("x.katordinals").kind, "name");
eq(parseAddress("x.com").kind, "blocked");
eq(parseAddress("x.com").reason, "traditional");
// Ivan 2026-12-29: only traditional domain allowed is 8ie8ieengine.xyz
eq(TRADITIONAL_ALLOWED_HOST, "8ie8ieengine.xyz");
eq(parseAddress("8ie8ieengine.xyz").kind, "traditional");
eq(parseAddress("8ie8ieengine.xyz").url, "https://8ie8ieengine.xyz/");
eq(parseAddress("https://8ie8ieengine.xyz/#domain/killah.kat/open").url,
  "https://8ie8ieengine.xyz/#domain/killah.kat/open");
eq(parseAddress("http://www.8ie8ieengine.xyz/path?q=1").url,
  "https://8ie8ieengine.xyz/path?q=1");
for (const bad of ["google.com","https://example.com/","katinet.xyz",
  "rtbnxh.github.io","gateway.8ie8ieengine.xyz","gateway2.8ie8ieengine.xyz",
  "evil8ie8ieengine.xyz","8ie8ieengine.xyz.evil.com","localhost",
  "127.0.0.1","user@8ie8ieengine.xyz","8ie8ieengine.xyz:8443",
  "javascript://alert(1)","data:text/html,hi","file:///etc/passwd",
  "chrome://extensions","-bad.kat","a--b.kat","a_b.kat","a.b.kat"])
  eq(parseAddress(bad).kind, "blocked", bad);
eq(parseAddress("www.killah.kat").name, "killah.kat");
eq(parseAddress("killah.hiphop").kind, "name");
eq(parseAddress("alice.r&b").kind, "blocked");
// Ivan 2026-12-29 claimable batch (testnet registry, not ICANN/DNS)
for (const tld of ["hiphop","rap","rnb","music","video","movie","sexy","kati",
  "katinet","katinternet","audio","cooperation","katordi","k","r"])
  eq(parseAddress("alice." + tld).kind, "name", tld);
eq(TLDS.length, 23); eq(new Set(TLDS).size, 23);
eq(tldDisplay("rnb"), ".rnb (R&B)");
eq(parseAddress("alice.r&b").hint.includes(".rnb"), true);
eq(parseAddress("hello world").kind, "search");
eq(parseAddress("").kind, "home");
eq(parseAddress("hello").kind, "search");

// site extraction, both live shapes
eq(extractSite({ site: "<h1>x</h1>" }), "<h1>x</h1>");
eq(extractSite({ site: { contentType: "text/html", data: "<h1>y</h1>" } }), "<h1>y</h1>");
eq(extractSite({}), null); eq(extractSite(null), null);

// normalization, gateway1 vs RAK field names
const g1 = normalizeDomain("gateway", { name: "a.kat", owner: "tkat1x", inscriptionId: "i1", height: 5, records: { site: "S" } });
const g2 = normalizeDomain("gateway2", { name: "a.kat", owner: "tkat1x", inscription_id: "i1", height: 5, records: { site: { data: "S" } } });
eq(g1.insc, "i1"); eq(g2.insc, "i1"); eq(g2.site, "S");
eq(normalizeDomain("gateway3", { name: "a.kat" }).state, "notfound");

// cross-check verdicts
const A = (gw, owner, hash) => ({ gw, state: "found", owner, insc: "i1", siteHash: hash });
eq(crossCheck([A("gateway", "o", "h"), A("gateway2", "o", "h")]).verdict, "verified");
eq(crossCheck([A("gateway", "o", "h")]).verdict, "degraded");
eq(crossCheck([A("gateway2", "o", "h"), A("gateway3", "o", "h")]).verdict, "verified");
eq(crossCheck([A("gateway", "o", "h"), A("gateway2", "EVIL", "h")]).verdict, "conflict");
eq(crossCheck([A("gateway", "o", "h"), A("gateway2", "o", "h"), A("gateway3", "o", "DIFF")]).verdict, "conflict");
eq(crossCheck([{ gw: "gateway", state: "notfound" }, { gw: "gateway2", state: "notfound" }]).verdict, "notfound");
eq(crossCheck([{ gw: "gateway", state: "error" }]).verdict, "unreachable");

// CSP injection
const out = injectCSP("<html><head><title>t</title></head><body>x</body></html>");
assert.ok(out.includes("Content-Security-Policy") && out.includes("connect-src 'none'")); n++;
assert.ok(injectCSP("<h1>bare</h1>").startsWith("<meta")); n++;
// sandbox attr present, no allow-same-origin anywhere
assert.ok(html.includes('sandbox="allow-scripts"')); n++;
assert.ok(!html.includes("allow-same-origin")); n++;
// no seed/key handling in shell
assert.ok(!/privateKey/i.test(html)); n++;
// built-in wallet: vault ciphertext only, seed never persisted in plain text
assert.ok(html.includes("vaultEncrypt")&&html.includes("kati.builtInVault.v1")); n++;
assert.ok(!/localStorage.setItem\([^)]*mnemonic/i.test(html)); n++;
assert.ok(html.includes("I've saved these")&&html.includes("pickConfirmPositions")); n++;
assert.ok(html.includes('network:"katTest"')); n++;


// security posture assertions (source-level)
const src=html;
const must=["sandbox=\"allow-scripts\"","connect-src 'none'","no-referrer","2000000","currentVerdict","requestAccounts","isKatordinalsWallet","Load unpacked","chrome://extensions","edge://extensions"];
must.forEach(x=>{assert(src.includes(x),"missing "+x);n++;});
const banned=["allow-same-origin","allow-top-navigation","allow-popups","allow-forms","eval(","document.write","localStorage.setItem(\"kati.seed","privateKey"];
banned.forEach(x=>{assert(!src.includes(x),"banned present "+x);n++;});
// wallet provider: only official KAT extension accepted
eq(katProvider({katordinals:{isKatordinalsWallet:true,requestAccounts(){}}})!==null,true);
eq(katProvider({katordinals:{requestAccounts(){}}}),null);
eq(katProvider({ethereum:{requestAccounts(){}}}),null);
eq(katProvider({}),null); eq(katProvider(null),null);
eq(walletButtonState(null,false,null,false).state,"not-installed");
eq(walletButtonState({},false,null,false).state,"installed");
eq(walletButtonState({},false,"degraded",true).state,"blocked");
eq(walletButtonState({},true,"degraded",true).state,"connected");
assert.ok(html.includes("katordinals-wallet-extension.zip")); n++;
assert.ok(html.includes("frame-src blob: data: https://8ie8ieengine.xyz;")); n++;
assert.ok(!/frame-src[^"]*\*/.test(html)); n++;
assert.ok(html.includes("only traditional domain allowed")); n++;
assert.ok(html.includes("Traditional web search is not used here")); n++;
assert.ok(html.includes('parseAddress(n).kind==="name"')); n++;
assert.ok(html.includes("ae4eefe81408eb39e1b73669eadf573d3adbbb06bb0375dec3c3f51637cbae51")); n++;
console.log("KATI tests PASS", n + "/" + n);
