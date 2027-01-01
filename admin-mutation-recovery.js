/* Durable result recovery for existing order edits. Retry content only after proven non-acceptance.
 * Session storage keeps identifiers and recovery state, never the order or token. */
(function (root) {
  'use strict';
  const actions = new Set(['adminUpdateOrderWorkflow','adminUpdateOrderContent',
    'adminUpdateOrderAdminNote','adminUpdateActualShippingDate','adminCancelOrder',
    'adminImportTrackingNumbers','adminUpdateGroupOrder','adminBatchMarkGroupOrderPaid',
    'adminSetGroupCodAmount','adminCloseGroupOrder']);
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
    return value;
  }
  root.createAdminMutationClient = function (config) {
    let flight = null;
    const key = config.storageKey;
    const notify = (state) => { try { config.onState?.(state); } catch {} };
    const load = () => {
      const raw = config.storage.getItem(key);
      if (!raw) return null;
      const value = JSON.parse(raw);
      if (!value?.requestKey || !value.fingerprint || !actions.has(value.action)) throw Error('ADMIN_MUTATION_STORAGE_INVALID');
      return value;
    };
    const store = value => { try { config.storage.setItem(key, JSON.stringify(value)); } catch { throw Error("ADMIN_MUTATION_STORAGE_INVALID"); } };
    const supported = (url,options) => {
      try { return url === config.url && options?.method === 'POST' && actions.has(JSON.parse(options.body).action); } catch { return false; }
    };
    const diagnosticRequestId = entry => entry.action+'_'+entry.requestKey.slice(9).replace(/-/g,'');
    const bindFlow = (entry,flow) => { try { config.diagnostics?.bindRequestToFlow?.(diagnosticRequestId(entry),flow); } catch {} };
    const response = (result,entry,flow) => ({ok:true,status:200,json:async()=>result,text:async()=>JSON.stringify(result),diagnosticFlow:flow,diagnosticRequestId:diagnosticRequestId(entry)});
    async function request(body, timeoutMs) {
      const controller = new AbortController(); let timer;
      try {
        return await Promise.race([
          (async () => {
            const res=await config.fetch(config.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body),signal:controller.signal});
            const text=await res.text();
            if (!res.ok) throw Error('HTTP_'+res.status);
            return JSON.parse(text);
          })(),
          new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('GAS_TIMEOUT'));},timeoutMs);})
        ]);
      } finally {clearTimeout(timer);}
    }
    async function read(entry,token,flow) {
      notify('checking');
      bindFlow(entry,flow);
      for(let attempt=0;attempt<2;attempt++) {
        try {
          const result=await request({action:'adminReadOrderMutationResult',requestKey:entry.requestKey,mutationAction:entry.action,requestId:diagnosticRequestId(entry),adminSessionToken:token},8000);
          if(result?.errorCode==='ADMIN_SESSION_REQUIRED') throw Error('ADMIN_SESSION_REQUIRED');
          if(result?.ok===true && result.action==='adminReadOrderMutationResult' && result.requestKey===entry.requestKey) {
            if(result.state==='completed' && result.result?.action===entry.action && typeof result.result.ok==='boolean') return result.result;
            if(result.state==='not_found') {entry.notFound=true;store(entry);}
            else {entry.notFound=false;store(entry);}
          }
        } catch(error) { if(error.message==='ADMIN_SESSION_REQUIRED') throw error; }
      }
      notify('unknown'); throw Error('ADMIN_MUTATION_UNCONFIRMED');
    }
    // Only the date/payment editor opts into the guarded contract. Retain the
    // old storage key to reconcile older tabs; never trust a cached notFound bit.
    const workflow='adminUpdateOrderWorkflow';
    const workflowEntry=entry=>entry?.action===workflow;
    function proofFor(entry){
      if(!/^[a-f0-9]{64}$/.test(entry.fingerprint) || !/^mutation_[a-f0-9-]{36}$/.test(entry.requestKey) ||
         (entry.protocol===2 && (!Number.isSafeInteger(entry.submitBefore)||entry.submitBefore<=0)))
        throw Error('ADMIN_MUTATION_STORAGE_INVALID');
      const bytes=entry.fingerprint.match(/../g).map(s=>parseInt(s,16));
      const digest=root.btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      return {version:2,digest,submitBefore:entry.protocol===2?entry.submitBefore:0};
    }
    function matchesResult(value,entry,payload,allowCompact=false){
      if(!value || value.action!==workflow || value.requestKey!==entry.requestKey || typeof value.ok!=='boolean')return false;
      if(!value.ok)return !!value.errorCode && !/UNCONFIRMED|INDETERMINATE|ROLLBACK.*FAILED/.test(value.errorCode);
      const {order,saved}=value;
      if(!order?.orderNo || saved?.orderNo!==order.orderNo || saved.paymentState!==order.paymentState ||
          saved.deliveryTimeSlot!==order.deliveryTimeSlot)return false;
      if(!order.paymentState || (!allowCompact && (!order.editVersion || !Number.isFinite(order.finalAmount) ||
          !Number.isFinite(order.shippingFee))))return false;
      if(!payload)return true; // Read-only banner. Never apply a row without the current draft.
      return ['orderNo','paymentState','expectedShippingDate','deliveryTimeSlot'].every(k=>order[k]===payload[k]) &&
        (payload.sendNotification==='true' || !value.quick);
    }
    function unresolved(entry,code){
      entry.phase=code;
      store(entry);notify(code);
      throw Error(code);
    }
    async function probe(entry,token,flow,payload,follow=false,late=false){
      const expected=proofFor(entry);
      const previous=entry.phase;
      entry.phase='checking';delete entry.notFound;store(entry);
      notify('checking');bindFlow(entry,flow);
      let absent=0,last='ADMIN_WORKFLOW_CHECK_FAILED', result;
      let waiting=0,processing=0,compact=0;
      for(let i=0;i<2;i++){
        if(i && late && processing && last==='ADMIN_WORKFLOW_PENDING'){
          const delay=Math.min(12000,Math.max(800,expected.submitBefore+8000-config.workflowClock()));
          if(!await config.waitForWorkflowCheck(delay,token))return unresolved(entry,last);
          const current=load();
          if(current?.requestKey!==entry.requestKey || current.fingerprint!==entry.fingerprint ||
             current.submitBefore!==expected.submitBefore || current.phase!=='checking')
            throw Error('ADMIN_WORKFLOW_ENTRY_CHANGED');
        }else if(i)await (config.wait||((ms)=>new Promise(r=>setTimeout(r,ms))))(800);
        try{
          result=await request({action:'adminReadOrderMutationResult',requestKey:entry.requestKey,mutationAction:workflow,
            requestId:diagnosticRequestId(entry),adminSessionToken:token,workflowCheck:expected},8000);
        }catch{last='ADMIN_WORKFLOW_CHECK_FAILED';continue;}
        if(['ADMIN_SESSION_REQUIRED','ADMIN_MUTATION_FORBIDDEN','ADMIN_MUTATION_KEY_CONFLICT'].includes(result?.errorCode))
          return unresolved(entry,result.errorCode);
        const proof=result?.workflowCheck;
        if(result?.ok!==true || result.action!=='adminReadOrderMutationResult' || result.requestKey!==entry.requestKey ||
            proof?.version!==2 || proof.digest!==expected.digest || proof.submitBefore!==expected.submitBefore){
          last='ADMIN_WORKFLOW_CHECK_FAILED';continue;
        }
        if(result.state==='completed'){
          entry.accepted=true;store(entry);
          if(result.result?.ok && result.result?.order && (!result.result.order.editVersion ||
              !Number.isFinite(result.result.order.finalAmount))){
            // Older servers can commit a minimal receipt before their projection.
            // Two bound confirmations permit refresh only, never a partial merge.
            if(!matchesResult(result.result,entry,payload,true))return unresolved(entry,'ADMIN_WORKFLOW_RESULT_MISMATCH');
            if(++compact===2)return {completed:{...result.result,refreshOnly:true}};
            last='ADMIN_WORKFLOW_PENDING';processing++;continue;
          }
          if(!matchesResult(result.result,entry,payload))return unresolved(entry,'ADMIN_WORKFLOW_RESULT_MISMATCH');
          return {completed:result.result};
        }
        if(result.state==='pending'){
          entry.accepted=true;store(entry);
          processing++;last='ADMIN_WORKFLOW_PENDING';continue;
        }
        if(result.state==='awaiting'){waiting++;last='ADMIN_WORKFLOW_AWAITING';continue;}
        if(result.state===(expected.submitBefore?'not_accepted':'absent_locked') && !entry.accepted){
          absent++;last='ADMIN_WORKFLOW_CHECK_FAILED';continue;
        }
        last='ADMIN_WORKFLOW_CHECK_FAILED';
      }
      if(absent===2&&!entry.accepted)return {absent:true,previous};
      // One more read-only pair, only following THIS submit. Never schedule writes.
      // Fail closed on an invalid proof, failed probe, session change or interruption.
      if(follow && (processing || config.workflowClock()>=expected.submitBefore-9000) && config.waitForWorkflowCheck && waiting+processing+absent===2 &&
          (processing && last==='ADMIN_WORKFLOW_PENDING' || !entry.accepted && waiting)){
        const remaining=expected.submitBefore-config.workflowClock();
        if(Number.isFinite(remaining) && remaining<=20000 && remaining>=-12000){
          // Clock skew must never turn an early query into proof of absence.
          const hint=result.state==='awaiting' && Number.isSafeInteger(result.remainingAdmissionMs) &&
            result.remainingAdmissionMs>0 && result.remainingAdmissionMs<=20000 ? result.remainingAdmissionMs : 0;
          const wait=processing ? 2400 : Math.max(800,Math.max(remaining,hint)+300);
          notify(processing?'followingPending':'followingAdmission');
          if(await config.waitForWorkflowCheck(wait,token)){
            const current=load();
            if(current?.requestKey!==entry.requestKey || current.fingerprint!==entry.fingerprint ||
                current.submitBefore!==expected.submitBefore || current.phase!=='checking')
              throw Error('ADMIN_WORKFLOW_ENTRY_CHANGED');
            return probe(current,token,flow,payload,false,remaining<=5500);
          }
        }
      }
      return unresolved(entry,last);
    }
    function resolveWorkflow(entry,result,flow) {
      const current=load();
      if(current?.requestKey!==entry.requestKey || current.fingerprint!==entry.fingerprint)throw Error('ADMIN_MUTATION_STORAGE_INVALID');
      config.storage.removeItem(key);notify('resolved');
      return response(result,entry,flow);
    }
    async function guarded(entry,payload,fingerprint,token,flow,intent){
      const same=!!entry && entry.fingerprint===fingerprint && payload?.action===workflow;
      if(entry){
        const check=await probe(entry,token,flow,same?payload:null);
        if(check.completed){
          const res=resolveWorkflow(entry,check.completed,flow);
          if(payload && !same)throw Error('ADMIN_MUTATION_PREVIOUS_RESOLVED');
          return res;
        }
        if(intent==='discard' && check.absent && entry.protocol===2 && !entry.legacy &&
          check.previous==='ADMIN_WORKFLOW_NOT_ACCEPTED'){
          resolveWorkflow(entry,null,flow);return null;
        }
        if(!same || check.absent!==true || intent!=='retry' || check.previous!=='ADMIN_WORKFLOW_NOT_ACCEPTED'){
          return unresolved(entry,'ADMIN_WORKFLOW_NOT_ACCEPTED');
        }
      }else{
        if(intent!=='save' || !payload)throw Error('ADMIN_WORKFLOW_ENTRY_CHANGED');
        entry={requestKey:'mutation_'+crypto.randomUUID(),action:workflow,fingerprint};
      }
      if(!entry.protocol && same)entry.legacy=true;
      entry.protocol=2;
      entry.submitBefore=Math.floor(config.workflowClock()+20000);
      entry.phase='saving';
      const proof=proofFor(entry);
      store(entry);notify('saving');bindFlow(entry,flow);
      let result;
      try{
        result=await request({action:'adminExecuteOrderMutation',requestKey:entry.requestKey,requestId:diagnosticRequestId(entry),
          mutation:payload,workflowCheck:proof,adminSessionToken:token},15000);
      }catch{ /* A lost reply never authorizes a second write. */ }
      if(result?.ok===true && result.workflowDigest===proof.digest && matchesResult(result,entry,payload))
        return resolveWorkflow(entry,result,flow);
      if(result?.ok===true){entry.accepted=true;store(entry);}
      if(result?.errorCode==='ADMIN_MUTATION_KEY_CONFLICT')return unresolved(entry,result.errorCode);
      if(result?.ok===false && result.action===workflow && (!result.requestKey||result.requestKey===entry.requestKey) &&
          result.errorCode && !/UNCONFIRMED|INDETERMINATE|ROLLBACK.*FAILED/.test(result.errorCode) && !entry.legacy)
        return resolveWorkflow(entry,result,flow);
      const check=await probe(entry,token,flow,payload,true);
      if(check.completed)return resolveWorkflow(entry,check.completed,flow);
      return unresolved(entry,'ADMIN_WORKFLOW_NOT_ACCEPTED');
    }
    // An acknowledged reservation is sticky. Only a refusal of this exact
    // attempt or two locked negatives after its deadline allow another write.
    const content='adminUpdateOrderContent';
    const pause=ms=>(config.wait || (n=>new Promise(r=>setTimeout(r,n))))(ms);
    function contentMatches(result,entry,payload) {
      if(result?.action!==content || result.requestKey!==entry.requestKey)return false;
      if(result.ok===false)return !!result.errorCode && !/UNCONFIRMED|INDETERMINATE|ROLLBACK.*FAILED|RESERVATION_BUSY/.test(result.errorCode);
      const order=result.order;
      return result.ok===true && !!order?.orderNo && order.orderNo===result.orderNo &&
        !!order.editVersion && Number.isFinite(order.finalAmount) &&
        (!payload || (order.orderNo===payload.orderNo &&
        (payload.recipientAddress===undefined || String(order.recipientAddress).trim()===payload.recipientAddress)));
    }
    async function saveContent(entry,payload,fingerprint,token,flow,options) {
      const same=!entry || (payload?.action===content && entry.fingerprint===fingerprint);
      const checkOnly=!!entry;
      if(!entry)entry={action:content,requestKey:'mutation_'+crypto.randomUUID(),fingerprint,protocol:2};
      const finish=result=>{
        const res=resolveWorkflow(entry,result,flow);
        if(payload && !same)throw Error('ADMIN_MUTATION_PREVIOUS_RESOLVED');
        return res;
      };
      const bound=(r,proof)=>r?.requestKey===entry.requestKey && r.workflowCheck?.kind==='content' &&
        r.workflowCheck.version===2 && r.workflowCheck.digest===proof.digest && r.workflowCheck.submitBefore===proof.submitBefore;
      const stop=code=>unresolved(entry,code);
      const failAbsent=()=>{
        if(entry.legacy || entry.protocol!==2)return stop('CONTENT_LEGACY_ABSENT');
        resolveWorkflow(entry,null,flow);
        throw Error('CONTENT_NOT_ACCEPTED');
      };
      bindFlow(entry,flow);
      for(let attempt=0;attempt<2;attempt++){
        const writing=!checkOnly || (attempt===1 && same);
        if(writing){
          if(options.contentCurrent && !options.contentCurrent()){
            if(attempt && !entry.legacy)resolveWorkflow(entry,null,flow);
            throw Error('CONTENT_DRAFT_CHANGED');
          }
          if(!entry.protocol)entry.legacy=true;
          entry.protocol=2;
          entry.submitBefore=Math.floor(config.workflowClock()+20000);
          entry.phase='saving';
          delete entry.notFound;
          store(entry);notify('saving');
        }
        const proof={...proofFor(entry),kind:'content'};
        if(writing){
          let result;
          try{
            result=await request({action:'adminExecuteOrderMutation',requestKey:entry.requestKey,
              requestId:diagnosticRequestId(entry),mutation:payload,workflowCheck:proof,adminSessionToken:token},20000);
          }catch{ /* Only a verified receipt may resolve a lost response. */ }
          if(result?.action===content && result.ok===false && result.errorCode==='CONTENT_RESERVATION_BUSY' && bound(result,proof)){
            if(attempt || entry.legacy)return failAbsent();
            notify('CONTENT_RETRY');await pause(650);continue;
          }
          if(result?.action===content && result.ok===false && result.errorCode &&
              (!result.requestKey || result.requestKey===entry.requestKey) &&
              !/UNCONFIRMED|INDETERMINATE|ROLLBACK.*FAILED|RESERVATION_BUSY/.test(result.errorCode) && !entry.legacy)
            return finish(result);
          if(result?.ok===true){
            entry.accepted=true;store(entry);
            if(result.workflowDigest===proof.digest && contentMatches(result,entry,payload))return finish(result);
          }
        }
        let absent=0, pending=false;
        notify('checking');
        for(let i=0;i<4;i++){
          if(i)await pause([0,900,1800,3200][i]);
          let r;
          try{
            r=await request({action:'adminReadOrderMutationResult',mutationAction:content,requestKey:entry.requestKey,
              requestId:diagnosticRequestId(entry),workflowCheck:proof,adminSessionToken:token},8000);
          }catch{absent=0;continue}
          if(['ADMIN_SESSION_REQUIRED','ADMIN_MUTATION_FORBIDDEN','ADMIN_MUTATION_KEY_CONFLICT'].includes(r?.errorCode))return stop(r.errorCode);
          if(r?.ok!==true || r.action!=='adminReadOrderMutationResult' || !bound(r,proof)){absent=0;continue}
          if(r.state==='completed'){
            entry.accepted=true;store(entry);
            if(!contentMatches(r.result,entry,same?payload:null))return stop('CONTENT_RESULT_MISMATCH');
            return finish(r.result);
          }
          if(r.state==='pending'){
            pending=true;entry.accepted=true;store(entry);notify('CONTENT_PENDING');
          }
          // Early transport failure can precede a late delivery. Leave time
          // for admission, then require two locked reads after the cutoff.
          if(i===1 && r.state==='awaiting' && !entry.accepted && !checkOnly){
            const left=proof.submitBefore-config.workflowClock();
            if(left>0 && left<=20000)await pause(left);
          }
          if(!entry.accepted && r.state===(proof.submitBefore?'not_accepted':'absent_locked')){
            if(++absent===2)break;
          }else absent=0;
        }
        if(absent!==2 || entry.accepted)return stop(pending||entry.accepted?'CONTENT_PENDING':'CONTENT_CHECK_FAILED');
        if(attempt || !same || (checkOnly && entry.protocol===2 && !entry.legacy))return failAbsent();
        if(checkOnly && entry.phase!=='CONTENT_LEGACY_ABSENT')return stop('CONTENT_LEGACY_ABSENT');
        notify('CONTENT_RETRY');await pause(650);
      }
    }
    async function execute(options) {
      const payload=JSON.parse(options.body),token=payload.adminSessionToken,flow=options.diagnosticFlow;
      delete payload.adminSessionToken;
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical(payload))));
      const fingerprint=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      let entry=load();
      if(config.workflowClock && (entry?.action===content || (!entry && payload.action===content)))
        return saveContent(entry,payload,fingerprint,token,flow,options);
      if(config.workflowClock && (workflowEntry(entry) || (!entry && payload.action===workflow))){
        try { return await guarded(entry,payload,fingerprint,token,flow,options.workflowIntent||'save'); }
        catch(error){
          if(entry && entry.fingerprint!==fingerprint && error.message!=='ADMIN_MUTATION_PREVIOUS_RESOLVED')error.otherDraft=true;
          throw error;
        }
      }
      if(entry) {
        // A different draft can query the previous operation but cannot be
        // labelled saved by a result belonging to that previous draft.
        if(entry.fingerprint!==fingerprint || !entry.notFound || workflowEntry(entry)) {
          const result=await read(entry,token,flow);
          config.storage.removeItem(key);notify('resolved');
          if(entry.fingerprint!==fingerprint) throw Error('ADMIN_MUTATION_PREVIOUS_RESOLVED');
          return response(result,entry,flow);
        }
      } else {
        entry={requestKey:'mutation_'+crypto.randomUUID(),action:payload.action,fingerprint,notFound:false};
      }
      entry.notFound=false;
      store(entry); // Fail closed before the write if browser storage is unavailable.
      notify('saving');
      bindFlow(entry,flow);
      try {
        const result=await request({action:'adminExecuteOrderMutation',requestKey:entry.requestKey,requestId:diagnosticRequestId(entry),mutation:payload,adminSessionToken:token},15000);
        if(result?.action===entry.action && typeof result.ok==='boolean' && result.errorCode!=='ADMIN_MUTATION_UNCONFIRMED') {
          if(result.ok && result.requestKey!==entry.requestKey) throw Error('RESULT_KEY_MISMATCH');
          config.storage.removeItem(key);notify('resolved');return response(result,entry,flow);
        }
      } catch { /* Transport failure is not a business failure. Read, do not resend. */ }
      const result=await read(entry,token,flow);
      config.storage.removeItem(key);notify('resolved');return response(result,entry,flow);
    }
    return {
      supported,
      fetch(url,options) {
        if(!supported(url,options)) return config.fetch(url,options);
        if(flight) return Promise.reject(Error('ADMIN_MUTATION_BUSY'));
        flight=execute(options).finally(()=>{flight=null;});return flight;
      },
      checkContent(token){
        if(flight)return Promise.reject(Error('ADMIN_MUTATION_BUSY'));
        const entry=load();
        if(entry?.action!==content || !token || !config.workflowClock)return Promise.reject(Error('ADMIN_WORKFLOW_ENTRY_CHANGED'));
        flight=saveContent(entry,null,null,token,null,{}).finally(()=>{flight=null;});
        return flight;
      },
      contentStatus(){const e=load();return e?.action===content ? e.phase||'unknown' : null},
      workflowStatus(){
        const entry=load();
        if(!workflowEntry(entry))return null;
        const legacy=entry.protocol!==2 || !!entry.legacy;
        return {phase:entry.phase||'unknown',legacy,accepted:entry.accepted===true,discard:!legacy && entry.phase==='ADMIN_WORKFLOW_NOT_ACCEPTED'};
      },
      checkWorkflow(token,discard=false){
        if(flight)return Promise.reject(Error('ADMIN_MUTATION_BUSY'));
        const entry=load();
        if(!workflowEntry(entry)||!config.workflowClock||!token)return Promise.reject(Error('ADMIN_WORKFLOW_ENTRY_CHANGED'));
        flight=guarded(entry,null,null,token,null,discard?'discard':'check').finally(()=>{flight=null;});
        return flight;
      },
      hasPending:()=>!!load(),
    };
  };
})(typeof window === 'undefined' ? globalThis : window);
