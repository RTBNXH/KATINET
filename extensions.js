"use strict";
/* KATINET-native extensions (Ivan 2026-12-29): extensions install INSIDE
 * KATINET — no Chrome/Brave load-unpacked needed. Honest sandbox model:
 * an extension is a first-party catalog entry whose UI runs in a sandboxed
 * iframe (allow-scripts only, CSP connect-src 'none', opaque origin: no
 * network, no storage, no parent DOM). It can only talk to KATINET through
 * the postMessage bridge below, every call is permission-gated, and account
 * sharing / signing always needs a fresh user approval in KATINET itself.
 * Sandboxed extension code never sees a seed, password, or vault.
 * NOTHING is preinstalled (Ivan 2026-12-29): the Extensions tab starts
 * empty and the user imports an extension folder via Load unpacked.
 * If that folder is the KAT wallet extension, KATINET opens its native
 * wallet panel (own encrypted vault, separate from the Web Wallet).
 * Other unpacked code runs only in the sandboxed iframe. */
const EXT_CATALOG=[]; /* empty on purpose: no preinstalled/prepped wallets */
function isKatWalletManifest(manifest){
  if(!manifest||typeof manifest!=="object")return false;
  if(manifest.katinetKind==="kat-wallet")return true;
  const text=String(manifest.name||"")+" "+String(manifest.description||"");
  return /\b(katordinals|killah audio tools|kat)\b[^.]*\bwallet\b/i.test(text)||
    /\bwallet\b[^.]*\b(katordinals|killah audio tools|kat)\b/i.test(text);
}
const EXT_PERMISSION_TEXT={
 "account":"See your KAT receive address (only after you approve each connect)",
 "balance":"See your spendable testnet KAT balance",
 "sign-request":"Ask you to review a send (you confirm in the Web Wallet — it can never sign by itself)",
 "panel":"Show its panel in the KATINET sidebar",
};
const EXT_BRIDGE_METHODS=["ready","getAccount","getBalance","requestSign","openWebWallet"];
function extCatalogEntry(id){return EXT_CATALOG.find(e=>e.id===id)||null}
/* Stored state shape: {installed:{id:{version,enabled,permissions:[],installedAt}}} */
function sanitizeExtState(raw){
  const out={installed:{},local:{},devMode:false};
  if(!raw||typeof raw!=="object")return out;
  out.devMode=raw.devMode===true;
  if(raw.local&&typeof raw.local==="object"){
    for(const id of Object.keys(raw.local)){
      const e=raw.local[id];
      if(!e||typeof e!=="object"||typeof e.name!=="string"||!e.name)continue;
      if(!/^local-[a-z0-9-]{1,48}$/.test(id))continue;
      const perms=(Array.isArray(e.permissions)?e.permissions:[])
        .filter(p=>["account","balance","sign-request","panel"].includes(p));
      if(!perms.includes("panel"))perms.push("panel");
      out.local[id]={id,name:e.name.slice(0,60),
        version:/^\d+(\.\d+){0,3}$/.test(e.version)?e.version:"0.0.1",
        icon:String(e.icon||e.name[0]||"E").slice(0,2).toUpperCase(),
        desc:String(e.desc||"").slice(0,240),permissions:perms,local:true,
        kind:e.kind==="kat-wallet"?"kat-wallet":null,
        entryHtml:typeof e.entryHtml==="string"?e.entryHtml.slice(0,120):null,
        html:typeof e.html==="string"&&e.html.length<=262144?e.html:null};
    }
  }
  /* Clean slate (Ivan 2026-12-30): example/demo/sample entries he never
   * asked for are purged on read, and so is any local entry with no
   * installed record (leftover from an old build/test import). Only
   * extensions the user actually imported AND installed survive. The
   * KAT wallet entry is never purged by name. */
  for(const id of Object.keys(out.local)){
    const e=out.local[id];
    const junk=/^local-(example|demo|sample|placeholder|test-extension)\b/.test(id)||
      /\b(example|demo|sample|placeholder)\b/i.test(e.name+" "+(e.desc||""));
    if(junk&&e.kind!=="kat-wallet")delete out.local[id];
  }
  if(!raw.installed||typeof raw.installed!=="object"){out.local={};return out}
  for(const id of Object.keys(raw.installed)){
    const entry=extCatalogEntry(id)||out.local[id]; if(!entry)continue;
    const rec=raw.installed[id]; if(!rec||typeof rec!=="object")continue;
    const perms=Array.isArray(rec.permissions)
      ?rec.permissions.filter(p=>entry.permissions.includes(p)):[];
    out.installed[id]={version:typeof rec.version==="string"&&/^\d+(\.\d+){0,3}$/.test(rec.version)?rec.version:entry.version,
      enabled:rec.enabled===true,permissions:perms,
      installedAt:typeof rec.installedAt==="number"?rec.installedAt:0,
      allowPrivate:rec.allowPrivate===true,allowSearch:rec.allowSearch===true,pinned:rec.pinned===true,
      updateVersion:typeof rec.updateVersion==="string"&&/^\d+(\.\d+){0,3}$/.test(rec.updateVersion)?rec.updateVersion:null};
  }
  for(const id of Object.keys(out.local))
    if(!out.installed[id])delete out.local[id]; /* orphan leftover: purge */
  return out;
}
/* Remove every extension at once (Ivan 2026-12-30 clean slate). Wallet
 * vaults are NOT touched: removing the KAT wallet extension entry only
 * removes its panel; its encrypted vault stays until the user wipes it
 * in the wallet itself, and re-importing the folder restores the panel. */
