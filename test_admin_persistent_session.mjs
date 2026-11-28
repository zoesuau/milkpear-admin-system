import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const root=new URL('./',import.meta.url);
const source=fs.readFileSync(new URL('admin-session-storage.js',root),'utf8');
const html=fs.readFileSync(new URL('index.html',root),'utf8');
const namespace='farm-order-fulfillment:sanheyuan:production';
const tokenKey=namespace+':admin-session-token',nameKey=namespace+':admin-display-name';
const storage=()=>{const data=new Map();return {data,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};};
const env={window:{}};vm.runInNewContext(source,env);
const create=env.window.createAdminSessionStorage;
const at=Date.parse('2026-11-28T12:00:00Z'),day=86400000;
function tab(persistent,temporary=storage(),clock={now:at}){
 let changes=0;const store=create({namespace,persistent,temporary,now:()=>clock.now,onExternalChange:()=>changes++});
 return {store,temporary,clock,get changes(){return changes;}};
}
test('new tab and fresh browser session retain the same login without OAuth proof or drafts',()=>{
 const disk=storage(),a=tab(disk);a.store.setItem(tokenKey,'session-A');a.store.setItem(nameKey,'Zoe');
 a.temporary.setItem(namespace+':admin-line-nonce','one-use');a.temporary.setItem('order-draft','private-draft');
 const b=tab(disk);assert.equal(b.store.getItem(tokenKey),'session-A');assert.equal(b.store.getItem(nameKey),'Zoe');
 assert.equal(b.temporary.getItem(namespace+':admin-line-nonce'),null);assert.equal(b.temporary.getItem('order-draft'),null);
 const diskAfterRestart=storage();for(const [k,v]of disk.data)diskAfterRestart.setItem(k,v);
 const reopened=tab(diskAfterRestart,storage(),{now:at+13*3600000});assert.equal(reopened.store.getItem(tokenKey),'session-A');
 assert.deepEqual([...disk.data.keys()],[a.store.recordKey]);
 assert(![...disk.data.values()].join('').includes('one-use'));
});
test('existing tab login migrates once; old tabs cannot resurrect a logged-out session',()=>{
 const disk=storage(),legacy=storage();legacy.setItem(tokenKey,'legacy');legacy.setItem(nameKey,'Zoe');
 const a=tab(disk,legacy);assert.equal(a.store.getItem(tokenKey),'legacy');
 const old=storage();old.setItem(tokenKey,'legacy');a.store.removeItem(tokenKey);
 const b=tab(disk,old);assert.equal(b.store.getItem(tokenKey),null);assert.equal(old.getItem(tokenKey),null);assert.equal(old.getItem(nameKey),null);
});
test('fixed 30-day local maximum is not extended by reads, name updates or saving the same token',()=>{
 const disk=storage(),a=tab(disk);a.store.setItem(tokenKey,'session');const before=JSON.parse(disk.getItem(a.store.recordKey)).expiresAt;
 for(const age of [12*3600000,day,29*day,30*day-1]){a.clock.now=at+age;assert.equal(a.store.getItem(tokenKey),'session');a.store.setItem(nameKey,'Name');a.store.setItem(tokenKey,'session');assert.equal(JSON.parse(disk.getItem(a.store.recordKey)).expiresAt,before);}
 a.clock.now=at+30*day;assert.equal(a.store.getItem(tokenKey),null);assert.equal(a.temporary.getItem(tokenKey),null);
 assert.equal(tab(disk,storage(),a.clock).store.getItem(tokenKey),null);
});
test('logout/switch propagates across tabs; stale failures never delete a newer login',()=>{
 const disk=storage(),a=tab(disk);a.store.setItem(tokenKey,'old');const b=tab(disk);
 a.store.removeItem(tokenKey);b.store.sync();assert.equal(b.store.getItem(tokenKey),null);assert.equal(b.changes,1);
 a.store.setItem(tokenKey,'new');b.store.removeItem(tokenKey);
 assert.equal(tab(disk).store.getItem(tokenKey),'new');
 const c=tab(disk);a.store.setItem(tokenKey,'newer');c.store.sync();assert.equal(c.store.getItem(tokenKey),null);assert.equal(c.changes,1);
 c.store.removeItem(tokenKey);assert.equal(tab(disk).store.getItem(tokenKey),'newer');
});
test('customer/environment separation and malformed/expired records fail closed',()=>{
 const disk=storage(),a=tab(disk);a.store.setItem(tokenKey,'session');
 const other=create({namespace:'farm-order-fulfillment:other:test',persistent:disk,temporary:storage(),now:()=>at});
 assert.equal(other.getItem('farm-order-fulfillment:other:test:admin-session-token'),null);
 for(const bad of ['{bad','{}',JSON.stringify({version:1,token:'old',displayName:'Old',expiresAt:at-1})]){
  disk.setItem(a.store.recordKey,bad);const legacy=storage();legacy.setItem(tokenKey,'stale');const b=tab(disk,legacy);assert.equal(b.store.getItem(tokenKey),null);
 }
 assert.throws(()=>a.store.setItem(namespace+':admin-line-nonce','proof'),/KEY_INVALID/);
});
test('unavailable persistent storage preserves only the existing tab session without crashing',()=>{
 const blocked={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
 const a=tab(blocked);a.store.setItem(tokenKey,'current');assert.equal(a.store.getItem(tokenKey),'current');assert.equal(a.store.persistent,false);
 assert.equal(tab(blocked).store.getItem(tokenKey),null);
});
test('reopened login is verified by the actual frontend; transient errors retain it and confirmed expiry removes it durably',async()=>{
 const begin=html.indexOf('      async function validateExistingAdminSession('),end=html.indexOf('      async function initAdminAuth(',begin);
 assert(begin>=0&&end>begin);
 for(const result of ['valid','network','expired']){
  const disk=storage(),a=tab(disk);a.store.setItem(tokenKey,'saved');const b=tab(disk);
  const c={window:{AdminSessionStorage:b.store},sessionStorage:b.temporary,ADMIN_LINE_SESSION_TOKEN_KEY:tokenKey,ADMIN_AUTH_TIMEOUT_MS:60000,GAS_ORDERS_API_URL:'fixture',adminForceLoginRevision:0,adminSessionVerificationRevision:0,adminSessionValidationFlight:null,adminAuthBlocksDataLoad:true,
   isAdminForceLoginQueued:()=>false,createAdminDiagnosticRequestId:()=> 'fixture',showAdminAuthOverlay(){},setAdminAuthRetryButtonMode(){},publishAdminAuthDiagnostic(){},markAdminSessionVerified(){},document:{getElementById:()=>({dataset:{}})},startAdminAuth(){throw Error('unexpected LINE navigation');},
   fetchAdminRecoverableResponse:async(_url,options)=>{assert.equal(JSON.parse(options.body).adminSessionToken,'saved');if(result==='network')throw Error('NETWORK_ERROR');return {ok:true,json:async()=>result==='expired'?{ok:false,action:'adminValidateSession',error:'ADMIN_SESSION_REQUIRED'}:{ok:true,action:'adminValidateSession',allowed:true}};}};
  vm.createContext(c);vm.runInContext(html.slice(begin,end),c);
  assert.equal(await c.validateExistingAdminSession('saved',{redirectOnExpired:false}),result==='valid');
  assert.equal(tab(disk).store.getItem(tokenKey),result==='expired'?null:'saved');
 }
});
test('every frontend auth access uses durable storage and shipping uses the same session',()=>{
 assert(!/(?<!\|\| )sessionStorage\.(?:getItem|setItem|removeItem)\(\s*(?:ADMIN_LINE_SESSION_TOKEN_KEY|ADMIN_DISPLAY_NAME_KEY)/.test(html));
 assert(html.includes('temporary: sessionStorage'));
 assert(html.includes('sessionStorage.setItem(ADMIN_LINE_STATE_KEY, state)'));
 assert(html.indexOf('admin-session-storage.js?v=')<html.indexOf('window.createAdminSessionStorage({'));
 const shipping=fs.readFileSync(new URL('blackcat-shipping.js',root),'utf8');assert(shipping.includes('(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)'));
 for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)){if(match[0].includes('type="module"'))continue;new vm.Script(match[1]);}
});
test('explicit browser sign-out clears saved login and cannot restore it in a fresh tab',()=>{
 const disk=storage(),a=tab(disk);a.store.setItem(tokenKey,'saved');a.store.setItem(nameKey,'Zoe');let message='';
 const c={window:{AdminSessionStorage:a.store},sessionStorage:a.temporary,ADMIN_LINE_SESSION_TOKEN_KEY:tokenKey,ADMIN_DISPLAY_NAME_KEY:nameKey,adminSessionVerificationRevision:0,adminAuthBlocksDataLoad:false,ADMIN_LINE_STATE_KEY:'state',adminPendingAuthForceLogin:true,clearAdminNetworkRecoveryPending(){},clearAdminAuthQuery(){},clearAdminAuthSession(){},setAdminAuthRetryButtonMode(){},showAdminAuthOverlay:m=>message=m};
 const start=html.indexOf('      function signOutAdminBrowser()'),end=html.indexOf('      // ADMIN_SETTINGS_CONTROLS_START',start);
 vm.createContext(c);vm.runInContext(html.slice(start,end),c);c.signOutAdminBrowser();
 assert.equal(c.adminAuthBlocksDataLoad,true);assert.match(message,/已登出/);assert.equal(tab(disk).store.getItem(tokenKey),null);assert.equal(a.temporary.getItem(nameKey),null);
});

