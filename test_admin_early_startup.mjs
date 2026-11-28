import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const read = name => fs.readFileSync(new URL(name, import.meta.url), 'utf8');
const html = read('index.html');
const app = read(html.match(/src="\.\/(admin-app\.[a-f0-9]+\.js)"/)[1]);
const a = app.indexOf('      async function performAdminOrderSnapshotFetchOnce(');
const b = app.indexOf('      async function fetchAdminOrdersFromGas(', a);
assert.ok(a > 0 && b > a);
const consumer = app.slice(a, b);
const ns = 'farm-order-fulfillment:sanheyuan:production';
const tokenKey = ns + ':admin-session-token', recordKey = ns + ':admin-persistent-session-v1';
const initial = {initialWorkspace:true, initialDeliveryRecovery:true, forceReload:true, networkRecovery:true};
const drain = async () => { for(let i=0;i<30;i++) await Promise.resolve(); };
function fixture(options = {}) {
  let now=200, timerId=0, fallback=0, accepted=0;
  const wall=1795885168000, timers=new Map(), listeners=new Map(), calls=[], crumbs=[];
  const storage=()=>{const m=new Map();return {m,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};};
  const local=storage(), tab=storage();
  const record={version:1,token:'synthetic-session',displayName:'Synthetic',expiresAt:wall+86400000,signedOut:false,...options.record};
  if(!options.noRecord)local.setItem(recordKey, JSON.stringify(record));
  if(options.legacy)tab.setItem(tokenKey,'synthetic-session');
  for(const [key,value] of Object.entries(options.tab||{}))tab.setItem(key,value);
  class Clock extends Date {static now(){return wall+now;}}
  const c={URLSearchParams,Date:Clock,crypto:webcrypto,AbortController,TextEncoder,Uint8Array,
    performance:{now:()=>now,timeOrigin:wall},navigator:{onLine:!options.offline,userAgent:'iPhone synthetic'},
    localStorage:local,sessionStorage:tab,location:{search:options.search||''},
    document:{hidden:!!options.hidden,documentElement:{dataset:{releaseVersion:'fixture'}},addEventListener(){},getElementById:()=>null},
    setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,at:now+ms});return id;},clearTimeout:id=>timers.delete(id),
    addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},
    removeEventListener:(name,fn)=>listeners.get(name)?.delete(fn),
    fetch:(url,opts)=>new Promise((resolve,reject)=>{
      const body=JSON.parse(opts.body);
      if(!body.action){resolve(new Response(JSON.stringify({ok:true})));return;}
      const call={url,opts,body,at:now,resolve,reject};calls.push(call);
      opts.signal?.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true});
    }),
  };
  c.window=c;vm.createContext(c);vm.runInContext(read('customer-config.js'),c);
  c.ORDER_SYSTEM_CONFIG={...c.ORDER_SYSTEM_CONFIG,...options.config,features:{...c.ORDER_SYSTEM_CONFIG.features,...options.features}};
  vm.runInContext(read('admin-session-storage.js'),c);
  vm.runInContext(read('admin-direct-response.js'),c);
  vm.runInContext(read('admin-diagnostics.js'),c);
  if(options.blockStorage)tab.getItem=()=>{throw Error('blocked');};
  vm.runInContext(read('admin-early-startup.js'),c);
  function attach() {
    c.AdminSessionStorage=c.createAdminSessionStorage({namespace:ns,temporary:tab,persistent:local});
    Object.assign(c,{ADMIN_LINE_SESSION_TOKEN_KEY:tokenKey,ADMIN_DISPLAY_NAME_KEY:ns+':admin-display-name',
      GAS_ORDERS_API_URL:c.ORDER_SYSTEM_CONFIG.gasApiUrl,ADMIN_READ_ORDERS_TIMEOUT_MS:60000,ADMIN_ORDER_SNAPSHOT_ATTEMPT_TIMEOUT_MS:20000,
      adminOrderMutationRevision:0,adminLoginOrderBootstrap:null,adminOrderSnapshotVersion:'',currentAdminName:'',adminLastOrderReadFailureMessage:'',
      getAdminOrderPageFilter:()=>({page:1}),createAdminDiagnosticRequestId:()=> 'adminReadOrderSnapshot_'+webcrypto.randomUUID().replaceAll('-',''),
      recordAdminReadBreadcrumb:(event,data)=>crumbs.push({event,...data}),
      fetchAdminRecoverableResponse:(url,opts,timeout,recovery)=>{fallback++;return c.AdminDirectResponse.request(opts,recovery.totalBudgetMs||timeout);},
      markAdminSessionVerified:()=>c.AdminDiagnostics.markFlow(c.adminStartupFlow,'auth_complete'),
      acceptAdminStartupWorkspace:async(payload,current)=>{if(!current())throw Error('ADMIN_STARTUP_CONTEXT_CHANGED');accepted++;return payload.orders;},
      clearAdminNetworkRecoveryPending(){},setAdminStatusPanelVisible(){},updateAdminRefreshMeta(){},setAdminNetworkRecoveryPending(){},
      clearAdminOrderSnapshotSessionCache(){},setAdminAuthRetryButtonMode(){},showAdminAuthOverlay(){},
      classifyAdminReadFrontendError:()=>({event:'FETCH_FAILURE',stage:'FRONTEND_FETCH'}),
      normalizeAdminReadErrorCode:e=>e,isAdminNetworkRecoveryError:e=>['NETWORK_ERROR','GAS_TIMEOUT'].includes(e.message),
      getAdminOrderReadFailureMessage:e=>e.message,
    });
    vm.runInContext(consumer,c);
  }
  function reply(index=0,body={ok:true,action:'adminReadOrderSnapshot',orders:[{orderNo:'SYNTHETIC-001'}]},status=200) {
    calls[index].resolve(new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}}));
  }
  return {c,local,tab,calls,crumbs,timers,attach,reply,accepted:()=>accepted,fallback:()=>fallback,
    now:value=>{now=value;},
    advance:async value=>{now=value;for(const [id,t] of [...timers])if(t.at<=now){timers.delete(id);t.fn();}await drain();},
    event:(name,event={})=>{for(const fn of [...listeners.get(name)||[]])fn(event);},
    close:()=>c.AdminEarlyStartupRead?.cancel(),
    take:extra=>c.AdminEarlyStartupRead?.take({eligible:true,mutationRevision:0,token:'synthetic-session',...extra})??null,
    consume:(extra={})=>c.performAdminOrderSnapshotFetchOnce({...initial,...extra}),
  };
}