function extRemoveAll(state){
  const s=sanitizeExtState(state);
  return{installed:{},local:{},devMode:s.devMode};
}
function extAllEntries(state){
  const s=sanitizeExtState(state);
  return Object.values(s.local);
}
function extEntry(state,id){
  return extCatalogEntry(id)||sanitizeExtState(state).local[id]||null;
}
function extInstall(state,id,grantedPermissions,now,localEntry){
  const s=sanitizeExtState(state);
  if(localEntry&&localEntry.id===id&&localEntry.local)s.local[id]=localEntry;
  const entry=extCatalogEntry(id)||s.local[id]; if(!entry)return null;
  const perms=(grantedPermissions||[]).filter(p=>entry.permissions.includes(p));
  if(!perms.length)return null; /* install needs at least one granted permission */
  const prev=s.installed[id]||{};
  s.installed[id]={version:entry.version,enabled:true,permissions:perms,
    installedAt:typeof now==="number"?now:Date.now(),
    allowPrivate:prev.allowPrivate===true,allowSearch:prev.allowSearch===true,
    updateVersion:null};
  return s;
}
function extSetEnabled(state,id,enabled){
  const s=sanitizeExtState(state);
  if(!s.installed[id])return null;
  s.installed[id].enabled=enabled===true; return s;
}
function extRemove(state,id){
  const s=sanitizeExtState(state);
  if(!s.installed[id])return null;
  delete s.installed[id]; delete s.local[id]; return s;
}
function extSetFlag(state,id,flag,value){
  const s=sanitizeExtState(state);
  if(!s.installed[id]||!["allowPrivate","allowSearch","pinned"].includes(flag))return null;
  s.installed[id][flag]=value===true; return s;
}
function extRevokePermission(state,id,perm){
  const s=sanitizeExtState(state);
  if(!s.installed[id])return null;
  s.installed[id].permissions=s.installed[id].permissions.filter(p=>p!==perm);
  return s;
}
function extCan(state,id,perm){ /* bridge gate: installed + enabled + permission */
  const s=sanitizeExtState(state),rec=s.installed[id];
  return !!(rec&&rec.enabled&&rec.permissions.includes(perm));
}
function extEnabledCount(state){
  const s=sanitizeExtState(state);
  return Object.values(s.installed).filter(r=>r.enabled).length;
}
/* Bridge messages from the sandboxed extension iframe. Strict schema:
 * {katinetExt:1, nonce, id, method, params}. Anything else is rejected. */
