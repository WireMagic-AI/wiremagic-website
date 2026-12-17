/** @file desktop-login.test — Exercise the account tab without sending any credentials. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const script = readFileSync(new URL("../assets/desktop-login.js", import.meta.url), "utf8");
const analytics = readFileSync(new URL("../assets/analytics.js", import.meta.url), "utf8");
const google = "https://api.wiremagic.ai/billing/account/google/start?return=%2Faccount%2F";
const api = "https://api.wiremagic.ai";
const challenge = "C".repeat(42)+"A", state="S".repeat(42)+"w", code="K".repeat(42)+"k";
const begin = "#desktop-google-v1=" + challenge+"."+state+".52341";
const account = { id:"acct_1", email:"user@example.test" };

function load(hash, storage=new Map(), search="", response=async()=>({ok:true,json:async()=>({code})})) {
  const links=[], calls=[], actions={};
  const fields = {};
  const window={
    location:{origin:"https://wiremagic.ai",pathname:"/account/",search,hash,replace:to=>links.push(to)},
    sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    addEventListener:(k,v)=>actions[k]=v,
    setTimeout,clearTimeout
  };
  window.top=window;
  const context=vm.createContext({window, AbortController, history:{replaceState(){window.location.hash="";}},
    fetch: async (...args)=>{calls.push(args);return response();}});
  vm.runInContext(script,context);
  if(window.WireMagicPrivateAccountFlow) {
    vm.runInContext(analytics,context);
    assert.equal(window.WireMagicAnalytics,undefined);
  }
  const panel={querySelector:selector=>fields[selector]??=({
    addEventListener:(key,callback)=>{actions[selector]=callback;},focus:()=>{}
  })};
  let shown=0;
  const connect=overrides=>window.WireMagicDesktopLogin?.connect({
    page:{querySelector:()=>panel},api,google,text:s=>s,show:()=>shown++,...overrides
  });
  return {window,storage,connect,links,calls,actions,fields,shown:()=>shown};
}
test("only the original account tab can ask for a single explicit authorization",async()=>{
  const first=load(begin);
  assert.equal(first.window.location.hash,"");
  first.connect().start();
  assert.deepEqual(first.links,[google]);
  assert.equal(first.storage.size,1);
  const second=load("",first.storage);
  assert.equal(second.storage.size,0);
  const flow=second.connect();
  flow.start();
  assert.equal(flow.confirm(account),true);
  assert.equal(second.shown(),1);
  assert.equal(second.calls.length,0);
  await Promise.all([second.actions["[data-desktop-confirm]"](),second.actions["[data-desktop-confirm]"]()]);
  assert.equal(second.calls.length,1);
  const [url,request]=second.calls[0];
  assert.equal(url,api+"/billing/account/desktop/authorize");
  assert.equal(request.redirect,"error");
  assert.equal(request.credentials,"include");
  assert.equal(request.headers["X-WireMagic-Action"],"desktop-authorize");
  assert.deepEqual(JSON.parse(request.body),{challenge,state,accountId:account.id,email:account.email});
  assert.deepEqual(second.links,["http://127.0.0.1:52341/complete#"+code+"."+state]);
  assert.equal(second.storage.size,0);
});
test("pending requires binding and never silently continues with the old account",()=>{
  const first=load(begin);
  first.connect().start();
  const next=load("",first.storage,"?google=pending");
  assert.equal(next.connect().confirm(account),false);
  assert.equal(next.shown(),0);
  assert.equal(next.window.WireMagicDesktopLogin.remember(),true);
  const returned=load("",next.storage);
  assert.equal(returned.connect().confirm(account),true);
  returned.actions["[data-desktop-cancel]"]();
  assert.deepEqual(returned.links,["/account/"]);
  assert.equal(returned.storage.size,0);
});
test("unrelated, expired, error and malformed requests never create a grant",()=>{
  for(const hash of ["","#devices",begin+"#extra",begin.replace("52341","65536"),begin.replace("52341","999"),
      begin.replace("52341","00080"),begin.replace("52341","9001@bad"),begin+"?remote=yes"]){
    const page=load(hash);
    assert.equal(page.connect(),undefined);
    assert.deepEqual(page.calls,[]);
  }
  const page=load(begin);
  page.connect().start();
  assert.equal(load("",page.storage,"?google=error").connect(),undefined);
  assert.equal(page.storage.size,0);
  assert.equal(load(begin).connect({api:"https://another.invalid"}),null);
  assert.equal(load(begin).connect({google:false}),null);
});
test("discard late approval after cancel or tab navigation",async()=>{
  for(const dismiss of [o=>o.actions["[data-desktop-cancel]"](),o=>o.actions.pagehide()]){
    let finish;
    const page=load(begin,new Map(),"",()=>new Promise(r=>{finish=r;}));
    page.connect().confirm(account);
    const waiting=page.actions["[data-desktop-confirm]"]();
    dismiss(page);
    finish({ok:true,json:async()=>({code})});
    await waiting;
    assert.ok(page.links.every(l=>l==="/account/"));
  }
});
test("reject changed identity and malformed or denied completion",async()=>{
  for(const result of [null,{ok:false},{ok:true,json:async()=>({code:"mismatch"})}]){
    const page=load(begin,new Map(),"",async()=>result);
    page.connect().confirm(account);
    if(!result)page.fields["[data-desktop-identity]"].textContent="another@example.test";
    await page.actions["[data-desktop-confirm]"]();
    assert.deepEqual(page.links,[]);
    assert.equal(page.fields["[data-desktop-confirm]"].disabled,true);
  }
});

test("analytics independently declines a desktop callback if the bootstrap is missing or blocked",()=>{
  const unavailable={getItem(){throw new Error("blocked");}};
  for (const [hash,sessionStorage] of [[begin,{getItem:()=>null}],["",{getItem:()=>"active"}],["",unavailable]]) {
    const window={location:{pathname:"/account/",hash},sessionStorage};
    vm.runInNewContext(analytics,{window});
    assert.equal(window.WireMagicAnalytics,undefined);
  }
  const broken=load("",{get(){throw new Error("denied");}});
  assert.equal(broken.window.WireMagicPrivateAccountFlow,true);
});

test("the desktop rollout enables Google on the account page only", () => {
  const site = readFileSync(new URL("../assets/site.js", import.meta.url), "utf8");
  const declarations = site.slice(0, site.indexOf("const purchaseMode ="));
  const enabled = (pathname, googleLoginEnabled) => vm.runInNewContext(
    declarations + "\ngoogleLoginEnabled",
    { window: { location: { pathname }, WIREMAGIC_SITE_CONFIG: { googleLoginEnabled } } }
  );
  assert.equal(enabled("/account/", true), true);
  assert.equal(enabled("/account/", false), false);
  assert.equal(enabled("/purchase/", true), false);
  assert.equal(enabled("/pricing/", true), false);
});