function startup(store) {
 const navigation=[],messages=[];
 const c={window:{AdminSessionStorage:store,location:{search:''}},sessionStorage:storage(),URLSearchParams,
  ADMIN_LINE_SESSION_TOKEN_KEY:tokenKey,adminAuthBlocksDataLoad:false,isAdminForceLoginQueued:()=>false,
  showAdminAuthOverlay:m=>messages.push(m),setAdminAuthRetryButtonMode(){},startAdminAuth:async()=>navigation.push('LINE')};
 const start=html.indexOf('      async function initAdminAuth('),end=html.indexOf('      function signOutAdminBrowser()',start);
 vm.createContext(c);vm.runInContext(html.slice(start,end),c);
 return {c,navigation,messages};
}
test('explicit logout survives reopen and never automatically starts LINE login; new login restores 30 days',async()=>{
 const disk=storage(),a=tab(disk);a.store.setItem(tokenKey,'session-A');a.store.removeItem(tokenKey);
 for(let i=0;i<3;i++) {
  const reopened=tab(disk),f=startup(reopened.store);
  assert.equal(await f.c.initAdminAuth(),false);assert.deepEqual(f.navigation,[]);
  assert.equal(f.c.adminAuthBlocksDataLoad,true);assert.match(f.messages.at(-1),/已登出/);
 }
 const signedIn=tab(disk);signedIn.store.setItem(tokenKey,'fresh-session');
 const f=startup(tab(disk).store);assert.equal(await f.c.initAdminAuth({validateWithOrders:true}),true);
 assert.deepEqual(f.navigation,[]);
});
test('old empty logout records require explicit login after upgrade, while first visit keeps normal entry',async()=>{
 const disk=storage();disk.setItem(namespace+':admin-persistent-session-v1',JSON.stringify({version:1,token:'',displayName:'',expiresAt:0}));
 const old=startup(tab(disk).store);await old.c.initAdminAuth();assert.deepEqual(old.navigation,[]);
 const first=startup(tab(storage()).store);await first.c.initAdminAuth();assert.deepEqual(first.navigation,['LINE']);
});
test('logging out device A clears its tabs but leaves device B login and fixed expiry unchanged',async()=>{
 const diskA=storage(),diskB=storage(),a=tab(diskA),b=tab(diskB);
 a.store.setItem(tokenKey,'device-A');b.store.setItem(tokenKey,'device-B');b.store.setItem(nameKey,'Same admin');
 const otherTab=tab(diskA),before=diskB.getItem(b.store.recordKey);
 a.store.removeItem(tokenKey);otherTab.store.sync();
 assert.equal(otherTab.store.getItem(tokenKey),null);assert.equal(tab(diskA).store.getItem(tokenKey),null);
 assert.equal(diskB.getItem(b.store.recordKey),before);assert.equal(b.store.getItem(tokenKey),'device-B');
 const reopened=tab(diskB,storage(),{now:at+29*day});assert.equal(reopened.store.getItem(tokenKey),'device-B');
 const f=startup(reopened.store);assert.equal(await f.c.initAdminAuth({validateWithOrders:true}),true);assert.deepEqual(f.navigation,[]);
});