function validateBridgeMessage(msg,nonce){
  if(!msg||typeof msg!=="object")return{ok:false,error:"not an object"};
  if(msg.katinetExt!==1)return{ok:false,error:"bad envelope"};
  if(typeof nonce!=="string"||!nonce||msg.nonce!==nonce)
    return{ok:false,error:"bad nonce"};
  if(typeof msg.id!=="string"||!msg.id||msg.id.length>64)
    return{ok:false,error:"bad id"};
  if(!EXT_BRIDGE_METHODS.includes(msg.method))
    return{ok:false,error:"unknown method"};
  const params=msg.params&&typeof msg.params==="object"?msg.params:{};
  if(JSON.stringify(params).length>2000)return{ok:false,error:"params too large"};
  if(msg.method==="requestSign"){
    const to=params.to,amount=params.amount;
    if(typeof to!=="string"||!/^tkat1[0-9a-z]{20,80}$/.test(to))
      return{ok:false,error:"bad recipient"};
    if(typeof amount!=="string"||!/^\d+(\.\d{1,8})?$/.test(amount)||Number(amount)<=0)
      return{ok:false,error:"bad amount"};
    return{ok:true,method:msg.method,id:msg.id,params:{to,amount}};
  }
  return{ok:true,method:msg.method,id:msg.id,params:{}};
}
/* The KAT Wallet extension UI, run inside the sandbox iframe. It holds no
 * keys and makes no network calls; every action is a bridge request that
 * KATINET may approve or deny. */
function extRuntimeDoc(nonce){
  const safeNonce=String(nonce).replace(/[^a-zA-Z0-9-]/g,"");
  return "<!doctype html><html><head><meta charset=utf-8>"+
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'\">"+
  "<style>body{margin:0;background:#0b0b14;color:#f2f2f5;font-family:system-ui,Arial,sans-serif;padding:16px}"+
  "h3{margin:0 0 4px}.sub{color:#9b9ba6;font-size:12px;margin:0 0 14px}"+
  "button{width:100%;background:#fff;color:#000;border:0;border-radius:12px;padding:12px;font-weight:800;margin:6px 0;cursor:pointer}"+
  "button.ghost{background:transparent;color:#f2f2f5;border:1px solid #33334a}"+
  "input{width:100%;box-sizing:border-box;background:#0a0a12;color:#f2f2f5;border:1px solid #33334a;border-radius:10px;padding:11px;margin:5px 0}"+
  ".addr{word-break:break-all;font-size:12px;color:#35d6ff}.bal{font-size:26px;font-weight:800}"+
  "#msg{font-size:13px;color:#ffb703;min-height:18px}</style></head><body>"+
  "<h3>KAT Wallet</h3><p class=sub>Extension inside KATINET · testnet · sandboxed, no keys in here</p>"+
  "<div id=acct style=display:none><p class=addr id=addr></p><p class=bal id=bal></p></div>"+
  "<button id=connect>Connect to KATINET wallet</button>"+
  "<button id=refresh class=ghost style=display:none>Refresh balance</button>"+
  "<div id=sendBox style=display:none><input id=to placeholder=\"Recipient tkat1…\" autocomplete=off>"+
  "<input id=amt placeholder=\"Amount KAT\" inputmode=decimal>"+
  "<button id=send>Request send (you approve in KATINET)</button></div>"+
  "<button id=openWallet class=ghost>Open Web Wallet</button>"+
  "<p id=msg></p>"+
  "<script>\"use strict\";var NONCE=\""+safeNonce+"\",seq=0,pending={};"+
  "function call(method,params){return new Promise(function(res){var id=\"r\"+(++seq);"+
  "pending[id]=res;parent.postMessage({katinetExt:1,nonce:NONCE,id:id,method:method,params:params||{}},\"*\");"+
  "setTimeout(function(){if(pending[id]){delete pending[id];res({ok:false,error:\"no answer from KATINET\"})}},120000)})}"+
  "addEventListener(\"message\",function(e){var m=e.data;if(!m||m.katinetReply!==1)return;"+
  "var res=pending[m.id];if(res){delete pending[m.id];res(m)}});"+
  "var $=function(id){return document.getElementById(id)};"+
  "function show(t){$(\"msg\").textContent=t||\"\"}"+
  "$(\"connect\").onclick=function(){show(\"Waiting for your approval in KATINET…\");"+
  "call(\"getAccount\").then(function(r){if(r.ok){$(\"acct\").style.display=\"block\";"+
  "$(\"addr\").textContent=r.result.address;$(\"connect\").style.display=\"none\";"+
  "$(\"refresh\").style.display=\"block\";$(\"sendBox\").style.display=\"block\";show(\"\");refresh()}"+
  "else show(r.error||\"Connect declined.\")})};"+
  "function refresh(){call(\"getBalance\").then(function(r){$(\"bal\").textContent="+
  "r.ok?r.result.balanceText:\"balance unknown\";if(!r.ok)show(r.error||\"\")})}"+
  "$(\"refresh\").onclick=refresh;"+
  "$(\"send\").onclick=function(){show(\"Waiting for your approval in KATINET…\");"+
  "call(\"requestSign\",{to:$(\"to\").value.trim(),amount:$(\"amt\").value.trim()}).then(function(r){"+
  "show(r.ok?\"Approved — finish the send in the Web Wallet review.\":(r.error||\"Request declined.\"))})};"+
  "$(\"openWallet\").onclick=function(){call(\"openWebWallet\")};"+
  "call(\"ready\");<\/script></body></html>";
}
const KatExt={EXT_CATALOG,isKatWalletManifest,EXT_PERMISSION_TEXT,EXT_BRIDGE_METHODS,extCatalogEntry,
  sanitizeExtState,extInstall,extSetEnabled,extRemove,extRemoveAll,extRevokePermission,
  extCan,extEnabledCount,extAllEntries,extEntry,extSetFlag,validateBridgeMessage,extRuntimeDoc};