test('starts before main app and normal consumer joins exactly one authorized read',async()=>{
  const f=fixture();assert.equal(f.calls.length,1);assert.equal(f.calls[0].at,200);
  assert.equal(f.calls[0].body.action,'adminReadOrderSnapshot');assert.equal(f.calls[0].body.knownVersion,'');
  assert.equal(f.calls[0].body.requiredVersion,'');assert.deepEqual(f.calls[0].body.knownChunks,[]);
  assert.equal(f.calls[0].opts.credentials,'omit');assert.equal(f.calls[0].opts.cache,'no-store');
  f.now(1333);f.attach();const result=f.consume();assert.equal(f.fallback(),0);
  f.now(2930);f.reply();assert.equal((await result).length,1);assert.equal(f.accepted(),1);assert.equal(f.calls.length,1);
  assert.equal(f.crumbs[0].requestId,f.calls[0].body.requestId);
  assert.equal(f.crumbs[1].timing.transportMs,2730);
  assert.equal(f.local.m.has(ns+':admin-order-snapshot-session-v1'),false);f.close();
});

test('completed response can be consumed once; later refresh performs its own fresh read',async()=>{
  const f=fixture();f.reply();await drain();f.attach();assert.equal((await f.consume()).length,1);
  const next=f.consume();assert.equal(f.calls.length,2);f.reply(1);await next;assert.equal(f.fallback(),1);f.close();
});

for(const [name,options] of Object.entries({
  missing:{noRecord:true},logout:{record:{token:'',signedOut:true,expiresAt:0}},expired:{record:{expiresAt:1}},
  foreign:{config:{customerId:'different'}},staging:{config:{environment:'staging'}},
  wrongProduct:{config:{productId:'different'}},disabled:{features:{adminDirectResponse:false}},
  noSnapshot:{features:{adminOrderSnapshot:false}},noWorkspace:{features:{adminStartupWorkspace:false}},
  offline:{offline:true},hidden:{hidden:true},blocked:{blockStorage:true},
  mode:{search:'?startupWorkspace=0'},savedMode:{tab:{'sanheyuan:startup-workspace:v1':'0'}},
  forced:{tab:{[ns+':admin-line-state:forceLoginQueued']:'1'}},
  code:{search:'?code=synthetic'},state:{search:'?state=synthetic'},error:{search:'?error=denied'},description:{search:'?error_description=x'},
  pendingCreate:{tab:{[ns+':pending-admin-create-v1']:'{}'}},
  pendingGroup:{tab:{[ns+':pending-admin-group-create-v1']:'{}'}},
  pendingEdit:{tab:{[ns+':pending-order-mutation-v1']:'{}'}},
}))test('skips early read: '+name,()=>{const f=fixture(options);assert.equal(f.calls.length,0);assert.equal(f.take(),null);f.close();});

