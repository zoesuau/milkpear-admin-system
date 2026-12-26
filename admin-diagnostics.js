/* Diagnostic telemetry is best-effort. It never retries a business request. */
(function () {
  'use strict';
  const config = window.ORDER_SYSTEM_CONFIG || {};
  if (config.customerId !== 'sanheyuan' || config.environment !== 'production') return;
  const rawFetch = window.fetch.bind(window);
  const endpoint = String(config.adminAuthDiagnosticsUrl || '').replace(/\/admin-auth-failures$/, '/admin-diagnostics');
  const prefix = 'sanheyuan:diagnostics:v2:';
  const MAX_QUEUE = 500, MAX_HISTORY = 100, MAX_AGE = 7 * 86400000;
  const actions = new Set(['adminAuth','adminValidateSession','adminReadOrders','adminReadOrderSnapshot','adminReadProductCatalog','adminReadShipmentResults','adminCreateOrder','adminCheckCreateOrderResult','adminUpdateOrderContent','adminUpdateOrderWorkflow','adminUpdateOrderAdminNote','adminCancelOrder','adminMarkOrderShipped','adminBatchMarkOrdersShipped','adminAdjustProductInventory','adminReadInventoryAdjustmentResult','adminBatchMarkGroupOrderPaid','adminCloseGroupOrder','adminCloseShippingBatch','adminCreateEzcatExportBatch','adminCreateGroupOrder','adminCreateGroupOrderChild','adminDownloadEzcatExportBatch','adminImportTrackingNumbers','adminReadEzcatExportCandidates','adminReadGroupOrders','adminReadProductInventoryContext','adminReadShippingBatches','adminSearchCustomers','adminSetGroupCodAmount','adminSyncOrderSnapshot','adminUpdateGroupOrder','adminUpdateProductManagement','adminUpdateProductFields','adminReadProductSaveResult','adminUploadBannerImage','adminUpsertShippingBatch']);
  const stages = new Set(['REQUEST','RESPONSE','RESULT','RENDER','RECONCILE','PAGE','NETWORK','AUTH','FLOW']);
  const flowNames = new Set(['startup','auth','save','query','workspace']);
  const flowPhases = new Set(['start','auth_complete','first_usable','full_data','waiting_ui','save_confirmed','ui_updated','complete']);
  const MAX_FLOW_AGE = 30 * 60000, MAX_FLOWS = 100, MAX_FLOW_REQUESTS = 200;
  const flows = new Map(), requestFlows = new Map();
  const workspaceWaitCodes = new Set(['WORKSPACE_WAIT_DRAFT','WORKSPACE_WAIT_SELECTION','WORKSPACE_WAIT_HIDDEN']);
  const outcomes = new Set(['started','success','failure','interrupted','online','offline','visible','hidden']);
  const codes = new Set(['OK','UNKNOWN_ERROR','AUTH_START_FAILED','AUTH_PROVIDER_CALLBACK_ERROR','AUTH_CALLBACK_CONTEXT_MISSING','AUTH_CALLBACK_STATE_MISMATCH','AUTH_CALLBACK_PARAMETER_MISSING','ADMIN_AUTH_PENDING','ADMIN_AUTH_RESULT_NOT_FOUND','ADMIN_AUTH_RESTART_REQUIRED','ADMIN_AUTH_RECOVERY_EXPIRED','ADMIN_AUTH_RECOVERY_CONTEXT_INVALID','ADMIN_AUTH_RESULT_UNAVAILABLE','ADMIN_AUTH_CONTEXT_INVALID','ADMIN_SESSION_STORE_FAILED','LINE_ADMIN_AUTH_FAILED','LINE_NONCE_MISMATCH','LINE_AUTH_CONFIG_MISSING','LINE_ID_TOKEN_VERIFY_FAILED','LINE_ID_TOKEN_MISSING','INVALID_REDIRECT_URI','GOOGLE_AUTH_REQUIRED','GAS_SERVER_ERROR','GAS_AUTH_REQUEST_FAILED','LINE_TOKEN_EXCHANGE_FAILED','INVENTORY_RESULT_UNCONFIRMED','INVENTORY_REVIEW_REQUIRED','INVENTORY_UPDATE_INDETERMINATE','INVENTORY_PENDING_CHANGED','INVENTORY_STOCK_CHANGED','INVENTORY_UPDATE_BUSY','INVENTORY_REQUEST_KEY_CONFLICT','PRODUCT_SAVE_UNCONFIRMED','PRODUCT_SAVE_REVIEW_REQUIRED','PRODUCT_FIELD_CONFLICT','PRODUCT_SAVE_REQUEST_CONFLICT','PRODUCT_SAVE_RECEIPT_INVALID','PRODUCT_CATALOG_STALE','PRODUCT_CATALOG_INVALID','PRODUCT_CATALOG_HEADER_MISMATCH','PRODUCT_CATALOG_VERSION_REQUIRED','PRODUCT_MANAGEMENT_UPDATE_BUSY','PRODUCT_MANAGEMENT_UPDATE_FAILED','PRODUCT_MANAGEMENT_SAVE_FAILED','PRODUCT_ID_CODE_IMMUTABLE','PRODUCT_SPEC_IMMUTABLE','PRODUCT_SHIPPING_RULE_INVALID','PRODUCT_STOCK_SEPARATE_ACTION_REQUIRED','SITE_SETTINGS_INVALID','SITE_SETTINGS_HEADER_MISMATCH','NETWORK_ERROR','GAS_TIMEOUT','GAS_NON_JSON_RESPONSE','ADMIN_NETWORK_OFFLINE','ADMIN_SESSION_REQUIRED','ADMIN_SESSION_VALIDATION_FAILED','GAS_AUTH_RESPONSE_INVALID','LINE_AUTH_MISSING_FIELD','LINE_AUTH_FAILED','AUTH_GOOGLE_403','SHIPMENT_RESPONSE_TIMEOUT','SHIPMENT_READBACK_FAILED','SHIPMENT_READBACK_INVALID','SHIPMENT_RESPONSE_INVALID','SHIPMENT_RENDER_FAILED','SHIPMENT_STATE_PENDING','SHIPMENT_PAUSED','SHIPMENT_BUDGET_EXHAUSTED','SHIPMENT_NOT_COMMITTED','SAVE_UI_UPDATE_FAILED','ADMIN_MUTATION_UNCONFIRMED','ADMIN_MUTATION_BUSY','ADMIN_MUTATION_PREVIOUS_RESOLVED','ADMIN_MUTATION_STORAGE_INVALID','ORDER_CREATE_FAILED','ORDER_CREATE_INDETERMINATE','ORDER_CREATE_LOCAL_UPDATE_FAILED','PRODUCT_STOCK_INSUFFICIENT','ADMIN_ORDERS_READ_FAILED','ADMIN_ORDER_FILTER_INVALID','ADMIN_ORDER_SEARCH_QUERY_INVALID','ADMIN_ORDER_SNAPSHOT_PAGE_UNAVAILABLE','ADMIN_ORDER_SNAPSHOT_PAGE_INVALID','ADMIN_ORDER_SNAPSHOT_VERSION_NOT_READY','ADMIN_ORDER_SNAPSHOT_UNAVAILABLE','ADMIN_ORDER_SNAPSHOT_PENDING_UNAVAILABLE','ADMIN_ORDER_SNAPSHOT_SYNC_FAILED','REQUEST_KEYS_INVALID','CUSTOMER_SEARCH_FAILED','ABORTED','UNCONFIRMED','WORKSPACE_WAIT_DRAFT','WORKSPACE_WAIT_SELECTION','WORKSPACE_WAIT_HIDDEN','WORKSPACE_SESSION_CHANGED','WORKSPACE_QUERY_CHANGED','WORKSPACE_MUTATION_CHANGED','WORKSPACE_VERSION_CHANGED','WORKSPACE_RENDER_FAILED','WORKSPACE_READ_FAILED','WORKSPACE_STALE_DATA','WORKSPACE_LOAD_FAILED']);
  let storageOK = true, pending = new Map(), history = [], dropped = 0, timer, uploading = false, retry = 0, lastUpload = '', uploadState = '';
  // Keep this page's startup result separate from the rolling polling history.
  // Only bounded timing and fixed mode labels are retained, never order data.
  let startupView = {mode:'unknown',flowId:null,startedAt:null,authMs:null,fullMs:null,uiMs:null,failed:false,hidden:false,workspaceId:null};
  function startupMode(mode) {
    if (!['complete','page'].includes(mode)) return;
    startupView.mode = mode;
    render();
  }
  function observeStartup(event) {
    if (event.pageId !== pageId) return;
    if (event.stage === 'PAGE' && event.outcome === 'hidden' && startupView.flowId && startupView.uiMs === null) startupView.hidden = true;
    if (event.stage !== 'FLOW' || !event.flowId) return;
    if (event.flowName === 'startup' && event.phase === 'start') {
      startupView = {...startupView,flowId:event.flowId,startedAt:event.flowStartedAt,authMs:null,fullMs:null,uiMs:null,failed:false,hidden:false,workspaceId:null};
    }
    if (!startupView.flowId) return;
    const startup = event.flowName === 'startup' && event.flowId === startupView.flowId;
    if (event.flowName === 'workspace' && event.phase === 'start' && startupView.uiMs === null) startupView.workspaceId = event.flowId;
    const workspace = event.flowName === 'workspace' && event.flowId === startupView.workspaceId;
    if (!startup && !workspace) return;
    const elapsed = (workspace ? event.flowStartedAt - startupView.startedAt : 0) + event.flowElapsedMs;
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > MAX_FLOW_AGE) return;
    if (event.outcome === 'success') {
      if (startup && event.phase === 'auth_complete' && startupView.authMs === null) startupView.authMs = elapsed;
      if (event.phase === 'full_data') startupView.fullMs = elapsed;
      if (event.phase === 'ui_updated' && startupView.fullMs !== null) {startupView.uiMs = elapsed;startupView.failed = false;}
    }
    if (event.phase === 'complete' && ['failure','interrupted'].includes(event.outcome) && startupView.uiMs === null) startupView.failed = true;
  }
  function renderStartup() {
    const el = document.getElementById('adminStartupSummary');
    if (!el) return;
    const seconds = value => value === null ? '尚未完成' : (value / 1000).toFixed(2) + ' 秒';
    const mode = {complete:'完整訂單一次載入',page:'第一頁後補完整訂單',unknown:'確認中'}[startupView.mode];
    const result = startupView.failed ? '本次未完成' : startupView.uiMs === null ? '等待完成' : startupView.uiMs <= 3000 ? '已達標' : '尚未達標';
    el.textContent = `本次開啟後台\n載入方式：${mode}\n登入確認：${seconds(startupView.authMs)}\n完整資料就緒：${seconds(startupView.fullMs)}\n完整畫面就緒：${seconds(startupView.uiMs)}\n3 秒目標：${result}\n計時從本頁開始載入，包含頁面下載與登入確認；不含之前的 LINE 頁面操作。${startupView.hidden?'\n載入期間曾切換畫面，以上時間包含背景等待。':''}`;
  }
  const uuid = () => crypto.randomUUID();
  function read(key, fallback) { try { return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback; } catch { storageOK = false; return fallback; } }
  function write(key, value) { try { localStorage.setItem(prefix + key, JSON.stringify(value)); } catch { storageOK = false; } }
  const isId = x => typeof x === 'string' && /^[a-f0-9-]{36}$/.test(x);
  let deviceId = read('device', ''); if (!isId(deviceId)) { deviceId = uuid(); write('device', deviceId); }
  const pageId = uuid();
  const version = document.documentElement.dataset.releaseVersion || 'unknown';
  // Only fixed enums cross the diagnostic boundary. Never store response text,
  // arbitrary error names, URLs, customer fields or credentials.
  const responseContractFields = {
    shape: ['OBJECT','ARRAY','NULL','PRIMITIVE'],
    action: ['MATCH','MUTATION_ENVELOPE','MISSING','DIFFERENT','INVALID'],
    ok: ['TRUE','FALSE','MISSING','INVALID'],
    errorField: ['ERROR_CODE','ERROR','NONE'],
    errorType: ['STRING','OBJECT','ARRAY','NUMBER','BOOLEAN','NONE'],
    errorCode: ['ALLOWED','UNRECOGNIZED','ABSENT'],
    stage: ['SESSION','SESSION_STORE_READ','SESSION_LOOKUP','ROUTING','LEGACY_SHEETS_READ','SNAPSHOT_CACHE_READ','SNAPSHOT_FIRESTORE_READ','SNAPSHOT_PAGE_READ','SNAPSHOT_VERSION_VERIFY','SNAPSHOT_DRIVE_FALLBACK','FILTER_VALIDATE','CUSTOMER_SEARCH_INDEX_READ','CUSTOMER_SEARCH_MATCH','SERIALIZE','RESPONSE','PRODUCT_CATALOG_READ','PRODUCT_OPERATIONS_READ','PRODUCT_CATALOG_VERSION','SITE_SETTINGS_READ'],
    reason: ['GOOGLE_SERVICE_TRANSIENT','SHEET_READ_FAILED','REQUEST_VALIDATION_FAILED','DATA_READ_FAILED','SESSION_INVALID','CUSTOMER_SEARCH_INDEX_HEADER_MISMATCH','CUSTOMER_SEARCH_INDEX_BUSY'],
  };
  function sanitizeResponseContract(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const result = {};
    for (const [key, allowed] of Object.entries(responseContractFields)) result[key] = allowed.includes(value[key]) ? value[key] : '';
    return result;
  }

  function sanitizeCatalogTiming(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const result = {};
    for (const key of ['serverElapsedMs','sessionMs','catalogMs','operationsMs','versionMs','settingsMs']) {
      result[key] = Number.isFinite(value[key]) && value[key] >= 0 ? Math.min(600000, value[key]) : null;
    }
    result.operationsOutcome = ['NOT_ATTEMPTED','SKIPPED','SUCCESS','FAILED'].includes(value.operationsOutcome) ? value.operationsOutcome : 'UNKNOWN';
    return result;
  }
  function sanitizeCatalogAttempt(value) {
    return Number.isInteger(value) && value >= 1 && value <= 3 ? value : null;
  }

  // These are nested spans from one response, not additive totals. In particular,
  // gasTotalMs is inside executionHeadersMs, which is inside admin_api.
  const transportTimingActions = new Set(['adminAuth','adminValidateSession','adminReadOrderSnapshot','adminReadOrders']);
  const transportTimingKeys = new Set(['admin_api','tokenMs','tokenRefreshed','firestoreHeadersMs','firestoreBodyMs','executionHeadersMs','executionBodyMs','gasIdentityMs','gasInputValidationMs','gasHandlerMs','gasFinalizeMs','gasTotalMs']);
  function sanitizeTransportTiming(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const result = {};
    for (const key of transportTimingKeys) {
      if (!Object.prototype.hasOwnProperty.call(value,key)) continue;
      const ms = value[key];
      if (Number.isFinite(ms) && ms >= 0 && ms <= 120000 && (key !== 'tokenRefreshed' || ms === 0 || ms === 1)) result[key] = Math.round(ms * 1000) / 1000;
    }
    return Object.keys(result).length ? result : null;
  }
  function transportTimingFields(value) {
    if (!transportTimingActions.has(value.action) || !['RESPONSE','RESULT'].includes(value.stage)) return {};
    const timing = sanitizeTransportTiming(value.transportTiming);
    return timing ? {transportTiming:timing} : {};
  }
  function readTransportTiming(response) {
    try {
      const header = response.headers.get('server-timing');
      if (typeof header !== 'string' || header.length > 8192) return null;
      const timing = {}, seen = new Set();
      for (const entry of header.split(',')) {
        const match = /^\s*([A-Za-z][A-Za-z0-9_]*)\s*;\s*dur\s*=\s*(\d+(?:\.\d+)?)\s*$/.exec(entry);
        if (!match || !transportTimingKeys.has(match[1])) continue;
        // Ambiguous duplicate metrics stay unknown rather than picking a winner.
        if (seen.has(match[1])) {delete timing[match[1]]; continue;}
        seen.add(match[1]);timing[match[1]] = Number(match[2]);
      }
      return sanitizeTransportTiming(timing);
    } catch { return null; }
  }

  function sanitizeSnapshotTiming(value) {
    if (!value || typeof value !== 'object') return null;
    const readReasons = new Set(['NOT_ATTEMPTED','DISABLED','DIRTY','VERSION_MISSING','INDEX_MISSING','VERSION_MISMATCH','INDEX_INVALID','SEGMENT_MISSING','SEGMENT_INVALID','LENGTH_MISMATCH','CHECKSUM_MISMATCH','MANIFEST_INVALID','PUBLICATION_CHANGED','HIT','SUMMARY_HIT','SUMMARY_FALLBACK','READ_EXCEPTION','REQUIRED_VERSION_MISMATCH']);
    const writeReasons = new Set(['NOT_ATTEMPTED','DIRTY','VERSION_MISSING','VERSION_MISMATCH','MANIFEST_INVALID','TOO_LARGE','PUBLICATION_CHANGED','STORED','SUMMARY_STORED','WRITE_EXCEPTION']);
    const result = {};
    for (const key of ['serverElapsedMs','sessionMs','cacheMs','manifestMs','chunksMs','firestoreMs','driveMs','snapshotConfigReadMs','snapshotCacheIoMs','snapshotCacheDecodeMs','snapshotCacheWriteMs']) {
      result[key] = Number.isFinite(value[key]) && value[key] >= 0 ? Math.min(600000, value[key]) : null;
    }
    for (const [key, limit] of Object.entries({snapshotConfigReadCount:1000,snapshotRemoteChunkCount:128,snapshotInlineChunkCount:128})) {
      result[key] = Number.isInteger(value[key]) && value[key] >= 0 ? Math.min(limit, value[key]) : null;
    }
    result.cacheHit = typeof value.cacheHit === 'boolean' ? value.cacheHit : null;
    result.cacheReadReason = readReasons.has(value.cacheReadReason) ? value.cacheReadReason : 'UNKNOWN';
    result.cacheWriteReason = writeReasons.has(value.cacheWriteReason) ? value.cacheWriteReason : 'UNKNOWN';
    return result;
  }

  // Match only IDs generated by createAdminDiagnosticRequestId; use the same
  // separator normalization as the GAS execution logger. Never accept arbitrary text.
  function safeRequestId(value) {
    if (typeof value !== 'string') return '';
    const match = /^(admin[A-Za-z0-9]{1,60})[|_](?:([a-f0-9]{32})|([0-9]{13}[a-z0-9]{1,20}))$/.exec(value);
    if (!match || !(actions.has(match[1]) || ['adminReadOrderSnapshotBootstrap','adminReadOrderPage'].includes(match[1]))) return '';
    return value.replace('|', '_');
  }

  function sanitizeFlow(value) {
    const valid = typeof value.flowId === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value.flowId)
      && flowNames.has(value.flowName) && flowPhases.has(value.phase)
      && Number.isFinite(value.flowStartedAt) && value.flowStartedAt <= value.at + 300000
      && value.flowStartedAt >= value.at - MAX_FLOW_AGE
      && Number.isFinite(value.flowElapsedMs) && value.flowElapsedMs >= 0 && value.flowElapsedMs <= MAX_FLOW_AGE;
    return valid ? {flowId:value.flowId,flowName:value.flowName,phase:value.phase,flowStartedAt:value.flowStartedAt,flowElapsedMs:value.flowElapsedMs}
      : {flowId:'',flowName:'',phase:'',flowStartedAt:null,flowElapsedMs:null};
  }

  function clean(value) {
    if (!value || !isId(value.id) || !isId(value.operationId) || !isId(value.deviceId) || !isId(value.pageId)) return null;
    if (!Number.isFinite(value.at) || value.at < Date.now() - MAX_AGE || value.at > Date.now() + 300000) return null;
    return {...sanitizeFlow(value),...transportTimingFields(value),requestId:safeRequestId(value.requestId), id:value.id, operationId:value.operationId, deviceId:value.deviceId, pageId:value.pageId, at:value.at,
      action:actions.has(value.action) ? value.action : 'client', stage:stages.has(value.stage) ? value.stage : 'RESULT',
      outcome:outcomes.has(value.outcome) ? value.outcome : 'failure',
      code:typeof value.code==='string' && (codes.has(value.code) || /^HTTP_[45]\d\d$/.test(value.code)) ? value.code : 'UNKNOWN_ERROR',
      elapsedMs:Math.min(600000, Math.max(0, Number(value.elapsedMs) || 0)),
      headersMs:Number.isFinite(value.headersMs) ? Math.min(600000,Math.max(0,value.headersMs)) : null,
      responseContract:value.stage==='RESULT' ? sanitizeResponseContract(value.responseContract) : null,
      catalogAttempt:value.action==='adminReadProductCatalog' ? sanitizeCatalogAttempt(value.catalogAttempt) : null,
      catalogTiming:value.action==='adminReadProductCatalog' && value.stage==='RESULT' ? sanitizeCatalogTiming(value.catalogTiming) : null,
      snapshotTiming:value.action==='adminReadOrderSnapshot' && value.stage==='RESULT' ? sanitizeSnapshotTiming(value.snapshotTiming) : null,
      bodyMs:Number.isFinite(value.bodyMs) ? Math.min(600000,Math.max(0,value.bodyMs)) : null,
      responseHost:['google-script','google-content','other','unknown'].includes(value.responseHost) ? value.responseHost : 'unknown',
      redirected:typeof value.redirected === 'boolean' ? value.redirected : null,
      httpStatus:Number.isInteger(value.httpStatus) && value.httpStatus >= 100 && value.httpStatus <= 599 ? value.httpStatus : null,
      version:/^[a-zA-Z0-9._-]{1,80}$/.test(value.version) ? value.version : 'unknown',
      deviceType:['mobile','desktop','unknown'].includes(value.deviceType) ? value.deviceType : 'unknown',
      online:value.online === true};
  }
  const deviceType = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '') ? 'mobile' : 'desktop';
  function restore() {
    const rows = read('history', []); history = Array.isArray(rows) ? rows.map(clean).filter(Boolean).slice(-MAX_HISTORY) : [];
    const rowsPending = read('queue', []); if (Array.isArray(rowsPending)) for (const r of rowsPending) { const e=clean(r); if(e) pending.set(e.id,e); }
    dropped = Math.max(0, Number(read('dropped',0)) || 0);
  }
  function syncQueue() {
    // Merge rather than overwrite another tab's pending records. Server deduplication
    // makes acknowledgement loss / tab races safe (only diagnostics are replayed).
    const saved = read('queue', []);
    if (Array.isArray(saved)) for (const r of saved) {const e=clean(r); if(e) pending.set(e.id,e);}
    for (const [id,e] of pending) if (!clean(e)) {pending.delete(id); dropped++;}
    while (pending.size > MAX_QUEUE) {pending.delete(pending.keys().next().value); dropped++;}
    write('queue',[...pending.values()]); write('dropped',dropped);
  }
  function schedule(delay=3000) { if (!timer) timer=setTimeout(()=>{timer=null; void flush();},delay); }
  function record(input={}) {
    try {
      const e=clean({...input,id:uuid(),operationId:isId(input.operationId)?input.operationId:uuid(),deviceId,pageId,at:Date.now(),version,deviceType,online:navigator.onLine !== false});
      if(!e)return; observeStartup(e); history.push(e); history=history.slice(-MAX_HISTORY);pending.set(e.id,e);
      write('history',history);syncQueue();render();schedule();
    } catch { /* Must not affect application control flow. */ }
  }
  const flowClock = () => typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
  function pruneFlows() {
    for (const [id,state] of flows) if (flowClock() - state.startedClock > MAX_FLOW_AGE) flows.delete(id);
    while (flows.size > MAX_FLOWS) flows.delete(flows.keys().next().value);
    for (const [id,state] of requestFlows) if (!flows.has(state.handle.flowId)) requestFlows.delete(id);
    while (requestFlows.size > MAX_FLOW_REQUESTS) requestFlows.delete(requestFlows.keys().next().value);
  }
  function activeFlow(handle) {
    pruneFlows();
    const state = handle && flows.get(handle.flowId);
    return state && state.handle === handle ? state : null;
  }
  function flowMetadata(state) {
    if (!state) return {};
    return {flowId:state.handle.flowId,flowName:state.handle.flowName,flowStartedAt:state.handle.startedAt,
      phase:state.phase,flowElapsedMs:Math.max(0,flowClock()-state.startedClock)};
  }
  function beginFlow(name,options={}) {
    try {
      // A callback reload may restore only this safe identity/timestamp pair.
      // Runtime handles remain opaque, so arbitrary objects cannot mark a flow.
      if (!flowNames.has(name) || !options || typeof options!=='object' || Array.isArray(options)) return null;
      const now=Date.now(),restoring=options.flowId!==undefined||options.startedAt!==undefined;
      let flowId=options.flowId,startedAt=options.startedAt;
      if (restoring) {
        // The first callback already has a validated start time but no flow ID.
        // Generate its identity once; later reloads pass the complete pair.
        if (flowId===undefined && Number.isFinite(startedAt)) flowId=uuid();
        if (typeof flowId!=='string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(flowId)
          || !Number.isFinite(startedAt) || startedAt>now || startedAt<now-MAX_FLOW_AGE) return null;
        pruneFlows();const existing=flows.get(flowId);
        if (existing) return existing.handle.flowName===name&&existing.handle.startedAt===startedAt ? existing.handle : null;
      } else {
        flowId=uuid();startedAt=now;
        // Include navigation/download/parse time in startup acceptance. Other
        // operations still begin at their actual action, never page navigation.
        const navigationAt = typeof performance !== 'undefined' ? performance.timeOrigin : null;
        if (name === 'startup' && Number.isFinite(navigationAt) && navigationAt <= now && navigationAt >= now-MAX_FLOW_AGE) startedAt=navigationAt;
      }
      const handle = Object.freeze({flowId,flowName:name,startedAt});
      const state = {handle,startedClock:flowClock()-(now-startedAt),operationId:uuid(),phase:'start',marked:new Set(['start'])};
      flows.set(handle.flowId,state);pruneFlows();
      record({...flowMetadata(state),operationId:state.operationId,stage:'FLOW',outcome:'started',code:'OK'});
      return handle;
    } catch { return null; }
  }
  function bindRequestToFlow(value,handle) {
    try {
      const id=safeRequestId(value),state=activeFlow(handle);
      // A retained startup handle must not claim later polling requests. Requests
      // already sent keep their captured state for late responses in fetch below.
      if (!id || !state || state.marked.has('complete') || (requestFlows.has(id) && requestFlows.get(id)!==state)) return false;
      requestFlows.set(id,state);pruneFlows();return true;
    } catch { return false; }
  }
  function markFlow(handle,phase,options={}) {
    try {
      const state=activeFlow(handle);
      if (!state || !flowPhases.has(phase)) return false;
      // At most three fixed waiting reasons per workspace; other milestones stay once.
      const waiting = phase === 'waiting_ui';
      if (waiting && (state.handle.flowName !== 'workspace' || !workspaceWaitCodes.has(options?.code))) return false;
      const markKey = waiting ? phase + ':' + options.code : phase;
      if (state.marked.has(markKey)) return false;
      state.phase=phase;state.marked.add(markKey);
      record({...flowMetadata(state),operationId:state.operationId,stage:'FLOW',outcome:waiting?'started':options?.outcome||'success',code:options?.code||'OK',requestId:options?.requestId});
      if (phase==='complete') {flows.delete(handle.flowId);pruneFlows();}
      return true;
    } catch { return false; }
  }
  function finishFlow(handle,options={}) { return markFlow(handle,'complete',options); }
  // Old seasonal reads had no poll marker. Keep ambiguous successful fragments
  // under the existing local queue limits, without replaying them on upgrade.
  // Always send explicit flows, failures and their still-pending companions.
  function uploadable() {
    const rows = [...pending.values()];
    const failed = new Set(rows.filter(e=>e.outcome==='failure').map(e=>e.operationId));
    return rows.filter(e=>!(e.version==='20261129-admin-early-startup-v1' &&
      e.action==='adminReadOrders' && /^adminReadOrders_[a-f0-9]{32}$/.test(e.requestId) &&
      !e.flowId && !failed.has(e.operationId) && e.code==='OK' &&
      ((e.stage==='REQUEST' && e.outcome==='started') ||
       (['RESPONSE','RESULT'].includes(e.stage) && e.outcome==='success'))));
  }
  async function flush() {
    if(uploading || !endpoint || navigator.onLine === false)return;
    syncQueue(); const ready=uploadable(); if(!ready.length){render();return;}
    uploading=true;uploadState='正在背景上傳';render();
    // New timing fields must not push a valid batch beyond the collector's 32 KiB
    // limit. This changes only diagnostic batching, never a business request.
    const batch=[], payload={productId:config.productId,customerId:config.customerId,environment:config.environment,events:batch};
    for (const event of ready.slice(0,20)) {
      batch.push(event);
      if (new TextEncoder().encode(JSON.stringify(payload)).byteLength > 32768) {batch.pop();break;}
    }
    const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),10000);
    try {
      const response=await rawFetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal:controller.signal,keepalive:true});
      const result=await response.json();if(!response.ok || result.ok!==true || !Array.isArray(result.ack))throw new Error('UPLOAD_FAILED');
      const sent=new Set(batch.map(e=>e.id));syncQueue();
      for(const id of result.ack)if(sent.has(id))pending.delete(id);
      write('queue',[...pending.values()]);retry=0;lastUpload=new Date().toLocaleString();uploadState='';
    } catch {retry++;uploadState='上傳暫未成功，紀錄已保留，會自動再試';}
    finally {clearTimeout(timeout);uploading=false;render();if(uploadable().length)schedule(Math.min(60000,3000 * 2 ** Math.min(retry,5)));}
  }
  const labels={REQUEST:'請求開始',RESPONSE:'伺服器回覆',RESULT:'處理結果',RENDER:'畫面更新',RECONCILE:'查回結果',PAGE:'頁面狀態',NETWORK:'網路狀態',AUTH:'登入流程',FLOW:'整段操作'};
  const workspaceCodeLabels={
    WORKSPACE_WAIT_DRAFT:'保留草稿，等待套用', WORKSPACE_WAIT_SELECTION:'保留已選訂單，等待套用', WORKSPACE_WAIT_HIDDEN:'頁面隱藏，等待套用',
    WORKSPACE_SESSION_CHANGED:'登入狀態已變更，停止套用', WORKSPACE_QUERY_CHANGED:'查詢已變更，停止套用',
    WORKSPACE_MUTATION_CHANGED:'訂單已更新，停止套用', WORKSPACE_VERSION_CHANGED:'畫面版本已變更，停止套用',
    WORKSPACE_RENDER_FAILED:'完整資料畫面套用失敗', WORKSPACE_READ_FAILED:'完整資料讀取未完成',
    WORKSPACE_STALE_DATA:'完整資料為備援舊資料，未套用', WORKSPACE_LOAD_FAILED:'背景完整資料流程異常',
  };
  const flowLabels={startup:'開啟後台',auth:'登入',save:'儲存',query:'查詢',workspace:'背景完整資料'};
  const phaseLabels={start:'開始',auth_complete:'登入完成',first_usable:'第一頁可操作',full_data:'完整資料已就緒',waiting_ui:'等待套用畫面',save_confirmed:'儲存已確認',ui_updated:'畫面已更新',complete:'結束'};
  function responseMetadata(response) {
    let responseHost='unknown';
    try {const host=new URL(response.url).hostname;
      responseHost=host==='script.google.com'?'google-script':host==='script.googleusercontent.com'?'google-content':'other';
    } catch {}
    return {responseHost,redirected:typeof response.redirected==='boolean'?response.redirected:null,transportTiming:readTransportTiming(response)};
  }
  function observeResponseContract(body, action) {
    const object = body !== null && typeof body === 'object' && !Array.isArray(body);
    const selectedError = object ? body.errorCode || body.error : undefined;
    const hasError = !!selectedError;
    return sanitizeResponseContract({
      shape: body === null ? 'NULL' : Array.isArray(body) ? 'ARRAY' : object ? 'OBJECT' : 'PRIMITIVE',
      action: !object || body.action === undefined ? 'MISSING'
        : typeof body.action !== 'string' ? 'INVALID'
        : body.action === action ? 'MATCH'
        : body.action === 'adminReadOrderMutationResult' ? 'MUTATION_ENVELOPE' : 'DIFFERENT',
      ok: !object || body.ok === undefined ? 'MISSING' : body.ok === true ? 'TRUE' : body.ok === false ? 'FALSE' : 'INVALID',
      errorField: !hasError ? 'NONE' : body.errorCode ? 'ERROR_CODE' : 'ERROR',
      errorType: !hasError ? 'NONE' : Array.isArray(selectedError) ? 'ARRAY' : typeof selectedError === 'object' ? 'OBJECT' : typeof selectedError === 'string' ? 'STRING' : typeof selectedError === 'number' ? 'NUMBER' : 'BOOLEAN',
      errorCode: !hasError ? 'ABSENT' : typeof selectedError==='string' && (codes.has(selectedError) || /^HTTP_[45]\d\d$/.test(selectedError)) ? 'ALLOWED' : 'UNRECOGNIZED',
      stage: object ? body.diagnostic?.stage || body.diagnostic?.step : '',
      reason: object ? body.diagnostic?.reason : '',
    });
  }
  function formatResponseContract(value) {
    const c = sanitizeResponseContract(value);
    if (!c) return '';
    return `｜回覆格式 ${c.shape}｜動作 ${c.action}｜ok ${c.ok}｜錯誤欄位 ${c.errorField}/${c.errorType}/${c.errorCode}${c.stage ? '｜後端階段 '+c.stage : ''}${c.reason ? '｜後端原因 '+c.reason : ''}`;
  }
  function formatCatalogTiming(value) {
    const t = sanitizeCatalogTiming(value);
    if (!t) return '';
    const names = {serverElapsedMs:'後端處理',sessionMs:'登入檢查',catalogMs:'商品目錄',operationsMs:'訂單統計',versionMs:'目錄版本',settingsMs:'網站設定'};
    return Object.entries(names).filter(([key]) => t[key] !== null).map(([key,label]) => '｜'+label+' '+(t[key]/1000).toFixed(2)+' 秒').join('')+'｜統計狀態 '+t.operationsOutcome;
  }
  function format(e){const flow=sanitizeFlow(e);return `${new Date(e.at).toLocaleString()}｜${e.action}｜${labels[e.stage]||e.stage}｜${e.outcome}｜${workspaceCodeLabels[e.code] ? workspaceCodeLabels[e.code]+'（'+e.code+'）' : e.code}${e.elapsedMs?'｜'+(e.elapsedMs/1000).toFixed(2)+' 秒':''}${flow.flowId?'｜'+flowLabels[flow.flowName]+'・'+phaseLabels[flow.phase]+'｜整段 '+Math.round(flow.flowElapsedMs)+' 毫秒':''}${e.headersMs!==null&&e.headersMs!==undefined?'｜回應標頭 '+(e.headersMs/1000).toFixed(2)+' 秒':''}${e.bodyMs!==null&&e.bodyMs!==undefined?'｜回覆副本觀察 '+(e.bodyMs/1000).toFixed(2)+' 秒':''}${e.responseHost&&e.responseHost!=='unknown'?'｜'+e.responseHost:''}${e.redirected===true?'｜已轉址':''}${e.outcome==='failure'?formatResponseContract(e.responseContract):''}${e.catalogAttempt?'｜第 '+e.catalogAttempt+' 次請求':''}${formatCatalogTiming(e.catalogTiming)}${e.snapshotTiming?'｜快取讀取 '+e.snapshotTiming.cacheReadReason+'｜快取存入 '+e.snapshotTiming.cacheWriteReason+(e.snapshotTiming.serverElapsedMs!==null?'｜後端 '+(e.snapshotTiming.serverElapsedMs/1000).toFixed(2)+' 秒':''):''}\n操作 ${e.operationId}${e.requestId ? "｜請求 " + e.requestId : ""}${flow.flowId?'｜流程 '+flow.flowId:''}｜${e.deviceType}｜${e.version}`;}
  function render(){try{
    renderStartup();
    const el=document.getElementById('adminDiagnosticsText'); if(el)el.textContent=history.length?history.slice().reverse().map(format).join('\n\n'):'目前這個瀏覽器沒有診斷紀錄。';
    const ready=uploadable().length, held=pending.size-ready;
    const status=document.getElementById('adminDiagnosticsStatus');if(status)status.textContent=`本機 ${history.length} 筆｜待上傳 ${ready} 筆${held?'｜舊版讀單僅留本機 '+held+' 筆':''}${dropped?'｜超過保存上限／期限 '+dropped+' 筆':''}。${!storageOK?'瀏覽器無法持久保存，關閉後尚未上傳的紀錄可能遺失。':''}${navigator.onLine===false?'目前離線，恢復連線後自動補傳。':uploadState}${lastUpload?' 最近上傳：'+lastUpload:''}`;
  }catch{}}
  // No body, URL parameters, credentials, order identifiers or raw error messages
  // enter the diagnostic record. Original responses and failures are unchanged.
  // Only the scheduler registers a fresh seasonal read. Match its exact ID
  // across the direct-response adapter, without changing the wire payload.
  const orderPolls = new Map();
  function beginOrderPoll(requestId) {
    if (!safeRequestId(requestId)) return;
    const start=Date.now(), meta={requestId,action:'adminReadOrders'};
    orderPolls.set(requestId,meta);
    let failure;
    return {
      observe(data) {
        if (data?.ok!==true) {
          const code=data?.errorCode || data?.error;
          failure=code!=='OK' && codes.has(code) ? code : 'ADMIN_ORDERS_READ_FAILED';
        } else if (data.snapshotStale) failure='WORKSPACE_STALE_DATA';
        meta.responseContract=observeResponseContract(data,meta.action);
      },
      finish(error) {
        orderPolls.delete(requestId);
        const http=meta.httpStatus>=400 ? 'HTTP_'+meta.httpStatus : '';
        if (!http && !failure && !error) return;
        const code=http || failure || (error==='SEASON_READ_FAILED' ? 'ADMIN_ORDER_SNAPSHOT_PAGE_INVALID'
          : error==='ADMIN_LIVE_SYNC_RENDER_FAILED' ? 'WORKSPACE_RENDER_FAILED'
          : codes.has(error) ? error : 'WORKSPACE_READ_FAILED');
        record({...meta,stage:'RESULT',outcome:'failure',code,elapsedMs:Date.now()-start});
      }
    };
  }
  const requestGroups = new Map();
  window.fetch = async function(input, options) {
    const url=typeof input==='string'?input:input?.url;let action, requestKey, catalogAttempt;
    try {if((url===config.gasApiUrl || url===config.adminDirectResponseUrl) && typeof options?.body==='string'){const body=JSON.parse(options.body);action=body.action==='adminExecuteOrderMutation'?body.mutation?.action:body.action==='adminReadOrderMutationResult'?body.mutationAction:body.action;catalogAttempt=action==='adminReadProductCatalog' ? sanitizeCatalogAttempt(body.diagnosticAttempt) : null;requestKey=safeRequestId(options?.diagnosticRequestId)||body.diagnosticRequestId||body.requestId;}}catch{}
    if(!actions.has(action))return rawFetch(input,options);
    const poll=action==='adminReadOrders' && orderPolls.get(requestKey);
    if (poll) {
      const started=Date.now();
      const response=await rawFetch(input,options);
      Object.assign(poll,responseMetadata(response),{httpStatus:response.status,headersMs:Date.now()-started});
      return response;
    }
    let operationId=requestKey && requestGroups.get(action+'|'+requestKey);
    if(!operationId){operationId=uuid();if(requestKey){requestGroups.set(action+'|'+requestKey,operationId);if(requestGroups.size>200)requestGroups.delete(requestGroups.keys().next().value);}}
    const requestId=safeRequestId(requestKey);
    // Capture the binding: completion/eviction must not attach a late response
    // to a newer operation or lose its original flow association.
    pruneFlows();const flowState=requestFlows.get(requestId);
    const recordRequest = event => record({...event,catalogAttempt,...flowMetadata(flowState)});
    const start=Date.now();recordRequest({requestId,operationId,action,stage:'REQUEST',outcome:'started',code:'OK'});
    try {
      const response=await rawFetch(input,options);
      const headersAt=Date.now(), metadata={requestId,...responseMetadata(response),headersMs:headersAt-start};
      recordRequest({...metadata,operationId,action,stage:'RESPONSE',outcome:response.ok?'success':'failure',code:response.ok?'OK':'HTTP_'+response.status,httpStatus:response.status,elapsedMs:Date.now()-start});
      // Observe a copy asynchronously; never await telemetry or alter a business response.
      try {void response.clone().json().then(body=>{
        const ok=response.ok && body?.ok===true && (body.action!=='adminReadOrderMutationResult' || body.state==='completed') && (action!=='adminUpdateProductFields' || body.state==='committed');
        recordRequest({...metadata,responseContract:observeResponseContract(body,action),catalogTiming:action==='adminReadProductCatalog' && body?.action===action ? sanitizeCatalogTiming(body.diagnostic?.catalogTiming) : null,snapshotTiming:action==='adminReadOrderSnapshot' && body?.action===action ? sanitizeSnapshotTiming({...body.timing,...(body.timing ? {} : body.diagnostic),serverElapsedMs:body.elapsedMs}) : null,bodyMs:Date.now()-headersAt,operationId,action,stage:'RESULT',outcome:ok?'success':'failure',code:ok?'OK':body?.errorCode||body?.error||'UNCONFIRMED',httpStatus:response.status,elapsedMs:Date.now()-start});
      },error=>recordRequest({...metadata,bodyMs:Date.now()-headersAt,operationId,action,stage:'RESULT',outcome:'failure',code:error?.name==='AbortError'?'ABORTED':error?.name==='SyntaxError'?'GAS_NON_JSON_RESPONSE':'NETWORK_ERROR',httpStatus:response.status,elapsedMs:Date.now()-start}));}catch{}
      return response;
    } catch(error) {recordRequest({requestId,operationId,action,stage:'RESULT',outcome:'failure',code:error?.name==='AbortError'?'ABORTED':'NETWORK_ERROR',elapsedMs:Date.now()-start});throw error;}
  };
  const shipIds=new Map();
  window.AdminDiagnostics={record,flush,render,startupMode,beginOrderPoll,beginFlow,bindRequestToFlow,markFlow,finishFlow, async query(token) {
    if(!token)throw new Error('請先完成管理員登入。');
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
    try {const response=await rawFetch(endpoint+'/query',{method:'POST',headers:{'content-type':'application/json'},signal:controller.signal,body:JSON.stringify({adminSessionToken:token})});const result=await response.json();if(!response.ok||!result.ok)throw new Error('暫時無法讀取集中紀錄，請確認登入或服務狀態。');return result.events.map(format).join('\n\n')||'集中紀錄目前沒有資料。';}finally{clearTimeout(timeout);}
  }, shipment(value) {let id=shipIds.get(value.operationId);if(!id){id=uuid();shipIds.set(value.operationId,id);if(shipIds.size>100)shipIds.delete(shipIds.keys().next().value);}record({operationId:id,action:'adminBatchMarkOrdersShipped',stage:value.stage==='RENDER'?'RENDER':'RECONCILE',outcome:value.code==='OK'?'success':'failure',code:value.code,elapsedMs:value.elapsedMs,httpStatus:value.httpStatus});}};
  restore();
  window.addEventListener('online',()=>{record({stage:'NETWORK',outcome:'online',code:'OK'});void flush();});
  window.addEventListener('offline',()=>record({stage:'NETWORK',outcome:'offline',code:'ADMIN_NETWORK_OFFLINE'}));
  window.addEventListener('storage',e=>{if(e.key===prefix+'queue'){try{const rows=JSON.parse(e.newValue||'[]');pending=new Map((Array.isArray(rows)?rows:[]).map(clean).filter(Boolean).map(r=>[r.id,r]));}catch{}render();schedule();}});
  document.addEventListener('visibilitychange',()=>{record({stage:'PAGE',outcome:document.hidden?'hidden':'visible',code:'OK'});if(!document.hidden)void flush();});
  window.addEventListener('pagehide',()=>{syncQueue();void flush();});
  document.addEventListener('DOMContentLoaded',()=>{render();document.getElementById('adminDiagnostics')?.addEventListener('toggle',render);});
  record({stage:'PAGE',outcome:'visible',code:'OK'});
})();
