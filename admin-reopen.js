// The preview owns no live order objects or workflow controls. Its expiry never
// grants permission. Only a rendered response from the usual session read does.
(function (root) {
  'use strict';
  const cfg = root.ORDER_SYSTEM_CONFIG;
  if (!cfg?.features?.adminSeasonPreparation || !cfg.features.adminStartupWorkspace) return;
  const ns = [cfg.productId, cfg.customerId, cfg.environment].join(':') + ':';
  const key = ns + 'reopen-active-v1', owner = ns + 'admin-persistent-session-v1';
  const lifetime = 5 * 60 * 1000, limit = 12;
  const statuses = ['已安排出貨','已寄出','待確認','已排程','已確認','待出貨','待處理','已出貨','已取消'];
  const encode = s => new TextEncoder().encode(s);
  const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const un64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  let dialog, timer, finished = false, generation = 0, lastSavedAt = 0;
  const tickets = new WeakMap();
  // Page-local diagnostics only. Never persist or transmit preview measurements.
  let previewMs = null, initialReadMs = null, syncCount = 0;
  function updateTiming() {
    const output = document.getElementById('adminReopenSummary');
    if (!output) return;
    const first = previewMs === null ? '本次未顯示' : (previewMs/1000).toFixed(3)+' 秒';
    const read = Number.isFinite(initialReadMs) ? (initialReadMs/1000).toFixed(3)+' 秒' : '無計時';
    const synced = syncCount ? syncCount+' 次，最近一次 '+new Date().toTimeString().slice(0,8) : '尚無紀錄';
    output.textContent = '唯讀預覽出現時間　'+first+'\n首次讀單往返　'+read+'\n背景同步成功　'+synced;
  }
  function measurePreview(box, row) {
    requestAnimationFrame(() => {
      if (document.hidden || !box.open || !row?.isConnected) return;
      const r = row.getBoundingClientRect();
      if (r.width < 30 || r.height <= 0 || r.top >= innerHeight || r.bottom <= 0 ||
          !row.contains(document.elementFromPoint(r.left + r.width/2, Math.max(0,r.top)+Math.min(16,r.height/2)))) return;
      requestAnimationFrame(() => {
        if (!document.hidden && box.open && row.isConnected) previewMs = performance.now();
      });
    });
  }
  function ownerOf(token) {
    const record = JSON.parse(localStorage.getItem(owner) || 'null');
    return record?.version === 1 && !record.signedOut && token && record.token === token &&
      Number.isSafeInteger(record.expiresAt) && record.expiresAt > Date.now() &&
      record.expiresAt <= Date.now() + 30 * 86400000 ? record.expiresAt : 0;
  }
  async function cipher(token, salt, purpose = key) {
    const seed = await crypto.subtle.importKey('raw',encode(token),'HKDF',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:encode(purpose)},seed,
      {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  function clearView() {
    clearTimeout(timer);
    dialog?.close();
    dialog?.remove();
    dialog = null;
  }
  function forget() {
    ++generation;
    lastSavedAt = 0;
    clearView();
    try { localStorage.removeItem(key); } catch { /* unavailable */ }
  }
  function summary(order) {
    const actual = order.orderStatus === '已寄出' && String(order.actualShippingDate || '').trim();
    const date = root.getAdminExpectedDateLabel(actual || order.expectedShippingDate);
    const boxes = Number(order.totalBoxes);
    return {
      suffix: String(order.orderNo).match(/[A-Za-z0-9]{4}$/)?.[0] || '••••',
      date: date || '日期待確認',
      boxes: Number.isSafeInteger(boxes) && boxes>0 && boxes<=9999 ? boxes : null,
      status: statuses.includes(order.orderStatus) ? order.orderStatus : '待同步'
    };
  }
  async function save(orders, ticket) {
    try {
      if (!ticket || ticket.epoch!==generation || !ownerOf(ticket.token)) return;
      const rows = orders.filter(o=>String(o.orderStatus || '').trim()!=='已取消').slice(0,limit).map(summary);
      if (!rows.length) { forget(); return; }
      const seq = ++generation, stamp = Date.now();
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const aes = await cipher(ticket.token,salt);
      const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv},aes,
        encode(JSON.stringify({stamp,rows})));
      if (seq===generation && ownerOf(ticket.token)) {
        localStorage.setItem(key,JSON.stringify([b64(salt),b64(iv),b64(ciphertext)]));
        lastSavedAt = stamp;
      }
    } catch { /* An optional local preview must never delay or reject a live read. */ }
  }
  function element(tag, text, cls) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function show(rows, stamp, expiry) {
    if (typeof HTMLDialogElement==='undefined' || !HTMLDialogElement.prototype.showModal) return;
    const box = element('dialog');
    box.id = 'reopenPreview';
    box.setAttribute('aria-label','上次同步的未封存訂單，僅供預覽');
    box.addEventListener('cancel',e=>e.preventDefault());
    const wrap = element('section');
    const heading = element('header');
    heading.append(element('h1','未封存訂單'),element('span','唯讀預覽'));
    const clock = new Date(stamp).toTimeString().slice(0,5);
    const note = element('p','上次同步 '+clock+' · 正在更新，完成後才能改單或出貨。');
    note.setAttribute('role','status');
    wrap.append(heading,note);
    const list = element('ul');
    for (const row of rows) {
      const li = element('li',null,'reopen-row');
      const title = element('strong','訂單 ···· '+row.suffix);
      if (!list.childElementCount) title.setAttribute('elementtiming','order-preview');
      const details = element('div');
      details.append(title,element('small',(row.status==='已寄出'?'出貨日期　':'預計出貨　')+row.date));
      li.append(details,element('span',row.boxes ? row.boxes+' 盒' : '—'),element('b',row.status));
      list.append(li);
    }
    wrap.append(list,element('footer','僅列出上次前 '+rows.length+' 筆未取消訂單'));
    box.append(wrap);
    document.body.append(box);
    dialog=box;
    box.showModal();
    measurePreview(box,list.firstElementChild);
    timer=setTimeout(clearView,Math.max(0,expiry-Date.now()));
  }
  // Ordinary reloads keep the live workspace behind the existing startup lock.
  // Cold opens may still show the short-lived, read-only preview.
  const nav = root.performance?.getEntriesByType?.('navigation')?.[0];
  const reload = nav ? nav.type === 'reload' : root.performance?.navigation?.type === 1;
  // Paint only the prior navigation label while the login/first-read overlay blocks the page.
  // No workspace loader or action is started by this hint.
  function markReloadTab() {
    if (!reload || !root.AdminEarlyStartupRead) return;
    try {
      const tab = sessionStorage.getItem(ns + 'admin-active-tab-v1');
      const bar = document.querySelector('.admin-tab-bar');
      const tabs = [...bar.querySelectorAll('.admin-tab-btn')];
      const active = tabs.find(el => el.dataset.tab === (tab === 'groupOrders' ? 'orders' : tab));
      if (!active) return;
      for (const el of tabs) el.classList.toggle('active', el === active);
      bar.inert = true;
      document.documentElement.classList.add('admin-restoring');
    } catch { /* normal auth overlay */ }
  }
  function finishReload() {
    if (!document.documentElement.classList.contains('admin-restoring')) return;
    document.documentElement.classList.remove('admin-restoring');
    document.querySelector('.admin-tab-bar').inert = false;
  }
  const viewKey = ns + 'reload-view-v1';
  let viewRevision = 0, lastView = '', restoredView;
  function clearFilters() {
    ++viewRevision;
    restoredView = undefined;
    lastView = '';
    try { sessionStorage.removeItem(viewKey); } catch { /* optional storage */ }
  }
  async function rememberFilters(view, token) {
    try {
      if (!token || !ownerOf(token)) return;
      const text = JSON.stringify(view);
      if (text === lastView) return;
      const revision = ++viewRevision;
      lastView = text;
      if (text.length > 4096) { clearFilters(); return; }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const aes = await cipher(token,salt,viewKey);
      const data = await crypto.subtle.encrypt({name:'AES-GCM',iv},aes,encode(text));
      if (revision === viewRevision && ownerOf(token))
        sessionStorage.setItem(viewKey,JSON.stringify([salt,iv,data].map(b64)));
    } catch { clearFilters(); }
  }
  async function readFilters() {
    if (!reload) { clearFilters(); return; }
    try {
      const saved = sessionStorage.getItem(viewKey);
      if (!saved) return;
      const token = JSON.parse(localStorage.getItem(owner)||'null')?.token;
      if (!ownerOf(token) || saved.length > 24576) { clearFilters(); return; }
      const revision = viewRevision;
      const [salt,iv,data] = JSON.parse(saved).map(un64);
      const aes = await cipher(token,salt,viewKey);
      const bytes = await crypto.subtle.decrypt({name:'AES-GCM',iv},aes,data);
      if (revision === viewRevision && ownerOf(token))
        restoredView = {token, view:JSON.parse(new TextDecoder().decode(bytes))};
    } catch { clearFilters(); }
  }
  const filtersReady = readFilters();
  function takeFilters(token) {
    const saved = restoredView;
    restoredView = undefined;
    try { if (token && token === saved?.token && ownerOf(token)) return saved.view; } catch { clearFilters(); }
  }

  async function start() {
    if (reload) return;
    let raw;
    try {
      raw=localStorage.getItem(key);
      if (!raw) return;
      const token = JSON.parse(localStorage.getItem(owner)||'null')?.token;
      const expiresAt=ownerOf(token);
      if (!expiresAt || raw.length>8192) { forget(); return; }
      // The early reader has already rejected callbacks, sign-outs, offline,
      // compatibility mode, pending operations and unauthenticated sessions.
      if (!root.AdminEarlyStartupRead || document.hidden || !navigator.onLine) return;
      const epoch=generation;
      const [salt,iv,data]=JSON.parse(raw).map(un64);
      const aes=await cipher(token,salt);
      const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv},aes,data);
      const {stamp,rows}=JSON.parse(new TextDecoder().decode(bytes));
      if (!Number.isSafeInteger(stamp) || stamp>Date.now() || stamp+lifetime<=Date.now() ||
          !Array.isArray(rows) || !rows.length || rows.length>limit) throw Error('STALE');
      const display=()=>{
        if (finished || generation!==epoch || !ownerOf(token) || document.hidden ||
            !navigator.onLine || localStorage.getItem(key)!==raw || stamp+lifetime<=Date.now()) return;
        show(rows,stamp,Math.min(stamp+lifetime,expiresAt));
      };
      if (document.body) display();
      else {
        // Decrypt during stylesheet loading. Do not wait for the large admin
        // bundle and all the shipment tools before painting a non-interactive list.
        const bodyReady=new MutationObserver(()=>{
          if (!document.body) return;
          bodyReady.disconnect();
          try { display(); } catch { clearView(); }
        });
        bodyReady.observe(document.documentElement,{childList:true});
      }
    } catch {
      clearView();
      try { if (raw && raw===localStorage.getItem(key)) localStorage.removeItem(key); } catch {}
    }
  }
  root.AdminReopen = Object.freeze({
    forget, markReloadTab, filtersReady, takeFilters, rememberFilters, clearFilters,
    accepted(orders,token,elapsed) {
      if (!finished && initialReadMs === null && Number.isFinite(elapsed)) initialReadMs = elapsed;
      tickets.set(orders,{token,epoch:generation});
    },
    rendered(orders, unchanged = false) {
      const ticket=tickets.get(orders);
      tickets.delete(orders);
      // Renew only from a successful matching poll, at most once a minute
      // if there are no changes. A suspended tab cannot extend its own TTL.
      if (ticket && (!unchanged || Date.now()-lastSavedAt>=60000)) void save(orders,ticket);
    },
    finish() {finishReload();clearView();if (!finished) updateTiming();finished=true;},
    synced() {++syncCount;updateTiming();},
    fail() {finished=true;forget();}
  });
  root.addEventListener('storage',e=>{
    if (e.key===null || e.key===owner) clearFilters();
    if (e.key===null || e.key===owner || (e.key===key && !e.newValue)) {
      ++generation;
      lastSavedAt = 0;
      clearView();
    }
  });
  root.addEventListener('pagehide',()=>{finished=true;clearView()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearView()});
  root.addEventListener('offline',clearView);
  void start();
})(window);