test('legacy tab-only session follows the existing migration rules',async()=>{
  const f=fixture({noRecord:true,legacy:true});assert.equal(f.calls.length,1);const e=f.take();f.reply();await e.response;f.close();
});

for(const [name,context] of Object.entries({wrongToken:{token:'other'},mutation:{mutationRevision:1},wrongMode:{eligible:false}}))
test('invalid consumer discards and aborts: '+name,async()=>{
  const f=fixture();assert.equal(f.take(context),null);assert.equal(f.calls[0].opts.signal.aborted,true);assert.equal(f.take(),null);await drain();f.close();
});

test('expired unconsumed entry aborts, without an unhandled rejection',async()=>{
  const f=fixture();await f.advance(20201);assert.equal(f.take(),null);assert.equal(f.calls[0].opts.signal.aborted,true);f.close();
});

test('failure before app loads remains attached to original read, without a second request',async()=>{
  const f=fixture();f.calls[0].reject(Error('network'));await drain();f.attach();assert.equal(await f.consume(),null);
  assert.equal(f.calls.length,1);assert.equal(f.fallback(),0);assert.equal(f.c.adminLastOrderReadFailureMessage,'NETWORK_ERROR');f.close();
});

test('consumed slow request keeps original 20-second total budget',async()=>{
  const f=fixture();f.now(1500);f.attach();const p=f.consume();await f.advance(20201);
  assert.equal(await p,null);assert.equal(f.calls.length,1);assert.equal(f.c.adminLastOrderReadFailureMessage,'GAS_TIMEOUT');f.close();
});

test('server rejection is handled by the normal session expiry path',async()=>{
  const f=fixture();f.attach();const p=f.consume();f.reply(0,{ok:false,action:'adminReadOrderSnapshot',error:'ADMIN_SESSION_REQUIRED'});
  assert.equal(await p,null);assert.equal(f.c.AdminSessionStorage.getItem(tokenKey),null);assert.equal(f.accepted(),0);f.close();
});

test('logout and account change before consumption cannot reuse the old response',async()=>{
  for(const token of ['', 'new-synthetic-session']){
    const f=fixture();const value=JSON.parse(f.local.getItem(recordKey));f.local.setItem(recordKey,JSON.stringify({...value,token}));
    assert.equal(f.take(),null);assert.equal(f.calls[0].opts.signal.aborted,true);await drain();f.close();
  }
});

test('storage change or page leave aborts an already claimed request',async()=>{
  for(const [name,event] of [['storage',{key:recordKey}],['storage',{key:null}],['pagehide',{}]]){
    const f=fixture();const entry=f.take();f.event(name,event);await assert.rejects(entry.response,/GAS_TIMEOUT/);f.close();
  }
});

test('late account change or mutation cannot apply downloaded orders',async()=>{
  for(const change of ['account','mutation']){
    const f=fixture();f.attach();const p=f.consume();
    if(change==='mutation')f.c.adminOrderMutationRevision++;
    else {const value=JSON.parse(f.local.getItem(recordKey));f.local.setItem(recordKey,JSON.stringify({...value,token:'new-synthetic-session'}));}
    f.reply();assert.equal(await p,null);assert.equal(f.accepted(),0);f.close();
  }
});

test('telemetry preserves one startup flow and includes navigation time',async()=>{
  const f=fixture();f.now(1333);f.attach();const p=f.consume();f.now(2930);f.reply();await p;await drain();
  const events=JSON.parse(f.local.getItem('sanheyuan:diagnostics:v2:history'));
  const start=events.filter(e=>e.stage==='FLOW'&&e.phase==='start'&&e.flowName==='startup');assert.equal(start.length,1);
  const request=events.find(e=>e.stage==='REQUEST');assert.equal(request.flowId,start[0].flowId);assert.equal(request.flowElapsedMs,200);
  assert.equal(start[0].flowStartedAt,1795885168000);assert.equal(f.c.adminStartupFlow.flowId,start[0].flowId);
  assert.match(app,/window\.adminStartupFlow = window\.adminStartupFlow \|\|/);f.close();
});

test('early script executes after transport and diagnostics, before CSS and the main app',()=>{
  const at=html.indexOf('<script src="./admin-early-startup.js');assert.ok(at>html.indexOf('<script src="./admin-diagnostics.js'));
  assert.ok(at<html.indexOf('<link rel="stylesheet" href="./admin-style.'));
  assert.ok(at<html.indexOf('<script src="./admin-app.'));
  assert.match(html,/<link rel="preload" as="script" href="\.\/admin-early-startup\.js\?v=20261129-v1"/);
});
