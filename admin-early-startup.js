/* Start the existing-session read while the page downloads. The normal app
 * consumes it once and still validates identity, snapshot and mutation state.
 * No orders are rendered or persisted here; OAuth callbacks use their own path. */
(function (root) {
  'use strict';
  const seasonal = root.ORDER_SYSTEM_CONFIG?.features?.adminSeasonPreparation === true;
  const config = root.ORDER_SYSTEM_CONFIG || {};
  if (config.productId !== 'farm-order-fulfillment' || config.customerId !== 'sanheyuan' ||
      config.environment !== 'production' || config.features?.adminOrderSnapshot !== true ||
      config.features?.adminStartupWorkspace !== true || !config.gasApiUrl ||
      !root.AdminDirectResponse?.enabledFor?.(seasonal ? 'adminReadOrders' : 'adminReadOrderSnapshot') ||
      typeof root.createAdminSessionStorage !== 'function') return;

  const namespace = [config.productId, config.customerId, config.environment].join(':');
  const tokenKey = namespace + ':admin-session-token';
  const budgetMs = 20000; // Same total budget as the app's initial read.
  let entry = null, expiryTimer, controller, storage;
  function eligible() {
    const params = new URLSearchParams(root.location.search);
    if (['code', 'state', 'error', 'error_description'].some(key => params.has(key)) ||
        navigator.onLine === false || document.hidden ||
        sessionStorage.getItem(namespace + ':admin-line-state:forceLoginQueued') === '1') return false;
    const mode = params.get('startupWorkspace');
    if (mode === '0' || (mode !== '1' && sessionStorage.getItem('sanheyuan:startup-workspace:v1') === '0')) return false;
    // A pending business operation must be reconciled by the ordinary app.
    return !['pending-shipment-v1', 'pending-admin-create-v1', 'pending-admin-group-create-v1', 'pending-order-mutation-v1']
      .some(key => sessionStorage.getItem(namespace + ':' + key));
  }
  function cleanup() {
    clearTimeout(expiryTimer);
    root.removeEventListener('storage', onStorage);
    root.removeEventListener('pagehide', cancel);
  }
  function cancel() {
    entry = null;
    controller?.abort();
    cleanup();
  }
  function onStorage(event) {
    if (event.key === null || event.key === storage.recordKey) cancel();
  }
  try {
    if (!eligible()) return;
    let persistent = null;
    try { persistent = root.localStorage; } catch { /* Use the existing tab session. */ }
    // Reuse the same expiry/logout/migration rules without replacing the app's
    // active adapter or installing its UI callbacks before the DOM exists.
    storage = root.createAdminSessionStorage({namespace, temporary: sessionStorage, persistent, onExternalChange: cancel});
    const token = String(storage.getItem(tokenKey) || '').trim();
    if (!token || storage.isSignedOut) return;
    controller = new AbortController();
    const requestId = (seasonal ? 'adminReadOrders_' : 'adminReadOrderSnapshot_') + crypto.randomUUID().replace(/-/g, '');
    const startedAt = Date.now();
    root.adminStartupFlow = root.adminStartupFlow || root.AdminDiagnostics?.beginFlow?.('startup');
    root.AdminDiagnostics?.bindRequestToFlow?.(requestId, root.adminStartupFlow);
    root.addEventListener('storage', onStorage);
    root.addEventListener('pagehide', cancel);
    // Keep a fulfilled outcome envelope, so a failure before app evaluation
    // cannot become an unhandled rejection. Consumption rethrows it unchanged.
    const outcome = root.AdminDirectResponse.request({
      method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'}, signal: controller.signal,
      body: JSON.stringify(seasonal ? {action:'adminReadOrders',seasonView:'v1',scope:'current',adminSessionToken:token,requestId} :
        {action: 'adminReadOrderSnapshot', adminSessionToken: token,
        requestId, requiredVersion: '', knownVersion: '', knownChunks: []}),
    }, budgetMs).then(response => ({response}), error => ({error}));
    entry = {token, requestId, startedAt, outcome};
    expiryTimer = setTimeout(cancel, budgetMs);
    root.AdminEarlyStartupRead = Object.freeze({
      take(context) {
        try {
          if (!entry) return null;
          if (context?.eligible !== true || context.mutationRevision !== 0 ||
              context.token !== entry.token || storage.getItem(tokenKey) !== entry.token ||
              Date.now() - entry.startedAt >= budgetMs || !eligible()) {
            cancel(); return null;
          }
          const current = entry;
          entry = null; // One consumer only; later reads use the ordinary path.
          clearTimeout(expiryTimer);
          return {requestId: current.requestId, startedAt: current.startedAt,
            response: current.outcome.then(result => {
              if (result.error) throw result.error;
              return result.response;
            }).finally(cleanup)};
        } catch { cancel(); return null; }
      },
      cancel,
    });
  } catch { cancel(); /* Optional overlap must never prevent normal startup. */ }
})(window);
