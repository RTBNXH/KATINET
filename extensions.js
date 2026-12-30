"use strict";
/* KATINET-native extensions (Ivan 2026-12-29): extensions install INSIDE
 * KATINET — no Chrome/Brave load-unpacked needed. Honest sandbox model:
 * an extension is a first-party catalog entry whose UI runs in a sandboxed
 * iframe (allow-scripts only, CSP connect-src 'none', opaque origin: no
 * network, no storage, no parent DOM). It can only talk to KATINET through
 * the postMessage bridge below, every call is permission-gated, and account
 * sharing / signing always needs a fresh user approval in KATINET itself.
 * Extensions never see a seed, password, or vault — signing stays in the
 * built-in Web Wallet. Arbitrary third-party code is NOT executed: only
 * catalog entries shipped with KATINET can install (browser sandbox limit,
 * stated plainly in the UI). */
const EXT_CATALOG=[
 {id:"kat-wallet",name:"KAT Wallet",version:"1.0.0",icon:"K",
  desc:"Your KAT wallet inside KATINET: connect, see your receive address and balance, and request a send — you approve every request in KATINET, signing happens in the built-in Web Wallet.",
  permissions:["account","balance","sign-request","panel"]},
];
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
  const out={installed:{}};
  if(!raw||typeof raw!=="object"||!raw.installed||typeof raw.installed!=="object")return out;
  for(const id of Object.keys(raw.installed)){
    const entry=extCatalogEntry(id); if(!entry)continue; /* unknown ids dropped */
    const rec=raw.installed[id]; if(!rec||typeof rec!=="object")continue;
    const perms=Array.isArray(rec.permissions)
      ?rec.permissions.filter(p=>entry.permissions.includes(p)):[];
    out.installed[id]={version:entry.version,enabled:rec.enabled===true,
      permissions:perms,installedAt:typeof rec.installedAt==="number"?rec.installedAt:0};
  }
  return out;
}
function extInstall(state,id,grantedPermissions,now){
  const entry=extCatalogEntry(id); if(!entry)return null;
  const s=sanitizeExtState(state);
  const perms=(grantedPermissions||[]).filter(p=>entry.permissions.includes(p));
  if(!perms.length)return null; /* install needs at least one granted permission */
  s.installed[id]={version:entry.version,enabled:true,permissions:perms,
    installedAt:typeof now==="number"?now:Date.now()};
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
  delete s.installed[id]; return s;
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
const KatExt={EXT_CATALOG,EXT_PERMISSION_TEXT,EXT_BRIDGE_METHODS,extCatalogEntry,
  sanitizeExtState,extInstall,extSetEnabled,extRemove,extRevokePermission,
  extCan,extEnabledCount,validateBridgeMessage,extRuntimeDoc};
if(typeof module!=="undefined"&&module.exports)module.exports=KatExt;
if(typeof window!=="undefined")window.KatExt=KatExt;
