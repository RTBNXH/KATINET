// Extract pure-logic script from index.html and test it. Run: node test-kati.js
const fs = require("fs"), assert = require("assert");
const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
const m = { exports: {} };
new Function("module", "exports", js)(m, m.exports);
const { fmtKat,fmtKatoshi,parseKatAmount,qrMatrix,assetSummary,mergeActivity,addressHasFunds,summarizeScan,balanceView,listingQuote,parseAddress, extractSite, normalizeDomain, crossCheck, injectCSP, siteDoc, validateSiteMessage, deepLinkSite, katProvider, walletButtonState, TLDS, tldDisplay, TRADITIONAL_ALLOWED_HOST, GENESIS, JOIN_SEED, JOIN_TIERS, joinConfigSnippet, joinGatewayLine, NODE_TARGETS, NODE_DEFAULT_CONFIG, nodeConfigNormalize, nodeStatusLabel, nodeFmtBytes, nodeRuntimeAllowed, nodeCanStart, shortcutNormalize, START } = m.exports;
const KatWallet = require("../wallet.js");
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
eq(TLDS.length, 34); eq(new Set(TLDS).size, 34);
for (const tld of ["collection","wtf","app"]) { eq(parseAddress("alice."+tld).kind,"name",tld); eq(parseAddress("www.alice."+tld).name,"alice."+tld,tld); } eq(TLDS.includes("storage"), true); eq(TLDS.includes("exchange"), true);
// Ivan 2026-12-30 knowledge/media batch: encyclopedia/info/news/broadcast/paper/dictionary publishing
for (const tld of ["wiki","info","news","broadcast","newspaper","dictionary"]) {
  eq(parseAddress("katipedia." + tld).kind, "name", tld);
  eq(parseAddress("www.rtbnxh." + tld).name, "rtbnxh." + tld, tld);
  eq(parseAddress("kati://rtbnxh." + tld + "/today").name, "rtbnxh." + tld, tld);
}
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
const must=["sandbox=\"allow-scripts\"","connect-src 'none'","no-referrer","2000000","currentVerdict","isKatordinalsWallet","🧩 Extensions","extPermModal","validateBridgeMessage","extensions.js"];
assert.ok(!src.includes("chrome://extensions"),"chrome instructions must not be primary"); n++;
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
assert.ok(!html.includes("Get KAT Wallet")); n++;
assert.ok(html.includes("frame-src blob: data: https://8ie8ieengine.xyz;")); n++;
assert.ok(!/frame-src[^"]*\*/.test(html)); n++;
assert.ok(html.includes("only traditional domain allowed")); n++;
assert.ok(html.includes("Traditional web search is not used here")); n++;
assert.ok(html.includes('parseAddress(n).kind==="name"')); n++;
assert.ok(!html.includes("walletPanel")); n++;

// KATI web wallet UI (Ivan 2026-12-29): Spendable KAT/Katoshi, no fake USD
eq(fmtKat(7398769000),"73.98769"); eq(fmtKat(100000000),"1.0"); eq(fmtKat(1),"0.00000001");
eq(fmtKat(null),"unknown"); eq(fmtKatoshi(1234567),"1,234,567 Katoshi");
eq(parseKatAmount("1.5"),150000000); eq(parseKatAmount("0.00000001"),1);
eq(parseKatAmount("1.000000001"),null); eq(parseKatAmount("-1"),null); eq(parseKatAmount("1e3"),null);
eq(assetSummary([{spendableSat:100,balanceSat:130,protectedUtxoCount:2,runeBalances:[{}],inscriptionCount:3},
 {spendableSat:50,balanceSat:50,protectedUtxoCount:1,runeBalances:[],inscriptions:[{}]}]),
 {spendableSat:150,balanceSat:180,protectedSat:30,protectedCount:3,runeCount:1,inscriptionCount:4});
eq(assetSummary([{__404:true}]).spendableSat,null); // RAK no-/address 404 is never zero
eq(assetSummary([]).spendableSat,null);
eq(mergeActivity([{activity:[{txid:"a",height:5,deltaSat:-10}]},
 {activity:[{txid:"a",height:5,deltaSat:3},{txid:"b",height:9,deltaSat:7}]}])
 .map(x=>[x.txid,x.deltaSat]),[["b",7],["a",-7]]);
// QR: structure + format bits + data round-trip (unmask mask2, read codewords)
for(const txt of ["tkat1qwsmlc7ngmedmg63cavg6udcwvvegz9v3zqgxx7",
 "tkat1pykd28pqx5sdxfw3a6xga442mdpdkh86540vz6qcr7halqlwzyy5sxay2fe"]){
  const q=qrMatrix(txt),m=q.modules;
  eq(q.size,q.version*4+17); eq(m[0][0],1); eq(m[0][7],0); eq(m[7][0],0);
  eq(m[q.size-8][8],1); // dark module
  const fmt=[[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[8,7],[8,8],[7,8],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8]]
    .map(([x,y])=>m[y][x]).join("");
  eq(fmt,"101111001111100"); // EC M, mask 2
  assert.ok(m.every(r=>r.every(v=>v===0||v===1))); n++;
}
assert.ok(html.includes("TOTAL SPENDABLE")&&html.includes("Katoshi/vB")); n++;
assert.ok(html.includes("kwBuyBtn")&&html.includes("kwSwapBtn")&&html.includes("no USD price")); n++;
assert.ok(!html.includes("Swap/Buy not live")); n++;
// declutter: path/gateway/update details not on wallet home
const homeView=html.split('id="kwViewHome"')[1].split('id="kwViewAccounts"')[0];
assert.ok(!/single-gateway|derivation|gateway2 unreachable|protected UTXO/.test(homeView)); n++;
assert.ok(html.includes("Wallet details")&&html.includes("Network details")); n++;
// right sidebar desktop / full sheet mobile
assert.ok(html.includes("position:fixed;top:0;right:0")&&html.includes("@media(max-width:640px)")); n++;
// multi-wallet switcher + import another
for(const x of ["kati.wallets.v1","kwImportAnother","kwCreateAnother","kwWalletList","activeWalletId"])
  {assert.ok(html.includes(x),"missing "+x);n++;}
// Buy/Swap real listings, fail-closed without seller PSBT, faucet
for(const x of ["kwFaucetBtn","/faucet/claim","/markets/listings","listingQuote","No fake liquidity","no seller PSBT"])
  {assert.ok(html.includes(x),"missing "+x);n++;}
eq(listingQuote({priceSat:200000000,feeSat:3000000,assetType:"inscription"},203000000).affordable,true);
eq(listingQuote({priceSat:200000000,feeSat:3000000},100).affordable,false);
eq(listingQuote({priceSat:0},100),null); eq(listingQuote(null,100),null);
// screenshot regression: funded m/86'/3001' path + other fetches failing != 0.0
const bv=balanceView([{spendableSat:0,balanceSat:0,protectedUtxoCount:0},
 {spendableSat:123456789,balanceSat:123456789,protectedUtxoCount:0},null],true,false);
eq(bv.sum.spendableSat,123456789); eq(bv.partial,true); eq(bv.unknown,false);
eq(balanceView([null,null],true,false).unknown,true);
eq(balanceView([{spendableSat:5,balanceSat:5}],false,true).sum.spendableSat,null);
// protected-only funded path: spendable 0 but total shown in details
const bv2=balanceView([{spendableSat:0,balanceSat:900,protectedUtxoCount:1}],false,false);
eq(bv2.sum.spendableSat,0); eq(bv2.sum.balanceSat,900); eq(bv2.sum.protectedSat,900);
assert.ok(html.includes("Accelerate")&&html.includes("Connect hardware wallet (not built yet)")); n++;
assert.ok(!/Total Balance USD|\$[0-9]/.test(html.split("builtInPanel")[1].split("histPanel")[0])); n++;

// KATINET-native extension install (Ivan 2026-12-29): inside KATINET first,
// Chrome-format zip only as a collapsed optional note
for(const x of ["Nothing is preinstalled","Load unpacked","select the extension folder"])
  {assert.ok(html.includes(x),"missing "+x);n++;}
assert.ok(!html.includes("kwCopyChrome")&&!html.includes("kwDetectTick")); n++;
// imported-seed funds scan (Ivan 2026-12-29: imported testnet seed showed no funds)
// canonical vectors from KAT-WALLET-DERIVATION-SPEC (test seed, never fund)
const TEST_MNEMONIC = "abandon ".repeat(11) + "about";
const tw = new KatWallet.Wallet({ mnemonic: TEST_MNEMONIC, network: "katTest" });
eq(tw.addressEntry("p2wpkh").address, "tkat1q6rz28mcfaxtmd6v789l9rrlrusdprr9pzrz4kk");
eq(tw.addressEntry("p2wpkh").path, "m/84'/1'/0'/0/0");
eq(tw.addressEntry("p2tr").address, "tkat1p8wpt9v4frpf3tkn0srd97pksgsxc5hs52lafxwru9kgeephvs7rqjluzml");
eq(tw.addressEntry("p2tr").path, "m/86'/1'/0'/0/0");
// legacy/other-surface paths derive different addresses on the same seed
const legacy3001 = tw.addressEntry("p2wpkh", 0, 0, { coinType: 3001 });
eq(legacy3001.path, "m/84'/3001'/0'/0/0");
assert.ok(legacy3001.address !== tw.addressEntry("p2wpkh").address); n++;
assert.ok(tw.addressEntry("p2wpkh", 0, 0, { coinType: 314 }).address !== legacy3001.address); n++;
assert.ok(tw.addressEntry("p2wpkh", 0, 0, { account: 1 }).address !== tw.addressEntry("p2wpkh").address); n++;
eq(tw.addressEntry("p2wpkh", 0, 0, { account: 1 }).path, "m/84'/1'/1'/0/0");
assert.ok(tw.addressEntry("p2wpkh", 0, 5).address !== tw.addressEntry("p2wpkh").address); n++;
assert.ok(tw.addressEntry("p2wpkh", 1, 0).address !== tw.addressEntry("p2wpkh").address); n++;
// BIP39 passphrase = different seed entirely (scan cannot find it without the passphrase)
const tp = new KatWallet.Wallet({ mnemonic: TEST_MNEMONIC, network: "katTest", passphrase: "TREZOR" });
assert.ok(tp.addressEntry("p2wpkh").address !== tw.addressEntry("p2wpkh").address); n++;
assert.ok(html.includes("biImportPass") && html.includes("BIP39 passphrase")); n++;
// scan plan: tiers, coverage, dedup
const plan = KatWallet.derivationScanPlan();
eq(plan.filter(x => x.tier === "A").length, 128);
eq(plan.filter(x => x.tier === "B").length, 108);
eq(plan.filter(x => x.tier === "C").length, 102);
eq(new Set(plan.map(x => x.type + "|" + x.path)).size, plan.length);
for (const path of ["m/84'/1'/0'/0/19", "m/86'/1'/0'/1/19", "m/84'/1'/4'/0/4",
  "m/86'/3001'/2'/0/4", "m/84'/314'/0'/0/0", "m/86'/0'/0'/0/0",
  "m/44'/1'/0'/0/0", "m/49'/3001'/2'/1/0"])
  assert.ok(plan.some(x => x.path === path), "scan missing " + path), n++;
assert.ok(KatWallet.scanPathLabel(plan.find(x => x.coinType === 3001)).includes("3001")); n++;
// summarizeScan: found path shown, protected-only funds count, errors = incomplete
const e1 = { address: "tkat1aaa", path: "m/84'/3001'/0'/0/0", type: "p2wpkh" };
const e2 = { address: "tkat1bbb", path: "m/86'/1'/0'/0/0", type: "p2tr" };
const scanSum = summarizeScan([
  { entry: e1, data: { spendableSat: 500, balanceSat: 700, protectedUtxoCount: 1, utxoCount: 2, activity: [{}] } },
  { entry: e2, data: { spendableSat: 0, balanceSat: 0, utxoCount: 0, activity: [] } },
  { entry: e2, error: "HTTP 429" }]);
eq(scanSum.found.length, 1); eq(scanSum.found[0].path, "m/84'/3001'/0'/0/0");
eq(scanSum.spendableSat, 500); eq(scanSum.balanceSat, 700);
eq(scanSum.complete, false); eq(scanSum.errors, 1);
eq(addressHasFunds({ spendableSat: 0, balanceSat: 900, protectedUtxoCount: 1 }), true);
eq(addressHasFunds({ __404: true }), false);
eq(addressHasFunds(null), false);
// signing a scan-found legacy-path UTXO derives by its exact path
const dest = tw.addressEntry("p2wpkh", 0, 7).address;
const built = tw.buildSend({ utxos: [{ txid: "11".repeat(32), vout: 0, value: 100000,
  address: legacy3001.address, type: "p2wpkh", path: legacy3001.path }],
  toAddress: dest, amountSats: 50000, feeRateSatVb: 1 });
assert.ok(built.tx && built.txid); n++;
assert.throws(() => tw.buildSend({ utxos: [{ txid: "22".repeat(32), vout: 0, value: 100000,
  address: legacy3001.address, type: "p2wpkh", path: "m/84'/1'/0'/0/0" }],
  toAddress: dest, amountSats: 50000, feeRateSatVb: 1 }), /not ours/); n++;
// UI wiring: scan, found-path panel, rescan, single-gateway honesty
for (const x of ["kwScan", "kwScanBox", "kwRescan", "derivationScanPlan",
  "Single-gateway balance", "gateways disagree", "kati.scan.v1",
  "Rescan all derivation paths"])
  { assert.ok(html.includes(x), "missing " + x); n++; }
assert.ok(!/localStorage.setItem\([^)]*(mnemonic|passphrase)/i.test(html)); n++;

// KATINET-native extensions (Ivan 2026-12-29): install/enable/disable/remove
// inside KATINET, permission-gated sandboxed bridge, no Chrome primary flow
const KatExt = require("../extensions.js");
const extSrc = fs.readFileSync(__dirname + "/../extensions.js", "utf8");
eq(KatExt.EXT_CATALOG.length, 0); /* empty start: no preinstalled wallet */
eq(KatExt.extAllEntries(null).length, 0);
let es = KatExt.sanitizeExtState(null);
eq(KatExt.extEnabledCount(es), 0);
eq(KatExt.extInstall(es, "nope", ["account"]), null);
const kwm = KatExt.validateExtManifest(
  {name:"KAT Wallet",version:"1.0.0",description:"Killah Audio Tools wallet",
   action:{default_popup:"popup.html"}}, {"popup.html":"<h1>w</h1>"});
eq(kwm.ok,true); eq(kwm.entry.kind,"kat-wallet"); eq(kwm.entry.id,"local-kat-wallet");
eq(KatExt.isKatWalletManifest({name:"My Tool",description:"d"}),false);
eq(KatExt.extInstall(es, kwm.entry.id, [], 1, kwm.entry), null);
es = KatExt.extInstall(es, kwm.entry.id,
  ["account","balance","sign-request","panel","evil"], 123, kwm.entry);
eq(es.installed["local-kat-wallet"].enabled, true);
eq(es.installed["local-kat-wallet"].permissions.includes("evil"), false);
eq(KatExt.extCan(es, "local-kat-wallet", "account"), true);
eq(KatExt.extCan(es, "local-kat-wallet", "evil"), false);
es = KatExt.extSetEnabled(es, "local-kat-wallet", false);
eq(KatExt.extCan(es, "local-kat-wallet", "account"), false); // disabled = bridge closed
es = KatExt.extSetEnabled(es, "local-kat-wallet", true);
es = KatExt.extRevokePermission(es, "local-kat-wallet", "sign-request");
eq(KatExt.extCan(es, "local-kat-wallet", "sign-request"), false);
eq(KatExt.extCan(es, "local-kat-wallet", "account"), true);
// tampered stored state is sanitized: unknown ids/permissions dropped
const tampered = KatExt.sanitizeExtState({installed:{
  "kat-wallet":{enabled:true,permissions:["account","root"]},
  "evil-ext":{enabled:true,permissions:["account"]}}});
eq(Object.keys(tampered.installed), []); /* legacy prepped catalog wallet dropped */
es = KatExt.extRemove(es, "local-kat-wallet");
eq(KatExt.extEnabledCount(es), 0);
eq(KatExt.extRemove(es, "local-kat-wallet"), null);
// bridge validation: nonce, envelope, method allowlist, sign params
const nonce = "nTest123";
eq(KatExt.validateBridgeMessage({katinetExt:1,nonce,id:"r1",method:"getAccount"}, nonce).ok, true);
eq(KatExt.validateBridgeMessage({katinetExt:1,nonce:"wrong",id:"r1",method:"getAccount"}, nonce).ok, false);
eq(KatExt.validateBridgeMessage({nonce,id:"r1",method:"getAccount"}, nonce).ok, false);
eq(KatExt.validateBridgeMessage({katinetExt:1,nonce,id:"r1",method:"stealSeed"}, nonce).ok, false);
eq(KatExt.validateBridgeMessage({katinetExt:1,nonce,id:"r1",method:"requestSign",
  params:{to:"tkat1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",amount:"1.5"}}, nonce).ok, true);
eq(KatExt.validateBridgeMessage({katinetExt:1,nonce,id:"r1",method:"requestSign",
  params:{to:"bc1qevil",amount:"1"}}, nonce).ok, false);
eq(KatExt.validateBridgeMessage({katinetExt:1,nonce,id:"r1",method:"requestSign",
  params:{to:"tkat1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",amount:"-5"}}, nonce).ok, false);
eq(KatExt.validateBridgeMessage(null, nonce).ok, false);
// runtime doc: sandboxed, no network, no seed/key material, nonce embedded
const doc = KatExt.extRuntimeDoc(nonce);
assert.ok(doc.includes("connect-src 'none'")); n++;
assert.ok(doc.includes(nonce)); n++;
assert.ok(!/mnemonic|privateKey|seed phrase/i.test(doc)); n++;
assert.ok(!/fetch\(|XMLHttpRequest|WebSocket/.test(extSrc)); n++;
assert.ok(!/localStorage/.test(doc)); n++;
// UI wiring in index.html
for (const x of ["extBtn","extMenu","extMenuManage","extManager","extMgrList",
  "extFrame","extInstallFlow","extOpenRuntime","extPermPrompt","kwExtensionsBtn",
  "Manage extensions","sandbox=\"allow-scripts\" title=\"KATINET extension panel\""])
  { assert.ok(html.includes(x), "missing " + x); n++; }

// ---- Extensions manager v2 (Ivan 2026-12-29 Opera-style) ----
const vm = KatExt.validateExtManifest(
  {name:"My Tool",version:"1.2.0",description:"d",permissions:["account","tabs","<all_urls>"],
   action:{default_popup:"popup.html"}}, {"popup.html":"<h1>x</h1>"});
eq(vm.ok,true); eq(vm.entry.id,"local-my-tool");
eq(vm.entry.permissions,["account","panel"]); /* tabs/<all_urls> dropped, never granted */
eq(vm.droppedPermissions,["tabs","<all_urls>"]); eq(vm.entry.entryHtml,"popup.html");
eq(KatExt.validateExtManifest({version:"1.0"},{}).ok,false);
eq(KatExt.validateExtManifest({name:"X",version:"abc"},{}).ok,false);
eq(KatExt.validateExtManifest(null,{}).ok,false);
let ls = KatExt.extInstall(null, vm.entry.id, vm.entry.permissions, 1,
  {...vm.entry, html:"<h1>x</h1>"});
eq(KatExt.extCan(ls,"local-my-tool","account"),true);
eq(KatExt.extAllEntries(ls).length,1);
eq(KatExt.extEntry(ls,"local-my-tool").name,"My Tool");
ls = KatExt.extSetFlag(ls,"local-my-tool","allowPrivate",true);
eq(ls.installed["local-my-tool"].allowPrivate,true);
eq(KatExt.extSetFlag(ls,"local-my-tool","evil",true),null);
const pack = KatExt.packExtension(KatExt.extEntry(ls,"local-my-tool"),
  {"popup.html":"<h1>x</h1>"});
eq(pack.katinetExtPack,1);
eq(KatExt.validateExtPack(pack).entry.id,"local-my-tool");
assert.ok(!/mnemonic|privateKey|vault/i.test(JSON.stringify(pack))); n++;
eq(KatExt.validateExtPack({katinetExtPack:2}).ok,false);
eq(KatExt.extVersionCmp("1.0.0","1.0.1"),-1);
eq(KatExt.extVersionCmp("2.0","1.9.9"),1); eq(KatExt.extVersionCmp("1.2","1.2.0"),0);
let us = KatExt.extInstall(null,kwm.entry.id,["panel"],1,kwm.entry);
us.installed[kwm.entry.id].updateVersion="1.1.0";
eq(KatExt.extUpdateCheck(us)[kwm.entry.id].updateAvailable,true);
eq(KatExt.extFilterList(KatExt.extAllEntries(us),us,"updates","").map(e=>e.id),[kwm.entry.id]);
eq(KatExt.extFilterList(KatExt.extAllEntries(ls),ls,"development","").map(e=>e.id),["local-my-tool"]);
eq(KatExt.extFilterList(KatExt.extAllEntries(ls),ls,"enabled","my").length,1);
eq(KatExt.extFilterList(KatExt.extAllEntries(ls),ls,"disabled","").length,0);
eq(KatExt.EXT_FILTERS,["all","updates","development","enabled","disabled"]);
const sdoc = KatExt.extSandboxDoc("<html><head></head><body><script>fetch('https://evil.example')<\/script></body></html>","nonce9");
assert.ok(sdoc.includes("connect-src 'none'")); n++;
assert.ok(sdoc.includes("window.katinet")); n++;
assert.ok(sdoc.includes("nonce9")); n++;
/* tampered local state sanitized: bad id dropped, oversized html dropped */
const tampered2 = KatExt.sanitizeExtState({devMode:true,
  local:{"evil":{name:"E",version:"1.0",permissions:["panel"]},
         "local-big":{name:"B",version:"1.0",permissions:["panel","root"],
                      html:"x".repeat(300000)}},
  installed:{"local-big":{version:"1.0",enabled:true,permissions:["panel","root"]}}});
eq(Object.keys(tampered2.local),["local-big"]);
eq(tampered2.local["local-big"].html,null);
eq(tampered2.installed["local-big"].permissions,["panel"]);
eq(tampered2.devMode,true);
/* manager UI wiring */
for (const x of ["Load unpacked","Pack extension","Developer mode","My extensions",
  "Keyboard shortcuts","Get more extensions","Allow in private windows",
  "Allow access to search page results","extLoadUnpacked","extPack","extUpdateAll",
  "extSearch","extFilters","extWalletNative","ewUnlockBtn","kati.extWalletVault.v1",
  "Standalone extension wallet"])
  { assert.ok(html.includes(x), "missing mgr " + x); n++; }


/* dropdown (Ivan screenshot 2): No access needed, pin + three-dot, Manage bottom */
let ps = KatExt.extSetFlag(ls,"local-my-tool","pinned",true);
eq(ps.installed["local-my-tool"].pinned,true);
eq(KatExt.sanitizeExtState(ps).installed["local-my-tool"].pinned,true);
for (const x of ["No access needed","Manage Extensions","extPinnedBar","Pin to toolbar",
  "More actions for","📌","⋮"])
  { assert.ok(html.includes(x), "missing dropdown " + x); n++; }

/* Load unpacked = select the extension FOLDER only (Ivan 2026-12-29) */
assert.ok(html.includes('id="extFileDir" webkitdirectory')); n++;
assert.ok(!html.includes("extFileZip")); n++;
assert.ok(!html.includes("extUnzip")); n++;
assert.ok(html.includes('$("extLoadUnpacked").onclick=()=>$("extFileDir").click()')); n++;
assert.ok(!html.includes("pick a .zip")); n++;
assert.ok(html.includes("select the extension folder that contains manifest.json")); n++;
assert.ok(html.includes('parts.length===2&&parts[1]==="manifest.json"')); n++;

/* Taproot-first + SegWit switch, both wallets (Ivan 2026-12-29) */
for(const x of ['let ewAddrType="p2tr"','let kwAddrType="p2tr"',"data-ewaddr","data-kwaddr",
  "Taproot","SegWit","ewPrimaryEntry","kwPrimaryEntry","changeType:ewAddrType",
  "changeType:kwAddrType","ewScanPaths","kati.extScan.v1","ewPass","ewViewHome",
  "ewViewReceive","ewViewActivity","ewViewCollect","ewViewSettings","ewAssets",
  "TOTAL SPENDABLE","derivationScanPlan"])
  {assert.ok(html.includes(x),"missing addr "+x);n++;}
assert.ok(html.indexOf('data-ewaddr="p2tr"')<html.indexOf('data-ewaddr="p2wpkh"'));n++;
assert.ok(html.indexOf('data-kwaddr="p2tr"')<html.indexOf('data-kwaddr="p2wpkh"'));n++;
assert.ok(!html.includes("Get KAT Wallet")&&!html.includes("Install in KATINET"));n++;
/* Join Network (Ivan 2026-12-29: testnet joiners approved, mainnet NO-GO) */
eq(GENESIS, "00000000099973128de7aa365e79c0ef1493fd8f1e7ece02b0d7e3ed18f4d878");
eq(JOIN_SEED, "testnet-seed.8ie8ieengine.xyz:19333");
eq(JOIN_TIERS.map(t => t.id), ["light", "node", "witness"]);
assert.ok(JOIN_TIERS[0].body.includes("Web Wallet") &&
  JOIN_TIERS[0].body.includes("extension")); n++;
assert.ok(JOIN_TIERS[1].body.includes("Trusted katd from Ivan") &&
  JOIN_TIERS[1].body.includes(JOIN_SEED) &&
  JOIN_TIERS[1].body.includes("RPC localhost only") &&
  JOIN_TIERS[1].body.includes("listening opt-in") &&
  JOIN_TIERS[1].body.includes("mining opt-in")); n++;
assert.ok(JOIN_TIERS[2].body.includes("gateway v2.6") &&
  JOIN_TIERS[2].body.includes("gateway2/gateway3")); n++;
const joinCfg = joinConfigSnippet();
for (const x of ["addnode=" + JOIN_SEED, "listen=0", "rpcbind=127.0.0.1",
  "rpcallowip=127.0.0.1", "Genesis: " + GENESIS, "no value",
  "never expose RPC", "Mining is opt-in"])
  { assert.ok(joinCfg.includes(x), "join config missing " + x); n++; }
assert.ok(!/listen=1|rpcbind=0\.0\.0\.0|rpcallowip=0\.0\.0\.0|gen=1|mine=1/.test(joinCfg),
  "join config must not enable listening/public RPC/mining"); n++;
/* live gateway line: honest unknown, genesis mismatch fails closed */
eq(joinGatewayLine("gateway", { height: 4700, peers: 5, genesisHash: GENESIS }),
  "gateway h4700 peers5");
eq(joinGatewayLine("gateway2", { height: 4700 }), "gateway2 h4700 peers?");
eq(joinGatewayLine("gateway3", null), "gateway3 unreachable");
eq(joinGatewayLine("gateway", { __404: true }), "gateway unreachable");
eq(joinGatewayLine("gateway", { height: "4700", peers: 5 }), "gateway unreachable");
eq(joinGatewayLine("gateway2", { height: 1, peers: 9, genesisHash: "00".repeat(32) }),
  "gateway2 GENESIS MISMATCH — do not trust");
/* panel wiring + emblem + honest labels */
for (const x of ["joinBtn", "joinTile", "joinPanel", "joinTiers", "joinConfig",
  "joinCopyConfig", "joinCopySeed", "joinRefresh", "joinGwLine", "joinGenesis",
  "joinOpenWallet", "joinOpenExt", "Join Network", "docs/JOIN.md",
  "Testnet coins have", "Mainnet is NO-GO", "openJoinPanel", "joinRefreshStatus"])
  { assert.ok(html.includes(x), "missing join " + x); n++; }
const joinPanelHtml = html.split('id="joinPanel"')[1].split('id="histPanel"')[0];
assert.ok(joinPanelHtml.includes("katEmblem"), "join panel keeps the emblem"); n++;
assert.ok(!/href=|target=/.test(joinPanelHtml),
  "join panel adds no external links (address-bar lock + CSP unchanged)"); n++;
/* no mainnet claims anywhere in join surfaces */
const joinDoc = fs.readFileSync(__dirname + "/../docs/JOIN.md", "utf8");
const readme = fs.readFileSync(__dirname + "/../README.md", "utf8");
for (const [name, text] of [["panel", joinPanelHtml], ["JOIN.md", joinDoc],
  ["tiers", JSON.stringify(JOIN_TIERS)], ["config", joinCfg]]) {
  assert.ok(!/mainnet (is )?(live|launched|ready|open)|join (the )?mainnet|buy KAT|premine (is )?open|Block 1 (is )?(mined|open)/i.test(text),
    name + " must not claim mainnet/premine/Block1 open"); n++;
}
for (const x of ["no value", "NO-GO", GENESIS, JOIN_SEED,
  "gateway.8ie8ieengine.xyz", "gateway2.8ie8ieengine.xyz",
  "gateway3.8ie8ieengine.xyz", "Tier 1", "Tier 2", "Tier 3",
  "gateway v2.6", "RPC stays on localhost", "Listening is opt-in",
  "Mining is opt-in", "Trusted binary only", "addnode=" + JOIN_SEED])
  { assert.ok(joinDoc.includes(x), "JOIN.md missing " + x); n++; }
assert.ok(readme.includes("[docs/JOIN.md](docs/JOIN.md)") &&
  readme.includes("Join Network") && readme.includes("mainnet is NO-GO")); n++;
/* join seed host still cannot open from the address bar */
eq(parseAddress("testnet-seed.8ie8ieengine.xyz").kind, "blocked");
eq(parseAddress("gateway2.8ie8ieengine.xyz").kind, "blocked");

/* KAT App Node add-on (Ivan spec 2026-12-29): opt-in, OFF by default */
eq(NODE_DEFAULT_CONFIG, {enabled:false, consent_accepted:false, storageTarget:"desktop", storagePath:"", diskLimitGB:0, max_peers:8, max_bandwidth_kbps:2048, max_storage_mb:2048, rpc_bind:"127.0.0.1:8332"});
eq(NODE_TARGETS, ["desktop","usb","external"]);
eq(nodeConfigNormalize(null), NODE_DEFAULT_CONFIG);
eq(nodeConfigNormalize({enabled:"yes", consent_accepted:"yes", storageTarget:"moon", diskLimitGB:-3, max_peers:99, max_bandwidth_kbps:99999, max_storage_mb:99999, rpc_bind:"0.0.0.0:8332"}),
   {enabled:false, consent_accepted:false, storageTarget:"desktop", storagePath:"", diskLimitGB:0, max_peers:8, max_bandwidth_kbps:2048, max_storage_mb:2048, rpc_bind:"127.0.0.1:8332"});
eq(nodeConfigNormalize({enabled:true, consent_accepted:true, storageTarget:"usb", storagePath:"E:\\KATINET-Portable", diskLimitGB:5, max_peers:4, max_bandwidth_kbps:512, max_storage_mb:1024}),
   {enabled:true, consent_accepted:true, storageTarget:"usb", storagePath:"E:\\KATINET-Portable", diskLimitGB:5, max_peers:4, max_bandwidth_kbps:512, max_storage_mb:1024, rpc_bind:"127.0.0.1:8332"});
eq(nodeCanStart({enabled:true}), false);
eq(nodeCanStart({enabled:true, consent_accepted:true}), true);
eq(nodeRuntimeAllowed({}), false);
eq(nodeRuntimeAllowed({packaged:true}), true);
eq(nodeRuntimeAllowed({tauri:true}), true);
eq(nodeConfigNormalize({enabled:true, storageTarget:"external", diskLimitGB:99999}).diskLimitGB, 10000);
eq(nodeStatusLabel("disabled"), "Disabled (Default)");
eq(nodeStatusLabel("connecting"), "Connecting");
eq(nodeStatusLabel("syncing"), "Syncing");
eq(nodeStatusLabel("active"), "Active");
eq(nodeStatusLabel("bogus"), "Disabled (Default)");
eq(nodeFmtBytes(0), "0 B"); eq(nodeFmtBytes(1536), "1.5 KB");
eq(nodeFmtBytes(null), "—"); eq(nodeFmtBytes(-1), "—");
for (const x of ["nodeSettingsBtn","nodePanel","nodeToggle","nodeTarget","nodeStoragePath",
  "nodePick","nodeDrivesBtn","nodeDiskLimit","nodeSave","nodeEject","nodeStatus",
  "Enable KAT Local Node &amp; Wallet","Browse / Select Drive","Safe disconnect / eject",
  "kati-node-config.json","OFF by default","never auto-starts","zero host-PC",
  "/local/node/status","/local/node/config","/local/node/eject","/local/node/pick-folder",
  "X-KATINET-Local","Desktop / Local AppData","USB Flash Drive (portable)",
  "External Hard Drive (full / archive)","Disabled (Default)"])
  { assert.ok(html.includes(x), "missing node add-on " + x); n++; }
assert.ok(!/id="nodeToggle" checked/.test(html), "node toggle must start unchecked (OFF)"); n++;
for (const x of ["Run Local Node (Opt-In)","nodeConsentModal","nodeConsentConfirm",
  "consent_accepted:false","max_peers:8","max_bandwidth_kbps:2048","max_storage_mb:2048",
  "127.0.0.1:8332","KATI_DESKTOP_RUNTIME","nodeSettingsBtn\").remove()",
  "never call a daemon/Tauri API","node_set_opt_in","node_start"])
  { assert.ok(html.includes(x), "missing Tauri/web boundary " + x); n++; }
assert.ok(!html.includes("@tauri-apps/api/core"), "web bundle must not import Tauri API package"); n++;
const nodeDoc = fs.readFileSync(__dirname + "/../docs/NODE-ADDON.md", "utf8");
for (const x of ["OFF by default","kati-node-config.json","USB","Safe disconnect / eject",
  "never downloads","Block 1","Mainnet is NO-GO","no value","katd"])
  { assert.ok(nodeDoc.includes(x), "NODE-ADDON.md missing " + x); n++; }
assert.ok(readme.includes("[docs/NODE-ADDON.md](docs/NODE-ADDON.md)")); n++;
/* native wrappers: default-off + config + safe stop present in source */
const winC = fs.readFileSync(__dirname + "/../installers/windows/katinet.c", "utf8");
const piPy = fs.readFileSync(__dirname + "/../installers/pi/katinet-server.py", "utf8");
const andJava = fs.readFileSync(__dirname +
  "/../installers/android/app/src/main/java/com/rtbnxh/katinet/MainActivity.java", "utf8");
for (const [name, text] of [["windows", winC], ["pi", piPy], ["android", andJava]]) {
  for (const x of ["kati-node-config.json", "/local/node/", "OFF by default"])
    { assert.ok(text.includes(x), name + " wrapper missing " + x); n++; }
  assert.ok(!/mainnet (is )?(live|launched|ready|open)/i.test(text),
    name + " wrapper must not claim mainnet open"); n++;
}
for (const x of ["DRIVE_REMOVABLE","SHBrowseForFolderA","--portable","node_stop","-chain=test","-listen=0"])
  { assert.ok(winC.includes(x), "windows node missing " + x); n++; }
for (const x of ["detect_drives","SIGTERM","-chain=test","-listen=0","session_enabled"])
  { assert.ok(piPy.includes(x), "pi node missing " + x); n++; }


/* K emblem token icon + .exchange + marketplace honesty (Ivan 2026-12-29) */
eq(parseAddress("alice.exchange").kind, "name");
eq(parseAddress("alice.exchange").tld, "exchange");
eq(parseAddress("www.alice.exchange").name, "alice.exchange");
eq(parseAddress("kati://alice.exchange/store").name, "alice.exchange");
for (const x of ["all 34 namespaces", "name.exchange", "not ICANN, not DNS",
  "does not register an ICANN/DNS .exchange domain", ".exchange claims cost 1000 KAT",
  "payment locked/fail-closed until Ivan designates the fee recipient",
  "claims a KAT testnet registry name only",
  "Marketplace listings (not a full DEX)", "not a full DEX",
  "no AMM, order book, or liquidity pool", "no penny valuation",
  "no USD/penny valuation", "kwIco katToken", "katEmblem bal",
  'kwAssetCard("emblem","KAT"', 'ico==="emblem"',
  'entry.kind==="kat-wallet"?" katToken"', 'e.kind==="kat-wallet"'])
  { assert.ok(html.includes(x), "missing emblem/exchange/dex " + x); n++; }
/* no plain-K token icon left anywhere */
assert.ok(!html.includes('kwIco">K<'), "K letter receive icon remains"); n++;
assert.ok(!html.includes('kwAssetCard("K","KAT"'), "K letter asset icon remains"); n++;
assert.ok(!html.includes('?"◆":"K"'), "K letter extension receive icon remains"); n++;
assert.ok((html.match(/kwAssetCard\("emblem","KAT"/g)||[]).length===2,
  "both wallets use emblem asset card"); n++;
assert.ok((html.match(/katEmblem bal/g)||[]).length===2,
  "both wallet balances show emblem"); n++;
/* marketplace/swap never claimed as a DEX; no penny/USD valuation figure */
assert.ok(!/full DEX(?! \(no AMM)/.test(html.replace(/not a full DEX/gi,"")),
  "DEX claimed without negation"); n++;
assert.ok(!/\$0\.01|penny (price|value) of|1 KAT =/.test(html),
  "penny valuation figure shown"); n++;
const readme2 = fs.readFileSync(__dirname + "/../README.md", "utf8");
for (const x of ["34 namespaces", ".exchange", ".wiki", ".news", ".collection", ".wtf", ".app", "not a full DEX",
  "No USD/penny valuation", "transparent KAT emblem"])
  { assert.ok(readme2.includes(x), "README missing " + x); n++; }

/* site wallet bridge (Ivan 2026-12-30: DEX connect web+extension) */
eq(validateSiteMessage({katinetSite:1,nonce:"n1",id:"a",method:"requestAccounts"},"n1").ok,true);
eq(validateSiteMessage({katinetSite:1,nonce:"bad",id:"a",method:"requestAccounts"},"n1").ok,false);
eq(validateSiteMessage({katinetSite:1,nonce:"n1",id:"a",method:"stealSeed"},"n1").ok,false);
eq(validateSiteMessage({katinetSite:1,nonce:"n1",id:"a",method:"requestSign",params:{to:"bc1x",amount:"1"}},"n1").ok,false);
eq(validateSiteMessage({katinetSite:1,nonce:"n1",id:"a",method:"requestSign",params:{to:"tkat1abc",amount:"1.5"}},"n1").ok,true);
eq(validateSiteMessage({katinetSite:1,nonce:"n1",id:"a",method:"requestAccounts",params:{preferredWallet:"web"}},"n1").ok,true);
eq(validateSiteMessage({katinetSite:1,nonce:"n1",id:"a",method:"requestAccounts",params:{preferredWallet:"evil"}},"n1").ok,false);
eq(validateSiteMessage({katinetSite:1,nonce:"n1",id:"a",method:"getLiveData",params:{kind:"katex"}},"n1").ok,true);
eq(validateSiteMessage({katinetSite:1,nonce:"n1",id:"a",method:"getLiveData",params:{kind:"../admin"}},"n1").ok,false);
{ const doc=siteDoc("<html><head><title>x</title></head><body>hi</body></html>","nonce123");
  assert.ok(doc.includes("window.katordinals"),"provider injected"); n++;
  assert.ok(doc.includes("isKatordinalsWallet:true"),"provider flag"); n++;
  assert.ok(doc.includes("requestAccounts"),"requestAccounts"); n++;
  assert.ok(doc.includes("connect-src 'none'"),"site CSP kept"); n++;
  assert.ok(!doc.includes("seed"),"no seed in bridge doc"); n++; }
for (const x of ["connectModal","connectWeb","connectExt","Connect Web Wallet",
  "Connect Extension Wallet","sitePending","finishSiteConnect",
  "connects automatically once unlocked"])
  { assert.ok(html.includes(x), "missing connect flow " + x); n++; }
assert.ok(!html.includes('showHomeKeepBadge();biRefreshHome()'),
  "Web Wallet button must not hide the site"); n++;

/* extension clean slate (Ivan 2026-12-30: examples he never asked for) */
{ const dirty={devMode:true,
    local:{"local-example-tool":{name:"Example Tool",version:"1.0.0",desc:"demo",permissions:["panel"]},
      "local-orphan":{name:"Orphan",version:"1.0.0",permissions:["panel"]},
      "local-kat-wallet":{name:"KAT Wallet",version:"0.4.0",kind:"kat-wallet",permissions:["panel"]},
      "local-my-tool":{name:"My Tool",version:"1.0.0",permissions:["panel"]}},
    installed:{"local-example-tool":{enabled:true,permissions:["panel"]},
      "local-kat-wallet":{enabled:true,permissions:["panel"]},
      "local-my-tool":{enabled:true,permissions:["panel"]},
      "kat-wallet":{enabled:true,permissions:["panel"]}}};
  const clean=KatExt.sanitizeExtState(dirty);
  eq(Object.keys(clean.local).sort().join(","),"local-kat-wallet,local-my-tool");
  eq(!!clean.installed["local-example-tool"],false);
  eq(!!clean.installed["kat-wallet"],false); /* legacy prepped catalog dropped */
  const wiped=KatExt.extRemoveAll(clean);
  eq(Object.keys(wiped.installed).length+Object.keys(wiped.local).length,0);
  eq(wiped.devMode,true); }
for (const x of ["extRemoveAll","Remove ALL extensions","already clean"])
  { assert.ok(html.includes(x), "missing clean-slate " + x); n++; }

eq(deepLinkSite("?open=katex.exchange"),"katex.exchange");
eq(deepLinkSite("?open=katexswap.exchange"),"katexswap.exchange");
eq(deepLinkSite("?open=evil.example"),null);
eq(deepLinkSite(""),null);
for (const x of ["siteConnected.which===\"ext\")siteConnected=null","ewView(\"ewViewSend\")"])
  { assert.ok(html.includes(x), "missing session/prefill " + x); n++; }
/* Extension Wallet onboarding (Ivan 2026-12-10, fixed 2026-12-30):
   Create/Import -> 12/24 -> words once -> "I've saved these" -> words
   disappear from DOM -> confirm exactly 3 random positions ->
   password + confirm -> straight in. Same sequence as Web Wallet. */
{ const setup = html.slice(html.indexOf('id="ewSetup"'), html.indexOf('id="ewMain"'));
  const order = ['data-ewwc="12"', 'data-ewwc="24"', 'id="ewWordList"',
    'id="ewSavedBtn">I\'ve saved these', 'id="ewStepConfirm"',
    "enter these 3 words", 'id="ewConfirmBtn"',
    'id="ewStepPassword"', 'id="ewPw1"', 'id="ewPw2"', 'id="ewSaveBtn"'];
  let at = -1;
  for (const x of order) { const i = setup.indexOf(x);
    assert.ok(i > at, "ew onboarding out of order/missing: " + x); at = i; n++; }
  assert.ok(!setup.includes("ewGenOut") && !html.includes("ewGenBtn"),
    "old one-screen generate+save flow must be gone"); n++;
  /* password fields live only in the password step, not beside words */
  assert.ok(setup.indexOf('id="ewPw1"') > setup.indexOf('id="ewStepPassword"')); n++;
  const ewJs = html.slice(html.indexOf("standalone extension wallet actions"),
    html.indexOf('$("ewLockBtn")'));
  const saved = ewJs.slice(ewJs.indexOf('$("ewSavedBtn")'),
    ewJs.indexOf('$("ewConfirmBtn")'));
  assert.ok(saved.indexOf("ewClearWordsDom()") >= 0 &&
    saved.indexOf("ewClearWordsDom()") < saved.indexOf("pickConfirmPositions(words.length,3)"),
    "words must leave DOM before confirm positions are picked"); n++;
  assert.ok(ewJs.includes('$("ewWordList").innerHTML=""'),
    "word list DOM must be emptied, not just hidden"); n++;
  assert.ok(ewJs.includes("ewConfirmPos.length!==3") &&
    ewJs.includes("checkConfirmWords(ewGenMnemonic,ewConfirmPos,answers)")); n++;
  /* password step reachable only from confirm (create) or import */
  eq((ewJs.match(/ewStep\("ewStepPassword"\)/g) || []).length, 2);
  /* save is fail-closed until confirm/import completed */
  assert.ok(ewJs.includes("if(!ewConfirmed||!ewPendingMnemonic)")); n++;
  assert.ok(!ewJs.includes("ewGenMnemonic||"),
    "save must not bypass confirm via generated words"); n++;
  /* functional: exactly 3 distinct in-range positions, 12 and 24 words */
  for (const wc of [12, 24]) {
    const m = KatWallet.generateMnemonic(wc), words = m.split(" ");
    eq(words.length, wc);
    for (let t = 0; t < 25; t++) {
      const pos = KatWallet.pickConfirmPositions(wc, 3);
      eq(pos.length, 3); eq(new Set(pos).size, 3);
      assert.ok(pos.every(p => p >= 0 && p < wc)); n++;
      eq(KatWallet.checkConfirmWords(m, pos, pos.map(p => words[p])), true);
      eq(KatWallet.checkConfirmWords(m, pos, ["wrongword", "wrongword", "wrongword"]), false);
    }
  } }

/* KATINET windows only (Ivan 2026-12-30): new window never opens
   another browser — internal windows, Ctrl+N, popup/link routing,
   app-mode launchers, Android/Tauri denial. */
for (const x of ["newWindowBtn","function newWindow(","function switchWindow(",
  "function closeWindow(","kati.windows","window.open=function",
  "only want katinternet windows","no other browser",
  'k==="n"',"auxclick"])
  { assert.ok(html.includes(x), "missing KATINET-window " + x); n++; }
{ const winC2 = fs.readFileSync(__dirname + "/../installers/windows/katinet.c", "utf8");
  assert.ok(winC2.includes("run_native_window")
    && winC2.includes("CreateCoreWebView2EnvironmentWithOptions")
    && winC2.includes("KATINETWindow")
    && winC2.includes("put_Handled")
    && winC2.includes("add_NewWindowRequested")
    && winC2.includes("add_NavigationStarting"),
    "windows NATIVE KATINET window missing (Ivan: own browser native)"); n++;
  assert.ok(winC2.includes("FALLBACK ONLY"),
    "app-mode must be fallback only, native window is the real path"); n++;
  assert.ok(!winC2.includes('ShellExecuteA(NULL, "open", url, NULL, NULL, SW_SHOWNORMAL);\n    for'),
    "windows must not open default browser as the primary path"); n++; }
{ const piPy2 = fs.readFileSync(__dirname + "/../installers/pi/katinet-server.py", "utf8");
  assert.ok(piPy2.includes("open_katinet_window") && piPy2.includes("--app={url}"),
    "pi app-mode window missing"); n++; }
{ const andJava2 = fs.readFileSync(__dirname +
    "/../installers/android/app/src/main/java/com/rtbnxh/katinet/MainActivity.java", "utf8");
  assert.ok(andJava2.includes("setSupportMultipleWindows(false)")
    && andJava2.includes("onCreateWindow")
    && andJava2.includes("shouldOverrideUrlLoading"),
    "android window denial missing"); n++; }
{ const tauriLib = fs.readFileSync(__dirname + "/../src-tauri/src/lib.rs", "utf8");
  assert.ok(tauriLib.includes("on_new_window")
    && tauriLib.includes("NewWindowResponse::Deny"),
    "tauri new-window denial missing"); n++; }

{ /* Mobile header declutter (Ivan 2026-12-30): secondary controls behind ⋯ */
  assert.ok(html.includes('id="moreBtn"'), "mobile more button missing"); n++;
  assert.ok(html.includes("header.moreOpen #joinBtn"), "more sheet must reveal Join"); n++;
  assert.ok(html.includes("#fwd,#reload,#home,#infoBtn,#badge"), "secondary controls hidden on mobile"); n++;
  assert.ok(html.includes("#moreBtn{display:none}"), "more button desktop-hidden"); n++; }

/* shortcut square cards (Ivan 2026-12-30) */
eq(shortcutNormalize(START).length, START.length);
eq(shortcutNormalize([["a.collection","C"],["a.collection","dup"],["b.app",""],["c.wtf","W"],["evil.com","x"],[42,"x"],"junk"]),
   [{name:"a.collection",desc:"C"},{name:"b.app",desc:""},{name:"c.wtf",desc:"W"}]);
eq(shortcutNormalize("nope"), []);
eq(shortcutNormalize(Array.from({length:30},(_,i)=>["n"+i+".kat",""])).length, 24);
for (const x of ["scCard","aspect-ratio:1/1","scPrev","scRemove","Add shortcut","scForm","scReset","katinetShortcutsV1","Loading preview","Gateways disagree"])
  { assert.ok(html.includes(x), "missing shortcut card " + x); n++; }

console.log("KATI tests PASS", n + "/" + n);