if(typeof module!=="undefined"&&module.exports)module.exports=KatExt;
if(typeof window!=="undefined")window.KatExt=KatExt;

/* ---- Extensions manager v2 (Ivan 2026-12-29, Opera-style clean-room) ----
 * Load unpacked (extension folder only, manifest.json inside), Pack export,
 * filters, developer mode, private/search access flags. Arbitrary unpacked
 * code runs ONLY in the sandboxed iframe (allow-scripts, CSP connect-src
 * 'none', opaque origin): no keys, no network, no storage, bridge-only. */
const EXT_ALL_PERMISSIONS=["account","balance","sign-request","panel"];
function extVersionCmp(a,b){const pa=String(a||"0").split(".").map(x=>parseInt(x,10)||0),
  pb=String(b||"0").split(".").map(x=>parseInt(x,10)||0);
  for(let i=0;i<Math.max(pa.length,pb.length);i++){const d=(pa[i]||0)-(pb[i]||0);if(d)return d<0?-1:1}return 0}
function extSlug(name){return String(name||"").toLowerCase().replace(/[^a-z0-9]+/g,"-")
  .replace(/^-+|-+$/g,"").slice(0,40)||"extension"}
/* Validate an unpacked manifest (KATINET format or Chrome MV3-ish).
 * Returns {ok, entry} or {ok:false,error}. Permissions are mapped onto the
 * KATINET bridge set; anything else is dropped and reported, never granted. */
function validateExtManifest(manifest,files){
  if(!manifest||typeof manifest!=="object")return{ok:false,error:"manifest.json is not an object"};
  const name=typeof manifest.name==="string"?manifest.name.trim():"";
  if(!name||name.length>60||name.startsWith("__MSG_"))
    return{ok:false,error:"manifest name missing or invalid"};
  const version=String(manifest.version||"").trim();
  if(!/^\d+(\.\d+){0,3}$/.test(version))return{ok:false,error:"manifest version invalid (use 1.0.0 style)"};
  const desc=typeof manifest.description==="string"?manifest.description.slice(0,240):"";
  const rawPerms=[...(Array.isArray(manifest.permissions)?manifest.permissions:[]),
    ...(Array.isArray(manifest.katinetPermissions)?manifest.katinetPermissions:[])];
  const perms=[],dropped=[];
  for(const p of rawPerms){const s=String(p);
    if(EXT_ALL_PERMISSIONS.includes(s)){if(!perms.includes(s))perms.push(s)}
    else if(!dropped.includes(s))dropped.push(s)}
  if(!perms.includes("panel"))perms.push("panel");
  let entryHtml=null;
  const wanted=[manifest.katinetEntry,manifest.action&&manifest.action.default_popup,
    manifest.browser_action&&manifest.browser_action.default_popup,"popup.html","index.html"]
    .filter(x=>typeof x==="string"&&x);
  const fileNames=files?Object.keys(files):[];
  for(const w of wanted){const hit=fileNames.find(f=>f===w||f.endsWith("/"+w));
    if(hit){entryHtml=hit;break}}
  const id="local-"+extSlug(manifest.katinetId||name);
  const kind=isKatWalletManifest(manifest)?"kat-wallet":null;
  if(kind)for(const p of EXT_ALL_PERMISSIONS)if(!perms.includes(p))perms.push(p);
  return{ok:true,droppedPermissions:dropped,entry:{id,name,version,
    icon:(name[0]||"E").toUpperCase(),desc:desc||"Unpacked extension (local, sandboxed).",
    permissions:perms,local:true,kind,entryHtml}};
}
/* Pack: export an installed/local extension as a portable JSON bundle.
 * Never includes keys/vaults/permissions grants. */
