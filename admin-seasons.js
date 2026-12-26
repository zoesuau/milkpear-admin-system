(function () {
  'use strict';
  const core = window.SeasonArchiveCore;
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const dollars = value => 'NT$ ' + Number(value || 0).toLocaleString('zh-TW', {maximumFractionDigits:2});
  const errors = {
    SEASON_CARRIER_PENDING:'有黑貓批次仍處理中或結果未確認，請先核對取號結果，再重新預覽。',
    SEASON_REGISTRY_UNAVAILABLE:'暫時無法確認目前產季，請稍後重新讀取。',
    SEASON_AMOUNT_INVALID:'訂單金額異常，已停止整季封存，請先核對。',
    ADMIN_SESSION_REQUIRED:'登入已失效，請重新登入。', SEASON_ARCHIVE_LOCKED:'目前只開放產季準備，尚未開放執行封存。',
    SEASON_INVALID:'請確認產季名稱與日期，結束日不能早於開始日。', SEASON_OVERLAP:'這個日期範圍與另一產季重疊，請調整範圍。',
    SEASON_REVISION_CONFLICT:'另一個操作已更新產季資料，請重新載入後再操作。', SEASON_PREVIEW_CHANGED:'訂單在預覽後有變動，請重新預覽。',
    SEASON_ALREADY_ARCHIVED:'這個產季已封存，請先解除封存再修改。', SEASON_ARCHIVE_EMPTY:'目前沒有符合封存條件的訂單。',
    SEASON_FILTER_INVALID:'請確認查詢日期與搜尋條件。', SEASON_ARCHIVE_INTEGRITY_FAILED:'歷史資料完整性核對未通過，已停止顯示與下載。',
    SEASON_SOURCE_MISSING:'原始訂單筆數不符，已停止解除封存，請先核對資料。', SEASON_EXPORT_TOO_LARGE:'本次匯出資料較多，請縮小日期或產季範圍。',
    SEASON_CAPACITY_REVIEW_REQUIRED:'資料量超過本次安全上限，尚未變更，請先檢查儲存容量。', SEASON_BUSY:'另一個操作正在進行，請稍後再試。',
    SEASON_ORDERS_INVALID:'訂單編號或完整性檢查未通過，請先確認來源資料。', SEASON_NOT_ENDED:'這個產季尚未結束，請於產季結束後再封存。'
  };
  function message(error, mode) {
    if (errors[error?.message]) return errors[error.message];
    if (mode === 'history') return '目前無法讀取歷史訂單，請稍後重試。';
    return '目前無法完成操作，請重新載入資料後再試；若剛才正在儲存，請先確認是否已儲存。';
  }
  const newId = prefix => prefix + crypto.randomUUID().replaceAll('-', '');
  function summary(s) {
    return `<p class="season-result-total">共 <strong>${s.count} 筆</strong> · 未取消訂單金額 ${dollars(s.amount)} · 已取消 ${s.cancelledCount} 筆（${dollars(s.cancelledAmount)}，另計）</p>`;
  }
  function table(orders, detail) {
    if (!orders.length) return '<p class="season-empty">沒有符合條件的訂單。</p>';
    return `<div class="season-table-wrap"><table><thead><tr><th>訂單編號</th><th>預計出貨</th><th>訂購人</th><th>狀態</th><th>金額</th>${detail?'<th>查看</th>':''}</tr></thead><tbody>${orders.map(o=>`<tr><td>${escape(o.orderNo)}</td><td>${escape(o.expectedShippingDate)}</td><td>${escape(o.buyerName)}</td><td>${escape(o.orderStatus)}</td><td>${dollars(o.finalAmount)}</td>${detail?`<td><button type="button" data-detail="${escape(o.orderNo)}">明細</button></td>`:''}</tr>`).join('')}</tbody></table></div>`;
  }
  function printDocument(result, filterLabel) {
    return `<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>三合院農園｜歷史訂單</title><style>body{font-family:Arial,"Noto Sans TC",sans-serif;color:#222;margin:26px;font-size:12px;line-height:1.6}h1{font-size:22px}article{break-inside:avoid;border-top:1px solid #bbb;margin-top:18px;padding-top:12px}h2{font-size:15px}dl{display:grid;grid-template-columns:90px 1fr;gap:3px 14px}dt{color:#555}dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.tools{margin:20px 0}button{padding:10px 18px}@media screen {
      body{margin:0 auto;max-width:860px;padding:0 18px 26px;font-size:15px;line-height:1.6;color:#1c382e;overflow-wrap:anywhere}
      .tools{display:flex;align-items:center;gap:10px;justify-content:flex-end;position:sticky;top:0;padding:12px 0;margin:0;background:white;border-bottom:1px solid #d9e4dd}
      button{font:inherit;font-weight:600;min-height:44px;padding:9px 14px;border-radius:9px;border:1px solid #bad0c1;background:white;color:#266348;cursor:pointer}
      button:first-child{background:#266348;color:white;border-color:#266348}
      h1{font-size:21px;line-height:1.4}h2{font-size:17px;margin:0}
      article{padding:18px;border:1px solid #d9e4dd;border-radius:12px}
      dl{grid-template-columns:100px minmax(0,1fr);gap:8px 14px;margin-bottom:0}
      dt{color:#53685c}
    }
    @media screen and (max-width:600px) {
      body{padding:0 12px 18px}
      .tools{justify-content:space-between}
      article{padding:12px}
      dl{grid-template-columns:92px minmax(0,1fr);gap:8px}
    }
    @media print{.tools{display:none}@page{size:A4;margin:16mm}body{margin:0}}</style><div class="tools"><button type="button" onclick="window.print()">列印／另存 PDF</button><button type="button" onclick="window.close()">關閉預覽</button></div><h1>三合院農園｜歷史訂單</h1><p>${escape(filterLabel)}<br>共 ${result.totalCount} 筆；未取消訂單金額 ${dollars(result.summary.amount)}；已取消 ${result.summary.cancelledCount} 筆（金額另計 ${dollars(result.summary.cancelledAmount)}）。</p><p>此為訂單紀錄，不代表實收款。匯出時間：${escape(new Date().toLocaleString('zh-TW'))}</p>${result.orders.map(o=>`<article><h2>${escape(o.orderNo)} · ${escape(o.orderStatus)}</h2><dl>${core.columns.filter(c=>o[c[0]]!==undefined&&o[c[0]]!=='').map(c=>`<dt>${escape(c[1])}</dt><dd>${escape(o[c[0]])}</dd>`).join('')}</dl></article>`).join('')}</html>`;
  }
  window.AdminSeasons = Object.freeze({
    printDocument,
    mount(root, request, options = {}) {
      let list = null, preview = null, history = null, mode = options.mode === 'prepare' ? 'prepare' : 'history', busy = false, epoch = 0, filters = null, mutation = null;
      let composing = false;
      const listeners = new AbortController();
      const allowExecution = options.allowExecution === true;
      const q = selector => root.querySelector(selector);
      function feedback(text, error = false) { const el=q('[data-feedback]'); if(el){el.textContent=text;el.classList.toggle('error',error);} }
      // Only a successful search grants a filter snapshot for paging and exporting.
      function syncHistoryControls() {
        const form=q('[data-history-form]');
        if(!form || !history)return false;
        const current=new FormData(form);
        const matches=filters && !composing && !form.querySelector(':invalid') &&
          Object.keys(filters).every(key=>current.get(key)===filters[key]);
        root.querySelectorAll('[data-page],[data-export]').forEach(b=>{
          b.disabled=busy || !matches || b.dataset.locked==='true';
        });
        const hint=q('.history-hint');
        if(hint && !busy)hint.textContent=matches ? '下載與列印包含全部查詢結果。'
          : '下方仍是上次查詢結果。請按「查詢」更新後再翻頁或匯出。';
        return matches;
      }
      function setBusy(value) {
        busy=value;
        root.setAttribute('aria-busy',String(value));
        root.querySelectorAll('button').forEach(b=>{b.disabled=value||b.dataset.locked==='true';});
        const form=q('[data-history-form]');
        if(form)form.inert=value;
        if(!value)syncHistoryControls();
      }
      async function run(work) {
        if(busy)return; setBusy(true); const current=epoch;
        try { await work(current); } catch(error) { if(current===epoch){ if(['SEASON_REVISION_CONFLICT','SEASON_PREVIEW_CHANGED'].includes(error.message)){preview=null;history=null;q('[data-preview]')?.replaceChildren();q('[data-history]')?.replaceChildren();} feedback(message(error,mode),true); } }
        finally { if(current===epoch)setBusy(false); }
      }
      async function call(action, input = {}) { const current=epoch; const r=await request(action,input); if(current!==epoch)throw Error('ADMIN_SESSION_REQUIRED'); if(!r||r.ok!==true||r.action!==action)throw Error(r?.error||'SEASON_SERVICE_UNAVAILABLE'); return r; }
      function form() {
        const available=list.seasons.filter(s=>!list.archives.some(a=>a.seasonId===s.id&&a.status==='archived')).sort((a,b)=>b.start.localeCompare(a.start));
        const selected=available[0]||{id:newId('season_'),name:'',start:'',end:''};
        return `<form data-season-form><input type="hidden" name="id" value="${selected.id}">${available.length>1?`<label>要結束的產季<select data-pick-season>${available.map(s=>`<option value="${s.id}">${escape(s.name)}</option>`).join('')}</select></label>`:''}<label>產季名稱<input name="name" maxlength="60" placeholder="例如：2026 水梨產季" value="${escape(selected.name)}" required></label><div class="season-dates"><label>預計出貨起日<input type="date" name="start" min="2000-01-01" max="2199-12-31" value="${selected.start}" required></label><label>預計出貨迄日<input type="date" name="end" min="2000-01-01" max="2199-12-31" value="${selected.end}" required></label></div><p class="season-muted">確認本季的預計出貨日期範圍。日期完全落在區間內的訂單都會封存，包含未收款、未寄出及已取消的訂單。</p><div class="season-actions"><button class="primary" type="submit">檢查可封存訂單</button></div></form>`;
      }
      function render() {
        root.className='season-panel';
        root.innerHTML=`${mode==='prepare'?'<h2>產季結束</h2><p class="season-muted">一年只需在產季結束時操作。先確認範圍，再檢查訂單。</p>':''}<p data-feedback class="season-message" role="status" aria-live="polite"></p>${mode==='prepare'?`${form()}${allowExecution&&list.executionEnabled?list.archives.filter(a=>a.status==='archived').map(a=>`<div class="season-actions"><strong>${escape(list.seasons.find(s=>s.id===a.seasonId).name)} · ${a.count} 筆</strong><button type="button" data-restore="${a.id}">解除封存</button></div>`).join(''):''}<section data-preview></section>`:`<form data-history-form class="season-history-filter"><label>產季<select name="seasonId"><option value="">全部歷史產季</option>${list.seasons.filter(s=>list.archives.some(a=>a.seasonId===s.id&&a.status==='archived')).map(s=>`<option value="${s.id}">${escape(s.name)}</option>`).join('')}</select></label><label>搜尋<input name="query" maxlength="100" placeholder="訂單編號、姓名或電話"></label><label>預計出貨起日<input type="date" name="start"></label><label>預計出貨迄日<input type="date" name="end"></label><button type="submit" class="primary">查詢</button></form><div data-history></div>`}<div class="season-actions season-secondary"><button type="button" data-reload>重新讀取</button></div><dialog data-detail-dialog aria-labelledby="history-detail-title"><div class="season-actions"><h3 id="history-detail-title" style="flex:1;margin:0">歷史訂單明細</h3><button type="button" data-close-detail>關閉</button></div><div data-detail-content></div></dialog>`;
      }
      async function reload() {
        filters=null;
        list=await call('adminReadSeasons');
        preview=null; history=null; composing=false;
        render();
        if(mode==='history'){
          setBusy(true);
          await search();
        }
      }
      function showPreview(p) {
        preview=p;
        const enabled=allowExecution&&p.executionEnabled&&p.eligibleCount>0;
        const remaining=p.sourceCount-p.eligibleCount-p.reasons.alreadyArchived;
        q('[data-preview]').innerHTML=`<div class="season-box" style="margin-top:22px">
          <h3>本季結束後</h3>
          <p><strong>${p.eligibleCount} 筆</strong>歸入歷史，另有 ${remaining} 筆未封存。</p>
          <p>已寄出 ${p.summary.shippedCount} 筆、已取消 ${p.summary.cancelledCount} 筆、其他狀態 ${p.eligibleCount-p.summary.shippedCount-p.summary.cancelledCount} 筆。</p>
          <p>日期在區間外 ${p.reasons.outsideSeason} 筆，未排日期或跨季 ${p.heldCount} 筆。跨季團單 ${p.splitGroups} 組。</p>
          <p class="season-muted">只切換列表，原始 Google Sheet、付款和出貨狀態保留。未收款或待通知的訂單也會進入歷史。</p>
          <div class="season-actions"><button type="button" data-archive ${enabled?'':'disabled data-locked="true"'} class="primary">${enabled?'確認整季封存':p.executionEnabled?'沒有可封存訂單':'封存尚未開放'}</button></div>
          <details><summary>封存預覽（前 20 筆）</summary>${table(p.eligible,false)}</details>
          <details><summary>日期待確認（前 20 筆）</summary>${table(p.held.map(r=>r.order),false)}</details></div>`;
      }
      async function search(page=1, requested=Object.fromEntries(new FormData(q('[data-history-form]')))) {
        // A failed search leaves the previous rows visible, but cannot authorize a download.
        filters=null;
        const result=await call('adminReadSeasonHistory',{...requested,page,expectedRevision:list.revision});
        history=result;
        q('[data-history]').innerHTML=`<div class="history-results">${summary(history.summary)}<div class="season-actions"><button type="button" data-export="csv" ${history.totalCount?'':'disabled data-locked="true"'}>下載 CSV</button><button type="button" data-export="pdf" ${history.totalCount?'':'disabled data-locked="true"'}>列印／另存 PDF</button></div></div><p class="season-muted history-hint">下載與列印包含全部查詢結果。</p>${table(history.orders,true)}<div class="season-pager"><button type="button" data-page="${history.page-1}" ${history.page===1?'disabled data-locked="true"':''}>上一頁</button><span>${history.page} / ${history.totalPages} 頁 · 共 ${history.totalCount} 筆</span><button type="button" data-page="${history.page+1}" ${history.page===history.totalPages?'disabled data-locked="true"':''}>下一頁</button></div>`;
        filters=requested;
        feedback('');
        root.scrollTop=0;
      }
      async function exportAll(type,popup) {
        try {
          const result=await call('adminExportSeasonHistory',Object.assign({},filters,{expectedRevision:list.revision}));
          if(!result.complete||result.orders.length!==result.totalCount)throw Error('SEASON_ARCHIVE_INTEGRITY_FAILED');
          if(type==='csv') { const url=URL.createObjectURL(new Blob([core.csv(result.orders)],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='三合院歷史訂單-'+new Date().toISOString().slice(0,10)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); }
          else { if(!popup||popup.closed)throw Error('POPUP_BLOCKED'); const season=list.seasons.find(s=>s.id===filters.seasonId); popup.document.open();popup.document.write(printDocument(result,`${season?season.name:'全部已封存產季'} · ${filters.start||'不限起日'} ～ ${filters.end||'不限迄日'}${filters.query?' · 搜尋：'+filters.query:''}`));popup.document.close(); }
          feedback(`已準備完整 ${result.totalCount} 筆${type==='csv'?' CSV':'列印內容；請在新視窗按「列印／另存 PDF」'}。`);
        } catch(error) { if(popup&&!popup.closed)popup.close();throw error; }
      }
      for(const type of ['compositionstart','compositionend'])root.addEventListener(type,event=>{
        if(!event.target.closest('[data-history-form]'))return;
        composing=type==='compositionstart';
        syncHistoryControls();
      },{signal:listeners.signal});
      root.addEventListener('input',event=>{
        if(event.target.closest('[data-history-form]'))syncHistoryControls();
        if(event.target.closest('[data-season-form]')){preview=null;q('[data-preview]')?.replaceChildren();}
      },{signal:listeners.signal});
      root.addEventListener('change',event=>{
        if(event.target.closest('[data-history-form]'))syncHistoryControls();
        if(!event.target.matches('[data-pick-season]')||busy)return;
        const s=list.seasons.find(x=>x.id===event.target.value);if(!s)return;
        for(const k of ['id','name','start','end'])q(`[data-season-form] [name="${k}"]`).value=s[k];
        preview=null;q('[data-preview]').replaceChildren();
      },{signal:listeners.signal});
      root.addEventListener('submit',event=>{
        event.preventDefault();if(busy)return;
        const target=event.target;
        if(target.matches('[data-season-form]')) {
          const data=Object.fromEntries(new FormData(target));data.basis='expectedShippingDate';
          preview=null;q('[data-preview]').replaceChildren();
          try{core.normalizeSeason(data);}catch(error){feedback(message(error),true);return;}
          void run(async()=>{const saved=await call('adminSaveSeason',{season:data,expectedRevision:list.revision});if(!saved.reused&&list.archives.some(a=>a.status==='archived'))await options.onChange?.();list=await call('adminReadSeasons');showPreview(await call('adminPreviewSeasonArchive',{seasonId:data.id,expectedRevision:list.revision}));feedback('已檢查完成，訂單尚未移動。');});
        } else if(target.matches('[data-history-form]') && !composing)void run(()=>search());
      }, {signal:listeners.signal});
      root.addEventListener('click',event=>{
        const b=event.target.closest('button');if(!b||!root.contains(b)||b.disabled||busy)return;
        if((b.dataset.page || b.dataset.export) && (!syncHistoryControls() || b.disabled))return;
        if(b.hasAttribute('data-reload'))void run(reload);
        else if(b.dataset.page)void run(()=>search(Number(b.dataset.page),filters));
        else if(b.dataset.export){let popup;if(b.dataset.export==='pdf'){popup=window.open('about:blank','_blank');if(!popup){feedback('請允許開啟列印視窗後再試。',true);return;}popup.opener=null;
          const doc=popup.document;
          doc.body.textContent='正在準備全部查詢結果…';
          if(doc.head && doc.createElement){
            const meta=doc.createElement('meta');
            meta.name='viewport';meta.content='width=device-width,initial-scale=1';doc.head.appendChild(meta);
            doc.body.style.cssText='display:grid;place-items:center;min-height:100dvh;box-sizing:border-box;margin:0;padding:20px;font:16px/1.6 sans-serif;color:#1c382e;background:#f5f8f5';
          }}void run(()=>exportAll(b.dataset.export,popup));}
        else if(b.dataset.detail){const o=history.orders.find(x=>x.orderNo===b.dataset.detail);q('[data-detail-content]').innerHTML=`<dl>${core.columns.filter(c=>o[c[0]]!==undefined&&o[c[0]]!=='').map(c=>`<dt>${escape(c[1])}</dt><dd>${escape(o[c[0]])}</dd>`).join('')}</dl>`;q('[data-detail-dialog]').showModal();q('[data-detail-content]').scrollTop=0;}
        else if(b.hasAttribute('data-close-detail'))q('[data-detail-dialog]').close();
        else if(b.hasAttribute('data-archive')&&preview&&allowExecution&&list.executionEnabled){if(!window.confirm(`確認封存「${preview.season.name}」的 ${preview.eligibleCount} 筆訂單？包含未付款和未寄出訂單，原表不變。`))return;mutation=mutation?.previewHash===preview.previewHash?mutation:{operationId:newId('op_'),seasonId:preview.season.id,previewHash:preview.previewHash,expectedRevision:list.revision};void run(async()=>{await call('adminArchiveSeason',mutation);mutation=null;await options.onChange?.();await reload();feedback('產季已封存。');});}
        else if(b.dataset.restore&&allowExecution&&list.executionEnabled){if(!window.confirm('解除封存後，這批訂單將回到未封存清單，已取消訂單仍預設隱藏，付款與出貨狀態不變。確定繼續？'))return;mutation=mutation?.archiveId===b.dataset.restore?mutation:{operationId:newId('op_'),archiveId:b.dataset.restore,expectedRevision:list.revision};void run(async()=>{await call('adminRestoreSeason',mutation);mutation=null;await options.onChange?.();await reload();feedback('已解除封存。');});}
      }, {signal:listeners.signal});
      root.className='season-panel';root.innerHTML='<p data-feedback class="season-message" role="status">正在讀取…</p><button type="button" data-reload>重試</button>';
      void run(reload);
      return {reload(){return run(reload);},clear(){epoch++;listeners.abort();busy=false;list=null;preview=null;history=null;mutation=null;root.innerHTML='<p>登入已變更，請重新開啟產季頁。</p>';}};
    }
  });
})();