function packExtension(entry,files){
  if(!entry||!entry.id)return null;
  return{katinetExtPack:1,packedAt:new Date().toISOString(),
    manifest:{name:entry.name,version:entry.version,description:entry.desc||"",
      katinetId:entry.id.replace(/^local-/,""),katinetPermissions:entry.permissions,
      katinetEntry:entry.entryHtml||"popup.html",katinetKind:entry.kind||undefined},
    files:files||{}};
}
function validateExtPack(pack){
  if(!pack||pack.katinetExtPack!==1)return{ok:false,error:"not a KATINET extension pack"};
  return validateExtManifest(pack.manifest,pack.files||{});
}
/* Update check: catalog entries compare against bundled catalog version;
 * local entries compare against a newer manifest the user loads. Honest:
 * no network catalog exists yet, so "up to date" means bundled/latest loaded. */
function extUpdateCheck(state){
  const s=sanitizeExtState(state),out={};
  for(const id of Object.keys(s.installed)){
    const rec=s.installed[id],cat=extCatalogEntry(id);
    if(cat)out[id]={updateAvailable:extVersionCmp(rec.version,cat.version)<0,
      current:rec.version,latest:cat.version};
    else out[id]={updateAvailable:!!rec.updateVersion&&
      extVersionCmp(rec.version,rec.updateVersion)<0,
      current:rec.version,latest:rec.updateVersion||rec.version};
  }
  return out;
}
const EXT_FILTERS=["all","updates","development","enabled","disabled"];
function extFilterList(entries,state,filter,query){
  const s=sanitizeExtState(state),updates=extUpdateCheck(s);
  const q=String(query||"").trim().toLowerCase();
  return (entries||[]).filter(e=>{
    const rec=s.installed[e.id];
    if(q&&!(e.name+" "+(e.desc||"")).toLowerCase().includes(q))return false;
    if(filter==="enabled")return !!(rec&&rec.enabled);
    if(filter==="disabled")return !!(rec&&!rec.enabled);
    if(filter==="development")return !!e.local;
    if(filter==="updates")return !!(rec&&updates[e.id]&&updates[e.id].updateAvailable);
    return true;
  });
}
const EXT_SHORTCUTS=[
 {keys:"Ctrl/Cmd + K",action:"Focus KATINET address bar"},
 {keys:"Ctrl/Cmd + Shift + E",action:"Open Extensions manager"},
 {keys:"Ctrl/Cmd + Shift + W",action:"Open Web Wallet"},
 {keys:"Esc",action:"Close open panel / dropdown"},
];
Object.assign(KatExt,{EXT_ALL_PERMISSIONS,EXT_FILTERS,EXT_SHORTCUTS,extVersionCmp,
  extSlug,validateExtManifest,packExtension,validateExtPack,extUpdateCheck,extFilterList});
/* Wrap unpacked extension HTML in the sandbox: CSP no-network injected,
 * bridge helper exposed as window.katinet.call(method,params). The code
 * itself is untrusted — opaque origin, no storage, no parent DOM. */
function extSandboxDoc(html,nonce){
  const safeNonce=String(nonce).replace(/[^a-zA-Z0-9-]/g,"");
  const csp="<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'\">";
  const bridge="<script>\"use strict\";var __n=\""+safeNonce+"\",__s=0,__p={};"+
   "window.katinet={call:function(m,params){return new Promise(function(res){var id=\"r\"+(++__s);__p[id]=res;"+
   "parent.postMessage({katinetExt:1,nonce:__n,id:id,method:m,params:params||{}},\"*\");"+
   "setTimeout(function(){if(__p[id]){delete __p[id];res({ok:false,error:\"no answer\"})}},120000)})}};"+
   "addEventListener(\"message\",function(e){var m=e.data;if(!m||m.katinetReply!==1)return;"+
   "var r=__p[m.id];if(r){delete __p[m.id];r(m)}});<\/script>";
  let doc=String(html||"").slice(0,262144);
  if(/<head[^>]*>/i.test(doc))doc=doc.replace(/<head[^>]*>/i,m=>m+csp+bridge);
  else doc="<!doctype html><html><head><meta charset=utf-8>"+csp+bridge+"</head><body>"+doc+"</body></html>";
  return doc;
}
KatExt.extSandboxDoc=extSandboxDoc;
