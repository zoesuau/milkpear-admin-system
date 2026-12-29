
      // ── 基礎變數 ──
      const adminLegacySendButton = document.getElementById("sendBtn");
      const adminLegacyStatusMessage = document.getElementById("statusMsg");
      const ORDER_SYSTEM_CONFIG = window.ORDER_SYSTEM_CONFIG;
      if (!ORDER_SYSTEM_CONFIG) {
        throw new Error("ORDER_SYSTEM_CONFIG_MISSING");
      }
      document.title = ORDER_SYSTEM_CONFIG.adminSiteTitle || "出貨後台";
      const ADMIN_BRAND_NAME = String(
        ORDER_SYSTEM_CONFIG.brandName || "商店",
      );
      const GAS_ORDERS_API_URL = String(ORDER_SYSTEM_CONFIG.gasApiUrl || "");
      const LINE_LOGIN_CHANNEL_ID = String(
        ORDER_SYSTEM_CONFIG.line?.loginChannelId || "",
      );
      const ADMIN_AUTH_REDIRECT_URI = String(
        ORDER_SYSTEM_CONFIG.adminSiteUrl || "",
      );
      const ADMIN_STORAGE_NAMESPACE = [
        ORDER_SYSTEM_CONFIG.productId,
        ORDER_SYSTEM_CONFIG.customerId,
        ORDER_SYSTEM_CONFIG.environment,
      ].join(":");
      const ADMIN_LINE_STATE_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-line-state`;
      const ADMIN_LINE_NONCE_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-line-nonce`;
      const ADMIN_LINE_CODE_VERIFIER_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-line-code-verifier`;
      const ADMIN_LINE_SESSION_TOKEN_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-session-token`;
      const ADMIN_DISPLAY_NAME_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-display-name`;
      const adminStartupGuardEnabled = ORDER_SYSTEM_CONFIG.features?.adminSeasonPreparation === true &&
        ORDER_SYSTEM_CONFIG.features?.adminStartupWorkspace === true;
      let adminInitialOrdersReady = false;
      let adminPersistentSessionChangePending = false;
      let adminPersistentStorage = null;
      try { adminPersistentStorage = window.localStorage; } catch { /* Browser storage restrictions. */ }
      window.AdminSessionStorage = window.createAdminSessionStorage({
        namespace: ADMIN_STORAGE_NAMESPACE,
        temporary: sessionStorage,
        persistent: adminPersistentStorage,
        onExternalChange: () => {
          if (adminPersistentSessionChangePending) return;
          adminPersistentSessionChangePending = true;
          window.AdminReopen?.finish();
          queueMicrotask(() => {
            if (typeof persistAdminCreateDraft === "function") persistAdminCreateDraft();
            adminAuthBlocksDataLoad = true;
            adminSessionVerificationRevision++;
            clearAdminAuthSession();
            showAdminAuthOverlay("登入狀態已在其他分頁變更，請重新整理後台。", false, true, false, true);
          });
        },
      });
      window.addEventListener("storage", event => {
        if (event.key === null || event.key === window.AdminSessionStorage.recordKey) {
          window.AdminSessionStorage.sync();
        }
      });
      const ADMIN_AUTH_DIAGNOSTIC_QUEUE_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-auth-diagnostic-queue-v1`;
      const ADMIN_READ_BREADCRUMB_STORAGE_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-read-breadcrumbs-v1`;
      const ADMIN_ORDER_SNAPSHOT_SESSION_CACHE_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-order-snapshot-session-v1`;
      const ADMIN_READ_BREADCRUMB_REQUEST_LIMIT = 20;
      const ADMIN_READ_OBSERVABILITY_LEVEL = (() => {
        const configuredLevel = String(
          ORDER_SYSTEM_CONFIG.features?.adminReadObservabilityLevel || "ERROR",
        ).trim().toUpperCase();
        return new Set(["OFF", "ERROR", "DEBUG"]).has(configuredLevel)
          ? configuredLevel
          : "ERROR";
      })();
      const ADMIN_ORDER_SNAPSHOT_CLIENT_ENABLED =
        ORDER_SYSTEM_CONFIG.features?.adminOrderSnapshot === true;
      const GROUP_ORDERS_ENABLED =
        ORDER_SYSTEM_CONFIG.features?.groupOrders === true;
      const ADMIN_AUTH_TIMEOUT_MS = 60000;
      const ADMIN_READ_ORDERS_TIMEOUT_MS = 60000;
      const ADMIN_READ_PRODUCT_CATALOG_TIMEOUT_MS = 60000;
      const ADMIN_CREATE_ORDER_TIMEOUT_MS = 60000;
      const ADMIN_CREATE_CHECK_TIMEOUT_MS = 15000;
      const ADMIN_CREATE_AUTO_CHECK_DELAYS_MS = [0, 2500, 6000];
      const ADMIN_CREATE_PENDING_STORAGE_KEY = `${ADMIN_STORAGE_NAMESPACE}:pending-admin-create-v1`;
      const ADMIN_GROUP_CREATE_PENDING_STORAGE_KEY = `${ADMIN_STORAGE_NAMESPACE}:pending-admin-group-create-v1`;
      const ADMIN_SHIPPING_NOTICE_TIMEOUT_MS = 60000;
      const ADMIN_INITIAL_LOAD_SLOW_MS = 12000;
      // The backend can finish quickly while Google's ContentService redirect
      // is still delivering the response. Keep the slow-state message at 12s,
      // but allow one safe order-snapshot read to finish before aborting.
      const ADMIN_ORDER_SNAPSHOT_ATTEMPT_TIMEOUT_MS = 20000;
      const ADMIN_INITIAL_ORDER_RETRY_DELAY_MS = 2000;

      let adminProductCatalog = [];
      let adminProductCatalogMutationEpoch = 0;
      let adminProductCatalogVersion = "";
      let adminProductCatalogLoading = false;
      let adminProductCatalogReadFailed = false;
      let adminProductOperations = null;
      let adminSiteSettings = {
        bannerImageUrl:
          ORDER_SYSTEM_CONFIG.assets?.bannerImageUrl || "assets/banner.png",
      };
      let adminShippingBatches = [];
      let adminShippingBatchesLoaded = false;
      let adminShippingBatchSubmitting = false;
      let adminInventoryAdjustmentContext = null;
      let adminInventoryAdjustmentSubmitting = false;
      let adminProductOperationsModalCode = "";
      let adminProductOperationsModalMode = "booked";
      let adminProductsReady = false;
      let adminProductCatalogLoadPromise = null;
      let latestAdminOrders = [];
      let adminOrderWorkspaceComplete = false;
      let adminOrderMutationRevision = 0;
      const adminOrderPageRequests = new Map();
      let adminCompleteWorkspacePromise = null;
      let adminCompleteWorkspaceTimer = null;
      let adminPendingCompleteWorkspace = null;
      let adminOrderPageNeedsRefresh = false;
      let adminOrderRefreshUiOwner = null;
      let adminOrderSnapshotVersion = "";
      let adminOrderSnapshotManifest = [];
      const adminOrderSnapshotChunks = new Map();
      const adminOrderSnapshotEncodedChunks = new Map();
      let adminOrderReadMeta = {
        serverFiltered: true,
        totalCount: 0,
        page: 1,
        pageSize: 20,
        totalPages: 1,
        statusCounts: { pending: 0, notice: 0 },
      };
      let adminOrderQueryRequestId = 0;
      let adminOrderSearchTimer = null;
      let adminOrderSearchRequestId = 0;
      let adminBackgroundRefreshTimer = null;
      let adminBackgroundRefreshRequestId = 0;
      const pendingAdminSnapshotOrderOverlays = new Map();
      let adminCreateOrderSubmitting = false;
      let adminCreateOrderChecking = false;
      let adminGroupOrders = [];
      let adminGroupOrdersLoaded = false;
      let adminGroupOrderSubmitting = false;
      let adminCreateRequestContext = null;
      let adminGroupCreateRequestContext = null;
      let adminCreateRecoveryPromise = null;
      let adminSelectedCustomer = null;
      let adminCustomerSearchTimer = null;
      let adminCustomerSearchRequestId = 0;
      let adminSenderHistoryRequestId = 0;
      const selectedOrderNos = new Set();
      const unconfirmedNotificationOrderNos = new Set();
      let adminBatchProcessing = false;
      let adminCancelOrderContext = null;
      let adminCancelOrderSubmitting = false;
      let adminNotificationSkipCard = null;
      let adminNotificationSkipSubmitting = false;
      const ADMIN_ORDERS_PER_PAGE = 20;
      const ADMIN_CARD_VIEW_MODE_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-card-view-mode-v2`;
      const ADMIN_ACTIVE_TAB_KEY = `${ADMIN_STORAGE_NAMESPACE}:admin-active-tab-v1`;
      const ADMIN_TAB_NAMES = new Set([
        "orders",
        "groupOrders",
        "shippingPrint",
        "products",
        "settings",
      ]);
      const ADMIN_CARD_VIEW_MODES = new Set(["full", "compact", "list"]);
      const ADMIN_ORDER_SEARCH_DEBOUNCE_MS = 350;
      const OFFSHORE_SHIPPING_KEYWORDS = ["金門", "澎湖", "連江", "馬祖", "綠島", "蘭嶼鄉", "琉球鄉"];
      let adminCurrentPage = 1;
      let adminCardViewMode = "full";
      let currentAdminName =
        String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_DISPLAY_NAME_KEY) || "").trim() ||
        "後台管理員";
      document.getElementById("shippingManifestTitle").textContent =
        `${ADMIN_BRAND_NAME}｜出貨總表`;
      document.getElementById("shippingManifestPrintButton").textContent =
        `④列印${ADMIN_BRAND_NAME}出貨總表`;
      let currentFilterStatus = "全部";
      let currentDateFilter = "全部";
      let currentNotificationFilter = "全部";
      let shippingManifestDateMode = "today";
      let shippingManifestSingleDate = "";
      let shippingManifestCustomDateCalendarYear = 0;
      let shippingManifestCustomDateCalendarMonth = 0;
      let shippingManifestCustomDateRangeSelectingEnd = false;
      let shippingManifestSortMode = "original";
      let shippingManifestPrioritySenderKey = "";
      let shippingManifestSearchQuery = "";
      let shippingManifestSenderFilterMode = "all";
      let shippingManifestSenderFilterKey = "";
      let shippingTrackingImportPreview = null;
      let shippingTrackingImportSubmitting = false;
      let ezcatExportCandidates = [];
      let ezcatExportRecentBatches = [];
      const ezcatExportSelections = new Map();
      let ezcatExportSubmitting = false;
      let ezcatExportPreviewMode = false;
      let shippingManifestRemoteOrders = [];
      let shippingManifestRemoteCandidates = [];
      let shippingManifestRemoteBatches = [];
      let shippingManifestRemoteRangeKey = "";
      let shippingManifestLoadRequestId = 0;
      let shippingManifestReadFlight = null;
      let ezcatExportLoadRequestId = 0;
      const ADMIN_EZCAT_READ_TIMEOUT_MS = 30000;
      const adminEzcatCandidateRequests = new Map();
      let shippingManifestRemoteLoading = false;
      let shippingManifestRemoteError = "";
      const OPEN_NOTIFICATION_STATUSES = new Set([
        "pending_send",
        "failed",
        "manual_required",
        "review_required",
      ]);
      const CANCELLATION_NOTIFICATION_STATUSES = new Set([
        "pending_send",
        "failed",
        "manual_required",
        "review_required",
        "sent",
      ]);
      const CANONICAL_NOTIFICATION_TYPES = new Set([
        "order_confirmation",
        "schedule_notice",
        "change_notice",
        "shipment_notice",
        "cancellation_notice",
      ]);
      const NOTIFICATION_STATUS_LABELS = {
        pending_send: "待發送",
        failed: "發送失敗／待補發",
        manual_required: "待人工通知",
        review_required: "待查核",
        sent: "已發送",
        skipped: "已略過",
        not_required: "無通知任務",
      };
      const NOTIFICATION_TYPE_LABELS = {
        order_confirmation: "下單通知",
        schedule_notice: "出貨日期通知",
        change_notice: "資料異動通知",
        shipment_notice: "寄出通知",
        cancellation_notice: "取消通知",
      };

      function getNotificationStatusLabel(status) {
        const key = String(status || "").trim();
        return NOTIFICATION_STATUS_LABELS[key] || key || "無";
      }

      function getNotificationTypeLabel(type) {
        const key = String(type || "").trim();
        return NOTIFICATION_TYPE_LABELS[key] || key || "無";
      }

      function setAdminStatusPanelVisible(visible) {
        document
          .getElementById("adminStatusPanel")
          ?.classList.toggle("hidden", !visible);
      }

      function isOpenNotificationStatus(status) {
        return OPEN_NOTIFICATION_STATUSES.has(String(status || "").trim());
      }

      function isCanonicalNotificationType(type) {
        return CANONICAL_NOTIFICATION_TYPES.has(String(type || "").trim());
      }

      function shouldOfferAdminRefreshFromMessage(message) {
        return /讀取失敗|重新整理|重新讀取|讀取訂單時間較久/.test(
          String(message || ""),
        );
      }

      let adminAuthBlocksDataLoad = false;
      let adminAuthNavigationPending = false;
      let adminOverlayRefreshPending = false;

      function showAdminAuthOverlay(
        message,
        showRetry,
        showRefresh = false,
        showClose = false,
        replaceBlockedMessage = false,
      ) {
        if (adminAuthBlocksDataLoad && !showRetry && !replaceBlockedMessage) return;
        if (showRetry) adminAuthBlocksDataLoad = true;
        const overlay = document.getElementById("adminAuthOverlay");
        const messageEl = document.getElementById("adminAuthMessage");
        const retryBtn = document.getElementById("adminAuthRetryBtn");
        const refreshBtn = document.getElementById("adminAuthRefreshBtn");
        const closeBtn = document.getElementById("adminAuthCloseBtn");
        const shouldShowRefresh =
          showRefresh || shouldOfferAdminRefreshFromMessage(message);
        const shouldShowClose = !(adminStartupGuardEnabled && !adminInitialOrdersReady) && (
          showClose ||
          shouldShowRefresh ||
          String(message || "").includes("失敗"));

        if (messageEl) messageEl.innerText = message;
        if (retryBtn) retryBtn.classList.toggle("hidden", !showRetry);
        if (refreshBtn)
          refreshBtn.classList.toggle("hidden", !shouldShowRefresh);
        if (closeBtn) closeBtn.classList.toggle("hidden", !shouldShowClose);
        if (overlay) overlay.classList.remove("hidden");
      }

      function hideAdminAuthOverlay() {
        if (adminAuthBlocksDataLoad || (adminStartupGuardEnabled && !adminInitialOrdersReady)) return;
        if (!adminViewRestored && adminInitialOrdersReady) {
          try { restoreAdminTab(); } catch { switchAdminTab("orders"); }
        }
        window.AdminReopen?.finish();
        const overlay = document.getElementById("adminAuthOverlay");
        if (overlay) overlay.classList.add("hidden");
      }

      let adminMutationClient = null;
      function getAdminMutationClient() {
        if (typeof window.createAdminMutationClient !== "function") throw new Error("ADMIN_MUTATION_CLIENT_UNAVAILABLE");
        if (!adminMutationClient) adminMutationClient = window.createAdminMutationClient({
          url: GAS_ORDERS_API_URL, fetch: seasonFetch, storage: sessionStorage,
          storageKey: `${ADMIN_STORAGE_NAMESPACE}:pending-order-mutation-v1`,
          diagnostics: window.AdminDiagnostics,
          onState: (state) => {
            let banner = document.getElementById("adminMutationResultStatus");
            if (!banner) {
              banner = document.createElement("div");
              banner.id = "adminMutationResultStatus";
              banner.setAttribute("role", "status");
              banner.style.cssText = "padding:12px;margin:12px;border:1px solid #dbe4df;border-radius:12px;background:white";
              (document.querySelector("main") || document.body).prepend(banner);
            }
            const messages = {
              saving: "正在儲存…",
              checking: "回覆尚未確認，正在查證儲存結果；請勿重複送出。",
              unknown: "儲存結果尚未確認，已保留操作紀錄。再次按原操作會先查證結果，不會直接重做。",
              resolved: "已取得上次操作結果。",
            };
            banner.textContent = messages[state] || "";
            banner.hidden = state === "resolved";
          },
        });
        return adminMutationClient;
      }
      function adminMutationErrorMessage(code) {
        return ({
          GROUP_ORDERS_DISABLED: "團單功能已停用，無法修改團單商品或數量。請先恢復團單功能。",
          GROUP_LINK_INTEGRITY_REQUIRED: "無法確認母單與子單的關聯，本次操作已暫停。請先核對團單資料。",
          ORDER_ADDRESS_FREIGHT_REVIEW: "無法確認原單的運費與金額，地址尚未變更。請先核對原訂單明細。",
          SEASON_ORDER_ARCHIVED: "這張訂單已封存，沒有儲存變更。請先複製你輸入的內容，再到歷史訂單查看。",
          SEASON_REVISION_CONFLICT: "產季已更新，沒有儲存變更。請先複製輸入內容，再重新載入。",
          SEASON_GROUP_ARCHIVED: "團單含已封存子單，已停止整團操作。",
          SEASON_DATE_ARCHIVED: "日期落在已封存的產季，請重新確認。",
          SEASON_REGISTRY_UNAVAILABLE: "無法確認產季，暫停儲存。請保留內容稍後再試。",
          ADMIN_MUTATION_UNCONFIRMED: "儲存結果尚未確認，請保留目前內容，再按原操作查證；請勿改用其他方式重送。",
          ADMIN_MUTATION_BUSY: "另一筆儲存或結果查證尚未完成，請稍候。",
          ADMIN_MUTATION_PREVIOUS_RESOLVED: "上一筆操作結果已確認；本次不同的修改尚未送出，請確認後再儲存。",
          ADMIN_MUTATION_CLIENT_UNAVAILABLE: "儲存元件未載入，本次尚未送出，請重新整理頁面。",
          ADMIN_MUTATION_STORAGE_INVALID: "無法讀取待確認的操作紀錄，已停止送出，請聯絡管理員。",
          ADMIN_NOTIFICATION_WORKER_NOT_READY: "通知背景服務尚未就緒，本次未儲存，請聯絡管理員。",
          ADMIN_MUTATION_KEY_CONFLICT: "操作編號與原修改不一致，已停止送出，請聯絡管理員。",
        })[code] || "";
      }
      async function fetchAdminMutationResponse(url, options) {
        return getAdminMutationClient().fetch(url, options);
      }

      async function fetchWithTimeout(url, options = {}, timeoutMs = 15000, fullBody = false) {
        let mutationAction;
        try { mutationAction = JSON.parse(options.body).action; } catch {}
        if (url === GAS_ORDERS_API_URL && options.method === "POST" &&
            ["adminCancelOrder", "adminUpdateGroupOrder", "adminBatchMarkGroupOrderPaid", "adminSetGroupCodAmount", "adminCloseGroupOrder"].includes(mutationAction)) {
          return fetchAdminMutationResponse(url, options);
        }
        if (!seasonViewEnabled && url === GAS_ORDERS_API_URL && options.method === "POST" &&
            ["adminReadShippingManifest", "adminReadEzcatExportCandidates", "adminReadBlackCatCandidates", "adminReadBlackCatBatch"].includes(mutationAction)) {
          if (window.AdminDirectResponse?.enabledFor?.(mutationAction)) return window.AdminDirectResponse.request(options, timeoutMs);
          if (window.ORDER_SYSTEM_CONFIG?.features?.adminDirectResponse === true) throw Error("SHIPPING_READ_SERVICE_NOT_READY");
        }
        const controller = typeof AbortController === "undefined" ? null : new AbortController();
        let timer;
        try {
          return await Promise.race([
            (async () => {
              const response = await seasonFetch(url, {
                ...options, ...(controller ? { signal: controller.signal } : {}),
              });
              if (!fullBody) return response;
              // Create/result reads need one budget through body download, not
              // just response headers. Never retry the mutation here.
              const text = await response.text();
              return {
                ok: response.ok, status: response.status, headers: response.headers,
                text: async () => text, json: async () => JSON.parse(text),
              };
            })(),
            new Promise((_, reject) => {
              timer = window.setTimeout(() => {
                controller?.abort();
                const error = new Error("REQUEST_TIMEOUT");
                error.name = "AbortError";
                reject(error);
              }, timeoutMs);
            }),
          ]);
        } finally { window.clearTimeout(timer); }
      }

      async function fetchAdminRecoverableResponse(url, options, timeoutMs, recoveryOptions = {}) {
        const requestStartedAt = Date.now();
        // This is deliberately separate from fetchWithTimeout: mutations must
        // never inherit retries. adminAuth reuses the deployed nonce result.
        const body = options?.body;
        let action;
        try { action = JSON.parse(body).action; } catch {}
        if (
          url !== GAS_ORDERS_API_URL || options?.method !== "POST" ||
          !["adminAuth", "adminValidateSession", "adminReadOrders",
            "adminReadOrderSnapshot", "adminReadProductCatalog", "adminReadProductSaveResult", "adminReadInventoryAdjustmentResult", "adminReadShipmentResults"].includes(action)
        ) throw new Error("ADMIN_RECOVERY_ACTION_NOT_ALLOWED");

        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          window.AdminDiagnostics?.record({action, stage:"RESULT", outcome:"failure", code:"ADMIN_NETWORK_OFFLINE"});
          const offlineError = new Error("ADMIN_NETWORK_OFFLINE");
          offlineError.attempts = 0;
          offlineError.elapsedMs = 0;
          throw offlineError;
        }

        if (window.ORDER_SYSTEM_CONFIG?.features?.adminDirectResponse === true &&
            ["adminAuth", "adminValidateSession", "adminReadOrderSnapshot", "adminReadOrders", "adminReadProductCatalog"].includes(action) &&
            !window.AdminDirectResponse?.enabledFor(action)) throw Error("DIRECT_RESPONSE_UNAVAILABLE");
        if (window.AdminDirectResponse?.enabledFor(action)) {
          const directBudgetMs = Math.min(timeoutMs || 30000, Number(recoveryOptions.totalBudgetMs) || Infinity);
          return window.AdminDirectResponse.request(options, directBudgetMs);
        }
        const backgroundValidation = action === "adminValidateSession" && recoveryOptions.singleAttempt === true;
        // LINE authorization codes are one-time values. Give the original
        // exchange the complete recovery budget instead of aborting at 12s
        // and automatically replaying the same code.
        const oneTimeAdminAuth = action === "adminAuth";
        const defaultRecoveryBudgetMs = backgroundValidation
          ? Math.min(timeoutMs || 10000, 10000)
          : oneTimeAdminAuth
            ? Math.min(timeoutMs || 60000, 60000)
            : action === "adminReadShipmentResults"
              ? Math.min(timeoutMs || 15000, 15000)
              : Math.min(timeoutMs || 30000, 30000);
        const requestedRecoveryBudgetMs = Math.max(
          0,
          Number(recoveryOptions.totalBudgetMs) || 0,
        );
        const recoveryBudgetMs = requestedRecoveryBudgetMs
          ? Math.min(defaultRecoveryBudgetMs, requestedRecoveryBudgetMs)
          : defaultRecoveryBudgetMs;
        const perAttemptBudgetMs = backgroundValidation || oneTimeAdminAuth
          ? recoveryBudgetMs
          : action === "adminReadOrderSnapshot"
            ? Math.min(
                recoveryBudgetMs,
                ADMIN_ORDER_SNAPSHOT_ATTEMPT_TIMEOUT_MS,
              )
            : Math.min(recoveryBudgetMs, 12000);
        const deadline = Date.now() + recoveryBudgetMs;
        // ContentService can finish on GAS while its redirected response stalls.
        // Keep that request alive; once, after 8s, race a read-only delivery path.
        // This opt-in is for startup reads and the original LINE exchange only.
        const requestPayload = JSON.parse(body);
        if (recoveryOptions.deliveryRecovery === true &&
            typeof AbortController !== "undefined" &&
            (action === "adminReadOrderSnapshot" ||
              (action === "adminAuth" && requestPayload.resultOnly !== true && requestPayload.code))) {
          const contextKey = action === "adminAuth" ? ADMIN_LINE_NONCE_KEY : ADMIN_LINE_SESSION_TOKEN_KEY;
          const contextValue = action === "adminAuth" ? requestPayload.nonce : requestPayload.adminSessionToken;
          return new Promise((resolve, reject) => {
            const controllers = [new AbortController(), new AbortController()];
            let settled = false, rescueStarted = false, rescueDone = false, originalError, rescueTimer;
            const finish = (error, response) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(rescueTimer);
              controllers.forEach(controller => controller.abort());
              if (error) reject(error); else resolve(response);
            };
            const read = (payload, index) => fetchAdminRecoverableResponse(url, {
              ...options, body: JSON.stringify(payload), signal: controllers[index].signal,
            }, Math.max(1, deadline - Date.now()), {
              ...recoveryOptions, deliveryRecovery: false, maxAttempts: 1,
              totalBudgetMs: Math.max(1, deadline - Date.now()),
            });
            const rescue = () => {
              if (settled || rescueStarted) return;
              rescueStarted = true;
              if (Date.now() >= deadline || navigator.onLine === false ||
                  !contextValue || sessionStorage.getItem(contextKey) !== contextValue) {
                rescueDone = true;
                if (originalError) finish(originalError);
                return;
              }
              const alternate = { ...requestPayload };
              if (action === "adminAuth") {
                delete alternate.code;
                alternate.resultOnly = true;
              }
              const idKey = action === "adminAuth" ? "diagnosticRequestId" : "requestId";
              alternate[idKey] = String(requestPayload[idKey] || action).slice(0, 140) + "_delivery";
              window.AdminDiagnostics?.bindRequestToFlow?.(alternate[idKey], recoveryOptions.flow);
              read(alternate, 1).then(async response => {
                // A pending/not-found receipt is not proof the original failed.
                // Only a confirmed result or permission rejection may win.
                const payload = response.ok ? await response.json() : null;
                rescueDone = true;
                const terminalAuthResult = action === "adminAuth" && payload?.ok === false &&
                  !["ADMIN_AUTH_PENDING", "ADMIN_AUTH_RESULT_NOT_FOUND"].includes(payload.error);
                if ((payload?.ok === true) || response.status === 401 || response.status === 403 ||
                    payload?.error === "ADMIN_SESSION_REQUIRED" || terminalAuthResult ||
                    (originalError && payload?.ok === false)) finish(null, response);
                else if (originalError) finish(originalError);
              }).catch(() => {
                rescueDone = true;
                if (originalError) finish(originalError);
              });
            };
            rescueTimer = window.setTimeout(rescue, Math.min(8000, recoveryBudgetMs));
            read(requestPayload, 0).then(response => finish(null, response), error => {
              originalError = error;
              if (rescueDone) finish(error);
              else rescue();
            });
          });
        }
        // Reconciliation owns the readback retry budget and records each attempt.
        const defaultMaxAttempts = action === "adminReadShipmentResults" ||
          backgroundValidation || oneTimeAdminAuth ? 1 : 3;
        const requestedMaxAttempts = Math.max(
          0,
          Math.floor(Number(recoveryOptions.maxAttempts) || 0),
        );
        const maxAttempts = requestedMaxAttempts
          ? Math.min(defaultMaxAttempts, requestedMaxAttempts)
          : defaultMaxAttempts;
        let lastError;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          const remaining = deadline - Date.now();
          if (remaining <= 0) break;
          const controller = typeof AbortController === "undefined"
            ? null : new AbortController();
          const cancelAttempt = () => controller?.abort();
          if (options.signal?.aborted) throw new Error("GAS_TIMEOUT");
          options.signal?.addEventListener("abort", cancelAttempt, { once: true });
          let timer;
          try {
            const result = await Promise.race([
              (async () => {
                const response = await seasonFetch(url, {
                  ...options,
                  // Correlate retries without changing any mutation payload.
                  body: action === "adminReadProductCatalog"
                    ? JSON.stringify({ ...JSON.parse(body), diagnosticAttempt: attempt + 1 })
                    : body,
                  ...(controller ? { signal: controller.signal } : {}),
                });
                // Keep the timeout active through the complete response body.
                const text = await response.text();
                return { response, text };
              })(),
              new Promise((_, reject) => {
                timer = window.setTimeout(() => {
                  controller?.abort();
                  reject(new Error("GAS_TIMEOUT"));
                }, Math.min(perAttemptBudgetMs, remaining));
              }),
            ]);
            const { response, text } = result;
            const cachedResponse = {
              ok: response.ok, status: response.status, headers: response.headers,
              transportTiming: { attempts: attempt + 1, elapsedMs: Date.now() - requestStartedAt },
              text: async () => text, json: async () => JSON.parse(text),
            };
            // HTTP permission failures need operator attention, not retries.
            if (response.status === 401 || response.status === 403) return cachedResponse;
            if ([404, 408, 429].includes(response.status) || response.status >= 500) {
              const error = new Error(`HTTP_${response.status}`);
              error.httpStatus = response.status;
              throw error;
            }
            if (!response.ok) return cachedResponse;
            let payload;
            try { payload = JSON.parse(text); }
            catch {
              const error = new Error("GAS_NON_JSON_RESPONSE");
              error.httpStatus = response.status;
              error.responseFormat = "non-json";
              throw error;
            }
            if (
              payload?.action !== action || typeof payload.ok !== "boolean" ||
              (action === "adminAuth" && payload.ok === true &&
                !(payload.allowed === false || (payload.allowed === true &&
                  typeof payload.adminSessionToken === "string" &&
                  payload.adminSessionToken.trim())))
            ) {
              const error = new Error("GAS_AUTH_RESPONSE_INVALID");
              error.httpStatus = response.status;
              error.responseFormat = "json";
              throw error;
            }
            if (action === "adminAuth" && attempt > 0 &&
                payload.error === "LINE_TOKEN_EXCHANGE_FAILED") {
              // A timed-out first request may have consumed the one-time code
              // before its nonce result was stored. Keep callback context intact.
              throw new Error("GAS_AUTH_RESPONSE_INVALID");
            }
            return cachedResponse;
          } catch (error) {
            // Use fixed codes; transport errors must not expose auth URLs.
            const known = /^(HTTP_\d{3}|GAS_TIMEOUT|GAS_NON_JSON_RESPONSE|GAS_AUTH_RESPONSE_INVALID)$/;
            lastError = known.test(error?.message || "") ? error :
              new Error(error?.name === "AbortError" ? "GAS_TIMEOUT" : "NETWORK_ERROR");
            if (typeof navigator !== "undefined" && navigator.onLine === false) {
              lastError = new Error("ADMIN_NETWORK_OFFLINE");
            }
            lastError.attempts = attempt + 1;
            lastError.elapsedMs = Date.now() - requestStartedAt;
          } finally {
            window.clearTimeout(timer);
            options.signal?.removeEventListener("abort", cancelAttempt);
          }
          const delay = (attempt + 1) * 500;
          if (
            attempt === maxAttempts - 1 ||
            Date.now() + delay >= deadline ||
            (typeof navigator !== "undefined" && navigator.onLine === false)
          ) break;
          await new Promise(resolve => window.setTimeout(resolve, delay));
        }
        const finalError = lastError || new Error("GAS_TIMEOUT");
        if (!Number.isFinite(Number(finalError.attempts))) {
          finalError.attempts = 0;
        }
        if (!Number.isFinite(Number(finalError.elapsedMs))) {
          finalError.elapsedMs = Date.now() - requestStartedAt;
        }
        throw finalError;
      }

      function createAdminRequestKey(action, parts = []) {
        return [action, ...parts]
          .map((part) => String(part ?? "").trim())
          .join("|")
          .replace(/\s+/g, "")
          .slice(0, 160);
      }

      function createAdminDiagnosticRequestId(action) {
        const nonce =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID().replace(/-/g, "")
            : `${Date.now()}${Math.random().toString(36).slice(2)}`;
        return createAdminRequestKey(action, [nonce]);
      }

      let adminAuthDiagnosticFlushPromise = null;

      function readPendingAdminAuthDiagnostics() {
        try {
          const parsed = JSON.parse(
            localStorage.getItem(ADMIN_AUTH_DIAGNOSTIC_QUEUE_KEY) || "[]",
          );
          return Array.isArray(parsed) ? parsed.slice(-20) : [];
        } catch (error) {
          return [];
        }
      }

      function writePendingAdminAuthDiagnostics(entries) {
        try {
          localStorage.setItem(
            ADMIN_AUTH_DIAGNOSTIC_QUEUE_KEY,
            JSON.stringify(Array.isArray(entries) ? entries.slice(-20) : []),
          );
        } catch (error) {
          // 診斷儲存失敗不得影響登入。
        }
      }

      async function flushPendingAdminAuthDiagnostics() {
        if (adminAuthDiagnosticFlushPromise) return adminAuthDiagnosticFlushPromise;
        const diagnosticsUrl = String(
          ORDER_SYSTEM_CONFIG.adminAuthDiagnosticsUrl || "",
        ).trim();
        if (
          !diagnosticsUrl ||
          (typeof navigator !== "undefined" && navigator.onLine === false)
        ) return false;
        const pending = readPendingAdminAuthDiagnostics();
        if (!pending.length) return true;
        const flush = (async () => {
          for (let index = 0; index < pending.length; index += 1) {
            const entry = pending[index];
            try {
              const response = await fetch(diagnosticsUrl, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(entry),
                keepalive: true,
              });
              if (!response.ok) throw new Error("DIAGNOSTIC_HTTP_ERROR");
              const current = readPendingAdminAuthDiagnostics();
              const sentIndex = current.findIndex(candidate =>
                candidate?.requestId === entry?.requestId &&
                candidate?.timestamp === entry?.timestamp,
              );
              if (sentIndex >= 0) {
                current.splice(sentIndex, 1);
                writePendingAdminAuthDiagnostics(current);
              }
            } catch (error) {
              break;
            }
          }
          return readPendingAdminAuthDiagnostics().length === 0;
        })();
        adminAuthDiagnosticFlushPromise = flush;
        try { return await flush; }
        finally {
          if (adminAuthDiagnosticFlushPromise === flush) {
            adminAuthDiagnosticFlushPromise = null;
          }
        }
      }

      function publishAdminAuthDiagnostic(diagnostic) {
        window.AdminDiagnostics?.record({action:"adminAuth", stage:"AUTH", outcome:"failure", code:diagnostic?.errorCode, requestId:diagnostic?.requestId});
        const safeDiagnostic = {
          requestId: String(diagnostic?.requestId || "").replace(/[^A-Za-z0-9_.:-]/g, "-").slice(0, 150),
          event: String(diagnostic?.event || "ADMIN_AUTH_FAILURE").slice(0, 80),
          errorCode: String(diagnostic?.errorCode || "UNKNOWN").slice(0, 80),
          httpStatus: Number.isFinite(Number(diagnostic?.httpStatus))
            ? Number(diagnostic.httpStatus)
            : null,
          responseFormat: String(diagnostic?.responseFormat || "").slice(0, 40),
          timestamp: new Date().toISOString(),
          productId: String(ORDER_SYSTEM_CONFIG.productId || "").slice(0, 80),
          customerId: String(ORDER_SYSTEM_CONFIG.customerId || "").slice(0, 80),
          environment: String(ORDER_SYSTEM_CONFIG.environment || "").slice(0, 40),
          frontendVersion: String(document.documentElement?.dataset?.releaseVersion || "unknown").slice(0, 80),
        };
        if (document.documentElement) {
          document.documentElement.dataset.adminAuthDiagnostic =
            JSON.stringify(safeDiagnostic);
        }
        console.error("管理員登入診斷", safeDiagnostic);
        const pending = readPendingAdminAuthDiagnostics();
        pending.push(safeDiagnostic);
        writePendingAdminAuthDiagnostics(pending);
        void flushPendingAdminAuthDiagnostics();
        return safeDiagnostic;
      }

      window.getAdminAuthDiagnostic = () => {
        try {
          const value = document.documentElement?.dataset.adminAuthDiagnostic;
          return value ? JSON.parse(value) : null;
        } catch (error) {
          return null;
        }
      };

      function getAdminAuthErrorMessage(errorCode) {
        const messages = {
          GOOGLE_AUTH_REQUIRED:
            "⚠️ Google 授權需要重新確認，請按「再次確認」；不需要重新進入 LINE。",
          GAS_TIMEOUT:
            "⚠️ 系統回應逾時，請按「再次確認」；不需要重新進入 LINE。",
          GAS_NON_JSON_RESPONSE:
            "⚠️ 系統回傳格式異常，請按「再次確認」；不需要重新進入 LINE。",
          GAS_SERVER_ERROR:
            "⚠️ 系統服務暫時異常，請稍後按「再次確認」。",
          ADMIN_NETWORK_OFFLINE:
            "⚠️ 網路已斷線，登入資料已保留；連線恢復後會自動再次確認。",
          NETWORK_ERROR:
            "⚠️ 網路連線不穩，登入資料已保留；請確認訊號後再次確認。",
        };
        return messages[errorCode] ||
          "⚠️ 登入確認暫時沒有回應，請按下方再次確認；不需要重新進入 LINE。";
      }

      const ADMIN_READ_ERROR_BREADCRUMB_EVENTS = new Set([
        "FETCH_TIMEOUT",
        "FETCH_ABORTED",
        "NETWORK_ERROR",
        "HTTP_ERROR",
        "PARSE_ERROR",
        "BACKEND_ERROR",
      ]);
      const ADMIN_READ_FAILURE_STAGES = new Set([
        "SESSION",
        "ROUTING",
        "LEGACY_SHEETS_READ",
        "SNAPSHOT_CACHE_READ",
        "SNAPSHOT_FIRESTORE_READ",
        "SNAPSHOT_DRIVE_FALLBACK",
        "SERIALIZE",
        "RESPONSE",
        "FRONTEND_FETCH",
        "FRONTEND_PARSE",
      ]);

      function normalizeAdminReadErrorCode(value, fallback = "REQUEST_FAILED") {
        const normalized = String(value || "").trim().toUpperCase();
        return /^[A-Z0-9_.:-]{1,100}$/.test(normalized)
          ? normalized
          : fallback;
      }

      function recordAdminReadBreadcrumb(event, data = {}) {
        try {
          if (event === "FETCH_SUCCESS" && Number.isFinite(data.timing?.renderMs)) window.AdminDiagnostics?.record({action:"adminReadOrders",stage:"RENDER",outcome:"success",code:"OK",elapsedMs:data.timing.renderMs});
          const normalizedEvent = String(event || "").trim().toUpperCase();
          const allowedEvents = new Set([
            "FETCH_START",
            "FETCH_SUCCESS",
            ...ADMIN_READ_ERROR_BREADCRUMB_EVENTS,
          ]);
          if (!allowedEvents.has(normalizedEvent)) return;
          if (ADMIN_READ_OBSERVABILITY_LEVEL === "OFF") return;
          if (
            ADMIN_READ_OBSERVABILITY_LEVEL !== "DEBUG" &&
            !ADMIN_READ_ERROR_BREADCRUMB_EVENTS.has(normalizedEvent)
          ) return;

          const entry = {
            requestId: String(data.requestId || "").slice(0, 160),
            timestamp: new Date().toISOString(),
            event: normalizedEvent,
            elapsedMs: Math.max(0, Number(data.elapsedMs) || 0),
            orderCount: Math.max(0, Number(data.orderCount) || 0),
            errorStage: ADMIN_READ_FAILURE_STAGES.has(
              String(data.errorStage || "").trim().toUpperCase(),
            )
              ? String(data.errorStage).trim().toUpperCase()
              : "",
            errorCode: data.errorCode
              ? normalizeAdminReadErrorCode(data.errorCode)
              : "",
            online:
              typeof navigator === "undefined" || navigator.onLine !== false,
          };
          if (data.timing && typeof data.timing === "object") {
            entry.timing = {};
            for (const key of ["sessionMs", "cacheMs", "manifestMs", "chunksMs", "firestoreMs", "driveMs", "serverMs", "transportMs", "decodeMs", "renderMs", "attempts"]) {
              const value = data.timing[key];
              if (typeof value === "number" && Number.isFinite(value) && value >= 0) entry.timing[key] = value;
            }
            if (typeof data.timing.cacheHit === "boolean") entry.timing.cacheHit = data.timing.cacheHit;
          }
          if (!entry.requestId) return;

          let breadcrumbs = [];
          try {
            const stored = JSON.parse(
              localStorage.getItem(ADMIN_READ_BREADCRUMB_STORAGE_KEY) || "[]",
            );
            if (Array.isArray(stored)) breadcrumbs = stored;
          } catch (readError) {
            breadcrumbs = [];
          }
          breadcrumbs.push(entry);
          const recentRequestIds = [];
          for (let index = breadcrumbs.length - 1; index >= 0; index -= 1) {
            const requestId = String(breadcrumbs[index]?.requestId || "");
            if (requestId && !recentRequestIds.includes(requestId)) {
              recentRequestIds.push(requestId);
              if (
                recentRequestIds.length >= ADMIN_READ_BREADCRUMB_REQUEST_LIMIT
              ) break;
            }
          }
          const retainedRequestIds = new Set(recentRequestIds);
          breadcrumbs = breadcrumbs.filter((breadcrumb) =>
            retainedRequestIds.has(String(breadcrumb?.requestId || "")),
          );
          localStorage.setItem(
            ADMIN_READ_BREADCRUMB_STORAGE_KEY,
            JSON.stringify(breadcrumbs),
          );
          const writer = ADMIN_READ_ERROR_BREADCRUMB_EVENTS.has(normalizedEvent)
            ? console.error
            : console.log;
          writer.call(console, JSON.stringify({
            scope: "admin_read_observability",
            ...entry,
          }));
        } catch (observabilityError) {
          // Breadcrumbs are best-effort and must never affect order reads.
        }
      }

      function classifyAdminReadFrontendError(error) {
        const message = String(error?.message || "").toUpperCase();
        if (error?.name === "AbortError") {
          return message.includes("ABORTED")
            ? { event: "FETCH_ABORTED", stage: "FRONTEND_FETCH" }
            : { event: "FETCH_TIMEOUT", stage: "FRONTEND_FETCH" };
        }
        if (
          error?.adminFrontendStage === "FRONTEND_PARSE" ||
          /RESPONSE_INVALID|GATEWAY_HTML|JSON|PARSE/.test(message)
        ) {
          return { event: "PARSE_ERROR", stage: "FRONTEND_PARSE" };
        }
        if (error?.adminBackendError === true) {
          return { event: "BACKEND_ERROR", stage: "FRONTEND_FETCH" };
        }
        return { event: "NETWORK_ERROR", stage: "FRONTEND_FETCH" };
      }

      function isAdminNetworkRecoveryError(error) {
        const code = String(error?.message || "").trim().toUpperCase();
        return code === "ADMIN_NETWORK_OFFLINE" ||
          code === "NETWORK_ERROR" ||
          code === "GAS_TIMEOUT" ||
          code === "REQUEST_TIMEOUT" ||
          /^HTTP_(404|408|429|5\d\d)$/.test(code) ||
          /GAS_NON_JSON_RESPONSE|GAS_AUTH_RESPONSE_INVALID/.test(code);
      }

      function getAdminOrderReadFailureMessage(error) {
        const code = String(error?.message || "").trim().toUpperCase();
        if (code === "ADMIN_NETWORK_OFFLINE") {
          return "⚠️ 網路已斷線，登入仍保留；連線恢復後會自動重新讀取訂單。";
        }
        if (code === "HTTP_404") return "⚠️ 訂單服務回覆錯誤（404），登入與已載入資料仍保留；可稍後重新讀取。";
        if (/JSON|PARSE|RESPONSE_INVALID|GATEWAY_HTML/.test(code)) return "⚠️ 訂單服務回覆格式異常，登入與已載入資料仍保留；可稍後重新讀取。";
        if (isAdminNetworkRecoveryError(error)) {
          return "⚠️ 訂單服務回覆逾時或傳輸失敗，登入與已載入資料仍保留；可稍後重新讀取。";
        }
        if (code === "HTTP_401" || code === "HTTP_403") {
          return "⚠️ Google 服務目前拒絕訂單讀取，請聯絡系統管理員確認授權。";
        }
        return "⚠️ 管理員完整訂單讀取失敗，請稍後再試。";
      }

      function getAdminCreatePayloadFingerprint(payload) {
        const comparable = { ...payload };
        delete comparable.adminSessionToken;
        delete comparable.requestKey;
        return JSON.stringify(comparable);
      }

      function ensureAdminCreateRequestContext(payload) {
        const fingerprint = getAdminCreatePayloadFingerprint(payload);
        if (
          adminCreateRequestContext &&
          adminCreateRequestContext.fingerprint === fingerprint
        ) {
          return adminCreateRequestContext;
        }
        const nonce =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        adminCreateRequestContext = {
          fingerprint,
          requestKey: createAdminRequestKey("adminCreateV2", [nonce]),
        };
        return adminCreateRequestContext;
      }

      function loadPendingAdminCreateRequest() {
        try {
          const parsed = JSON.parse(
            sessionStorage.getItem(ADMIN_CREATE_PENDING_STORAGE_KEY) || "null",
          );
          const requestKey = String(parsed?.requestKey || "").trim();
          if (!/^[A-Za-z0-9_|-]{16,160}$/.test(requestKey)) return null;
          const storedPayload =
            parsed?.payload &&
            Object.prototype.toString.call(parsed.payload) === "[object Object]"
              ? { ...parsed.payload }
              : null;
          if (storedPayload) {
            delete storedPayload.adminSessionToken;
            storedPayload.action = "adminCreateOrder";
            storedPayload.requestKey = requestKey;
          }
          return {
            requestKey,
            submittedAt: Math.max(0, Number(parsed?.submittedAt) || 0),
            payload: storedPayload,
          };
        } catch (error) {
          return null;
        }
      }

      function storePendingAdminCreateRequest(payload) {
        const requestKey = String(payload?.requestKey || "").trim();
        if (!/^[A-Za-z0-9_|-]{16,160}$/.test(requestKey)) {
          throw new Error("REQUEST_KEYS_INVALID");
        }
        const storedPayload = { ...payload };
        delete storedPayload.adminSessionToken;
        storedPayload.action = "adminCreateOrder";
        storedPayload.requestKey = requestKey;
        sessionStorage.setItem(
          ADMIN_CREATE_PENDING_STORAGE_KEY,
          JSON.stringify({
            requestKey,
            submittedAt: Date.now(),
            payload: storedPayload,
          }),
        );
      }

      function clearPendingAdminCreateRequest() {
        sessionStorage.removeItem(ADMIN_CREATE_PENDING_STORAGE_KEY);
      }

      function getPendingAdminCreatePayload(pending) {
        if (!pending?.payload) return null;
        return {
          ...pending.payload,
          action: "adminCreateOrder",
          adminSessionToken: String(
            (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
          ).trim(),
          requestKey: pending.requestKey,
        };
      }

      function isPendingAdminCreateRequestActive(requestKey) {
        return loadPendingAdminCreateRequest()?.requestKey === requestKey;
      }

      function getAdminGroupCreatePayloadFingerprint(payload) {
        const comparable = { ...payload };
        delete comparable.adminSessionToken;
        delete comparable.requestKey;
        return JSON.stringify(comparable);
      }

      function loadPendingAdminGroupCreateRequest() {
        try {
          const parsed = JSON.parse(
            sessionStorage.getItem(ADMIN_GROUP_CREATE_PENDING_STORAGE_KEY) ||
              "null",
          );
          const action = String(parsed?.action || "").trim();
          const requestKey = String(parsed?.requestKey || "").trim();
          const payload =
            parsed?.payload &&
            Object.prototype.toString.call(parsed.payload) === "[object Object]"
              ? { ...parsed.payload }
              : null;
          if (
            !["adminCreateGroupOrder", "adminCreateGroupOrderChild"].includes(
              action,
            ) ||
            !/^[A-Za-z0-9_|-]{16,160}$/.test(requestKey) ||
            !payload
          ) {
            return null;
          }
          delete payload.adminSessionToken;
          payload.action = action;
          payload.requestKey = requestKey;
          return {
            action,
            requestKey,
            fingerprint: getAdminGroupCreatePayloadFingerprint(payload),
            submittedAt: Math.max(0, Number(parsed?.submittedAt) || 0),
            payload,
          };
        } catch (error) {
          return null;
        }
      }

      function ensureAdminGroupCreateRequestContext(payload) {
        const action = String(payload?.action || "").trim();
        const fingerprint = getAdminGroupCreatePayloadFingerprint(payload);
        if (
          adminGroupCreateRequestContext?.action === action &&
          adminGroupCreateRequestContext?.fingerprint === fingerprint
        ) {
          return adminGroupCreateRequestContext;
        }

        const pending = loadPendingAdminGroupCreateRequest();
        if (pending) {
          if (
            pending.action === action &&
            pending.fingerprint === fingerprint
          ) {
            adminGroupCreateRequestContext = {
              action,
              fingerprint,
              requestKey: pending.requestKey,
            };
            return adminGroupCreateRequestContext;
          }
          throw new Error("GROUP_CREATE_PENDING_CONFLICT");
        }

        adminGroupCreateRequestContext = {
          action,
          fingerprint,
          requestKey: createAdminRequestKey(action, [
            createAdminDiagnosticRequestId("group-create"),
          ]),
        };
        return adminGroupCreateRequestContext;
      }

      function storePendingAdminGroupCreateRequest(payload) {
        const action = String(payload?.action || "").trim();
        const requestKey = String(payload?.requestKey || "").trim();
        if (
          !["adminCreateGroupOrder", "adminCreateGroupOrderChild"].includes(
            action,
          ) ||
          !/^[A-Za-z0-9_|-]{16,160}$/.test(requestKey)
        ) {
          throw new Error("REQUEST_KEYS_INVALID");
        }
        const storedPayload = { ...payload };
        delete storedPayload.adminSessionToken;
        storedPayload.action = action;
        storedPayload.requestKey = requestKey;
        sessionStorage.setItem(
          ADMIN_GROUP_CREATE_PENDING_STORAGE_KEY,
          JSON.stringify({
            action,
            requestKey,
            submittedAt: Date.now(),
            payload: storedPayload,
          }),
        );
      }

      function clearPendingAdminGroupCreateRequest() {
        sessionStorage.removeItem(ADMIN_GROUP_CREATE_PENDING_STORAGE_KEY);
        adminGroupCreateRequestContext = null;
      }

      function shouldPreservePendingAdminGroupCreateRequest(error) {
        if (String(error?.message || "") === "GROUP_CREATE_PENDING_CONFLICT") {
          return true;
        }
        if (error?.serverConfirmed !== true) return true;
        const confirmedPreCommitErrors = new Set([
          "ADMIN_SESSION_REQUIRED",
          "FINAL_AMOUNT_INVALID",
          "GROUP_CHILD_VALUE_INVALID",
          "GROUP_ORDER_BUSY",
          "GROUP_ORDER_CLOSED",
          "GROUP_ORDER_NOT_FOUND",
          "GROUP_ORDER_VALUE_INVALID",
          "GROUP_ORDERS_DISABLED",
          "GROUP_RESERVED_QUANTITY_INSUFFICIENT",
          "ITEMS_INVALID",
          "PRODUCT_STOCK_INSUFFICIENT",
          "REQUEST_KEYS_INVALID",
        ]);
        return !confirmedPreCommitErrors.has(String(error?.message || ""));
      }

      function clearAdminAuthSession() {
        window.AdminReopen?.clearFilters?.();
        if (typeof resetCatalogView === "function") resetCatalogView();
        for (const id of ["adminSeasonDialog"]) {
          const dialog = document.getElementById(id);
          if (dialog?.open) dialog.close?.();
        }
        const settingsPage = document.getElementById("admin-settings-page-section");
        if (settingsPage) settingsPage.hidden = true;
        if (typeof adminSeasonView !== "undefined") {
          adminSeasonView?.clear();
          adminSeasonView = null;
          adminSeasonViewToken = "";
        }
        clearAdminAuthCallbackProof();
        if (typeof ADMIN_ORDER_SNAPSHOT_SESSION_CACHE_KEY !== "undefined") {
          sessionStorage.removeItem(ADMIN_ORDER_SNAPSHOT_SESSION_CACHE_KEY);
        }
        if (typeof adminOrderSnapshotEncodedChunks !== "undefined") {
          adminOrderSnapshotEncodedChunks.clear();
        }
        if (typeof adminOrderSnapshotChunks !== "undefined") {
          adminOrderSnapshotChunks.clear();
        }
        if (typeof adminOrderSnapshotManifest !== "undefined") {
          adminOrderSnapshotManifest = [];
        }
        if (typeof adminOrderSnapshotVersion !== "undefined") {
          adminOrderSnapshotVersion = "";
        }
      }

      function clearAdminAuthQuery() {
        const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.hash}`;
        history.replaceState({}, document.title, cleanUrl);
      }

      function clearAdminAuthCallbackProof() {
        sessionStorage.removeItem(ADMIN_LINE_STATE_KEY);
        sessionStorage.removeItem(ADMIN_LINE_NONCE_KEY);
        sessionStorage.removeItem(ADMIN_LINE_NONCE_KEY + ":submitted");
        sessionStorage.removeItem(ADMIN_LINE_NONCE_KEY + ":recovery");
        sessionStorage.removeItem(ADMIN_LINE_CODE_VERIFIER_KEY);
      }

      function getAdminAuthCallbackOwner() {
        return {
          state: sessionStorage.getItem(ADMIN_LINE_STATE_KEY),
          nonce: sessionStorage.getItem(ADMIN_LINE_NONCE_KEY),
          verifier: sessionStorage.getItem(ADMIN_LINE_CODE_VERIFIER_KEY),
          token: (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY),
        };
      }

      function isCurrentAdminAuthCallback(owner) {
        return !adminAuthNavigationPending && !isAdminForceLoginQueued() && owner.state === sessionStorage.getItem(ADMIN_LINE_STATE_KEY) &&
          owner.nonce === sessionStorage.getItem(ADMIN_LINE_NONCE_KEY) &&
          owner.verifier === sessionStorage.getItem(ADMIN_LINE_CODE_VERIFIER_KEY) &&
          owner.token === (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
      }

      function rejectAdminAuthCallback(errorCode, returnedState) {
        publishAdminAuthDiagnostic({requestId: createAdminDiagnosticRequestId("adminAuth"), errorCode});
        clearAdminAuthQuery();
        // A replay may arrive while another valid callback is still completing.
        if (adminAuthNavigationPending || (adminAuthCompletionOwner && isCurrentAdminAuthCallback(adminAuthCompletionOwner))) {
          return false;
        }
        if (returnedState && returnedState === sessionStorage.getItem(ADMIN_LINE_STATE_KEY)) {
          clearAdminAuthCallbackProof();
        }
        adminAuthBlocksDataLoad = true;
        setAdminAuthRetryButtonMode(false);
        const owner = getAdminAuthCallbackOwner();
        if (owner.token) {
          const completionRevision = adminAuthCompletionRevision;
          showAdminAuthOverlay("正在驗證既有管理員登入狀態...", false, false, false, true);
          return validateExistingAdminSession(owner.token, {
            redirectOnExpired: false, stillCurrent: () => completionRevision === adminAuthCompletionRevision &&
              isCurrentAdminAuthCallback(owner),
          });
        }
        showAdminAuthOverlay("這次 LINE 登入無法確認，請重新登入 LINE。", true);
        return false;
      }

      function hasRetryableAdminAuthCallback() {
        const params = new URLSearchParams(window.location.search);
        const returnedState = params.get("state");
        return !!(
          params.get("code") &&
          returnedState &&
          returnedState === sessionStorage.getItem(ADMIN_LINE_STATE_KEY) &&
          sessionStorage.getItem(ADMIN_LINE_NONCE_KEY) &&
          sessionStorage.getItem(ADMIN_LINE_CODE_VERIFIER_KEY)
        );
      }

      function setAdminAuthRetryButtonMode(retryCallback) {
        const retryBtn = document.getElementById("adminAuthRetryBtn");
        if (!retryBtn) return;
        retryBtn.dataset.retrySession = "false";
        retryBtn.dataset.retryCallback = retryCallback ? "true" : "false";
        retryBtn.innerText = retryCallback
          ? "再次確認登入"
          : "重新登入 LINE";
      }

      function base64UrlEncode(bytes) {
        let binary = "";
        bytes.forEach((byte) => {
          binary += String.fromCharCode(byte);
        });
        return btoa(binary)
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/g, "");
      }

      function createRandomBase64Url(byteLength) {
        const bytes = new Uint8Array(byteLength);
        crypto.getRandomValues(bytes);
        return base64UrlEncode(bytes);
      }

      async function createCodeChallenge(codeVerifier) {
        const digest = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(codeVerifier),
        );
        return base64UrlEncode(new Uint8Array(digest));
      }

      function isLineLoginConfigured() {
        const channelId = String(LINE_LOGIN_CHANNEL_ID || "").trim();
        return channelId && channelId !== "PASTE_LINE_LOGIN_CHANNEL_ID_HERE";
      }

      let adminSessionVerifiedAt = 0;
      let adminSessionCheckPromise = null;
      let adminSessionValidationFlight = null;
      let adminInitialOrderLoadSettled = false;
      let adminLastOrderReadFailureMessage = "";
      let adminResumeNeedsCheck = false;
      let adminSessionVerificationRevision = 0;
      let adminNetworkRecoveryPending = "";
      let adminNetworkRecoveryInFlight = false;
      let adminPendingAuthForceLogin = false;
      let adminForceLoginRevision = 0;
      const ADMIN_NETWORK_SETTLE_MS = 1500;
      const ADMIN_NETWORK_RETRY_DELAYS_MS = Object.freeze([0, 3000]);

      function isAdminForceLoginQueued() {
        return adminPendingAuthForceLogin || sessionStorage.getItem(ADMIN_LINE_STATE_KEY + ":forceLoginQueued") === "1";
      }

      function adminBrowserIsOffline() {
        return typeof navigator !== "undefined" && navigator.onLine === false;
      }

      function setAdminNetworkRecoveryPending(kind) {
        if (["startAuth", "authCallback", "orders"].includes(kind)) {
          adminNetworkRecoveryPending = isAdminForceLoginQueued() ? "startAuth" : kind;
        }
      }

      function clearAdminNetworkRecoveryPending(kind = "") {
        if (!kind || adminNetworkRecoveryPending === kind) {
          adminNetworkRecoveryPending = "";
        }
      }

      function markAdminSessionVerified(token) {
        if (token && (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== token) return;
        window.AdminDiagnostics?.markFlow?.(window.adminStartupFlow, "auth_complete");
        adminSessionVerifiedAt = Date.now();
        adminSessionVerificationRevision++;
        adminResumeNeedsCheck = false;
        const status = document.getElementById("adminSessionStatus");
        if (status) status.textContent = "";
      }

      async function ensureAdminSessionReady(force = false) {
        if (adminSessionCheckPromise) return adminSessionCheckPromise;
        const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim();
        if (!token) {
          setAdminAuthRetryButtonMode(false);
          showAdminAuthOverlay("登入已過期，請重新登入後繼續。", true);
          return false;
        }
        if (!force && !adminResumeNeedsCheck && !adminAuthBlocksDataLoad && Date.now() - adminSessionVerifiedAt < 60000) return true;
        adminAuthBlocksDataLoad = true;
        showAdminAuthOverlay("正在確認登入狀態...", false, false, false, true);
        const check = (async () => {
          const valid = await validateExistingAdminSession(token, { redirectOnExpired: false });
          if (valid) {
            adminResumeNeedsCheck = false;
            if (adminInitialOrdersReady) hideAdminAuthOverlay();
          }
          return valid;
        })();
        adminSessionCheckPromise = check;
        try { return await check; }
        finally { if (adminSessionCheckPromise === check) adminSessionCheckPromise = null; }
      }

      async function retryAdminSessionFromOverlay() {
        // A resumed page already has orders and may contain an unsaved draft.
        // Retrying session validation must not discard it or reload every order.
        if (!adminInitialOrdersReady) {
          window.location.reload();
          return;
        }
        const retryButton = document.getElementById("adminAuthRetryBtn");
        if (retryButton) retryButton.disabled = true;
        try {
          if (await ensureAdminSessionReady(true)) {
            await reconcilePendingAdminShipment();
          }
        } finally {
          if (retryButton) retryButton.disabled = false;
        }
      }

      function initializeAdminSessionRecovery() {
        initializeAdminLiveOrderSync();
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "hidden") {
            adminResumeNeedsCheck = true;
            if (typeof persistAdminCreateDraft === "function") persistAdminCreateDraft();
          }
          else requestAdminWake();
        });
        window.addEventListener("pageshow", event => {
          if (event.persisted) { adminResumeNeedsCheck = true; requestAdminWake(); }
        });
      }

      async function startAdminAuth(forceLogin = false) {
        if (adminAuthNavigationPending) return;
        if (typeof persistAdminCreateDraft === "function") persistAdminCreateDraft();
        forceLogin = forceLogin || isAdminForceLoginQueued();
        if (forceLogin) adminForceLoginRevision++;
        if (adminBrowserIsOffline()) {
          adminPendingAuthForceLogin = forceLogin;
          // Keep the previous session and draft until departure. Only this
          // explicit switch intent needs to survive an offline tab reload.
          if (forceLogin) sessionStorage.setItem(ADMIN_LINE_STATE_KEY + ":forceLoginQueued", "1");
          setAdminNetworkRecoveryPending("startAuth");
          adminAuthBlocksDataLoad = true;
          setAdminAuthRetryButtonMode(false);
          showAdminAuthOverlay(
            "⚠️ 網路已斷線，尚未離開後台；連線恢復後會自動開啟 LINE 登入。",
            true,
            false,
            true,
            true,
          );
          return false;
        }
        clearAdminNetworkRecoveryPending("startAuth");
        adminAuthNavigationPending = true;
        adminAuthBlocksDataLoad = true;
        if (forceLogin) {
          (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          clearAdminAuthSession();
          adminLoginOrderBootstrap = null;
          sessionStorage.removeItem(ADMIN_LINE_STATE_KEY + ":forceLoginQueued");
          adminPendingAuthForceLogin = false;
        }
        const retryButton = document.getElementById("adminAuthRetryBtn");
        if (retryButton) retryButton.disabled = true;
        try {
        setAdminAuthRetryButtonMode(false);
        if (!isLineLoginConfigured()) {
          clearAdminAuthSession();
          (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          throw new Error("LINE_AUTH_CONFIG_MISSING");
        }

        const state = createRandomBase64Url(32);
        const nonce = createRandomBase64Url(32);
        const codeVerifier = createRandomBase64Url(64);
        const codeChallenge = await createCodeChallenge(codeVerifier);

        sessionStorage.setItem(ADMIN_LINE_STATE_KEY, state);
        sessionStorage.removeItem(ADMIN_LINE_NONCE_KEY + ":submitted");
        sessionStorage.removeItem(ADMIN_LINE_NONCE_KEY + ":recovery");
        sessionStorage.setItem(ADMIN_LINE_NONCE_KEY, nonce);
        sessionStorage.setItem(ADMIN_LINE_CODE_VERIFIER_KEY, codeVerifier);

        const authorizeUrl = new URL(
          "https://access.line.me/oauth2/v2.1/authorize",
        );
        authorizeUrl.searchParams.set("response_type", "code");
        authorizeUrl.searchParams.set("client_id", LINE_LOGIN_CHANNEL_ID);
        authorizeUrl.searchParams.set("redirect_uri", ADMIN_AUTH_REDIRECT_URI);
        authorizeUrl.searchParams.set("state", state);
        authorizeUrl.searchParams.set("scope", "openid profile");
        authorizeUrl.searchParams.set("nonce", nonce);
        authorizeUrl.searchParams.set("code_challenge", codeChallenge);
        authorizeUrl.searchParams.set("code_challenge_method", "S256");
        if (forceLogin) {
          authorizeUrl.searchParams.set("disable_auto_login", "true");
        }

        window.location.assign(authorizeUrl.toString());
        } catch (error) {
          adminAuthNavigationPending = false;
          if (retryButton) retryButton.disabled = false;
          publishAdminAuthDiagnostic({ requestId: createAdminDiagnosticRequestId("adminAuth"), errorCode: "AUTH_START_FAILED" });
          showAdminAuthOverlay("⚠️ 無法開始 LINE 登入，請重新登入 LINE。", true);
        }
      }

      let adminLoginOrderBootstrap = null;
      function isAdminStartupWorkspaceEnabled() {
        // Production no longer depends on a trial flag surviving the LINE tab.
        // Keep an explicit per-tab compatibility override for rollback.
        const config = window.ORDER_SYSTEM_CONFIG || {};
        const defaultEnabled = config.customerId === "sanheyuan" &&
          config.environment === "production" && config.features?.adminStartupWorkspace === true;
        const option = new URLSearchParams(window.location.search).get("startupWorkspace");
        try {
          const key = "sanheyuan:startup-workspace:v1";
          if (option === "1" || option === "0") sessionStorage.setItem(key, option);
          const saved = sessionStorage.getItem(key);
          return saved === "0" ? false : saved === "1" ? true : defaultEnabled;
        } catch { return option === "0" ? false : defaultEnabled; }
      }
      let adminAuthCompletionPromise = null;
      let adminAuthCompletionOwner = null;
      let adminAuthCompletionRevision = 0;
      function isAdminAuthUnacceptedBusy(result) {
        return result?.ok === false && result.action === "adminAuth" &&
          result.error === "ADMIN_AUTH_BUSY" && result.state === "busy" &&
          result.claimRetryProtocol === 1 && result.requestAccepted === false &&
          result.retryable === true;
      }

      function readAdminAuthBusyRecovery(payload, deadline) {
        if (sessionStorage.getItem(ADMIN_LINE_NONCE_KEY) !== payload.nonce ||
            sessionStorage.getItem(ADMIN_LINE_CODE_VERIFIER_KEY) !== payload.codeVerifier) {
          throw new Error("AUTH_CALLBACK_CONTEXT_MISSING");
        }
        let saved;
        try { saved = JSON.parse(sessionStorage.getItem(ADMIN_LINE_NONCE_KEY + ":recovery") || "null"); }
        catch { throw new Error("ADMIN_AUTH_RECOVERY_CONTEXT_INVALID"); }
        const count = saved?.busyRetryCount === undefined ? 0 : saved.busyRetryCount;
        if (!saved || saved.nonce !== payload.nonce || saved.deadline !== deadline ||
            saved.diagnosticRequestId !== payload.diagnosticRequestId ||
            !Number.isInteger(count) || count < 0 || count > 2 ||
            (saved.bodyResultCheckUsed !== undefined && typeof saved.bodyResultCheckUsed !== "boolean") ||
            (saved.claimRetryAllowed !== undefined && typeof saved.claimRetryAllowed !== "boolean")) {
          throw new Error("ADMIN_AUTH_RECOVERY_CONTEXT_INVALID");
        }
        if (deadline <= Date.now()) throw new Error("ADMIN_AUTH_RECOVERY_EXPIRED");
        return saved;
      }

      function adminAuthResultCheckUnavailable(httpStatus) {
        const error = new Error("ADMIN_AUTH_RESULT_UNAVAILABLE");
        error.responseStage = "result_lookup";
        error.responseFormat = "auth-result-read-budget-used";
        if (Number.isInteger(httpStatus)) error.httpStatus = httpStatus;
        return error;
      }

      function prepareAdminAuthBodyResultCheck(payload, saved) {
        if (saved.bodyResultCheckUsed) throw adminAuthResultCheckUnavailable();
        if (sessionStorage.getItem(ADMIN_LINE_NONCE_KEY + ":submitted") !== payload.nonce) {
          throw new Error("AUTH_CALLBACK_CONTEXT_MISSING");
        }
        // Absent before a browser/upstream body interruption, false while offline, true once
        // reserved for dispatch. Reloads inherit the same single check.
        const offline = adminBrowserIsOffline();
        saved.bodyResultCheckUsed = !offline;
        saved.claimRetryAllowed = false;
        sessionStorage.setItem(ADMIN_LINE_NONCE_KEY + ":recovery", JSON.stringify(saved));
        if (offline) throw new Error("ADMIN_NETWORK_OFFLINE");
        const {nonce, codeVerifier, redirectUri, diagnosticRequestId} = payload;
        const request = {action: "adminAuth", resultOnly: true, claimRetryProtocol: 1,
          nonce, codeVerifier, redirectUri, diagnosticRequestId};
        if (payload.startup) {
          // Keep the same first-order-page handoff along with the recovered
          // session. Only the original startup contract can cross this boundary.
          const {requestId, workspace, filter} = payload.startup;
          const {query, statusFilter, notificationFilter, dateStart, dateEnd, page, pageSize, emptyDateSelection} = filter;
          request.startup = {requestId, workspace, filter: {query, statusFilter, notificationFilter,
            dateStart, dateEnd, page, pageSize, emptyDateSelection}};
        }
        showAdminAuthOverlay("正在取回這次登入結果…", false, false, false, true);
        return request;
      }

      async function fetchAdminAuthWithResultRecovery(payload, recovery = {}) {
        // One deadline belongs to the whole callback, including reloads. A slow
        // successful exchange must not be cut off just to start shorter queries.
        const deadline = Number.isFinite(recovery.deadline)
          ? recovery.deadline : Date.now() + 60000;
        const requireCurrentCallback = () => {
          if ((recovery.stillCurrent && !recovery.stillCurrent()) ||
              sessionStorage.getItem(ADMIN_LINE_NONCE_KEY) !== payload.nonce) {
            throw new Error("AUTH_CALLBACK_CONTEXT_MISSING");
          }
        };
        requireCurrentCallback();
        if (window.AdminDirectResponse?.enabledFor?.("adminAuth")) {
          const savedAtEntry = readAdminAuthBusyRecovery(payload, deadline);
          if (savedAtEntry.bodyResultCheckUsed) throw adminAuthResultCheckUnavailable();
          let request = savedAtEntry.bodyResultCheckUsed === false
            ? prepareAdminAuthBodyResultCheck(payload, savedAtEntry) : payload;
          while (true) {
            requireCurrentCallback();
            if (adminBrowserIsOffline()) throw new Error('ADMIN_NETWORK_OFFLINE');
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error('ADMIN_AUTH_RECOVERY_EXPIRED');
            // A full retry is allowed only after this exact request receives the
            // opt-in not-accepted response. Unknown replies never enter that path.
            const checkingLostBody = request !== payload;
            if (checkingLostBody && !window.AdminDirectResponse?.enabledFor?.("adminAuth")) {
              throw adminAuthResultCheckUnavailable();
            }
            let response;
            try {
              response = await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
                method: 'POST', headers: {'Content-Type':'text/plain;charset=utf-8'},
                body: JSON.stringify(request),
              }, Math.min(60000, remaining), {maxAttempts:1, totalBudgetMs:remaining, flow:recovery.flow});
            } catch (error) {
              requireCurrentCallback();
              if (error?.message === "AUTH_CALLBACK_CONTEXT_MISSING") throw error;
              if (checkingLostBody) throw adminAuthResultCheckUnavailable(error?.httpStatus);
              if (payload.resultOnly === true || !payload.code || error?.message !== "NETWORK_ERROR" ||
                  error.responseStage !== "body_read" || !(error.httpStatus >= 200 && error.httpStatus < 300)) throw error;
              const saved = readAdminAuthBusyRecovery(payload, deadline);
              request = prepareAdminAuthBodyResultCheck(payload, saved);
              continue;
            }
            requireCurrentCallback();
            // The direct transport has already validated the action and JSON
            // envelope. Only its exact upstream body failure may use the same
            // single receipt lookup as a browser-side body interruption.
            const result = (response.ok || response.status === 502) ? await response.json() : null;
            requireCurrentCallback();
            if (checkingLostBody) {
              if (result?.error === "ADMIN_AUTH_PENDING" || isAdminAuthUnacceptedBusy(result)) {
                throw adminAuthResultCheckUnavailable(response.status);
              }
              return response;
            }
            if (response.status === 502 && result?.ok === false && result.action === "adminAuth" &&
                result.error === "UPSTREAM_BODY_INVALID" && payload.resultOnly !== true &&
                typeof payload.code === "string" && payload.code) {
              const saved = readAdminAuthBusyRecovery(payload, deadline);
              request = prepareAdminAuthBodyResultCheck(payload, saved);
              continue;
            }
            if (!response.ok || !isAdminAuthUnacceptedBusy(result) || payload.claimRetryProtocol !== 1 ||
                payload.resultOnly === true || typeof payload.code !== "string" || !payload.code) return response;
            let saved = readAdminAuthBusyRecovery(payload, deadline);
            if ((saved.busyRetryCount || 0) >= 2) return response;
            // A reload during this wait retains only explicit not-accepted proof;
            // no code, token, or new deadline is written to storage.
            saved.claimRetryAllowed = true;
            sessionStorage.setItem(ADMIN_LINE_NONCE_KEY + ":recovery", JSON.stringify(saved));
            showAdminAuthOverlay("系統忙碌，正在重新確認登入…", false, false, false, true);
            const delay = Number.isFinite(result.retryAfterMs)
              ? Math.max(500, Math.min(1500, result.retryAfterMs)) : 1500;
            await new Promise(resolve => window.setTimeout(resolve, Math.min(delay, deadline - Date.now())));
            requireCurrentCallback();
            if (adminBrowserIsOffline()) throw new Error('ADMIN_NETWORK_OFFLINE');
            saved = readAdminAuthBusyRecovery(payload, deadline);
            if (saved.claimRetryAllowed !== true || (saved.busyRetryCount || 0) >= 2) {
              throw new Error("ADMIN_AUTH_RECOVERY_CONTEXT_INVALID");
            }
            // Consume the permission before dispatch. A lost retry response or
            // a reload now can only query the reserved result, never replay code.
            saved.claimRetryAllowed = false;
            saved.busyRetryCount = (saved.busyRetryCount || 0) + 1;
            sessionStorage.setItem(ADMIN_LINE_NONCE_KEY + ":recovery", JSON.stringify(saved));
            sessionStorage.setItem(ADMIN_LINE_NONCE_KEY + ":submitted", payload.nonce);
          }
        }
        let attempt = 0;
        while (Date.now() < deadline) {
          requireCurrentCallback();
          if (adminBrowserIsOffline()) throw new Error('ADMIN_NETWORK_OFFLINE');
          const request = {...payload};
          if (attempt > 0 || payload.resultOnly === true) {
            delete request.code;
            request.resultOnly = true;
            showAdminAuthOverlay('正在取回這次登入結果…', false, false, false, true);
          }
          let retryAfterMs = Math.min(4000, 500 * (2 ** Math.min(attempt, 3)));
          try {
            const response = await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
              method: 'POST', headers: {'Content-Type':'text/plain;charset=utf-8'},
              body: JSON.stringify(request),
            }, Math.min(30000, deadline - Date.now()), {
              deliveryRecovery: request.resultOnly !== true, flow: recovery.flow,
            });
            requireCurrentCallback();
            // Permission and definitive auth failures must not be retried.
            if (!response.ok) return response;
            const result = await response.json();
            requireCurrentCallback();
            if (result?.restartRequired === true) return response;
            if (!['ADMIN_AUTH_PENDING','ADMIN_AUTH_RESULT_NOT_FOUND'].includes(result?.error)) return response;
            if (Number.isFinite(result.retryAfterMs)) retryAfterMs = Math.max(500, Math.min(4000, result.retryAfterMs));
          } catch (error) {
            requireCurrentCallback();
            if (['ADMIN_NETWORK_OFFLINE', 'AUTH_CALLBACK_CONTEXT_MISSING'].includes(error?.message)) throw error;
          }
          attempt++;
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) break;
          await new Promise(resolve => window.setTimeout(resolve, Math.min(retryAfterMs, remainingMs)));
        }
        // No result has been confirmed. Starting a new login is safe; replaying
        // the old one-time code is not. The caller clears this callback context.
        throw new Error('ADMIN_AUTH_RECOVERY_EXPIRED');
      }

      async function completeAdminAuth(code) {
        if (adminAuthCompletionPromise && isCurrentAdminAuthCallback(adminAuthCompletionOwner)) return adminAuthCompletionPromise;
        const owner = getAdminAuthCallbackOwner();
        if (!owner.verifier || !owner.nonce) return rejectAdminAuthCallback("AUTH_CALLBACK_CONTEXT_MISSING", owner.state);
        adminAuthCompletionRevision++;
        const pending = performAdminAuthCompletion(code, owner);
        adminAuthCompletionOwner = owner;
        adminAuthCompletionPromise = pending;
        try { return await pending; }
        finally {
          if (adminAuthCompletionPromise === pending) {
            adminAuthCompletionPromise = null;
            adminAuthCompletionOwner = null;
          }
        }
      }

      async function performAdminAuthCompletion(code, owner) {
        const {nonce, verifier: codeVerifier} = owner;
        let diagnosticRequestId = createAdminDiagnosticRequestId("adminAuth");
        let authFlow;

        if (adminBrowserIsOffline()) {
          setAdminNetworkRecoveryPending("authCallback");
          setAdminAuthRetryButtonMode(true);
          showAdminAuthOverlay(
            getAdminAuthErrorMessage("ADMIN_NETWORK_OFFLINE"),
            true,
            false,
            true,
            true,
          );
          return false;
        }

        try {
          const recoveryKey = ADMIN_LINE_NONCE_KEY + ":recovery";
          let recovery;
          try { recovery = JSON.parse(sessionStorage.getItem(recoveryKey) || "null"); }
          catch { throw new Error("ADMIN_AUTH_RECOVERY_CONTEXT_INVALID"); }
          if (recovery && recovery.nonce !== nonce) throw new Error("ADMIN_AUTH_RECOVERY_CONTEXT_INVALID");
          if (!recovery) {
            const startedAt = Date.now();
            recovery = { nonce, startedAt, deadline: startedAt + 60000, diagnosticRequestId };
            sessionStorage.setItem(recoveryKey, JSON.stringify(recovery));
          }
          if (!Number.isFinite(recovery.startedAt) || !Number.isFinite(recovery.deadline) ||
              recovery.deadline - recovery.startedAt !== 60000 || recovery.startedAt > Date.now()) {
            throw new Error("ADMIN_AUTH_RECOVERY_CONTEXT_INVALID");
          }
          if (recovery.deadline <= Date.now()) throw new Error("ADMIN_AUTH_RECOVERY_EXPIRED");
          if (typeof recovery.diagnosticRequestId !== "string" || !recovery.diagnosticRequestId) {
            throw new Error("ADMIN_AUTH_RECOVERY_CONTEXT_INVALID");
          }
          const busyRetryCount = recovery.busyRetryCount === undefined ? 0 : recovery.busyRetryCount;
          if (!Number.isInteger(busyRetryCount) || busyRetryCount < 0 || busyRetryCount > 2 ||
              (recovery.claimRetryAllowed !== undefined && typeof recovery.claimRetryAllowed !== "boolean")) {
            throw new Error("ADMIN_AUTH_RECOVERY_CONTEXT_INVALID");
          }
          diagnosticRequestId = recovery.diagnosticRequestId;
          authFlow = window.AdminDiagnostics?.beginFlow?.("auth", recovery.flow || { startedAt: recovery.startedAt });
          if (authFlow) {
            recovery.flow = authFlow;
            sessionStorage.setItem(recoveryKey, JSON.stringify(recovery));
            window.AdminDiagnostics.bindRequestToFlow(diagnosticRequestId, authFlow);
          }
          const sentKey = ADMIN_LINE_NONCE_KEY + ":submitted";
          const confirmedBusyRetry = window.AdminDirectResponse?.enabledFor?.("adminAuth") &&
            recovery.claimRetryAllowed === true && busyRetryCount < 2;
          const resultOnly = sessionStorage.getItem(sentKey) === nonce && !confirmedBusyRetry;
          if (confirmedBusyRetry) {
            recovery.claimRetryAllowed = false;
            recovery.busyRetryCount = busyRetryCount + 1;
            sessionStorage.setItem(recoveryKey, JSON.stringify(recovery));
          }
          // Persist before dispatch: a reload cannot replay an uncertain exchange.
          sessionStorage.setItem(sentKey, nonce);
          const startup = !seasonViewEnabled && window.AdminDirectResponse?.enabledFor?.("adminAuth") ? {
            filter: getAdminOrderPageFilter(1),
            requestId: createAdminDiagnosticRequestId("adminReadOrderSnapshotBootstrap").replace("|", "_"),
            ...(isAdminStartupWorkspaceEnabled() ? {workspace: true} : {}),
          } : null;
          const startupRevision = adminOrderMutationRevision;
          const response = await fetchAdminAuthWithResultRecovery({
                action: "adminAuth",
                claimRetryProtocol: 1,
                ...(startup ? {startup} : {}),
                ...(resultOnly ? { resultOnly: true } : { code }),
                redirectUri: ADMIN_AUTH_REDIRECT_URI,
                codeVerifier,
                nonce,
                diagnosticRequestId,
          }, { deadline: recovery.deadline, flow: authFlow, stillCurrent: () => isCurrentAdminAuthCallback(owner) });

          const responseContentType = String(
            response.headers.get("content-type") || "",
          ).toLowerCase();
          const responseText = await response.text();
          if (!isCurrentAdminAuthCallback(owner)) throw new Error("AUTH_CALLBACK_CONTEXT_MISSING");
          let payload = null;
          try {
            payload = JSON.parse(responseText);
          } catch (parseError) {
            const looksLikeGoogleAuthPage =
              response.status === 401 ||
              response.status === 403 ||
              /需要存取權|存取遭拒|access required|access denied/i.test(
                responseText.slice(0, 1200),
              );
            const error = new Error(
              looksLikeGoogleAuthPage
                ? "GOOGLE_AUTH_REQUIRED"
                : "GAS_NON_JSON_RESPONSE",
            );
            error.httpStatus = response.status;
            error.responseFormat = responseContentType.includes("json")
              ? "invalid-json"
              : "non-json";
            throw error;
          }

          if (!response.ok) {
            const error = new Error(
              response.status === 401 || response.status === 403
                ? "GOOGLE_AUTH_REQUIRED"
                : response.status >= 500
                  ? "GAS_SERVER_ERROR"
                  : String(payload?.error || "GAS_AUTH_REQUEST_FAILED"),
            );
            error.httpStatus = response.status;
            error.responseFormat = "json";
            error.payload = payload;
            throw error;
          }

          if (
            payload &&
            payload.ok === true &&
            payload.action === "adminAuth" &&
            payload.allowed === true &&
            typeof payload.adminSessionToken === "string" &&
            payload.adminSessionToken.trim()
          ) {
            (window.AdminSessionStorage || sessionStorage).setItem(
              ADMIN_LINE_SESSION_TOKEN_KEY,
              payload.adminSessionToken.trim(),
            );
            adminPersistentSessionChangePending = false;
            const adminDisplayName = String(
              payload.adminDisplayName || "",
            ).trim();
            if (adminDisplayName) {
              currentAdminName = adminDisplayName;
              (window.AdminSessionStorage || sessionStorage).setItem(
                ADMIN_DISPLAY_NAME_KEY,
                adminDisplayName,
              );
            }
            adminLoginOrderBootstrap = null;
            if (startup) {
              // In-memory handoff of the SAME response, never a persistent cache
              // or a rescue fetch. The selected read validator checks its contents.
              adminLoginOrderBootstrap = {
                token: payload.adminSessionToken.trim(), filter: startup.filter,
                mutationRevision: startupRevision, requestId: startup.requestId,
                workspace: startup.workspace === true,
                payload: payload.startup?.requestId === startup.requestId &&
                    (startup.workspace !== true || payload.startup.workspace === true)
                  ? payload.startup.snapshot : {ok:false,error:"ADMIN_STARTUP_RESPONSE_MISSING"},
              };
            }
            clearAdminAuthSession();
            clearAdminAuthQuery();
            setAdminAuthRetryButtonMode(false);
            clearAdminNetworkRecoveryPending("authCallback");
            adminAuthBlocksDataLoad = false;
            window.AdminDiagnostics?.markFlow?.(authFlow, "auth_complete", { requestId: diagnosticRequestId });
            window.AdminDiagnostics?.finishFlow?.(authFlow, { outcome: "success", code: "OK", requestId: diagnosticRequestId });
            window.AdminDiagnostics?.markFlow?.(window.adminStartupFlow, "auth_complete", { requestId: diagnosticRequestId });
            showAdminAuthOverlay("正在讀取最新訂單資料...", false);
            return true;
          }

          const errorCode = String(payload?.error || "").trim();
          if (isAdminAuthUnacceptedBusy(payload) && resultOnly) {
            // Busy result queries remain read-only, including after a reload.
            setAdminAuthRetryButtonMode(true);
            showAdminAuthOverlay("系統忙碌，請稍後按「再次確認登入」。", true, false, true);
            return false;
          }
          if (payload?.restartRequired !== true && ["ADMIN_AUTH_PENDING", "ADMIN_AUTH_RESULT_NOT_FOUND"].includes(errorCode)) {
            setAdminAuthRetryButtonMode(true);
            showAdminAuthOverlay(
              errorCode === "ADMIN_AUTH_PENDING"
                ? "登入仍在處理中，請稍後按「再次確認登入」。"
                : "尚未查到這次登入結果，請稍後按「再次確認登入」。",
              true, false, true,
            );
            return false;
          }
          publishAdminAuthDiagnostic({ requestId: diagnosticRequestId, errorCode: errorCode || "ADMIN_AUTH_REJECTED", httpStatus: response.status, responseFormat: "json" });
          window.AdminDiagnostics?.finishFlow?.(authFlow, { outcome: "failure", code: errorCode || "UNCONFIRMED", requestId: diagnosticRequestId });
          clearAdminAuthSession();
          (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          clearAdminAuthQuery();
          setAdminAuthRetryButtonMode(false);
          clearAdminNetworkRecoveryPending("authCallback");
          showAdminAuthOverlay(
            payload?.ok === true && payload?.allowed === false
              ? "⚠️ 非白名單管理員，請重新登入 LINE"
              : errorCode === "LINE_AUTH_CONFIG_MISSING" ||
                  errorCode === "INVALID_REDIRECT_URI"
                ? "⚠️ 管理員登入設定異常，請聯絡系統管理員。"
                : errorCode === "ADMIN_AUTH_BUSY"
                  ? "系統目前忙碌，請稍後重新登入 LINE。"
                : payload?.restartRequired === true
                  ? "這次登入無法繼續確認，請重新登入 LINE。"
                  : "⚠️ LINE 登入驗證未完成，請重新登入 LINE",
            true,
          );
          return false;
        } catch (error) {
          const rawErrorCode = String(error?.message || "").trim();
          const errorCode =
            error?.name === "AbortError" || rawErrorCode === "REQUEST_TIMEOUT"
              ? "GAS_TIMEOUT"
              : rawErrorCode || "UNKNOWN";
          publishAdminAuthDiagnostic({
            requestId: diagnosticRequestId,
            errorCode,
            httpStatus: error?.httpStatus,
            responseFormat: error?.responseFormat,
          });
          window.AdminDiagnostics?.finishFlow?.(authFlow, { outcome: "failure", code: errorCode, requestId: diagnosticRequestId });
          // An older callback must never clear a newer login's stored proof.
          if (!isCurrentAdminAuthCallback(owner)) return false;
          const resultReadBudgetUsed = errorCode === "ADMIN_AUTH_RESULT_UNAVAILABLE" &&
            error?.responseFormat === "auth-result-read-budget-used" && error?.responseStage === "result_lookup";
          if (resultReadBudgetUsed || ["ADMIN_AUTH_RECOVERY_EXPIRED", "ADMIN_AUTH_RECOVERY_CONTEXT_INVALID"].includes(errorCode)) {
            clearAdminAuthSession();
            clearAdminAuthQuery();
            clearAdminNetworkRecoveryPending("authCallback");
            setAdminAuthRetryButtonMode(false);
            showAdminAuthOverlay(resultReadBudgetUsed ? "這次登入結果無法確認，請重新登入 LINE。" : "這次登入未能在期限內確認，請重新登入 LINE。", true);
            return false;
          }
          const retryableCallback = hasRetryableAdminAuthCallback();
          if (retryableCallback && isAdminNetworkRecoveryError(error)) {
            setAdminNetworkRecoveryPending("authCallback");
          }
          setAdminAuthRetryButtonMode(retryableCallback);
          showAdminAuthOverlay(
            getAdminAuthErrorMessage(errorCode),
            true,
            false,
            true,
          );
          return false;
        }
      }

      async function validateExistingAdminSession(token, { redirectOnExpired = true, background = false, stillCurrent } = {}) {
        const switchRevision = adminForceLoginRevision;
        const superseded = () => isAdminForceLoginQueued() || switchRevision !== adminForceLoginRevision ||
          (stillCurrent && !stillCurrent());
        if (superseded()) return false;
        const requestId = createAdminDiagnosticRequestId("adminValidateSession");
        let diagnosticRequestId = requestId;
        const revision = adminSessionVerificationRevision;
        const isStale = () => (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== token ||
          adminSessionVerificationRevision !== revision;
        const acceptNewerVerification = () => {
          if ((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== token || adminSessionVerificationRevision === revision) return false;
          if (!background) adminAuthBlocksDataLoad = false;
          return true;
        };
        const reportBackgroundStatus = message => {
          const status = document.getElementById("adminSessionStatus");
          if (status) status.textContent = message;
        };
        try {
          // Both callers consume one bounded request for this exact session.
          // Joining a background check keeps its original 10-second deadline.
          let flight = adminSessionValidationFlight;
          if (!flight || flight.token !== token) {
            const work = (async () => {
              const response = await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "adminValidateSession", adminSessionToken: token, requestId }),
              }, background ? 10000 : ADMIN_AUTH_TIMEOUT_MS, { singleAttempt: background });
              let payload;
              try { payload = await response.json(); }
              catch { throw new Error("GAS_NON_JSON_RESPONSE"); }
              return { response, payload };
            })();
            flight = { token, requestId, work };
            adminSessionValidationFlight = flight;
            const cleanup = () => { if (adminSessionValidationFlight === flight) adminSessionValidationFlight = null; };
            work.then(cleanup, cleanup);
          }
          diagnosticRequestId = flight.requestId;
          const { response, payload } = await flight.work;
          if (superseded()) return false;
          if (!background && !(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) &&
              payload?.action === "adminValidateSession" && payload?.error === "ADMIN_SESSION_REQUIRED") {
            setAdminAuthRetryButtonMode(false);
            showAdminAuthOverlay("登入已過期，請重新登入後繼續；尚未重新送出任何操作。", true);
            return false;
          }
          if (isStale()) return acceptNewerVerification();
          if (!response.ok) throw new Error("GAS_AUTH_REQUEST_FAILED");
          if (payload?.action !== "adminValidateSession") throw new Error("GAS_AUTH_RESPONSE_INVALID");
          if (payload.ok === true && payload.allowed === true) {
            if (!background) adminAuthBlocksDataLoad = false;
            markAdminSessionVerified(token);
            return true;
          }
          if (payload.ok === false && payload.error === "ADMIN_SESSION_REQUIRED") {
            (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
            setAdminAuthRetryButtonMode(false);
            if (background) reportBackgroundStatus("登入已過期，填寫內容會保留；送出前需重新登入。");
            else if (redirectOnExpired) await startAdminAuth();
            else showAdminAuthOverlay("登入已過期，請重新登入後繼續；尚未重新送出任何操作。", true);
            return false;
          }
          throw new Error("ADMIN_SESSION_VALIDATION_FAILED");
        } catch (error) {
          if (superseded()) return false;
          if (isStale()) return acceptNewerVerification();
          const knownErrors = ["GAS_TIMEOUT", "GAS_NON_JSON_RESPONSE", "GAS_AUTH_REQUEST_FAILED", "GAS_AUTH_RESPONSE_INVALID", "ADMIN_SESSION_VALIDATION_FAILED"];
          const errorCode = error?.name === "AbortError" ? "GAS_TIMEOUT" :
            knownErrors.includes(error?.message) || /^HTTP_\d{3}$/.test(error?.message || "")
              ? error.message : "NETWORK_ERROR";
          publishAdminAuthDiagnostic({ requestId: diagnosticRequestId, errorCode,
            httpStatus: error?.httpStatus, responseFormat: error?.responseFormat });
          if (background) {
            reportBackgroundStatus("暫時無法確認登入，可繼續填寫；送出時由系統再次驗證。");
            return false;
          }
          const button = document.getElementById("adminAuthRetryBtn");
          if (button) { button.dataset.retrySession = "true"; button.innerText = "再次確認登入"; }
          showAdminAuthOverlay("⚠️ 暫時無法確認登入，請按「再次確認登入」。", true);
          return false;
        }
      }

      async function initAdminAuth({ validateWithOrders = false } = {}) {
        if (isAdminForceLoginQueued()) {
          await startAdminAuth(true);
          return false;
        }
        const params = new URLSearchParams(window.location.search);
        if (params.has("error") || params.has("error_description")) {
          return rejectAdminAuthCallback("AUTH_PROVIDER_CALLBACK_ERROR", params.get("state"));
        }

        const code = params.get("code");
        const returnedState = params.get("state");

        if (params.has("code") || params.has("state")) {
          const expectedState = sessionStorage.getItem(ADMIN_LINE_STATE_KEY);
          if (
            !code ||
            !returnedState ||
            !expectedState ||
            returnedState !== expectedState
          ) {
            return rejectAdminAuthCallback(!code || !returnedState ? "AUTH_CALLBACK_PARAMETER_MISSING" :
              !expectedState ? "AUTH_CALLBACK_CONTEXT_MISSING" : "AUTH_CALLBACK_STATE_MISMATCH", returnedState);
          }
          adminAuthBlocksDataLoad = true;
          showAdminAuthOverlay("管理員登入確認中...", false, false, false, true);
          return completeAdminAuth(code);
        }

        adminAuthBlocksDataLoad = false;
        showAdminAuthOverlay("管理員登入確認中...", false);
        const existingSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();

        if (existingSessionToken) {
          if (validateWithOrders) {
            showAdminAuthOverlay("正在確認登入並讀取訂單...", false);
            return true;
          }
          showAdminAuthOverlay("正在驗證既有管理員登入狀態...", false);
          return validateExistingAdminSession(existingSessionToken);
        }

        if (window.AdminSessionStorage?.isSignedOut) {
          adminAuthBlocksDataLoad = true;
          setAdminAuthRetryButtonMode(false);
          showAdminAuthOverlay("已登出此瀏覽器，請按「重新登入 LINE」繼續。", true, false, false, true);
          return false;
        }
        await startAdminAuth();
        return false;
      }

      function signOutAdminBrowser() {
        window.AdminReopen?.forget();
        if (typeof persistAdminCreateDraft === "function") persistAdminCreateDraft();
        (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_DISPLAY_NAME_KEY);
        adminSessionVerificationRevision++;
        adminAuthBlocksDataLoad = true;
        adminPendingAuthForceLogin = false;
        sessionStorage.removeItem(ADMIN_LINE_STATE_KEY + ":forceLoginQueued");
        clearAdminNetworkRecoveryPending();
        clearAdminAuthSession();
        clearAdminAuthQuery();
        setAdminAuthRetryButtonMode(false);
        showAdminAuthOverlay("已登出此瀏覽器，請按「重新登入 LINE」繼續。", true, false, false, true);
      }

      // ADMIN_SETTINGS_CONTROLS_START
      function openAdminSettings(section = "menu") {
        const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "");
        if (!token) { showAdminAuthOverlay("請先登入後台。", true); return; }
        switchAdminTab("settings", section);
      }
      function renderAdminSettingsSection(section = "menu") {
        section = ["records", "banner", "season", "push", "shipping"].includes(section) ? section : "menu";
        const page = document.getElementById("admin-settings-page-section");
        if (!page) return;
        page.hidden = false;
        document.getElementById("adminSettingsMenu").hidden = section !== "menu";
        document.getElementById("adminSettingsBack").hidden = section === "menu";
        document.getElementById("adminSettingsTitle").textContent = ({menu:"系統設定",records:"系統處理紀錄",banner:"前台廣告圖",season:"產季結束／封存",push:"手機通知",shipping:"運費設定"})[section];
        document.getElementById("adminSettingsSeasonEntry").hidden = ORDER_SYSTEM_CONFIG.features?.adminSeasonPreparation !== true;
        page.querySelectorAll("[data-admin-settings-pane]").forEach(panel => { panel.hidden = panel.dataset.adminSettingsPane !== section; });
        if (section === "banner") void loadAdminBannerSettings();
        if (section === "shipping") openAdminSettings("shipping");
      }
      function setAdminBannerFeedback(message, type = "") {
        const feedback = document.getElementById("adminBannerSettingsFeedback");
        if (!feedback) return;
        feedback.textContent = message || "";
        feedback.className = `product-management-feedback ${type}`.trim();
      }
      // ADMIN_SETTINGS_CONTROLS_END
      let adminBannerSettingsFlight = null;
      async function loadAdminBannerSettings() {
        if (adminBannerSettingsFlight) return adminBannerSettingsFlight;
        const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "");
        if (!token) return;
        const fileInput = document.getElementById("productBannerImageFile");
        const uploadButton = document.getElementById("adminBannerUploadButton");
        if (fileInput) fileInput.disabled = true;
        if (uploadButton) uploadButton.disabled = true;
        setAdminBannerFeedback("正在讀取目前的廣告圖…");
        const flight = (async () => {
          try {
            const response = await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
              method:"POST", headers:{"Content-Type":"text/plain;charset=utf-8"},
              body:JSON.stringify({action:"adminReadProductCatalog", includeOperations:false, requestId:createAdminDiagnosticRequestId("adminReadProductCatalog"), adminSessionToken:token})
            }, ADMIN_READ_PRODUCT_CATALOG_TIMEOUT_MS);
            const result = await response.json();
            if (String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "") !== token) return;
            if (result?.error === "ADMIN_SESSION_REQUIRED") {
              document.getElementById("admin-settings-page-section").hidden = true;
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("登入已過期，請重新登入。", true);
              return;
            }
            if (!response.ok || result?.ok !== true || result.action !== "adminReadProductCatalog" || !result.siteSettings || typeof result.siteSettings !== "object") throw new Error("BANNER_SETTINGS_UNAVAILABLE");
            adminSiteSettings = {...adminSiteSettings, ...result.siteSettings};
            if (!fileInput?.files?.length) renderProductBannerSettings();
            setAdminBannerFeedback(fileInput?.files?.length ? "已保留選取的圖片；按「上傳並套用圖片」才會更新前台。" : "");
          } catch (error) {
            setAdminBannerFeedback("目前廣告圖讀取失敗，請返回設定後再試。", "error");
          }
        })();
        adminBannerSettingsFlight = flight;
        try { await flight; } finally {
          if (adminBannerSettingsFlight === flight) adminBannerSettingsFlight = null;
          if (fileInput) fileInput.disabled = false;
          if (uploadButton) uploadButton.disabled = false;
        }
      }

      let adminSeasonModuleFlight = null;
      let adminSeasonOpenId = 0;
      let adminSeasonView = null;
      let adminSeasonViewToken = "";
      let adminSeasonViewMode = "";
      // The server enforces eligibility and checks revision and preview again under lock.
      const seasonViewEnabled = ORDER_SYSTEM_CONFIG.features?.adminSeasonPreparation === true;
      let seasonReadId = 0, seasonRevision = -1, seasonReloading = 0;
      let seasonClockOffset = 0;
      // A cached row is never a card or a source for a write. Keep the startup
      // barrier in place even if the dialog goes away or storage is unavailable.
      function awaitingAdminOrders() {
        return adminStartupGuardEnabled && (!adminInitialOrdersReady || adminPersistentSessionChangePending || adminAuthBlocksDataLoad);
      }
      if (adminStartupGuardEnabled) {
        const stopEarlyAction = event => {
          if (!awaitingAdminOrders() || event.target?.closest?.("#adminAuthOverlay, #reopenPreview")) return;
          event.preventDefault();
          event.stopImmediatePropagation();
        };
        for (const name of ["click","submit","keydown","change","input"]) window.addEventListener(name,stopEarlyAction,true);
      }
      function pendingShipmentDeadline() {
        return Math.floor(Date.now()+seasonClockOffset+60000);
      }
      let seasonRefreshNeeded = false, seasonListEpoch = 0;
      function seasonFetch(url, options) {
        if (seasonViewEnabled && url === GAS_ORDERS_API_URL && typeof options?.body === "string") {
          const payload = JSON.parse(options.body);
          if (payload.action==="adminExecuteOrderMutation" && payload.mutation?.action==="adminUpdateOrderWorkflow" &&
              payload.mutation.sendNotification==="true") payload.expedite=true;
          if (awaitingAdminOrders() && !/^admin(?:Auth|ValidateSession|Read|Check|List)/.test(payload.action))
            throw Error("ADMIN_ORDERS_NOT_READY");
          if (/^admin(ExecuteOrderMutation|UpdateOrder|UpdateActual|CancelOrder|MarkOrder|Batch|ImportTracking|CreateEzcat|CreateGroupOrderChild|SetGroup|CloseGroup|UpdateGroup|RetryLine|Send|Resend|SkipPending|CreateBlackCat|AdjustProductInventory)/.test(payload.action)) {
            options = {...options,body:JSON.stringify({...payload,seasonRevision})};
          }
        }
        return window.fetch(url, options);
      }
      function invalidateSeasonLists() {
        clearNoticeGroups();
        window.AdminReopen?.forget();
        ++seasonListEpoch;
        adminGroupOrders = []; adminGroupOrdersLoaded = false;
        renderAdminGroupOrders();
        if (document.getElementById("groupOrdersTabButton")?.getAttribute("aria-selected")==="true")
          void fetchAdminGroupOrders();
        adminProductOperations = null; productStatisticsLoadedKey = "";
        shippingManifestRemoteRangeKey = ""; shippingManifestRemoteOrders = [];
        shippingManifestRemoteCandidates = []; shippingManifestRemoteBatches = [];
        ++shippingManifestLoadRequestId;
        noticeNextCheck = 0;
        noticeFailures = 0;
        document.getElementById("line-notice-status")?.replaceChildren();
      }
      function holdSeasonDraft() {
        seasonRefreshNeeded = true;
        const text = "產季已更新，請先複製草稿。離開編輯後會重新載入，舊畫面無法覆寫已封存訂單。";
        setAdminSearchStatus(text,true);
        let status = document.getElementById("seasonDraft");
        if (!status) {
          status=document.createElement("p"); status.id="seasonDraft"; status.setAttribute("role","alert");
          document.getElementById("adminCardListScroll")?.before(status);
        }
        status.textContent=text;
      }
      async function readSeasonCards(fresh = false, routinePoll) {
        // A legacy subset cannot stand in for a complete unarchived workspace.
        const scope = "active";
        const request = ++seasonReadId;
        const storage = window.AdminSessionStorage || sessionStorage;
        const token = storage.getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        if (!token) return null;
        const early = seasonRevision<0 && !fresh && window.AdminEarlyStartupRead?.take?.({
          token, eligible:true, mutationRevision:adminOrderMutationRevision
        });
        const requestId = early?.requestId || "adminReadOrders_"+crypto.randomUUID().replace(/-/g,"");
        if (routinePoll && !early) routinePoll.trace = window.AdminDiagnostics?.beginOrderPoll?.(requestId);
        const response = early ? await early.response : await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
          method:"POST", headers:{"Content-Type":"text/plain;charset=utf-8"},
          body:JSON.stringify({action:"adminReadOrders",seasonView:"v1",adminSessionToken:token,scope,requestId,fresh})
        },20000);
        const data = await response.json();
        routinePoll?.trace?.observe(data);
        if (request !== seasonReadId || token !== storage.getItem(ADMIN_LINE_SESSION_TOKEN_KEY)) return null;
        if (["ADMIN_SESSION_REQUIRED","ADMIN_ACCESS_DENIED"].includes(data.errorCode || data.error)) {
          window.AdminReopen?.fail();
          window.AdminReopen?.clearFilters?.();
          storage.removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          showAdminAuthOverlay("登入已過期，請重新登入後繼續。",true,false,false,true);
          throw Error("ADMIN_SESSION_REQUIRED");
        }
        if (!response.ok || data.ok!==true || data.snapshotStale || data.action!=="adminReadOrders" || data.requestId!==requestId ||
            data.seasonView!=="v1" || data.scope!==scope || !Array.isArray(data.orders) ||
            data.orders.length!==data.totals?.active ||
            !Number.isSafeInteger(data.totals.current) || data.totals.current<0 ||
            !Number.isSafeInteger(data.totals.review) || data.totals.review<0 ||
            data.totals.active!==data.totals.current+data.totals.review ||
            data.orders.some(o=>!o || typeof o.orderNo!=="string" || !o.orderNo.trim()) ||
            new Set(data.orders.map(o=>o.orderNo.trim())).size!==data.orders.length ||
            !Number.isInteger(data.revision) || data.revision<0 || data.revision<seasonRevision) throw Error("SEASON_READ_FAILED");
        if (!Number.isSafeInteger(data.serverTime)) throw Error("SEASON_READ_FAILED");
        if (routinePoll && (routinePoll.query !== adminOrderQueryRequestId ||
            routinePoll.mutation !== adminOrderMutationRevision)) return null;
        if (data.revision!==seasonRevision && seasonRevision>=0 && (adminOrderViewHasDraft() || selectedOrderNos.size)) {
          holdSeasonDraft(); return null;
        }
        if (routinePoll?.inspectOnly) return [];
        if (seasonRevision>=0 && data.revision!==seasonRevision) {
          invalidateSeasonLists();
          if (adminSeasonView && adminSeasonViewMode === "history" &&
              document.getElementById("adminSeasonDialog")?.open) {
            void adminSeasonView.reload();
          }
        }
        const held = document.getElementById("seasonDraft");
        if (held && document.getElementById("adminSearchStatus")?.textContent === held.textContent)
          setAdminSearchStatus("");
        seasonClockOffset = data.serverTime-Date.now();
        seasonRevision = data.revision;
        seasonRefreshNeeded = false;
        document.getElementById("seasonDraft")?.remove();
        const verifiedOrders = attachAdminOrderSnapshotReadMeta(data.orders,{version:"season-"+data.revision+"-"+scope});
        window.AdminReopen?.accepted(verifiedOrders,token,response.transportTiming?.elapsedMs);
        return verifiedOrders;
      }
      async function reloadSeasonCards(fresh = false) {
        // A write or a season change invalidates the old rows and page numbers.
        ++seasonReloading;
        const request = seasonReadId + 1; ++adminOrderQueryRequestId; ++adminOrderMutationRevision;
        selectedOrderNos.clear(); adminLoginOrderBootstrap = null;
        adminPendingCompleteWorkspace = null; latestAdminOrders = [];
        const status = document.createElement("div");
        status.className = "status-msg";
        status.setAttribute("role", "status");
        status.textContent = "正在更新訂單…";
        document.getElementById("cards-container").replaceChildren(status);
        updateAdminPagination(0);
        document.getElementById("orderFilterResult").textContent = "";
        try {
          const orders = await readSeasonCards(fresh);
          if (!orders) {
            if (request !== seasonReadId) return;
            throw Error("SEASON_READ_FAILED");
          }
          adminOrderWorkspaceComplete = true; adminCurrentPage = 1;
          if (!renderAdminOrders(orders)) throw Error("SEASON_RENDER_FAILED");
          updateStatsCounters(); handleBatchCheckChange(); updateNotifyButton();
          return true;
        } catch {
          if (request !== seasonReadId) return;
          seasonRefreshNeeded = true;
          adminOrderPageNeedsRefresh = true;
          status.textContent = "訂單清單未能更新，請重新讀取。";
          setAdminSearchStatus(status.textContent,true);
        } finally {
          --seasonReloading;
        }
      }
      const seasonChannel = seasonViewEnabled && typeof BroadcastChannel === "function"
        ? new BroadcastChannel(ADMIN_STORAGE_NAMESPACE + ":season-revision-v1") : null;
      if (seasonChannel) seasonChannel.onmessage = () => {
        if (adminInitialOrdersReady) requestAdminWake(true);
      };
      async function afterSeasonChange() {
        seasonChannel?.postMessage("refresh");
        await reloadSeasonCards();
      }
      async function openAdminSeasonPreparation(mode = "history") {
        const panel = document.getElementById("season-history-page-section");
        const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "");
        if (!panel || !token || ORDER_SYSTEM_CONFIG.features?.adminSeasonPreparation !== true) return;
        if (seasonViewEnabled && mode === "prepare" && (adminOrderViewHasDraft() || selectedOrderNos.size)) {
          setAdminSearchStatus("請先完成編輯或取消勾選再進入產季設定。",true);
          return;
        }
        mode = mode === "prepare" ? "prepare" : "history";
        const openId = ++adminSeasonOpenId;
        const dialog = document.getElementById("adminSeasonDialog");
        if (mode === "prepare") {
          if (dialog?.open) dialog.close();
          document.getElementById("adminSettingsSeasonPane").appendChild(panel);
          openAdminSettings("season");
        } else if (dialog) {
          dialog.appendChild(panel);
          const closeButton = dialog.querySelector(".admin-season-dialog-close button");
          if (closeButton) closeButton.textContent = mode === "prepare" ? "返回設定" : "返回訂單列表";
          if (!dialog.open) dialog.showModal();
        }
        if (adminSeasonView && adminSeasonViewToken === token && adminSeasonViewMode === mode) { void adminSeasonView.reload(); return; }
        panel.textContent = "正在讀取…";
        try {
          if (!adminSeasonModuleFlight) adminSeasonModuleFlight = (async () => {
            const load = (tag, path) => new Promise((resolve, reject) => {
              const el = document.createElement(tag);
              if (tag === "link") { el.rel = "stylesheet"; el.href = path; }
              else el.src = path;
              el.onload = resolve; el.onerror = () => { el.remove(); reject(new Error("SEASON_MODULE_UNAVAILABLE")); };
              document.head.appendChild(el);
            });
            await load("link", "admin-seasons.css?v=season-phase1-20261226");
            await load("script", "admin-seasons-core.js?v=season-phase1-20261226");
            await load("script", "admin-seasons.js?v=active-20261226");
          })().catch(error => { adminSeasonModuleFlight = null; throw error; });
          await adminSeasonModuleFlight;
          if (openId !== adminSeasonOpenId || String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "") !== token) return;
          if (adminSeasonView && adminSeasonViewToken === token && adminSeasonViewMode === mode) return;
          adminSeasonView?.clear();
          adminSeasonViewToken = token;
          adminSeasonViewMode = mode;
          adminSeasonView = window.AdminSeasons.mount(panel, async (action, input) => {
            if (String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "") !== token) throw new Error("ADMIN_SESSION_REQUIRED");
            const response = await fetchWithTimeout(GAS_ORDERS_API_URL, {
              method: "POST", headers: {"Content-Type":"text/plain;charset=utf-8"},
              body: JSON.stringify({...input, action, adminSessionToken:token})
            }, 60000, true);
            if (String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "") !== token) {
              if (adminSeasonViewToken === token) { adminSeasonView?.clear(); adminSeasonView = null; adminSeasonViewToken = ""; }
              throw new Error("ADMIN_SESSION_REQUIRED");
            }
            if (!response.ok) throw new Error("SEASON_SERVICE_UNAVAILABLE");
            const result = await response.json();
            if (String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "") !== token) throw new Error("ADMIN_SESSION_REQUIRED");
            if (result.error === "ADMIN_SESSION_REQUIRED" && adminSeasonViewToken === token) { adminSeasonView?.clear(); adminSeasonView = null; adminSeasonViewToken = ""; showAdminAuthOverlay("登入已失效，請重新登入。", true); }
            return result;
          }, {allowExecution:seasonViewEnabled, mode, onChange:afterSeasonChange});
        } catch (error) {
          panel.textContent = "暫時無法讀取，請關閉後重試。";
        }
      }

      function switchAdminTab(tabName, settingsSection = "menu") {
        if (tabName === "settings" && !(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)) { showAdminAuthOverlay("請先登入後台。", true); return; }
        if (tabName === "settings" && settingsSection === "shipping") {
          tabName = "products";
          if (productUiHasDraft()) {
            switchAdminTab("products");
            setProductManagementFeedback("請先儲存或取消目前的商品編輯，再查看運費規則。", "error");
            return;
          }
        }
        if (tabName === "systemRecords") { openAdminSettings("records"); return; }
        const normalizedTabName =
          ADMIN_TAB_NAMES.has(tabName) &&
          (tabName !== "groupOrders" || GROUP_ORDERS_ENABLED)
            ? tabName
            : "orders";
        const returningToOrders = normalizedTabName === "orders" &&
          document.getElementById("order-page-section")?.style.display === "none";
        sessionStorage.setItem(ADMIN_ACTIVE_TAB_KEY, normalizedTabName);
        const workspace = document.getElementById("order-workspace-section");
        if (workspace) workspace.style.display = ["orders", "groupOrders"].includes(normalizedTabName) ? "" : "none";
        const seasonActions = document.getElementById("adminSeasonEntryPoints");
        if (seasonActions) seasonActions.hidden = ORDER_SYSTEM_CONFIG.features?.adminSeasonPreparation !== true;
        const subTabs = document.getElementById("order-workspace-tabs");
        if (subTabs) subTabs.hidden = false;
        document.getElementById('groupOrdersTabButton').hidden = !GROUP_ORDERS_ENABLED;
        document.getElementById("orderListTabButton")?.setAttribute("aria-selected", String(normalizedTabName === "orders"));
        document.getElementById("groupOrdersTabButton")?.setAttribute("aria-selected", String(normalizedTabName === "groupOrders"));
        const orderSection = document.getElementById("order-page-section");
        const shippingPrintSection = document.getElementById(
          "shipping-print-page-section",
        );
        const productSection = document.getElementById("product-page-section");
        const groupOrderSection = document.getElementById(
          "group-order-page-section",
        );
        const tabButtons = document.querySelectorAll(".admin-tab-btn");
        const settingsPage = document.getElementById("admin-settings-page-section");
        if (settingsPage) settingsPage.style.display = normalizedTabName === "settings" ? "" : "none";
        if (normalizedTabName === "settings") renderAdminSettingsSection(settingsSection);

        if (orderSection) {
          orderSection.style.display =
            normalizedTabName === "orders" ? "" : "none";
        }
        if (shippingPrintSection) {
          shippingPrintSection.style.display =
            normalizedTabName === "shippingPrint" ? "" : "none";
        }
        if (productSection) {
          productSection.style.display =
            normalizedTabName === "products" ? "" : "none";
        }
        if (groupOrderSection) {
          groupOrderSection.style.display =
            normalizedTabName === "groupOrders" ? "" : "none";
        }
        tabButtons.forEach((button) => {
          button.classList.toggle(
            "active",
            button.dataset.tab === (["groupOrders"].includes(normalizedTabName) ? "orders" : normalizedTabName),
          );
        });

        if (returningToOrders && adminInitialOrdersReady) { scheduleLineNoticeCheck(); requestAdminWake(); }
        if (normalizedTabName === "products") {
          if (settingsSection === "shipping") showCatalogPane(document.getElementById("catalog-shipping-tab"), true);
          else if (document.getElementById("catalog-shipping-tab")?.getAttribute("aria-pressed") === "true") window.CatalogFreight?.enter(false);
          else void fetchAdminProductCatalogFromGas();
          if (!adminShippingBatchesLoaded) fetchAdminShippingBatchesFromGas();
        }
        if (normalizedTabName === "shippingPrint") {
          if (!adminProductsReady) void fetchAdminProductCatalogFromGas({ includeOperations: false });
          renderShippingManifest();
          loadCompleteShippingManifestOrders("manifest_tab");
        }
        if (normalizedTabName === "groupOrders") {
          if (!adminProductsReady) void fetchAdminProductCatalogFromGas({ includeOperations: false });
          if (!adminGroupOrdersLoaded) fetchAdminGroupOrders();
        }
      }

      let adminViewRestored = false;
      function rememberAdminView() {
        if (!adminViewRestored || !adminInitialOrdersReady || awaitingAdminOrders()) return;
        const value = id => document.getElementById(id)?.value || "";
        const tab = sessionStorage.getItem(ADMIN_ACTIVE_TAB_KEY);
        const view = {
          tab, status: currentFilterStatus, source: currentNotificationFilter, page: adminCurrentPage,
          date: currentDateFilter, day: value("singleShippingDateInput"),
          start: value("customDateStart"), end: value("customDateEnd"), query: value("searchBar"),
          manifest: {
            mode: shippingManifestDateMode, day: shippingManifestSingleDate,
            start: value("shippingManifestCustomDateStart"), end: value("shippingManifestCustomDateEnd"),
            query: shippingManifestSearchQuery, sort: shippingManifestSortMode, priority: shippingManifestPrioritySenderKey,
            filter: shippingManifestSenderFilterMode, sender: shippingManifestSenderFilterKey,
          },
          catalog: { ...productManagementView, pane: document.querySelector('.catalog-nav [aria-pressed="true"]')?.getAttribute("aria-controls") },
          settings: document.querySelector("[data-admin-settings-pane]:not([hidden])")?.dataset.adminSettingsPane,
        };
        void window.AdminReopen?.rememberFilters?.(view, window.AdminSessionStorage.getItem(ADMIN_LINE_SESSION_TOKEN_KEY));
      }
      // Capture committed controls only. No order selection, modal content or pending action.
      if (window.AdminReopen?.rememberFilters) {
        let scheduled = false;
        const remember = () => {
          if (scheduled || !adminViewRestored || awaitingAdminOrders()) return;
          scheduled = true;
          window.setTimeout(() => { scheduled = false; rememberAdminView(); }, 0);
        };
        for (const type of ["click","input","change"]) window.addEventListener(type, remember, true);
      }

      function restoreAdminTab() {
        if (adminViewRestored || !adminInitialOrdersReady || awaitingAdminOrders()) return;
        adminViewRestored = true;
        const stored = String(sessionStorage.getItem(ADMIN_ACTIVE_TAB_KEY) || "orders").trim();
        const v = window.AdminReopen?.takeFilters?.(window.AdminSessionStorage.getItem(ADMIN_LINE_SESSION_TOKEN_KEY));
        if (!v || v.tab !== stored || !ADMIN_TAB_NAMES.has(stored)) {
          switchAdminTab(stored === "settings" ? "orders" : stored);
          return;
        }
        const put = (id, value) => { document.getElementById(id).value = value || ""; };
        const date = value => value && adminWorkflowIsValidDate(value) ? value : "";
        const option = (id, value, fallback) =>
          [...document.getElementById(id).options].some(o => o.value === value && !o.hidden) ? value : fallback;
        if (adminOrderWorkspaceComplete && !adminOrderReadMeta.serverFiltered) {
          currentFilterStatus = option("orderStatusSelect", v.status, "全部");
          currentNotificationFilter = option("orderSourceSelect", v.source, "全部");
          currentDateFilter = ["指定單日","自訂","未安排"].includes(v.date) ? v.date : "全部";
          put("singleShippingDateInput", date(v.day));
          put("customDateStart", date(v.start));
          put("customDateEnd", date(v.end));
          put("searchBar", v.query);
          adminCurrentPage = v.page || 1;
          document.getElementById("customDateRange").classList.toggle("active", currentDateFilter === "自訂");
          if (currentDateFilter === "自訂") {
            const seed = getCustomCalendarMonthSeed();
            setCustomCalendarMonth(seed.year, seed.month);
            renderCustomDateCalendar();
          }
          syncAdminSearchMatches();
          applyCurrentFilter();
        }
        const m = v.manifest;
        shippingManifestSingleDate = date(m.day);
        put("shippingManifestCustomDateStart", date(m.start));
        put("shippingManifestCustomDateEnd", date(m.end));
        shippingManifestSortMode = m.sort;
        shippingManifestPrioritySenderKey = m.priority;
        shippingManifestSenderFilterMode = m.filter;
        shippingManifestSenderFilterKey = m.sender;
        shippingManifestSearchQuery = m.query;
        put("shippingManifestSearchInput", m.query);
        syncShippingManifestDateMode(m.mode);
        Object.assign(productManagementView, {query:v.catalog.query, group:v.catalog.group, status:v.catalog.status});
        if (v.catalog.pane === "batchPanel") showCatalogPane(document.querySelector('[aria-controls="batchPanel"]'));
        const section = stored === "settings" ? v.settings :
          stored === "products" && v.catalog.pane === "shipping-settings-pane" ? "shipping" : "menu";
        switchAdminTab(stored, section);
      }

      function setShippingBatchManagementFeedback(message, type = "") {
        const feedback = document.getElementById(
          "shippingBatchManagementFeedback",
        );
        if (!feedback) return;
        feedback.className = `product-management-feedback ${type}`.trim();
        feedback.innerText = message || "";
      }

      function getAdminShippingBatchStatusLabel(status) {
        if (status === "open") return "開放中";
        if (status === "scheduled") return "尚未開放";
        if (status === "expired") return "時間截止";
        if (status === "manually_closed") return "人工關閉";
        return "狀態待確認";
      }

      function formatShippingBatchRange(start, end) {
        if (!start || !end) return "請選擇寄出區間";
        const compact = (value) => String(value).replace(/^(\d{4})-(\d{2})-(\d{2})$/, (_, y, m, d) => `${Number(m)}/${Number(d)}`);
        return String(start).slice(0, 4) === String(end).slice(0, 4)
          ? `${String(start).slice(0, 4)} · ${compact(start)}～${compact(end)}`
          : `${start}～${end}`;
      }

      function compareShippingBatchesForManagement(a, b) {
        const closed = batch => ["expired", "manually_closed"].includes(batch.status);
        const rank = batch => batch.status === "open" ? 0 : closed(batch) ? 2 : 1;
        const rankDifference = rank(a) - rank(b);
        if (rankDifference) return rankDifference;
        const dateDifference = String(a.shippingStartDate || "").localeCompare(String(b.shippingStartDate || ""));
        return (closed(a) ? -dateDifference : dateDifference) || String(a.batchId || "").localeCompare(String(b.batchId || ""));
      }

      let shippingBatchReadVersion = 0;
      function setShippingBatchSubmitting(submitting) {
        adminShippingBatchSubmitting = submitting;
        // Ignore a refresh started before this write. Its snapshot may already be stale.
        if (submitting) shippingBatchReadVersion++;
        document.querySelectorAll("#batchPanel .shipping-batch-management-actions button")
          .forEach(button => { button.disabled = submitting; });
        // Re-evaluate canDelete only after the submitting flag is up to date.
        renderShippingBatchManagement();
      }

      function renderShippingBatchManagement() {
        const list = document.getElementById(
          "shipping-batch-management-list",
        );
        if (!list) return;
        if (!adminShippingBatchesLoaded) {
          list.innerHTML =
            '<div class="shipping-batch-empty">批次資料尚未讀取。</div>';
          return;
        }
        if (!adminShippingBatches.length) {
          list.innerHTML =
            '<div class="shipping-batch-empty">目前沒有批次，請按「新增批次」。</div>';
          return;
        }

        list.innerHTML = adminShippingBatches
          .slice()
          .sort(compareShippingBatchesForManagement)
          .map((batch) => {
            const status = String(batch.status || "");
            const isOpen = status === "open";
            const cutoffText = batch.cutoffAt
              ? String(batch.cutoffAt).replace("T", " ")
              : "尚未設定（維持手動控制）";
            const activeOrderCount = Number(batch.activeOrderCount || 0);
            const totalOrderCount = Number(batch.orderCount || 0);
            return `
              <article class="shipping-batch-card${isOpen ? " is-open" : status === "scheduled" ? " is-scheduled" : " is-closed"}" data-batch-id="${escapeHtml(batch.batchId)}">
                <div class="shipping-batch-card-chips">
                  <span class="shipping-batch-status ${escapeHtml(status)}">${escapeHtml(getAdminShippingBatchStatusLabel(status))}</span>
                  <span class="product-chip">有效訂單 ${escapeHtml(activeOrderCount)} 筆</span>
                  ${totalOrderCount !== activeOrderCount ? `<span class="product-chip">含取消共 ${escapeHtml(totalOrderCount)} 筆</span>` : ""}
                </div>
                <div class="shipping-batch-card-actions">
                  <button type="button" class="product-action-btn danger" aria-label="刪除 ${escapeHtml(batch.displayLabel || batch.batchId)}" ${batch.canDelete === true && !adminShippingBatchSubmitting ? "" : "disabled"} title="${batch.canDelete === true ? "刪除批次並保留歷史訂單資訊" : "已有訂單，收單截止後可刪除；未設定截止時間時須等寄出區間結束"}" onclick="deleteAdminShippingBatch('${escapeHtml(batch.batchId)}')">刪除</button>
                  <button type="button" class="product-action-btn secondary" aria-label="編輯 ${escapeHtml(batch.displayLabel || batch.batchId)}" onclick="openShippingBatchModal('${escapeHtml(batch.batchId)}')">✏️編輯</button>
                </div>
                <div class="shipping-batch-card-identity">
                  <h4 class="shipping-batch-card-title">${escapeHtml(batch.displayLabel || batch.batchId)}</h4>
                  <span class="shipping-batch-card-range" aria-label="寄出區間 ${escapeHtml(batch.shippingStartDate)} 至 ${escapeHtml(batch.shippingEndDate)}">${escapeHtml(formatShippingBatchRange(batch.shippingStartDate, batch.shippingEndDate))}</span>
                </div>
                <div class="shipping-batch-card-footer">
                  <div>
                    ${batch.opensOn ? `<div class="shipping-batch-card-meta">前台開放：${escapeHtml(batch.opensOn)} 00:00</div>` : ""}
                    <div class="shipping-batch-card-meta">收單截止：${escapeHtml(cutoffText)}</div>
                  </div>
                  ${isOpen || status === "scheduled" ? `<button type="button" class="product-action-btn danger" onclick="closeAdminShippingBatch('${escapeHtml(batch.batchId)}')">立即關閉</button>` : ""}
                </div>
                ${batch.canDelete === false ? '<div class="shipping-batch-card-meta shipping-batch-delete-note">已有訂單，收單截止後可刪除；未設定截止時間時，以寄出結束日判斷。歷史訂單資訊會保留。</div>' : ""}
              </article>
            `;
          })
          .join("");
        if (adminShippingBatchSubmitting) {
          list.querySelectorAll("button").forEach(button => { button.disabled = true; });
        }
      }

      async function fetchAdminShippingBatchesFromGas(force = false) {
        if (adminShippingBatchSubmitting) return null;
        if (adminShippingBatchesLoaded && !force) {
          renderShippingBatchManagement();
          return adminShippingBatches;
        }
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          setShippingBatchManagementFeedback(
            "登入已過期，請重新登入 LINE。",
            "error",
          );
          return null;
        }
        const readVersion = ++shippingBatchReadVersion;
        setShippingBatchManagementFeedback("讀取批次資料中...");
        try {
          const response = await fetchWithTimeout(
            GAS_ORDERS_API_URL,
            {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "adminReadShippingBatches",
                adminSessionToken,
              }),
            },
            ADMIN_READ_PRODUCT_CATALOG_TIMEOUT_MS,
          );
          const payload = await response.json();
          if (readVersion !== shippingBatchReadVersion) return null;
          if (
            !response.ok ||
            payload?.ok !== true ||
            payload?.action !== "adminReadShippingBatches" ||
            !Array.isArray(payload.batches)
          ) {
            throw new Error(payload?.error || "SHIPPING_BATCHES_READ_FAILED");
          }
          adminShippingBatches = payload.batches.slice();
          adminShippingBatchesLoaded = true;
          setShippingBatchManagementFeedback(
            `已讀取 ${adminShippingBatches.length} 個批次。`,
            "success",
          );
          renderShippingBatchManagement();
          return adminShippingBatches;
        } catch (error) {
          if (readVersion !== shippingBatchReadVersion) return null;
          console.error("讀取希望寄出批次失敗", error);
          adminShippingBatchesLoaded = false;
          setShippingBatchManagementFeedback(
            "批次資料讀取失敗，請稍後重新整理。",
            "error",
          );
          renderShippingBatchManagement();
          return null;
        }
      }

      function shiftShippingBatchIsoDate(dateText, dayOffset) {
        const match = String(dateText || "").match(
          /^(\d{4})-(\d{2})-(\d{2})$/,
        );
        if (!match) return "";
        const date = new Date(
          Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
        );
        date.setUTCDate(date.getUTCDate() + dayOffset);
        return date.toISOString().slice(0, 10);
      }

      function buildShippingBatchDisplayLabel(startDate, endDate) {
        const compact = (value) => {
          const match = String(value || "").match(/^\d{4}-(\d{2})-(\d{2})$/);
          return match ? `${Number(match[1])}/${Number(match[2])}` : "";
        };
        const start = compact(startDate);
        const end = compact(endDate);
        return start && end ? `${start}～${end}` : "";
      }

      let shippingBatchCalendarMonth = "";
      let shippingBatchSelectingEnd = false;

      function toggleShippingBatchRangeCalendar() {
        const calendar = document.getElementById("shippingBatchRangeCalendar");
        calendar.hidden = !calendar.hidden;
        document.getElementById("shippingBatchRangeToggle").setAttribute("aria-expanded", String(!calendar.hidden));
        if (!calendar.hidden) renderShippingBatchRangeCalendar();
      }

      function shiftShippingBatchCalendarMonth(offset) {
        const [year, month] = shippingBatchCalendarMonth.split("-").map(Number);
        shippingBatchCalendarMonth = new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7);
        renderShippingBatchRangeCalendar();
      }

      function renderShippingBatchRangeCalendar() {
        const [year, month] = shippingBatchCalendarMonth.split("-").map(Number);
        const start = document.getElementById("shippingBatchStartDate").value;
        const end = document.getElementById("shippingBatchEndDate").value;
        document.getElementById("shippingBatchCalendarTitle").textContent = `${year}年${month}月`;
        document.getElementById("shippingBatchRangeHint").textContent = shippingBatchSelectingEnd
          ? "請選擇結束日；同一天可再選一次。"
          : "先選開始日，再選結束日；同一天可選兩次。";
        const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
        const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const cells = Array.from({length: firstDay}, () => '<span aria-hidden="true"></span>');
        for (let day = 1; day <= days; day++) {
          const date = `${shippingBatchCalendarMonth}-${String(day).padStart(2, "0")}`;
          const selected = !!(start && end && date >= start && date <= end);
          const classes = ["range-calendar-day", selected ? "in-range" : "", date === start ? "range-start" : "", date === end ? "range-end" : ""].filter(Boolean).join(" ");
          cells.push(`<button type="button" class="${classes}" aria-label="${date}" aria-pressed="${selected}" onclick="selectShippingBatchRangeDay('${date}')"><span>${day}</span></button>`);
        }
        document.getElementById("shippingBatchCalendarGrid").innerHTML = cells.join("");
        document.getElementById("shippingBatchRangeToggle").textContent = end
          ? formatShippingBatchRange(start, end)
          : start ? `${start} ～ 請選結束日` : "請選擇寄出區間";
      }

      function selectShippingBatchRangeDay(date) {
        clearShippingBatchValidation();
        const start = document.getElementById("shippingBatchStartDate");
        const end = document.getElementById("shippingBatchEndDate");
        if (!shippingBatchSelectingEnd) {
          start.value = date;
          end.value = "";
          shippingBatchSelectingEnd = true;
          document.getElementById("shippingBatchCutoffAt").value = "";
        } else {
          const previous = start.value;
          start.value = date < previous ? date : previous;
          end.value = date < previous ? previous : date;
          shippingBatchSelectingEnd = false;
          updateShippingBatchModalDefaults();
          document.getElementById("shippingBatchRangeCalendar").hidden = true;
          document.getElementById("shippingBatchRangeToggle").setAttribute("aria-expanded", "false");
          document.getElementById("shippingBatchRangeToggle").focus();
        }
        renderShippingBatchRangeCalendar();
      }

      function updateShippingBatchModalDefaults() {
        const startInput = document.getElementById("shippingBatchStartDate");
        const endInput = document.getElementById("shippingBatchEndDate");
        const cutoffInput = document.getElementById("shippingBatchCutoffAt");
        const labelInput = document.getElementById(
          "shippingBatchDisplayLabel",
        );
        if (
          cutoffInput && endInput?.value
        ) {
          cutoffInput.value = `${shiftShippingBatchIsoDate(endInput.value, -1)}T17:00`;
        }
        if (
          labelInput &&
          labelInput.dataset.manuallyEdited !== "true" &&
          startInput?.value &&
          endInput?.value
        ) {
          labelInput.value = buildShippingBatchDisplayLabel(
            startInput.value,
            endInput.value,
          );
        }
      }

      // A phone keyboard can move the visible area without resizing the layout.
      function fitBatchViewport(modal) {
        const viewport = window.visualViewport;
        if (!viewport) return;
        const fit = () => {
          const top = Math.max(0, viewport.offsetTop);
          const bottom = Math.max(0, window.innerHeight - top - viewport.height);
          // Keep browser zoom free to pan the full form.
          modal.style.setProperty("--batch-top", viewport.scale === 1 ? top + "px" : "0px");
          modal.style.setProperty("--batch-bottom", viewport.scale === 1 ? bottom + "px" : "0px");
        };
        fit();
        viewport.addEventListener("resize", fit);
        viewport.addEventListener("scroll", fit);
        return () => {
          viewport.removeEventListener("resize", fit);
          viewport.removeEventListener("scroll", fit);
          modal.style.removeProperty("--batch-top");
          modal.style.removeProperty("--batch-bottom");
        };
      }

      // Keep the long editor body independent from its heading and actions.
      function showCatalogModal(modal) {
        if (!modal) return;
        const trigger = document.activeElement;
        modal.classList.add("open");
        const releaseViewport = modal.id === "shippingBatchModal" ? fitBatchViewport(modal) : null;
        modal.querySelector(".modal-body").scrollTop = 0;
        modal.querySelector(".modal-close-btn").focus({preventScroll:true});
        const onKey = event => {
          if (event.key !== "Tab") return;
          const nodes = [...modal.querySelectorAll("button:enabled,input:enabled,select:enabled,textarea:enabled,summary,a[href]")]
            .filter(el => el.tabIndex >= 0 && el.getClientRects().length);
          const first = nodes[0], last = nodes[nodes.length - 1];
          if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        };
        modal.addEventListener("keydown",onKey);
        const observer = new MutationObserver(() => {
          if (modal.classList.contains("open")) return;
          observer.disconnect();
          modal.removeEventListener("keydown",onKey);
          releaseViewport?.();
          if (trigger?.isConnected && !document.querySelector("dialog[open],.modal-overlay.open")) trigger.focus({preventScroll:true});
        });
        observer.observe(modal,{attributes:true,attributeFilter:["class"]});
      }

      function clearShippingBatchValidation() {
        const message = document.getElementById("shippingBatchModalFeedback");
        if (message?.hasAttribute("data-validation")) {
          message.textContent = "";
          message.removeAttribute("data-validation");
        }
      }
      function openShippingBatchModal(batchId = "") {
        if (adminShippingBatchSubmitting) return;
        clearShippingBatchValidation();
        const batch = adminShippingBatches.find(
          (item) => String(item.batchId || "") === String(batchId || ""),
        );
        const idInput = document.getElementById("shippingBatchId");
        const labelInput = document.getElementById(
          "shippingBatchDisplayLabel",
        );
        const startInput = document.getElementById("shippingBatchStartDate");
        const endInput = document.getElementById("shippingBatchEndDate");
        const cutoffInput = document.getElementById("shippingBatchCutoffAt");
        const activeInput = document.getElementById("shippingBatchIsActive");
        const feedback = document.getElementById("shippingBatchModalFeedback");
        const title = document.getElementById("shippingBatchModalTitle");
        if (!labelInput || !startInput || !endInput || !cutoffInput) return;

        if (idInput) idInput.value = batch?.batchId || "";
        labelInput.value = batch?.displayLabel || "";
        startInput.value = batch?.shippingStartDate || "";
        endInput.value = batch?.shippingEndDate || "";
        shippingBatchSelectingEnd = false;
        shippingBatchCalendarMonth = (startInput.value || getTaipeiToday()).slice(0, 7);
        document.getElementById("shippingBatchRangeCalendar").hidden = true;
        document.getElementById("shippingBatchRangeToggle").setAttribute("aria-expanded", "false");
        renderShippingBatchRangeCalendar();
        cutoffInput.value = "";
        document.getElementById("shippingBatchOpensOn").value = batch?.opensOn || "";
        if (activeInput) activeInput.checked = batch ? batch.isActive === true : true;
        labelInput.dataset.manuallyEdited = batch ? "true" : "false";
        cutoffInput.dataset.manuallyEdited = "false";
        startInput.oninput = updateShippingBatchModalDefaults;
        endInput.oninput = updateShippingBatchModalDefaults;
        labelInput.oninput = () => {
          labelInput.dataset.manuallyEdited = "true";
        };
        updateShippingBatchModalDefaults();
        if (feedback) {
          feedback.className = "product-management-feedback";
          feedback.innerText = batch?.cutoffAt
            ? ""
            : batch
              ? "此為舊批次，儲存前請補上截止日期與時間。"
              : "";
        }
        if (title) title.innerText = batch ? "編輯希望寄出批次" : "新增希望寄出批次";
        showCatalogModal(document.getElementById("shippingBatchModal"));
      }

      function closeShippingBatchModal() {
        if (adminShippingBatchSubmitting) return;
        document.getElementById("shippingBatchModal")?.classList.remove("open");
      }

      function validateShippingBatchDraft(draft) {
        if (
          !draft.displayLabel ||
          !draft.shippingStartDate ||
          !draft.shippingEndDate ||
          !draft.cutoffAt
        ) {
          return "請完整填寫批次名稱、寄出日期與截止時間。";
        }
        if (draft.shippingStartDate > draft.shippingEndDate) {
          return "寄出開始日不可晚於結束日。";
        }
        if (draft.cutoffAt.slice(0, 10) >= draft.shippingEndDate) {
          return "收單截止日必須早於寄出結束日。";
        }
        if (draft.opensOn && (!/^\d{4}-\d{2}-\d{2}$/.test(draft.opensOn) || `${draft.opensOn}T00:00` >= draft.cutoffAt)) {
          return "前台開始顯示日期必須早於收單截止時間。";
        }
        const overlap = adminShippingBatches.find(
          (batch) =>
            batch.batchId !== draft.batchId &&
            draft.shippingStartDate <= batch.shippingEndDate &&
            draft.shippingEndDate >= batch.shippingStartDate,
        );
        if (overlap) {
          return `寄出日期與「${overlap.displayLabel}」重疊，請重新選擇。`;
        }
        return "";
      }

      function getShippingBatchSaveErrorMessage(errorCode, payload) {
        if (errorCode === "SHIPPING_BATCH_DELETED") {
          return "此批次已刪除，請重新整理批次資料。";
        }
        if (errorCode === "SHIPPING_BATCH_OPEN_DATE_INVALID") {
          return "前台開始顯示日期不正確，或已晚於收單截止時間。";
        }
        if (errorCode === "SHIPPING_BATCH_RANGE_OVERLAP") {
          const label = payload?.conflictingBatch?.displayLabel || "既有批次";
          return `寄出日期與「${label}」重疊，請重新選擇。`;
        }
        if (errorCode === "SHIPPING_BATCH_VALUE_INVALID") {
          return "批次欄位或截止時間不正確，請重新檢查。";
        }
        if (errorCode === "SHIPPING_BATCH_UPDATE_BUSY") {
          return "目前有其他批次操作正在進行，請稍後再試。";
        }
        if (errorCode === "ADMIN_SESSION_REQUIRED") {
          return "登入已過期，請重新登入 LINE。";
        }
        return "批次儲存失敗，請重新整理後再試。";
      }

      async function saveShippingBatchModal() {
        if (adminShippingBatchSubmitting) return;
        const feedback = document.getElementById("shippingBatchModalFeedback");
        const saveButton = document.getElementById("shippingBatchSaveButton");
        const draft = {
          batchId: String(document.getElementById("shippingBatchId")?.value || "").trim(),
          displayLabel: String(document.getElementById("shippingBatchDisplayLabel")?.value || "").trim(),
          shippingStartDate: String(document.getElementById("shippingBatchStartDate")?.value || "").trim(),
          shippingEndDate: String(document.getElementById("shippingBatchEndDate")?.value || "").trim(),
          cutoffAt: String(document.getElementById("shippingBatchCutoffAt")?.value || "").trim(),
          opensOn: String(document.getElementById("shippingBatchOpensOn")?.value || "").trim(),
          isActive: document.getElementById("shippingBatchIsActive")?.checked === true,
        };
        const validationMessage = validateShippingBatchDraft(draft);
        if (validationMessage) {
          if (feedback) {
            feedback.className = "product-management-feedback error";
            feedback.setAttribute("data-validation", "");
            feedback.innerText = validationMessage;
          }
          return;
        }
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          if (feedback) feedback.innerText = "登入已過期，請重新登入 LINE。";
          return;
        }

        clearShippingBatchValidation();
        setShippingBatchSubmitting(true);
        if (saveButton) saveButton.disabled = true;
        if (feedback) {
          feedback.className = "product-management-feedback";
          feedback.innerText = "儲存批次中...";
        }
        try {
          const response = await fetchWithTimeout(
            GAS_ORDERS_API_URL,
            {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "adminUpsertShippingBatch",
                adminSessionToken,
                ...draft,
              }),
            },
            ADMIN_READ_PRODUCT_CATALOG_TIMEOUT_MS,
          );
          const payload = await response.json();
          if (
            !response.ok ||
            payload?.ok !== true ||
            payload?.action !== "adminUpsertShippingBatch" ||
            !Array.isArray(payload.batches)
          ) {
            const errorCode = String(payload?.error || "");
            const error = new Error(errorCode || "SHIPPING_BATCH_UPDATE_FAILED");
            error.payload = payload;
            throw error;
          }
          adminShippingBatches = payload.batches.slice();
          adminShippingBatchesLoaded = true;
          document.getElementById("shippingBatchModal")?.classList.remove("open");
          setShippingBatchManagementFeedback("已儲存寄出批次。", "success");
        } catch (error) {
          console.error("儲存希望寄出批次失敗", error);
          if (feedback) {
            feedback.className = "product-management-feedback error";
            feedback.innerText = getShippingBatchSaveErrorMessage(
              error.message,
              error.payload,
            );
          }
        } finally {
          if (saveButton) saveButton.disabled = false;
          setShippingBatchSubmitting(false);
        }
      }

      async function deleteAdminShippingBatch(batchId) {
        const batch = adminShippingBatches.find(item => item.batchId === batchId);
        if (!batch || batch.canDelete !== true || adminShippingBatchSubmitting) return;
        const adminSessionToken = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim();
        if (!adminSessionToken) {
          setShippingBatchManagementFeedback("登入已過期，請重新登入 LINE。", "error");
          return;
        }
        const orderCount = Number(batch.orderCount || 0);
        if (!window.confirm(`刪除「${batch.displayLabel}」？\n\n批次將從管理列表與新訂單選項移除。${orderCount ? `既有 ${orderCount} 筆訂單的批次名稱、日期與出貨狀態會保留。` : "此批次目前沒有訂單。"}\n刪除後無法在此頁恢復。`)) return;
        setShippingBatchSubmitting(true);
        setShippingBatchManagementFeedback("正在刪除批次...");
        try {
          const response = await fetchWithTimeout(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action: "adminDeleteShippingBatch", adminSessionToken, batchId }),
          }, ADMIN_READ_PRODUCT_CATALOG_TIMEOUT_MS);
          const payload = await response.json();
          if (!response.ok || payload?.ok !== true || payload?.action !== "adminDeleteShippingBatch" ||
              payload.batchId !== batchId || !Array.isArray(payload.batches) ||
              payload.batches.some(item => item.batchId === batchId)) {
            throw new Error(payload?.error || "SHIPPING_BATCH_DELETE_UNCONFIRMED");
          }
          adminShippingBatches = payload.batches.slice();
          setShippingBatchManagementFeedback(`已刪除「${batch.displayLabel}」，歷史訂單資訊保留。`, "success");
        } catch (error) {
          const code = String(error?.message || "");
          const messages = {
            SHIPPING_BATCH_HAS_ORDERS_NOT_EXPIRED: "此批次已有訂單，收單截止後可刪除；未設定截止時間時須等寄出區間結束。請重新整理批次資料。",
            ADMIN_SESSION_REQUIRED: "登入已過期，請重新登入 LINE。",
            SHIPPING_BATCH_UPDATE_BUSY: "目前有其他操作正在進行，請稍後再試。",
            SHIPPING_BATCH_NOT_FOUND: "找不到此批次，請重新整理批次資料。",
            SHIPPING_BATCH_DELETE_FAILED: "批次刪除失敗，請重新整理後再確認。",
          };
          setShippingBatchManagementFeedback(messages[code] || "刪除結果尚未確認，請重新整理批次資料後確認；歷史訂單不會被刪除。", "error");
        } finally {
          setShippingBatchSubmitting(false);
        }
      }

      async function closeAdminShippingBatch(batchId) {
        const batch = adminShippingBatches.find(
          (item) => item.batchId === batchId,
        );
        if (!batch || adminShippingBatchSubmitting) return;
        if (
          !window.confirm(
            `立即關閉「${batch.displayLabel}」？\n\n關閉後只會停止接受新訂單，既有 ${Number(batch.activeOrderCount || 0)} 筆有效訂單不會變更。`,
          )
        ) {
          return;
        }
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        setShippingBatchSubmitting(true);
        setShippingBatchManagementFeedback("正在關閉批次...");
        try {
          const response = await fetchWithTimeout(
            GAS_ORDERS_API_URL,
            {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "adminCloseShippingBatch",
                adminSessionToken,
                batchId,
              }),
            },
            ADMIN_READ_PRODUCT_CATALOG_TIMEOUT_MS,
          );
          const payload = await response.json();
          if (
            !response.ok ||
            payload?.ok !== true ||
            payload?.action !== "adminCloseShippingBatch" ||
            !Array.isArray(payload.batches)
          ) {
            throw new Error(payload?.error || "SHIPPING_BATCH_UPDATE_FAILED");
          }
          adminShippingBatches = payload.batches.slice();
          setShippingBatchManagementFeedback(
            `已關閉「${batch.displayLabel}」，既有訂單不受影響。`,
            "success",
          );
        } catch (error) {
          console.error("立即關閉希望寄出批次失敗", error);
          setShippingBatchManagementFeedback(
            getShippingBatchSaveErrorMessage(error.message),
            "error",
          );
        } finally {
          setShippingBatchSubmitting(false);
        }
      }

// Product management presentation. Mutations use the existing field-save protocol.
const productManagementView = { query: '', group: '', status: '' };
const productGradeOpenState = new Map();
const catalogExpanded = new Set();
const catalogSearchCollapsed = new Set();
function resetCatalogView() {
  window.CatalogFreight?.reset();
  productGradeOpenState.clear();
  catalogExpanded.clear();
  catalogSearchCollapsed.clear();
  document.getElementById('product-management-list')?.replaceChildren();
}
function showCatalogPane(button, fromSettings = false) {
  if (productUiHasDraft()) {
    setProductManagementFeedback('請先完成目前的商品編輯。', 'error');
    return;
  }
  for (const tab of button.parentElement.querySelectorAll('button')) {
    tab.setAttribute('aria-pressed', String(tab === button));
    document.getElementById(tab.getAttribute('aria-controls')).hidden = tab !== button;
  }
  if (button.id === 'catalog-shipping-tab') window.CatalogFreight.enter(fromSettings);
}
function displayCatalogGroup(group) {
  const name = group.dataset.variety;
  const open = (productManagementView.query.trim() ? !catalogSearchCollapsed.has(name) : catalogExpanded.has(name)) || !!group.querySelector('.editing');
  group.querySelector('.catalog-toggle').setAttribute('aria-expanded', String(open));
  group.querySelector('.product-variety-body').hidden = !open;
}
function toggleCatalogGroup(button) {
  const group = button.closest('.product-variety-group');
  if (group.querySelector('.editing')) return setProductManagementFeedback('請先完成級別編輯再收合。','error');
  const name = group.dataset.variety;
  const open = button.getAttribute('aria-expanded') === 'true';
  if (productManagementView.query.trim()) {
    if (open) catalogSearchCollapsed.add(name); else catalogSearchCollapsed.delete(name);
  }
  if (open) catalogExpanded.delete(name); else catalogExpanded.add(name);
  displayCatalogGroup(group);
}
function toggleCatalogActions(button) {
  const actions = button.parentElement.nextElementSibling;
  const open = actions.hidden;
  for (const other of document.querySelectorAll('.catalog-actions:not([hidden])')) {
    other.previousElementSibling.querySelector('.catalog-more').setAttribute('aria-expanded','false');
    other.hidden = true;
  }
  actions.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
}
function productUiIcon(name) {
  return `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;
}
function productUiHasDraft() {
  return document.getElementById('variantDialog')?.open || !!document.querySelector('#product-management-list .editing') || productManagementSaveInFlight || productImageSaveInFlight;
}
function syncProductManagementFilters() {
  const select = document.getElementById('productGroupFilter');
  if (!select) return;
  const names = getAdminProductGroupNames();
  select.innerHTML = '<option value="">群組：全部</option>' + names.map(name => `<option value="${escapeHtml(name)}">群組：${escapeHtml(name)}</option>`).join('');
  if (adminProductsReady && productManagementView.group && !names.includes(productManagementView.group)) productManagementView.group = '';
  select.value = productManagementView.group;
  document.getElementById('productStatusFilter').value = productManagementView.status;
  document.getElementById('productSearchInput').value = productManagementView.query;
}
function changeProductManagementFilter() {
  if (productUiHasDraft()) {
    syncProductManagementFilters();
    setProductManagementFeedback('請先儲存或取消目前編輯，再切換搜尋與篩選。', 'error');
    return;
  }
  catalogSearchCollapsed.clear();
  productManagementView.query = document.getElementById('productSearchInput').value;
  productManagementView.group = document.getElementById('productGroupFilter').value;
  productManagementView.status = document.getElementById('productStatusFilter').value;
  setProductManagementFeedback('');
  applyProductManagementFilters();
}
function clearProductManagementFilters() {
  if (productUiHasDraft()) return changeProductManagementFilter();
  productManagementView.query = productManagementView.group = productManagementView.status = '';
  syncProductManagementFilters();
  applyProductManagementFilters();
}
function productMatchesManagementFilter(product) {
  const normalize = value => String(value || '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '');
  const terms = String(productManagementView.query || '').trim().split(/\s+/).map(normalize).filter(Boolean);
  return (!productManagementView.group || product.variety === productManagementView.group)
    && (!productManagementView.status || normalizeAdminProductStatus(product.status) === productManagementView.status)
    && terms.every(term => normalize([product.variety, product.grade, product.code, product.count, product.productSeries, product.category].join(' ')).includes(term));
}
function applyProductManagementFilters() {
  const list = document.getElementById('product-management-list');
  if (!list) return;
  let visibleCount = 0;
  const productsById = new Map(adminProductCatalog.map(p => [String(p.id), p]));
  list.querySelectorAll('.product-admin-card').forEach(card => {
    const product = productsById.get(card.dataset.productId);
    const matches = product && (card.dataset.variants ? JSON.parse(card.dataset.variants).some(id => productsById.has(id) && productMatchesManagementFilter(productsById.get(id))) : productMatchesManagementFilter(product));
    // A refresh must never hide or detach an active draft.
    card.hidden = !matches && !card.classList.contains('editing');
    if (!card.hidden) visibleCount++;
  });
  list.querySelectorAll('.product-grade-family').forEach(family => {
    const visible = [...family.querySelectorAll('.product-admin-card')].filter(card => !card.hidden);
    family.hidden = !visible.length && !family.classList.contains('editing');
    const button = family.querySelector('.product-grade-toggle');
    if (!button) return;
    // Narrow the price range along with the visible packages, without changing the grade's identity.
    const total = family.querySelectorAll('.product-admin-card').length;
    if (visible.length && (visible.length !== total || button.dataset.filtered)) {
      const packages = visible.map(card => JSON.parse(card.dataset.variants).map(id => productsById.get(String(id))).filter(Boolean)).filter(rows => rows.length);
      if (packages.length) button.innerHTML = catalogRowContent(packages,'summary',total);
      if (visible.length !== total) button.dataset.filtered = 'true';
      else delete button.dataset.filtered;
    }
    setProductGradeExpanded(family, productGradeOpenState.get(family.dataset.gradeKey) === true);
  });
  list.querySelectorAll('.product-variety-group').forEach(group => {
    const count = [...group.querySelectorAll('.product-admin-card')].filter(card => !card.hidden).length;
    const selectedEmptyGroup = productManagementView.group === group.dataset.variety && !productManagementView.query.trim() && !productManagementView.status;
    group.hidden = !count && !selectedEmptyGroup && !!(productManagementView.group || productManagementView.query.trim() || productManagementView.status);
    group.classList.toggle('is-selected-group', productManagementView.group === group.dataset.variety);
    const label = group.querySelector('.product-variety-count');
    const total = group.querySelectorAll('.product-admin-card').length;
    if (label) label.textContent = count === total ? `${total} 項商品 · ${group.dataset.variantCount} 款式` : `符合 ${count} / ${total} 項商品`;
    if (group.hidden) {
      group.querySelector('.catalog-actions').hidden = true;
      group.querySelector('.catalog-more').setAttribute('aria-expanded','false');
    }
    displayCatalogGroup(group);
  });
  let empty = document.getElementById('productFilterEmpty');
  if (!empty) {
    empty = document.createElement('div'); empty.id = 'productFilterEmpty'; empty.className = 'product-filter-empty';
    empty.innerHTML = '<p>找不到符合條件的商品</p><button type="button" class="product-action-btn secondary" onclick="clearProductManagementFilters()">清除搜尋與篩選</button>';
    list.appendChild(empty);
  }
  const selectedEmpty = [...list.querySelectorAll('.product-variety-group')].some(group => !group.hidden);
  empty.hidden = visibleCount > 0 || selectedEmpty || adminProductCatalogLoading || adminProductCatalogReadFailed;
  document.getElementById('productFilterResult').textContent = `顯示 ${visibleCount} 項商品`;
  document.getElementById('productSearchClear').hidden = !productManagementView.query;
}
function setProductGradeExpanded(family, open) {
  const toggle = family.querySelector('.product-grade-toggle');
  if (!toggle) return;
  family.classList.toggle('is-expanded', open);
  toggle.querySelector('.vf-edit').textContent = open ? '收合' : '看組合';
  toggle.setAttribute('aria-expanded', String(open));
  const body = family.querySelector('.product-grade-content');
  if (body) body.hidden = !open;
}
function toggleProductGrade(button) {
  const family = button.closest('.product-grade-family');
  if (!family || productManagementSaveInFlight || productImageSaveInFlight) return;
  if (family.classList.contains('editing') || family.querySelector('.product-admin-card.editing')) {
    setProductManagementFeedback('請先儲存或取消目前編輯，再收合級別。', 'error'); return;
  }
  const open = !family.classList.contains('is-expanded');
  productGradeOpenState.set(family.dataset.gradeKey, open);
  setProductGradeExpanded(family, open);
}
function closeGradeActions(family) {
  const button = family?.querySelector('.grade-actions-toggle');
  if (!button) return;
  button.setAttribute('aria-expanded','false');
  family.querySelector('.grade-actions').hidden = true;
}
function toggleGradeActions(button) {
  const family = button.closest('.product-grade-family');
  const menu = family.querySelector('.grade-actions');
  const open = menu.hidden;
  document.querySelectorAll('.grade-actions:not([hidden])').forEach(el=>closeGradeActions(el.closest('.product-grade-family')));
  button.setAttribute('aria-expanded',String(open));
  menu.hidden = !open;
  if (open) menu.scrollIntoView({block:'nearest'});
}
document.addEventListener('click',event=>{
  if (event.target.closest?.('.grade-actions-toggle')) return;
  document.querySelectorAll('.grade-actions:not([hidden])').forEach(el=>closeGradeActions(el.closest('.product-grade-family')));
});
document.addEventListener('keydown',event=>{
  if (event.key !== 'Escape') return;
  const menu = document.querySelector('.grade-actions:not([hidden])');
  if (!menu) return;
  const family = menu.closest('.product-grade-family');
  closeGradeActions(family);
  family.querySelector('.grade-actions-toggle').focus();
});
function renderProductGradeFamilies(products) {
  const families = new Map();
  products.forEach(product => {
    const key = product.inventoryUnit === 'fruit' ? getAdminGradeFamilyKey(product) : variantKey(product);
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(product);
  });
  return [...families.values()].map(items => {
    const first = items[0];
    if (first.inventoryUnit !== 'fruit') return renderVariantCard(items);
    const key = getAdminGradeFamilyKey(first);
    const packages = catalogPackages(items);
    const single = packages.length === 1;
    const open = !single && productGradeOpenState.get(key) === true;
    const id = 'product-grade-' + encodeURIComponent(first.id);
    const label = escapeHtml(first.variety + ' ' + catalogGrade(first));
    const row = single ? renderVariantCard(packages[0],'single') :
      `<button type="button" class="product-grade-toggle pc-row" aria-expanded="${open}" aria-controls="${id}" onclick="toggleProductGrade(this)">${catalogRowContent(packages,'summary')}</button>`;
    return `<section class="product-grade-family shared-grade-editor ${single?'is-single':'is-multiple'}${open?' is-expanded':''}" data-grade-key="${escapeHtml(key)}" data-product-id="${escapeHtml(first.id)}">
      <div class="pc-main">
        ${row}
        <button type="button" class="grade-actions-toggle" aria-expanded="false" aria-label="${label} 級別操作" aria-controls="${id}-actions" title="級別操作" onclick="toggleGradeActions(this)">${productUiIcon('ellipsis')}</button>
      </div>
      <div class="grade-actions" id="${id}-actions" hidden>
        <strong>${label}</strong>
        <button type="button" class="grade-edit-toggle" aria-expanded="false" aria-controls="${id}-stock" onclick="toggleGradeProductEdit(this)">管理庫存</button>
        <button type="button" class="grade-add-variant" onclick="addGradeProductVariant(this.closest('.product-grade-family').dataset.productId)">${productUiIcon('circle-plus')} 新增販售組合</button>
      </div>
      <div class="grade-stock-panel" id="${id}-stock">
        <div><label>帳面剩餘（未扣 B級預留）</label><strong data-grade-stock>${first.stock==null?'未控管':escapeHtml(first.stock)+' 顆'}</strong><small>已扣訂單占用；實際在庫量請用盤點核對。</small></div>
        <label>B級預留（顆）<input data-grade-reserve type="number" min="0" step="1" value="${escapeHtml(first.adminReservedStock||0)}" readonly></label>
        <div><label>前台可售</label><strong data-grade-available>${catalogAvailableUnits(first) == null ? '未控管' : catalogAvailableUnits(first)+' 顆'}</strong><small>每箱先預留 3 顆供管理員接單，出貨須再確認。</small></div>
        <div class="grade-stock-actions">
          <button type="button" class="product-action-btn secondary" onclick="openProductInventoryAdjustmentModal(this.closest('.product-grade-family').dataset.productId)">按籃補貨</button>
          <button type="button" class="product-action-btn secondary" onclick="openProductInventoryAdjustmentModal(this.closest('.product-grade-family').dataset.productId,'reconcile')">盤點修正</button>
        </div>
        <div class="grade-inventory-save">
          <button type="button" class="product-action-btn secondary" onclick="cancelGradeInventoryEdit(this)">取消</button>
          <button type="button" class="product-action-btn primary" onclick="saveProductGradeInventory(this)">儲存 B級預留</button>
        </div>
      </div>
      ${single?'':`<div class="product-grade-content" id="${id}" ${open?'':'hidden'}><div class="product-grade-variants">${packages.map(rows=>renderVariantCard(rows,'child')).join('')}</div></div>`}
    </section>`;
  }).join('');
}

function toggleGradeProductEdit(button) {
  if (productManagementSaveInFlight || productImageSaveInFlight) return;
  const family = button.closest('.product-grade-family');
  if (!family) return;
  if (family.classList.contains('editing')) { family.querySelector('[data-grade-reserve]').focus(); return; }
  if (productUiHasDraft()) { setProductManagementFeedback('請先儲存或取消目前編輯，再管理庫存。','error'); return; }
  family.classList.add('editing');
  family.gradeReserveBase = adminProductCatalog.find(p=>p.id===family.dataset.productId)?.adminReservedStock || 0;
  const reserve = family.querySelector('[data-grade-reserve]');
  reserve.readOnly = false;
  button.setAttribute('aria-expanded','true');
  setProductManagementFeedback('');
  reserve.focus();
}
function cancelGradeInventoryEdit(button) {
  if (productManagementSaveInFlight || productImageSaveInFlight) return;
  try { if (readPendingProductSave()) { setProductManagementFeedback('這筆儲存尚待確認，請先再次按儲存核對結果。','error'); return; } } catch { setProductManagementFeedback('儲存核對資料無法讀取，編輯內容已保留。','error'); return; }
  const family = button.closest('.product-grade-family');
  family.classList.remove('editing');
  renderProductManagement();
}
async function saveProductGradeInventory(button) {
  if (productManagementSaveInFlight || productImageSaveInFlight) return;
  const family = button.closest('.product-grade-family');
  const raw = family.querySelector('[data-grade-reserve]').value.trim();
  const reserve = Number(raw);
  if (!raw || !Number.isSafeInteger(reserve) || reserve < 0) { setProductManagementFeedback('B級預留請填 0 以上的整數顆數。','error'); return; }
  const changes = reserve === family.gradeReserveBase ? [] : [{field:'adminReservedStock', before:family.gradeReserveBase, after:reserve, productId:family.dataset.productId}];
  if (!changes.length && !readPendingProductSave()) { cancelGradeInventoryEdit(button); return; }
  await saveProductManagementPayload({productId:family.dataset.productId,changes});
}
function renderProductUiFields(product, shared) {
  const template = document.createElement('template');
  template.innerHTML = renderProductManagementFields(product, shared);
  template.content.querySelectorAll('.product-field').forEach(field => {
    const label = field.querySelector(':scope > label')?.textContent.trim();
    if (!label) return;
    field.querySelectorAll('input:not([type="hidden"]),select,textarea').forEach(input => {
      if (!input.hasAttribute('aria-label')) input.setAttribute('aria-label', label);
    });
  });
  return template.innerHTML;
}
function getProductThumbnailSources(imageUrl) {
  const original = String(imageUrl || '').trim();
  if (!original) return [];
  try {
    const url = new URL(original);
    if (url.protocol === 'https:' && url.hostname === 'drive.google.com' && url.pathname === '/thumbnail') {
      const id = url.searchParams.get('id');
      if (id && /^[A-Za-z0-9_-]+$/.test(id)) {
        return [`https://lh3.googleusercontent.com/d/${id}=w320`, `https://drive.google.com/thumbnail?id=${id}&sz=w320`];
      }
    }
  } catch {}
  return [original];
}
function renderProductThumbnail(imageUrl) {
  const [source, fallback] = getProductThumbnailSources(imageUrl);
  if (!source) return '';
  return `<img class="product-card-image" src="${escapeHtml(source)}"${fallback ? ` data-thumbnail-fallback="${escapeHtml(fallback)}"` : ''} referrerpolicy="no-referrer" decoding="async" alt="" onerror="handleProductThumbnailError(this)">`;
}
function handleProductThumbnailError(image) {
  const fallback = image.getAttribute('data-thumbnail-fallback');
  if (fallback) {
    image.removeAttribute('data-thumbnail-fallback');
    image.src = fallback;
    return;
  }
  image.onerror = null;
  const placeholder = document.createElement('span');
  placeholder.className = 'product-card-image product-image-unavailable';
  placeholder.setAttribute('role', 'img');
  placeholder.setAttribute('aria-label', '商品圖片暫時無法載入');
  placeholder.title = '商品圖片暫時無法載入';
  placeholder.innerHTML = '<i class="fa-solid fa-image" aria-hidden="true"></i>';
  image.replaceWith(placeholder);
}

function renderProductManagementCard(product, shared = false) {
  const status = normalizeAdminProductStatus(product.status);
  const label = [shared || product.grade === product.count ? '' : product.grade, product.productSeries, `${product.count || ''}裝`].filter(Boolean).map(part => `<span>${escapeHtml(part)}</span>`).join('<span aria-hidden="true" class="product-row-separator">・</span>');
  const code = normalizeAdminProductCode(product.code);
  return `<article class="product-admin-card${status==='上架'?'':' is-inactive'}" data-product-id="${escapeHtml(product.id)}" data-shared="${shared}">
    <div class="product-admin-summary"><button type="button" class="product-edit-mini-btn product-row-button" aria-expanded="false" aria-label="編輯 ${escapeHtml(getAdminProductDisplayName(product))}" onclick="toggleProductManagementEdit(this)">
      ${renderProductThumbnail(product.imageUrl)}<span class="product-row-identity"><span class="product-admin-meta">${label}</span><span class="${status==='上架'?'product-status-active':'product-status-inactive'}">${escapeHtml(status)}</span>${!shared?renderAdminProductAvailabilityBadge(product):''}</span><span class="product-admin-price">$${Number(product.price).toLocaleString("zh-TW")}</span>${productUiIcon('angle-right')}</button></div>
    <div class="product-admin-edit">
      <div class="product-field full product-editor-title"><strong>編輯商品</strong><button type="button" class="product-action-btn secondary" onclick="cancelProductManagementEdit(this)">取消</button></div>
      <div class="product-field full"><button type="button" class="product-chip product-operations-chip" onclick="openProductOperationsModal('${escapeHtml(product.id)}')"><span data-product-stat-code="${escapeHtml(code)}">${escapeHtml(getProductStatisticsLabel(code))}</span> ${productUiIcon('angle-right')}</button></div>
      ${renderProductUiFields(product,shared)}
      ${product.variety === "日本蜜柑" && getAvailableMikanPackagingOptions(product.count).length
        ? `<div class="product-field full"><button type="button" class="product-action-btn secondary" onclick="addMikanPackagingFromCard(this)">新增另一種包裝</button><small>沿用 ${escapeHtml(product.count)} 規格，新包裝可設定自己的價格與照片。</small></div>`
        : ""}
      <div class="product-field full product-editor-save">${shared ? '<small>顆數固定；不同顆數請新增販售組合。</small>' : ''}<button type="button" class="product-action-btn primary" onclick="saveProductManagementCard(this)">儲存商品</button></div>
    </div></article>`;
}
function toggleProductManagementEdit(button) {
  if (productManagementSaveInFlight || productImageSaveInFlight) return;
  const card = button.closest('.product-admin-card');
  if (!card) return;
  if (card.classList.contains('editing')) { card.querySelector('[data-product-field="price"]')?.focus(); return; }
  if (productUiHasDraft()) { setProductManagementFeedback('請先儲存或取消目前編輯，再編輯其他商品。','error'); return; }
  card.productEditBase = JSON.parse(JSON.stringify(adminProductCatalog.find(p=>p.id===card.dataset.productId)));
  card.classList.add('editing');
  button.setAttribute('aria-expanded','true');
  setProductManagementFeedback('');
}
function cancelProductManagementEdit(button) {
  if (productManagementSaveInFlight || productImageSaveInFlight) return;
  try { if (readPendingProductSave()) { setProductManagementFeedback('這筆儲存尚待確認，請先再次按儲存核對結果。','error'); return; } } catch { setProductManagementFeedback('儲存核對資料無法讀取，編輯內容已保留。','error'); return; }
  const card = button.closest('.product-admin-card');
  card.classList.remove('editing');
  renderProductManagement();
}

      function renderProductManagement() {
        if (productManagementSaveInFlight) return;
        const list = document.getElementById("product-management-list");
        if (!list) return;

        renderProductBannerSettings();
        renderShippingBatchManagement();
        syncProductManagementFilters();

        const readFeedback = document.getElementById("productCatalogReadFeedback");
        if (readFeedback) {
          readFeedback.hidden = !adminProductCatalogReadFailed;
          readFeedback.innerHTML = adminProductCatalogReadFailed
            ? `<p style="color:#b45309;">${adminProductCatalog.length ? "商品更新失敗，顯示上次資料" : "商品讀取失敗，請重試"} <button type="button" class="product-action-btn" onclick="fetchAdminProductCatalogFromGas()">重試</button></p>`
            : "";
        }
        if (!adminProductCatalog.length && (adminProductCatalogLoading || adminProductCatalogReadFailed)) {
          list.innerHTML =
            `<div class="product-card-empty">${adminProductCatalogLoading ? "商品讀取中" : adminProductCatalogReadFailed ? "商品資料尚未成功讀取" : "目前沒有商品資料"}</div>`;
          return;
        }

        if (adminProductCatalogLoading && list.querySelector('.product-variety-group')) {
          document.getElementById('productFilterResult').textContent = '正在更新商品…';
          refreshProductStatisticsDisplay();
          return;
        }
        const activeActions = list.querySelector('.catalog-actions:not([hidden])')?.parentElement.dataset.variety;
        const draftCards = [...(list.querySelectorAll?.('.product-admin-card.editing') || [])];
        const draftFamilies = [...(list.querySelectorAll?.('.product-grade-family.editing') || [])];
        const sortedProducts = adminProductCatalog
          .slice()
          .sort(compareAdminProductsForAutoSort);
        const varieties = ["牛奶梨", "蔗香梨", "日本蜜柑", "火燒柑"];
        const extraVarieties = [
          ...new Set(
            (adminSiteSettings.productGroups || []).concat(sortedProducts
              .map((product) => product.variety))
              .filter((variety) => !varieties.includes(variety)),
          ),
        ];
        list.innerHTML = varieties
          .concat(extraVarieties)
          .map((variety, index) => {
            const products = sortedProducts.filter(
              (product) => product.variety === variety,
            );
            const states = new Set(products.map(p => normalizeAdminProductStatus(p.status)));
            const mode = products.length === 0 ? '' : products.every(p=>p.inventoryUnit==='fruit') ? '同級共用顆數' : '各款式分開計盒';
            const status = !states.size ? '尚無商品' : states.size === 1 ? [...states][0] : states.has('上架') ? '部分上架' : states.has('停售') ? '部分後台販售' : '僅後台販售';
            return `
              <section class="product-variety-group" data-variety="${escapeHtml(variety)}" data-variant-count="${products.length}">
                <div class="catalog-heading">
                  <button type="button" class="catalog-toggle" aria-controls="catalogGroup${index}" aria-expanded="false" onclick="toggleCatalogGroup(this)">
                    <span class="catalog-name">${escapeHtml(variety)}<small>${mode}</small></span>
                    <span class="product-variety-count" ${mode?'data-stock-mode="'+mode+'"':''}></span>
                    <span class="catalog-state ${states.has('上架')?'live':states.size && status!=='停售'?'limited':''}">${escapeHtml(status)}</span>
                  </button>
                  <button class="catalog-more" type="button" aria-expanded="false" aria-controls="catalogActions${index}" onclick="toggleCatalogActions(this)">群組管理</button>
                </div>
                <div class="catalog-actions" id="catalogActions${index}" hidden>
                  <button type="button" class="product-action-btn secondary" data-group-name="${escapeHtml(variety)}" onclick="openVariantEditor(null,{variety:this.dataset.groupName})">新增商品</button>
                  <button type="button" class="product-action-btn" data-group-name="${escapeHtml(variety)}" onclick="openCatalogLayout(this.dataset.groupName)">包裝與顯示</button>
                  ${products.some(product => normalizeAdminProductStatus(product.status) !== "停售") ? `<button type="button" class="product-action-btn" data-group-name="${escapeHtml(variety)}" onclick="event.preventDefault();event.stopPropagation();changeVariantGroup(this.dataset.groupName,'pause')">整個群組停售</button>` : ""}
                  ${products.some(p => p.variantInfo?.pausedStatus) ? `<button type="button" class="product-action-btn" data-group-name="${escapeHtml(variety)}" onclick="event.preventDefault();event.stopPropagation();changeVariantGroup(this.dataset.groupName,'resume')">恢復先前販售款式</button>` : ""}
                  ${!["牛奶梨","蔗香梨","日本蜜柑","火燒柑"].includes(variety) ? `<button type="button" class="product-action-btn" data-group-name="${escapeHtml(variety)}" onclick="event.preventDefault();event.stopPropagation();openProductGroupModal(this.dataset.groupName)">編輯群組設定</button><button type="button" class="product-action-btn" data-group-name="${escapeHtml(variety)}" onclick="event.preventDefault();event.stopPropagation();deleteProductGroup(this.dataset.groupName)">刪除群組</button>` : ""}
                </div>
                <div class="product-variety-body" id="catalogGroup${index}" hidden>
                  <div class="pc-head" aria-hidden="true"><span>商品與規格</span><span>販售狀態</span><span>可售庫存</span><span>基本售價</span><span>操作</span></div>
                  ${products.length ? renderProductGradeFamilies(products) : '<p class="product-card-empty">尚無商品。</p>'}
                </div>
              </section>
            `;
          })
          .join("");
        if (adminProductCatalog.some(p=>['牛奶梨','蔗香梨'].includes(p.variety) && p.inventoryUnit !== 'fruit')) {
          list.insertAdjacentHTML('afterbegin', '<div class="product-card-empty"><p>切換後，同品種、同 A 數共用顆數庫存。現有盒數 × 每盒顆數，空白按 0 計算；系統會先備份商品表。</p><button class="product-action-btn" type="button" onclick="migrateSharedFruitInventory()">備份並切換共用顆數庫存</button></div>');
        }
        for (const draft of draftCards) {
          // A grouped editor is preserved as a whole; moving its children first
          // would leave the restored family empty during a background refresh.
          if(draft.closest('.product-grade-family.editing'))continue;
          const replacement = [...list.querySelectorAll('.product-admin-card')].find(card => card.dataset.productId === draft.dataset.productId);
          if (replacement) {
            // Keep editable fields and their original comparison baseline, but
            // refresh authoritative, read-only stock and the saved summary.
            const stockField = draft.querySelector('[data-product-field="stock"]')?.closest('.product-field');
            const freshStockField = replacement.querySelector('[data-product-field="stock"]')?.closest('.product-field');
            if (stockField && freshStockField) stockField.replaceWith(freshStockField);
            const summary = draft.querySelector('.product-admin-summary');
            const freshSummary = replacement.querySelector('.product-admin-summary');
            if (summary && freshSummary) {
              freshSummary.querySelector('.product-edit-mini-btn').setAttribute('aria-expanded', 'true');
              summary.replaceWith(freshSummary);
            }
            draft.classList.toggle('is-inactive', replacement.classList.contains('is-inactive'));
            replacement.replaceWith(draft);
          }
        }
        for (const draft of draftFamilies) {
          const replacement=[...list.querySelectorAll('.product-grade-family')].find(f=>f.dataset.gradeKey===draft.dataset.gradeKey);
          if(!replacement)continue;
          // Keep the in-progress reserve input and its original comparison baseline.
          // The new rows and read-only values reflect the most recent inventory refresh.
          for (const field of ['[data-grade-stock]', '[data-grade-available]']) {
            draft.querySelector(field).replaceWith(replacement.querySelector(field));
          }
          for (const selector of ['.pc-main', '.product-grade-content']) {
            const previous = draft.querySelector(selector), next = replacement.querySelector(selector);
            if (previous && next) previous.replaceWith(next);
            else if (previous) previous.remove();
            else if (next) draft.append(next);
          }
          for (const type of ['is-single','is-multiple']) draft.classList.toggle(type,replacement.classList.contains(type));
          replacement.replaceWith(draft);
        }
        applyProductManagementFilters();
        if (activeActions) {
          const group = [...list.querySelectorAll('.product-variety-group')].find(el=>el.dataset.variety===activeActions);
          if (group && !group.hidden) toggleCatalogActions(group.querySelector('.catalog-more'));
        }
        if (document.getElementById("productStatisticsLoad")) refreshProductStatisticsDisplay();
      }

      function getAdminInventoryUnitLabel(product) { return product?.inventoryUnit === 'fruit' ? '顆' : '盒'; }
      function getAdminProductBoxStock(product, excludeReserved = false) {
        if (!Number.isSafeInteger(product?.stock)) return null;
        const factor = product.inventoryUnit === 'fruit' ? Number(String(product.count).replace(/顆$/, '')) : 1;
        const available=excludeReserved && product.inventoryUnit==='fruit'?Math.max(0,product.stock-(product.adminReservedStock||0)):product.stock;
        return Number.isSafeInteger(factor) && factor > 0 ? Math.floor(available / factor) : 0;
      }
      function renderAdminProductAvailabilityBadge(product) {
        if (!Number.isSafeInteger(product.stock)) return '<span class="product-chip" data-product-availability>可售未控管</span>';
        const available = product.inventoryUnit === 'fruit'
          ? Math.max(0, product.stock - (product.adminReservedStock || 0)) : product.stock;
        const text = product.stock < 0
          ? `超賣 ${Math.abs(product.stock)} ${getAdminInventoryUnitLabel(product)}`
          : product.inventoryUnit === 'fruit'
            ? `可售 ${available} 顆／${getAdminProductBoxStock(product,true)} 盒`
            : `可售 ${available} 盒`;
        const color = product.stock < 0 ? '#dc2626' : available > 0 ? '#15803d' : '#64748b';
        return `<span class="product-chip" data-product-availability style="color:#fff;background:${color};border-color:${color};">${escapeHtml(text)}</span>`;
      }
      function getAdminGradeFamilyKey(product) {
        return JSON.stringify([product.variety, String(product.grade).replace(/\s+/g, '').toUpperCase()]);
      }
      let sharedFruitMigrationInFlight = false;
      async function migrateSharedFruitInventory() {
        if (sharedFruitMigrationInFlight) return;
        if (readPendingInventorySave() || readPendingProductSave() || document.querySelector('.product-admin-card.editing')) {
          setProductManagementFeedback('請先完成或收合目前編輯，並核對待確認的儲存結果，再切換庫存。','error'); return;
        }
        const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || '').trim();
        if (!token) {setProductManagementFeedback('請先登入管理後台。','error');return;}
        sharedFruitMigrationInFlight = true;
        setProductManagementFeedback('正在備份並切換庫存，請勿重複操作…');
        try {
          const response = await fetchWithTimeout(GAS_ORDERS_API_URL, {
            method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
            body:JSON.stringify({action:'adminMigrateSharedFruitInventory',adminSessionToken:token,catalogVersion:adminProductCatalogVersion,emptyStockAsZero:true})
          },60000,true);
          const result = await response.json();
          if (!response.ok || result?.ok !== true || result.action !== 'adminMigrateSharedFruitInventory') throw new Error(result?.error || 'MIGRATION_UNCONFIRMED');
          applyConfirmedProductCatalog(result); renderProductManagement();
          setProductManagementFeedback('✅ 已切換為同品種、同級別共用顆數庫存；原商品資料已備份。','success');
        } catch(error) {
          // A lost reply is never treated as permission to replay a conversion.
          await fetchAdminProductCatalogFromGas();
          const pears=adminProductCatalog.filter(p=>['牛奶梨','蔗香梨'].includes(p.variety));
          setProductManagementFeedback(pears.length && pears.every(p=>p.inventoryUnit==='fruit')
            ? '讀回商品已是共用顆數；本次回覆未完整取得，請核對備份及庫存紀錄。'
            : '尚未確認切換完成；已重讀商品，請勿連續重試。錯誤：'+String(error.message),'error');
        } finally {sharedFruitMigrationInFlight=false;}
      }

      async function saveGradeProductFamily(button) {
        const family=button.closest('.product-grade-family');
        if(!family || productManagementSaveInFlight || productImageSaveInFlight)return;
        const cards=[...family.querySelectorAll('.product-admin-card')];
        const reserve=Number(family.querySelector('[data-grade-reserve]').value);
        if(!Number.isSafeInteger(reserve)||reserve<0){
          setProductManagementFeedback('B級預留請填 0 以上的整數顆數。','error');return;
        }
        const products=cards.map(readProductManagementCard);
        const validation=validateProductManagementProducts(products);
        if(validation){setProductManagementFeedback(validation,'error');return;}
        await saveProductWithSelectedImage(family,()=>{
          const changes=cards.flatMap(card=>productManagementChanges(card.productEditBase,readProductManagementCard(card))
            .filter(c=>c.field!=='adminReservedStock').map(c=>({...c,productId:card.dataset.productId})));
          if(reserve!==family.gradeReserveBase)changes.push({field:'adminReservedStock',before:family.gradeReserveBase,after:reserve,productId:family.dataset.productId});
          return saveProductManagementPayload({productId:family.dataset.productId,changes});
        });
      }
      function addGradeProductVariant(productId) { return openVariantEditor(null,adminProductCatalog.find(p => p.id === productId)); }
      function getProductOperationsModalContext() {
        const product = adminProductCatalog.find(
          (item) => String(item.id || "") === adminProductOperationsModalCode,
        );
        if (!product) return null;
        const code = normalizeAdminProductCode(product.code);
        const operations = getCurrentProductOperations()?.byCode?.[code] || null;
        return { product, operations };
      }

      function getProductOperationSourceLabel(detail) {
        if (detail?.source === "group_order") return "團體母單預留";
        if (detail?.source === "group_child") return "團體子單";
        return "一般訂單";
      }

      function getProductOperationDateText(detail) {
        const status = String(detail?.status || "").trim();
        const actualDate = String(detail?.actualShippingDate || "").trim();
        const expectedDate = String(detail?.expectedShippingDate || "").trim();
        if (status === "已寄出" && actualDate) return `實際寄出 ${actualDate}`;
        if (expectedDate) return `預計出貨 ${expectedDate}`;
        return "未指定出貨日期";
      }

      function getProductOperationTimestamp(value) {
        const text = String(value || "").trim();
        if (!text) return Number.MAX_SAFE_INTEGER;
        const timestamp = parseAdminSortTime(text);
        return timestamp || Number.MAX_SAFE_INTEGER;
      }

      function compareProductOperationDetails(left, right, mode) {
        const leftShipped = String(left?.status || "").trim() === "已寄出";
        const rightShipped = String(right?.status || "").trim() === "已寄出";
        if (mode === "booked" && leftShipped !== rightShipped) {
          return leftShipped ? 1 : -1;
        }
        const leftPrimary = leftShipped
          ? getProductOperationTimestamp(left?.actualShippingDate)
          : getProductOperationTimestamp(left?.createdAt);
        const rightPrimary = rightShipped
          ? getProductOperationTimestamp(right?.actualShippingDate)
          : getProductOperationTimestamp(right?.createdAt);
        if (leftPrimary !== rightPrimary) return leftPrimary - rightPrimary;
        const createdDifference =
          getProductOperationTimestamp(left?.createdAt) -
          getProductOperationTimestamp(right?.createdAt);
        if (createdDifference !== 0) return createdDifference;
        return String(left?.orderNo || "").localeCompare(String(right?.orderNo || ""));
      }

      function getProductOperationUnshippedDetails(operations) {
        const bookedOrders = Array.isArray(operations?.bookedOrders)
          ? operations.bookedOrders
          : [];
        const shippedByGroupOrderId = Object.create(null);
        (Array.isArray(operations?.shippedOrders) ? operations.shippedOrders : [])
          .filter((detail) => detail?.source === "group_child")
          .forEach((detail) => {
            const groupOrderId = String(detail?.groupOrderId || "").trim();
            if (!groupOrderId) return;
            shippedByGroupOrderId[groupOrderId] =
              Number(shippedByGroupOrderId[groupOrderId] || 0) + Number(detail?.qty || 0);
          });
        return bookedOrders
          .filter((detail) => String(detail?.status || "").trim() !== "已寄出")
          .map((detail) => {
            if (detail?.source !== "group_order") return detail;
            const groupOrderId = String(detail?.groupOrderId || "").trim();
            const remainingQty = Math.max(
              0,
              Number(detail?.qty || 0) - Number(shippedByGroupOrderId[groupOrderId] || 0),
            );
            return { ...detail, qty: remainingQty };
          })
          .filter((detail) => Number(detail?.qty || 0) > 0);
      }

      function renderProductOperationsModal() {
        const context = getProductOperationsModalContext();
        const title = document.getElementById("productOperationsModalTitle");
        const note = document.getElementById("productOperationsModalNote");
        const list = document.getElementById("productOperationsModalList");
        const bookedTab = document.getElementById("productOperationsBookedTab");
        const unshippedTab = document.getElementById("productOperationsUnshippedTab");
        const shippedTab = document.getElementById("productOperationsShippedTab");
        if (!title || !note || !list || !bookedTab || !unshippedTab || !shippedTab) return;

        const product = context?.product;
        title.textContent = product
          ? [...new Set([product.variety, product.grade, product.count, product.productSeries].filter(Boolean))].join(" · ")
          : "商品訂單資訊";
        const operations = context?.operations;
        const retry = document.getElementById("productStatisticsRetry");
        const loading = productStatisticsFlight?.key === getProductStatisticsKey();
        if (retry) retry.hidden = !product || loading || (!!operations && !getProductStatisticsMessage());
        if (!operations) {
          bookedTab.textContent = "已訂";
          unshippedTab.textContent = "未寄";
          shippedTab.textContent = "已寄";
          note.textContent = "";
          list.textContent = !product ? "此商品已不在目前目錄。" : loading ? "訂單統計讀取中…" :
            getProductStatisticsMessage() || "尚未取得此商品的訂單統計。";
          return;
        }
        const bookedQty = Number(operations?.bookedQty || 0);
        const shippedQty = Number(operations?.shippedQty || 0);
        const isBooked = adminProductOperationsModalMode === "booked";
        const isUnshipped = adminProductOperationsModalMode === "unshipped";
        const unshippedDetails = getProductOperationUnshippedDetails(operations);
        const unshippedQty = unshippedDetails.reduce(
          (total, detail) => total + Number(detail?.qty || 0),
          0,
        );
        const sourceDetails = isBooked
          ? operations?.bookedOrders
          : isUnshipped
            ? unshippedDetails
            : operations?.shippedOrders;
        const details = Array.isArray(
          sourceDetails,
        )
          ? sourceDetails
              .slice()
              .sort((left, right) =>
                compareProductOperationDetails(
                  left,
                  right,
                  isBooked ? "booked" : isUnshipped ? "unshipped" : "shipped",
                ),
              )
          : [];

        bookedTab.textContent = `已訂 ${bookedQty}盒`;
        unshippedTab.textContent = `未寄 ${unshippedQty}盒`;
        shippedTab.textContent = `已寄 ${shippedQty}盒`;
        bookedTab.classList.toggle("active", isBooked);
        unshippedTab.classList.toggle("active", isUnshipped);
        shippedTab.classList.toggle("active", !isBooked && !isUnshipped);
        bookedTab.setAttribute("aria-selected", String(isBooked));
        unshippedTab.setAttribute("aria-selected", String(isUnshipped));
        shippedTab.setAttribute("aria-selected", String(!isBooked && !isUnshipped));
        note.textContent = isBooked
          ? "已訂包含有效一般訂單與團體母單預留；團體子單不重複列入。已寄訂單仍包含在已訂總數中。"
          : isUnshipped
            ? "未寄數量為已訂扣除已寄；下方列出目前尚未標記為「已寄出」的已訂資料。"
            : "已寄只列出訂單狀態已標記為「已寄出」的訂單，包含團體子單。";

        if (getCurrentProductOperations()?.complete !== true) note.textContent += " 部分訂單無法計入，數量僅包含已讀取的訂單。";
        if (getProductStatisticsMessage()) note.textContent = getProductStatisticsMessage() + " " + note.textContent;
        if (!details.length) {
          list.textContent = "本次統計沒有此項明細。";
          return;
        }

        list.innerHTML = details
          .map((detail) => {
            const sourceLabel = getProductOperationSourceLabel(detail);
            const recipientName = String(detail.recipientName || "").trim() ||
              (detail.source === "group_order" ? "未命名團體母單" : "未填收件人");
            const status = String(detail.status || "").trim() || "狀態未填";
            return `
              <div class="product-operation-row">
                <div class="product-operation-row-top">
                  <strong>${escapeHtml(recipientName)}</strong>
                  <span class="product-operation-qty">${escapeHtml(Number(detail.qty || 0))}盒</span>
                </div>
                <div class="product-operation-row-bottom">
                  <span class="product-operation-source">${escapeHtml(sourceLabel)}</span>
                  <span>${escapeHtml(status)}</span>
                  <span>${escapeHtml(getProductOperationDateText(detail))}</span>
                </div>
              </div>
            `;
          })
          .join("");
      }

      function openProductOperationsModal(productId) {
        adminProductOperationsModalCode = String(productId || "");
        adminProductOperationsModalMode = "booked";
        renderProductOperationsModal();
        showCatalogModal(document.getElementById("productOperationsModal"));
        void loadProductOperations();
      }

      function closeProductOperationsModal() {
        document.getElementById("productOperationsModal")?.classList.remove("open");
        adminProductOperationsModalCode = "";
      }

      function setProductOperationsModalTab(mode) {
        adminProductOperationsModalMode = ["booked", "unshipped", "shipped"].includes(mode)
          ? mode
          : "booked";
        renderProductOperationsModal();
      }

      function renderSharedGradeVariantFields(product) {
        const template=document.createElement('template');
        template.innerHTML=renderProductManagementFields(product);
        const field=name=>template.content.querySelector(`[data-product-field="${name}"]`).closest('.product-field');
        const basic=['productSeries','count','price','status'].map(name=>{
          const node=field(name);node.classList.remove('full');node.querySelectorAll('small').forEach(e=>e.remove());return node.outerHTML;
        }).join('');
        return basic+`<details class="product-field full grade-variant-details"><summary>照片、分類與運費</summary><div class="grade-variant-extra">${['category','shippingRule','imageUrl'].map(name=>field(name).outerHTML).join('')}</div></details>`;
      }
      function renderProductManagementFields(product, shared = false) {
        if(shared)return renderSharedGradeVariantFields(product);
        const groupConfig=getProductGroupConfig(product.variety);
        const isMikan = product.variety === "日本蜜柑";
        const isFullBox = isMikan && product.count === "30斤";
        const mikanSeries = product.lockedMikanPackaging
          ? getAvailableMikanPackagingOptions(product.count)
          : ["禮盒版", "Ｑ版", "火燒柑"];
        return `
          ${shared ? '' : `<div class="product-field">
            <label>品種</label>
            <select data-product-field="variety" ${product.isNew && !product.lockedMikanPackaging ? 'onchange="updateNewProductVariety(this)"' : "disabled"}>
              ${renderSimpleOptions(getAdminProductGroupNames(product.variety), product.variety)}
            </select>
          </div>`}
          <div class="product-field" ${isMikan ? 'style="display:none;"' : ""}>
            <label>分類</label>
            <select data-product-field="category" ${product.isNew?'':'disabled'} onchange="updateNewProductShippingDefault(this)">
              ${renderSimpleOptions(["一般禮盒", "兩粒禮盒"], normalizeAdminProductCategory(product.category))}
            </select>
          </div>
          <div class="product-field full">
            <label>${isMikan ? "商品系列" : "包裝版本"}</label>
            <select data-product-field="productSeries" aria-label="${isMikan ? "商品系列" : "包裝版本"}">
              ${isMikan ? renderSimpleOptions(mikanSeries, product.productSeries || "禮盒版") : `
                <option value=""${!product.productSeries ? " selected" : ""}>尚未指定</option>
                ${product.productSeries && !["禮盒版", "精裝版"].includes(product.productSeries) ? `<option value="${escapeHtml(product.productSeries)}" selected>${escapeHtml(product.productSeries)}（既有值）</option>` : ""}
                ${renderSimpleOptions(["禮盒版", "精裝版"], product.productSeries || "")}`}
            </select>
            <small style="color:#64748b;">${groupConfig ? "此群組依各商品規格管理盒數庫存。" : isMikan ? "同斤數的不同包裝各是一筆商品，可分別上傳照片。新包裝預設停售。" : "在同一級別設定各包裝與顆數的價格、照片；切換後共用此級別的顆數庫存。"}</small>
          </div>
          ${shared ? '' : `<div class="product-field" ${isMikan ? 'style="display:none;"' : ""}>
            <label>A數 / 等級</label>
            <input data-product-field="grade" value="${escapeHtml(product.grade || "")}" ${product.isNew ? "" : "readonly"}>
          </div>`}
          <div class="product-field">
            <label>${isMikan || groupConfig ? "包裝規格" : "顆數"}</label>
            ${groupConfig ? `<select data-product-field="count" ${product.isNew ? "" : "disabled"}><option value="">請先選擇包裝規格</option>${renderSimpleOptions([...new Set([...groupConfig.specs,product.count].filter(Boolean))],product.count)}</select>` : isMikan ? `<select data-product-field="count" ${product.lockedMikanPackaging ? "disabled" : 'onchange="updateNewProductShippingDefault(this)"'}>${renderSimpleOptions(["5斤","10斤","30斤"],product.count)}</select>` : `<input data-product-field="count" data-count-unit="fruit" type="number" min="1" step="1" value="${escapeHtml(String(product.count || '').replace(/顆$/,''))}" ${product.isNew ? 'onchange="updateNewProductShippingDefault(this)"' : 'readonly'}>`}
          </div>
          <div class="product-field full">
            <label>運費規則</label>
            ${getSeasonalShippingProfile(product.variety) ? `<small>適用運費方案：${escapeHtml(product.variety)}</small>` : ""}
            <select data-product-field="shippingRule" ${groupConfig || isFullBox ? "disabled" : ""}>
              ${isMikan ? `<option value="full_1" ${isFullBox ? "selected" : "hidden disabled"}>一箱免運</option>` : ""}
              ${groupConfig ? `<option value="${escapeHtml(encodeGroupShippingRule(groupConfig))}">依群組設定${isGroupShippingReady(groupConfig.shipping) ? `：每 ${groupConfig.shipping.boxes} 盒一組免運` : "（尚未完成）"}</option>` : ""}
              <option value="standard_3" ${getAdminProductShippingRule(product) === "standard_3" ? "selected" : ""}>三盒免運</option>
              <option value="half_6" ${getAdminProductShippingRule(product) === "half_6" ? "selected" : ""}>六盒免運</option>
            </select>
            <small style="color:#64748b;">${groupConfig ? "運費由群組設定統一管理；修改群組後同步套用。" : isMikan ? "五斤裝預設六盒免運，十斤裝預設三盒免運，三十斤裝本島一箱免運；皆可單盒購買。" : "兩粒禮盒預設六盒免運，前台仍須成雙購買。"} ${groupConfig ? "離島及剩餘盒數依群組填寫的金額計算。" : "離島及未滿免運組數依既有運費計算。"}</small>
          </div>
          <div class="product-field">
            <label>價格</label>
            <input data-product-field="price" type="number" min="1" step="1" value="${escapeHtml(product.price || "")}">
          </div>
          ${shared ? '' : `<div class="product-field">
            <label>${product.inventoryUnit === "fruit" ? "此級別共用庫存（顆）" : "可售庫存（盒）"}</label>
            <div class="product-inventory-control">
              <input data-product-field="stock" type="number" step="1" placeholder="尚未設定" value="${Number.isInteger(product.stock) ? escapeHtml(product.stock) : ""}" readonly aria-readonly="true">
              <button type="button" class="product-action-btn secondary" onclick="openProductInventoryAdjustmentFromCard(this)" ${product.isNew ? "disabled" : ""}>${product.isNew ? "儲存後設定" : Number.isInteger(product.stock) ? "＋補貨" : "設定首批庫存"}</button>
            </div>
            ${!product.isNew && Number.isInteger(product.stock) ? '<button type="button" class="product-inventory-correction" onclick="openProductInventoryAdjustmentFromCard(this, \'reconcile\')">盤點修正</button>' : ""}
            <span class="product-inventory-hint">${product.isNew && product.inventoryUnit === "fruit" ? "儲存後自動沿用同級別庫存，不需再輸入。" : "補貨與商品資料分開儲存，避免覆蓋目前庫存。"}</span>
          </div>
          <div class="product-field">
            <label>${product.inventoryUnit === 'fruit'?'B級預留':'保留給後台'}（${getAdminInventoryUnitLabel(product)}）${product.inventoryUnit === "fruit" ? "・同級別共用" : ""}</label>
            <input data-product-field="adminReservedStock" type="number" min="0" step="1" value="${escapeHtml(Number.isInteger(product.adminReservedStock) ? product.adminReservedStock : 0)}">
          </div>`}
          <div class="product-field">
            <label>狀態</label>
            <select data-product-field="status">
              ${renderSimpleOptions(["上架", "僅後台販售", "後台販售，允許超賣", "停售"], normalizeAdminProductStatus(product.status))}
            </select>
          </div>
          <div class="product-field full">
            <label>商品照片</label>
            <div class="product-image-editor">
              <img class="product-image-preview" data-product-image-preview src="${escapeHtml(product.imageUrl || "")}" alt="商品照片預覽" ${product.imageUrl ? "" : "hidden"}>
              <div class="product-image-controls">
                <input type="hidden" data-product-field="imageUrl" value="${escapeHtml(product.imageUrl || "")}">
                <input type="file" data-product-image-file accept="image/png,image/jpeg,image/webp,image/gif" onchange="previewSelectedProductImage(this)">
                <div class="product-image-actions">
                  <button type="button" class="product-action-btn danger" onclick="clearSelectedProductImage(this)">移除照片</button>
                </div>
                <small data-product-image-status style="color:#64748b;">支援 PNG、JPG、WEBP、GIF，5MB 以下。此照片只用於目前這筆商品。</small>
              </div>
            </div>
          </div>
        `;
      }

      function getAdminProductShippingRule(product) {
        const config=getProductGroupConfig(product?.variety);
        if(product?.shippingRule==='with_main') return 'with_main';
        if(config && !config.profile)return encodeGroupShippingRule(config);
        if (variantProfile(product?.variety) === "mikan" && product?.count === "30斤") return "full_1";
        return product?.shippingRule || (normalizeAdminProductCategory(product?.category) === "兩粒禮盒" ||
          (variantProfile(product?.variety) === "mikan" && product?.count === "5斤") ? "half_6" : "standard_3");
      }

      function updateNewProductVariety(select) {
        const fields = document.getElementById("productAddModalFields");
        const product = readProductManagementCard(fields);
        product.isNew = true;
        product.category = "一般禮盒";
        product.count = product.variety === "日本蜜柑" ? "5斤" : "8顆";
        product.grade = product.variety === "日本蜜柑" ? "5斤" : "";
        product.productSeries = product.variety === "日本蜜柑" ? "禮盒版" : "";
        product.shippingRule = product.variety === "日本蜜柑" ? "half_6" : "standard_3";
        const config=getProductGroupConfig(product.variety);
        if(config){product.count=config.specs[0] || "";product.shippingRule=encodeGroupShippingRule(config);}
        fields.innerHTML = renderProductManagementFields(product);
      }

      function updateNewProductShippingDefault(select) {
        const fields = select.closest("#productAddModalFields") ||
          (select.dataset.productField === "count" ? select.closest(".product-admin-card") : null);
        if (!fields) return;
        const product = readProductManagementCard(fields);
        delete product.shippingRule;
        const shipping = fields.querySelector('[data-product-field="shippingRule"]');
        const fullBox = shipping?.querySelector('option[value="full_1"]');
        if (fullBox) {
          const isFullBox = product.count === "30斤";
          fullBox.hidden = !isFullBox;
          fullBox.disabled = !isFullBox;
          shipping.disabled = isFullBox;
        }
        if (shipping) shipping.value = getAdminProductShippingRule(product);
      }

      function renderSimpleOptions(options, selectedValue) {
        const selected = String(selectedValue || "").trim();
        return options
          .map(
            (option) =>
              `<option value="${escapeHtml(option)}"${option === selected ? " selected" : ""}>${escapeHtml(option)}</option>`,
          )
          .join("");
      }

      function normalizeAdminProductCategory(category) {
        const text = String(category || "").trim();
        if (text === "兩粒裝" || text === "兩顆裝" || text === "兩顆禮盒") {
          return "兩粒禮盒";
        }
        return text || "一般禮盒";
      }

      function normalizeAdminProductStatus(status) {
        const text = String(status || "").trim();
        if (text === "後台販售，允許超賣") return text;
        if (["僅後台販售", "只開放後台", "僅後台"].includes(text)) {
          return "僅後台販售";
        }
        if (text === "上架") return "上架";
        return "停售";
      }

      function isAdminProductSellable(product) {
        return ["上架", "僅後台販售", "後台販售，允許超賣"].includes(
          normalizeAdminProductStatus(product?.status),
        );
      }

      function getAdminProductVarietyRank(product) {
        if (product?.variety === "牛奶梨") return 1;
        if (product?.variety === "蔗香梨") return 2;
        if (product?.variety === "日本蜜柑") return 3;
        return 99;
      }

      function getAdminProductGradeNumber(product) {
        const text = String(product?.grade || product?.code || "");
        const match = text.match(/\d+/);
        return match ? Number(match[0]) : 9999;
      }

      function getAdminProductCategoryRank(product) {
        return normalizeAdminProductCategory(product?.category) === "兩粒禮盒"
          ? 2
          : 1;
      }

      function getAdminProductSeriesRank(product) {
        if (product?.productSeries === "禮盒版") return 1;
        if (product?.productSeries === "Ｑ版") return 2;
        if (product?.productSeries === "火燒柑") return 3;
        return 99;
      }

      function compareAdminProductsForAutoSort(a, b) {
        const statusRanks = { 上架: 1, 僅後台販售: 2, "後台販售，允許超賣": 3, 停售: 4 };
        const statusDiff =
          statusRanks[normalizeAdminProductStatus(a.status)] -
          statusRanks[normalizeAdminProductStatus(b.status)];
        if (statusDiff !== 0) return statusDiff;

        const varietyDiff =
          getAdminProductVarietyRank(a) - getAdminProductVarietyRank(b);
        if (varietyDiff !== 0) return varietyDiff;

        const seriesDiff =
          getAdminProductSeriesRank(a) - getAdminProductSeriesRank(b);
        if (seriesDiff !== 0) return seriesDiff;

        const gradeDiff =
          getAdminProductGradeNumber(a) - getAdminProductGradeNumber(b);
        if (gradeDiff !== 0) return gradeDiff;

        const categoryDiff =
          getAdminProductCategoryRank(a) - getAdminProductCategoryRank(b);
        if (categoryDiff !== 0) return categoryDiff;

        return String(a.code || "").localeCompare(String(b.code || ""));
      }

      function applyAdminProductAutoSort(products) {
        return products
          .slice()
          .sort(compareAdminProductsForAutoSort)
          .map((product, index) => ({
            ...product,
            sortOrder: index + 1,
          }));
      }

      function compareAdminProductsForOrderOptions(a, b) {
        const varietyDiff =
          getAdminProductVarietyRank(a) - getAdminProductVarietyRank(b);
        if (varietyDiff !== 0) return varietyDiff;

        const seriesDiff =
          getAdminProductSeriesRank(a) - getAdminProductSeriesRank(b);
        if (seriesDiff !== 0) return seriesDiff;

        const statusRanks = { 上架: 1, 僅後台販售: 2, "後台販售，允許超賣": 3, 停售: 4 };
        const statusDiff =
          statusRanks[normalizeAdminProductStatus(a.status)] -
          statusRanks[normalizeAdminProductStatus(b.status)];
        if (statusDiff !== 0) return statusDiff;

        const gradeDiff =
          getAdminProductGradeNumber(a) - getAdminProductGradeNumber(b);
        if (gradeDiff !== 0) return gradeDiff;

        const categoryDiff =
          getAdminProductCategoryRank(a) - getAdminProductCategoryRank(b);
        if (categoryDiff !== 0) return categoryDiff;

        return String(a.code || "").localeCompare(String(b.code || ""));
      }

      function catalogOptionText_(product, nameOnly = false){
        const v=catalogProjection_(product)
        const name=v.label || getAdminProductDisplayName(product)+getAdminProductOptionCategorySegment(product)+(product.count?'｜'+product.count:'')
        if (nameOnly) return name;
        const stock=Number.isSafeInteger(product.stock)?getAdminProductOptionStockLabel(product):normalizeAdminProductStatus(product.status)==='後台販售，允許超賣'?'允許超賣':''
        return [name,'$'+formatAdminMoney(product.price),stock].filter(Boolean).join('｜')
      }
      function getAdminProductOptionStockLabel(product) {
        const label = !Number.isSafeInteger(product?.stock) ? "庫存未控管"
          : product.stock < 0 ? `超賣 ${Math.abs(product.stock)} ${getAdminInventoryUnitLabel(product)}`
          : `可售 ${product.stock} ${getAdminInventoryUnitLabel(product)}`;
        return label + (normalizeAdminProductStatus(product?.status) === "後台販售，允許超賣" ? "｜允許超賣" : "");
      }

      function isAdminProductAvailableForOrderOption(product) {
        return (
          isAdminProductSellable(product) &&
          (normalizeAdminProductStatus(product?.status) === "後台販售，允許超賣" || !Number.isInteger(product?.stock) || getAdminProductBoxStock(product) > 0)
        );
      }

      function getAdminProductOptionCategorySegment(product) {
        const category = normalizeAdminProductCategory(product?.category);
        return category === "一般禮盒" ? "" : `｜${category}`;
      }

      function getAdminProductDisplayName(product) {
        return (
          [product?.variety, product?.productSeries, product?.grade]
            .map((value) => String(value || "").trim())
            .filter(Boolean)
            .join(" ") || String(product?.code || "").trim()
        );
      }

      function getAdminProductOrderDisplayName(product) {
        const baseName = getAdminProductDisplayName(product);
        if (variantProfile(product?.variety) === "mikan" ||
          (product?.shippingRule === 'with_main' && product.grade === product.count)) return baseName;
        const count = String(product?.count || "").trim();
        return [baseName, count].filter(Boolean).join("｜") || baseName;
      }

      function renderProductBannerSettings() {
        const preview = document.getElementById("productBannerPreview");
        const bannerUrl = String(
          adminSiteSettings?.bannerImageUrl ||
            ORDER_SYSTEM_CONFIG.assets?.bannerImageUrl ||
            "assets/banner.png",
        ).trim();
        if (preview) {
          preview.src =
            bannerUrl ||
            ORDER_SYSTEM_CONFIG.assets?.bannerImageUrl ||
            "assets/banner.png";
        }
      }

      function previewSelectedProductBannerFile() {
        const input = document.getElementById("productBannerImageFile");
        const preview = document.getElementById("productBannerPreview");
        const file = input?.files?.[0] || null;
        if (!file || !preview) return;

        if (!file.type.startsWith("image/")) {
          setAdminBannerFeedback("請選擇圖片檔。", "error");
          input.value = "";
          return;
        }

        preview.src = URL.createObjectURL(file);
        setAdminBannerFeedback("已選擇圖片，請按「上傳並套用圖片」。");
      }

      function readFileAsBase64(file) {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result || "");
            resolve(result.includes(",") ? result.split(",").pop() : result);
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
      }

      async function uploadProductBannerImage() {
        const input = document.getElementById("productBannerImageFile");
        const file = input?.files?.[0] || null;
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();

        if (!adminSessionToken) {
          setAdminBannerFeedback(
            "登入已過期，請重新登入 LINE。",
            "error",
          );
          return;
        }

        if (!file) {
          setAdminBannerFeedback("請先選擇一張圖片。", "error");
          return;
        }

        if (
          !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
            file.type,
          )
        ) {
          setAdminBannerFeedback(
            "只支援 PNG、JPG、WEBP、GIF 圖片。",
            "error",
          );
          return;
        }

        if (file.size > 5 * 1024 * 1024) {
          setAdminBannerFeedback("圖片請小於 5MB。", "error");
          return;
        }

        setAdminBannerFeedback("圖片上傳中...");

        try {
          const base64Data = await readFileAsBase64(file);
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: {
              "Content-Type": "text/plain;charset=utf-8",
            },
            body: JSON.stringify({
              action: "adminUploadBannerImage",
              adminSessionToken,
              fileName: file.name,
              mimeType: file.type,
              base64Data,
            }),
          });
          const result = await response.json();

          if (
            !response.ok ||
            result?.ok !== true ||
            result?.action !== "adminUploadBannerImage" ||
            !String(result.imageUrl || "").trim()
          ) {
            throw new Error(result?.error || "BANNER_IMAGE_UPLOAD_FAILED");
          }

          adminSiteSettings = {
            ...adminSiteSettings,
            ...(result.siteSettings || {}),
            bannerImageUrl: result.imageUrl,
          };
          renderProductBannerSettings();
          setAdminBannerFeedback("✅ 已上傳並套用廣告圖", "success");
          if (input) input.value = "";
        } catch (error) {
          console.error("廣告圖上傳失敗", error);
          setAdminBannerFeedback(
            "圖片上傳失敗，請換一張較小的圖片再試。",
            "error",
          );
        }
      }

      function previewSelectedProductImage(input) {
        const editor = input?.closest(".product-image-editor");
        const preview = editor?.querySelector("[data-product-image-preview]");
        const status = editor?.querySelector("[data-product-image-status]");
        const file = input?.files?.[0] || null;
        if (!file || !preview) return;
        if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
          if (status) status.textContent = "只支援 PNG、JPG、WEBP、GIF 圖片。";
          input.value = "";
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          if (status) status.textContent = "圖片請小於 5MB。";
          input.value = "";
          return;
        }
        preview.src = URL.createObjectURL(file);
        preview.hidden = false;
        if (status) status.textContent = "已選擇照片，按「儲存商品」會自動上傳。";
      }

      async function uploadSelectedProductImage(button) {
        const editor = button?.closest(".product-image-editor");
        const input = editor?.querySelector("[data-product-image-file]");
        const imageUrlInput = editor?.querySelector('[data-product-field="imageUrl"]');
        const preview = editor?.querySelector("[data-product-image-preview]");
        const status = editor?.querySelector("[data-product-image-status]");
        const file = input?.files?.[0] || null;
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          if (status) status.textContent = "登入已過期，請重新登入 LINE。";
          return false;
        }
        if (!file) {
          if (status) status.textContent = "請先選擇一張圖片。";
          return false;
        }
        if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type) || file.size > 5 * 1024 * 1024) {
          if (status) status.textContent = "請選擇支援格式且小於 5MB 的圖片。";
          return false;
        }

        const wasDisabled = button.disabled;
        button.disabled = true;
        if (status) status.textContent = "照片上傳中...";
        try {
          const base64Data = await readFileAsBase64(file);
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "adminUploadProductImage",
              adminSessionToken,
              fileName: file.name,
              mimeType: file.type,
              base64Data,
            }),
          });
          const result = await response.json();
          if (!response.ok || result?.ok !== true || result?.action !== "adminUploadProductImage" || !String(result.imageUrl || "").trim()) {
            throw new Error(result?.error || "PRODUCT_IMAGE_UPLOAD_FAILED");
          }
          if (imageUrlInput) imageUrlInput.value = result.imageUrl;
          if (preview) {
            preview.src = result.imageUrl;
            preview.hidden = false;
          }
          if (input) input.value = "";
          if (status) status.textContent = "照片已上傳，正在儲存商品...";
          return true;
        } catch (error) {
          console.error("商品照片上傳失敗", error);
          if (status) status.textContent = "照片上傳失敗，編輯內容已保留，請再按「儲存商品」重試。";
          return false;
        } finally {
          button.disabled = wasDisabled;
        }
      }

      function clearSelectedProductImage(button) {
        const editor = button?.closest(".product-image-editor");
        const input = editor?.querySelector("[data-product-image-file]");
        const imageUrlInput = editor?.querySelector('[data-product-field="imageUrl"]');
        const preview = editor?.querySelector("[data-product-image-preview]");
        const status = editor?.querySelector("[data-product-image-status]");
        if (input) input.value = "";
        if (imageUrlInput) imageUrlInput.value = "";
        if (preview) {
          preview.removeAttribute("src");
          preview.hidden = true;
        }
        if (status) status.textContent = "照片將在儲存商品後移除。";
      }

      function setProductManagementFeedback(message, type = "") {
        const feedback = document.getElementById("productManagementFeedback");
        if (!feedback) return;
        feedback.className = `product-management-feedback ${type}`.trim();
        feedback.innerText = message || "";
      }

      function getAdminProductGroupNames(selected = "") {
        return [...new Set(["牛奶梨", "蔗香梨", "日本蜜柑", "火燒柑", ...(adminSiteSettings.productGroups || []), ...adminProductCatalog.map(product => product.variety), selected].filter(Boolean))];
      }

// Shared by the Apps Script authority and both clients. No IO or default prices.
function normalizeGroupShippingPolicy(value) {
  if (value === null || value === undefined) return null;
  const money = n => n === null || (Number.isSafeInteger(n) && n >= 0 && n <= 1000000);
  if (!value || !Number.isInteger(value.boxes) || value.boxes < 1 || value.boxes > 100 ||
      !Array.isArray(value.fees) || value.fees.length !== value.boxes - 1 || !value.fees.every(money)) throw Error('GROUP_SHIPPING_INVALID');
  let offshore = null;
  if (value.offshore != null) {
    if (!money(value.offshore.full) || !Array.isArray(value.offshore.fees) ||
        value.offshore.fees.length !== value.boxes - 1 || !value.offshore.fees.every(money)) throw Error('GROUP_SHIPPING_INVALID');
    offshore = {full:value.offshore.full,fees:value.offshore.fees.slice()};
  }
  return {boxes:value.boxes,fees:value.fees.slice(),offshore};
}
function isGroupShippingReady(policy) {
  return !!policy && policy.fees.every(n => Number.isSafeInteger(n) && n >= 0);
}
function parseGroupShippingRule(rule) {
  if (typeof rule !== 'string' || !rule.startsWith('group_v1:')) return null;
  try {
    const data = JSON.parse(decodeURIComponent(rule.slice(9)));
    if (typeof data.name !== 'string' || !data.name.trim() || !Number.isInteger(data.revision) || data.revision < 1) throw Error();
    return {name:data.name,revision:data.revision,shipping:normalizeGroupShippingPolicy(data.shipping)};
  } catch (_) { throw Error('GROUP_SHIPPING_INVALID'); }
}
function encodeGroupShippingRule(config) {
  return 'group_v1:' + encodeURIComponent(JSON.stringify({name:config.name,revision:config.revision,shipping:config.shipping}));
}
function calculateGroupShipping(items, offshore, legacyCalculate) {
  const selected = items.filter(item => item.qty > 0);
  const groups = selected.map(item => parseGroupShippingRule(item.shippingRule));
  const first = groups.find(Boolean);
  if (!first) return legacyCalculate(selected.reduce((sum,item) => sum + item.qty * shippingRuleUnits(item.shippingRule),0));
  if (groups.some(group => !group || group.name !== first.name)) throw Error('SHIPPING_GROUP_MIX_NOT_SUPPORTED');
  if (selected.some(item => !Number.isSafeInteger(item.qty) || item.qty < 1) ||
      groups.some(group => JSON.stringify(group) !== JSON.stringify(first))) throw Error('GROUP_SHIPPING_REFRESH_REQUIRED');
  const p = first.shipping;
  if (!isGroupShippingReady(p)) throw Error('GROUP_SHIPPING_NOT_CONFIGURED');
  const quantity = selected.reduce((sum,item) => sum + item.qty,0);
  if (!Number.isSafeInteger(quantity)) throw Error('GROUP_SHIPPING_INVALID');
  const full = Math.floor(quantity / p.boxes), remainder = quantity % p.boxes;
  if (offshore) {
    if (!p.offshore || p.offshore.full === null || p.offshore.fees.some(n => n === null)) throw Error('GROUP_OFFSHORE_NOT_CONFIGURED');
    const fee=full * p.offshore.full + (remainder ? p.offshore.fees[remainder - 1] : 0);
    if(!Number.isSafeInteger(fee))throw Error("GROUP_SHIPPING_INVALID");
    return fee;
  }
  return remainder ? p.fees[remainder - 1] : 0;
}

      function groupShippingMessage(code) {
        return ({MAIN_PRODUCT_REQUIRED:'隨主商品寄送須搭配主商品，請先加入水果。',INDEPENDENT_PENDING:'獨立寄送尚未開放。',SHIPPING_GROUP_MIX_NOT_SUPPORTED:'目前選到不同群組的商品，請保留同一群組。',GROUP_OFFSHORE_NOT_CONFIGURED:'此群組尚未設定完整離島運費。',GROUP_SHIPPING_NOT_CONFIGURED:'此群組運費尚未設定完整。',GROUP_SHIPPING_REFRESH_REQUIRED:'群組規則已更新，請重新讀取商品。'})[code] || '目前無法確認運費，請重新讀取商品。';
      }
      function getProductGroupConfig(name) {
        return (adminSiteSettings.productGroupSettings || []).find(group => !group.deleted && group.name === name);
      }
      let productGroupSaveInFlight = false;
      let productGroupEditingName = null;
      let productGroupBaseRevision = null;
      function renderGroupFeeInputs(saved = {}) {
        const boxes = Number(document.getElementById('groupFreeBoxes').value);
        const root = document.getElementById('groupFeeRows');
        const current = [...root.querySelectorAll('[data-group-fee]')].map(el => el.value === '' ? null : Number(el.value));
        const offCurrent = [...root.querySelectorAll('[data-group-offshore-fee]')].map(el => el.value === '' ? null : Number(el.value));
        const fees = saved.fees || current, offshore = saved.offshore?.fees || offCurrent;
        if (!Number.isInteger(boxes) || boxes < 1 || boxes > 100) { root.innerHTML=''; return; }
        root.innerHTML=Array.from({length:boxes-1},(_,i)=>`<div class="group-fee-row"><label>剩餘 ${i+1} 盒（本島）<input class="form-control" type="number" min="0" max="1000000" step="1" data-group-fee="${i}" value="${fees[i] ?? ''}" placeholder="未設定"></label><label class="group-offshore-field">剩餘 ${i+1} 盒（離島）<input class="form-control" type="number" min="0" max="1000000" step="1" data-group-offshore-fee="${i}" value="${offshore[i] ?? ''}" placeholder="未設定"></label></div>`).join('') || '<p>每 1 盒為一組，本島每組免運。</p>';
        toggleGroupShippingFields();
      }
      function toggleGroupShippingFields() {
        document.getElementById('groupShippingFields').hidden=!document.getElementById('groupShippingEnabled').checked;
        const enabled=document.getElementById('groupOffshoreEnabled').checked;
        document.querySelectorAll('#productGroupModal .group-offshore-field').forEach(el=>el.hidden=!enabled);
      }
      function openProductGroupModal(name = null) {
        if (productGroupSaveInFlight || productManagementSaveInFlight) return;
        productGroupEditingName=typeof name==='string'?name:null;
        const config=getProductGroupConfig(productGroupEditingName);
        const profileSelect=document.getElementById('groupProfile');
        profileSelect.value=config?.profile || '';
        profileSelect.disabled=!!name && adminProductCatalog.some(p=>p.variety===name);
        document.getElementById('groupManualSettings').hidden=!!profileSelect.value;
        productGroupBaseRevision=productGroupEditingName?(config?.revision || 0):null;
        const field=document.getElementById('productGroupName');field.value=productGroupEditingName || '';field.readOnly=!!productGroupEditingName;
        document.getElementById('productGroupModalTitle').textContent=productGroupEditingName?'編輯群組設定':'新增商品群組';
        document.getElementById('productGroupSubmit').textContent=productGroupEditingName?'儲存設定':'建立群組';
        document.getElementById('productGroupSpecs').value=(config?.specs || [...new Set(adminProductCatalog.filter(p=>p.variety===name).map(p=>p.count))]).join('\n');
        const shipping=config?.shipping;
        document.getElementById('groupShippingEnabled').checked=!!shipping;
        document.getElementById('groupFreeBoxes').value=shipping?.boxes ?? '';
        document.getElementById('groupOffshoreEnabled').checked=!!shipping?.offshore;
        document.getElementById('groupOffshoreFullFee').value=shipping?.offshore?.full ?? '';
        document.getElementById('groupFeeRows').innerHTML='';renderGroupFeeInputs(shipping || {});toggleGroupShippingFields();
        document.getElementById('productGroupFeedback').textContent='';
        showCatalogModal(document.getElementById('productGroupModal'));
        (productGroupEditingName?document.getElementById('productGroupSpecs'):field).focus();
      }
      function closeProductGroupModal() {
        if (!productGroupSaveInFlight) document.getElementById('productGroupModal').classList.remove('open');
      }
      function readProductGroupSettingsForm() {
        const name=document.getElementById('productGroupName').value.trim().normalize('NFC');
        const specs=document.getElementById('productGroupSpecs').value.split(/\r?\n/).map(s=>s.trim().normalize('NFC')).filter(Boolean);
        const valid=s=>s.length>0 && s.length<=40 && !/[\u0000-\u001f\u007f<>]/.test(s) && !Object.prototype.hasOwnProperty.call(Object.prototype,s);
        if(!valid(name) || /^=/.test(name))throw Error('PRODUCT_GROUP_NAME_INVALID');
        const profile=document.getElementById('groupProfile').value;
        if(profile) return {name,profile,specs:[],shipping:null};
        if(specs.length>100 || new Set(specs).size!==specs.length || specs.some(s=>!valid(s)))throw Error('PRODUCT_GROUP_SPECS_INVALID');
        const money=el=>el.value===''?null:Number(el.value);
        let shipping=null;
        if(document.getElementById('groupShippingEnabled').checked){
          shipping=normalizeGroupShippingPolicy({boxes:Number(document.getElementById('groupFreeBoxes').value),fees:[...document.querySelectorAll('[data-group-fee]')].map(money),offshore:document.getElementById('groupOffshoreEnabled').checked?{full:money(document.getElementById('groupOffshoreFullFee')),fees:[...document.querySelectorAll('[data-group-offshore-fee]')].map(money)}:null});
        }
        return {name,specs,shipping};
      }
      function productGroupErrorMessage(code) {
        return ({PRODUCT_GROUP_NOT_EMPTY:'群組內仍有商品，無法刪除。請先處理群組內的商品。',PRODUCT_GROUP_DELETE_PROTECTED:'原有商品群組不能刪除。',PRODUCT_GROUP_DELETE_UNCONFIRMED:'尚未確認刪除結果，請重新整理確認；重新送出同一筆刪除不會影響其他商品。',ADMIN_SESSION_REQUIRED:'登入已過期，請重新登入 LINE。',PRODUCT_GROUP_NAME_INVALID:'群組名稱需為 1～40 字，不能含換行或 < >。',PRODUCT_GROUP_SPECS_INVALID:'規格請每行填一項，不可重複，每項最多 40 字。',GROUP_SHIPPING_INVALID:'免運盒數需為 1～100 的整數，金額需為 0～1,000,000 的整數；尚未確定的金額可留空。',PRODUCT_GROUP_CONFLICT:'群組已被其他操作更新，或同名群組已存在。請重新讀取商品後再開啟設定。',PRODUCT_GROUP_SPEC_IN_USE:'既有商品正在使用的規格不能移除或改名；請保留原規格，再新增其他規格。',PRODUCT_GROUP_ACTIVE_REQUIRES_SHIPPING:'群組內仍有販售中的商品，請填完整本島運費；或先將商品停售。',PRODUCT_GROUP_LIMIT_REACHED:'群組數量或設定儲存空間已達上限。',PRODUCT_MANAGEMENT_UPDATE_BUSY:'另一筆操作尚未完成，請稍後再試。'})[code] || '尚未確認儲存結果，輸入已保留。可重新讀取商品確認；相同內容重試不會重複建立。';
      }
      async function saveProductGroup() {
        if(productGroupSaveInFlight || productManagementSaveInFlight || productImageSaveInFlight)return;
        const feedback=document.getElementById('productGroupFeedback');let config;
        try{config=readProductGroupSettingsForm();}catch(e){feedback.textContent=productGroupErrorMessage(e.message);return;}
        const token=(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        if(!token){feedback.textContent=productGroupErrorMessage('ADMIN_SESSION_REQUIRED');return;}
        productGroupSaveInFlight=true;productManagementSaveInFlight=true;adminProductCatalogMutationEpoch++;
        const controls=[...document.querySelectorAll('#productGroupModal button,#productGroupModal input,#productGroupModal textarea,#product-page-section button,#product-page-section input,#product-page-section select')].map(element=>({element,disabled:element.disabled}));
        controls.forEach(({element})=>element.disabled=true);feedback.classList.add('is-saving');feedback.textContent='正在儲存群組設定…';
        try{
          const response=await fetchWithTimeout(GAS_ORDERS_API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'adminSaveProductGroup',adminSessionToken:token,groupSettings:config,expectedRevision:productGroupBaseRevision})},20000);
          const result=await response.json();
          if(!response.ok || result?.ok!==true || result.action!=='adminSaveProductGroup' || result.groupName!==config.name || !Array.isArray(result.siteSettings?.productGroupSettings) || !Array.isArray(result.products))throw Error(result?.error || 'PRODUCT_GROUP_SAVE_UNCONFIRMED');
          adminProductCatalogMutationEpoch++;adminSiteSettings={...adminSiteSettings,...result.siteSettings};adminProductCatalog=result.products;adminProductCatalogVersion=String(result.catalogVersion || "");
          productManagementSaveInFlight=false;renderProductManagement();document.getElementById('productGroupModal').classList.remove('open');
          window.CatalogFreight?.groupSaved(config.name);
          setProductManagementFeedback(`已儲存「${config.name}」群組設定，群組內商品的新訂單會使用目前規則。`,'success');
        }catch(error){feedback.textContent=productGroupErrorMessage(error.message);}
        finally{feedback.classList.remove('is-saving');controls.forEach(({element,disabled})=>element.disabled=disabled);productGroupSaveInFlight=false;productManagementSaveInFlight=false;adminProductCatalogMutationEpoch++;}
      }

      async function deleteProductGroup(name) {
        if(productGroupSaveInFlight || productManagementSaveInFlight || productImageSaveInFlight)return;
        if(adminProductCatalog.some(p=>p.variety===name)){setProductManagementFeedback(productGroupErrorMessage('PRODUCT_GROUP_NOT_EMPTY'),'error');return;}
        const token=(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        if(!token){setProductManagementFeedback(productGroupErrorMessage('ADMIN_SESSION_REQUIRED'),'error');return;}
        if(!confirm(`確定刪除「${name}」群組及其規格、運費設定？只有沒有商品的群組可以刪除。`))return;
        const expectedRevision=getProductGroupConfig(name)?.revision || 0;
        productGroupSaveInFlight=true;productManagementSaveInFlight=true;adminProductCatalogMutationEpoch++;
        const controls=[...document.querySelectorAll('#product-page-section button,#product-page-section input,#product-page-section select')].map(element=>({element,disabled:element.disabled}));
        controls.forEach(({element})=>element.disabled=true);
        setProductManagementFeedback('正在刪除群組…','');
        try{
          const response=await fetchWithTimeout(GAS_ORDERS_API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'adminDeleteProductGroup',adminSessionToken:token,groupName:name,expectedRevision})},20000);
          const result=await response.json();
          if(!response.ok || result?.ok!==true || result.action!=='adminDeleteProductGroup' || result.groupName!==name || !Array.isArray(result.siteSettings?.productGroups) || result.siteSettings.productGroups.includes(name) || !Array.isArray(result.products))throw Error(result?.error || 'PRODUCT_GROUP_DELETE_UNCONFIRMED');
          adminProductCatalogMutationEpoch++;adminSiteSettings={...adminSiteSettings,...result.siteSettings};adminProductCatalog=result.products;adminProductCatalogVersion=String(result.catalogVersion || '');
          productManagementSaveInFlight=false;renderProductManagement();setProductManagementFeedback(`已刪除「${name}」群組。`,'success');
        }catch(error){setProductManagementFeedback(productGroupErrorMessage(error.message),'error');}
        finally{controls.forEach(({element,disabled})=>element.disabled=disabled);productGroupSaveInFlight=false;productManagementSaveInFlight=false;adminProductCatalogMutationEpoch++;}
      }

      function getAvailableMikanPackagingOptions(count) {
        const existing = new Set(adminProductCatalog
          .filter(product => product.variety === "日本蜜柑" && product.count === count)
          .map(product => product.productSeries || "禮盒版"));
        return ["禮盒版", "Ｑ版", "火燒柑"].filter(series => !existing.has(series));
      }

      function addMikanPackagingFromCard(button) {
        const id = button.closest(".product-admin-card")?.dataset.productId;
        const source = adminProductCatalog.find(product => product.id === id && product.variety === "日本蜜柑");
        if (source) addProductManagementCard(source);
      }

      function addProductManagementCard(packagingSource = null) {
        if (!packagingSource) return openVariantEditor();
        if ((!packagingSource && productUiHasDraft()) || productManagementSaveInFlight || productImageSaveInFlight ||
            document.getElementById("productAddModal")?.classList.contains("open")) {
          setProductManagementFeedback('請先完成目前的商品操作，再新增商品。','error');
          return;
        }
        const nextPackaging = packagingSource ? getAvailableMikanPackagingOptions(packagingSource.count)[0] : "";
        if (packagingSource && !nextPackaging) {
          setProductManagementFeedback("這個斤數的包裝已全部建立，可在各商品卡分別設定照片。", "error");
          return;
        }
        const draft = {
          id: "",
          code: "",
          variety: "蔗香梨",
          category: "一般禮盒",
          grade: "",
          count: "8顆",
          price: null,
          stock: null,
          adminReservedStock: 0,
          active: false,
          status: "停售",
          sortOrder: adminProductCatalog.length + 1,
          productSeries: "",
          imageUrl: "",
          includesIndividualPackaging: false,
          isNew: true,
        };

        if (packagingSource) {
          Object.assign(draft, {
            variety: packagingSource.variety,
            count: packagingSource.count,
            grade: packagingSource.count,
            productSeries: nextPackaging,
            lockedMikanPackaging: true,
          });
        }
        const fields = document.getElementById("productAddModalFields");
        const modal = document.getElementById("productAddModal");
        const feedback = document.getElementById("productAddModalFeedback");
        const title = document.getElementById("productAddModalTitle");
        if (title) title.textContent = packagingSource ? `新增 ${draft.count} 包裝` : "新增商品";
        if (fields) fields.innerHTML = renderProductManagementFields(draft);
        if (feedback) feedback.innerText = "";
        modal?.classList.add("open");
      }

      function closeProductAddModal() {
        document.getElementById("productAddModal")?.classList.remove("open");
      }

      function createAdminInventoryRequestKey() {
        if (globalThis.crypto?.randomUUID) {
          return `inventory_${globalThis.crypto.randomUUID().replace(/-/g, "")}`;
        }
        return `inventory_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;
      }

      function setProductInventoryAdjustmentFeedback(message, type = "") {
        const feedback = document.getElementById(
          "productInventoryAdjustmentFeedback",
        );
        if (!feedback) return;
        feedback.className = `product-management-feedback ${type}`.trim();
        feedback.innerText = message || "";
      }

      function openProductInventoryAdjustmentFromCard(button, requestedMode = "") {
        const productId = String(
          button?.closest(".product-admin-card")?.dataset.productId || "",
        ).trim();
        if (!productId) return;
        openProductInventoryAdjustmentModal(productId, requestedMode);
      }

      async function openProductInventoryAdjustmentModal(
        productId,
        requestedMode = "",
      ) {
        let pendingInventory;
        try { pendingInventory = readPendingInventorySave(); }
        catch { setProductManagementFeedback('庫存操作核對資料無法讀取，暫不送出新的操作。','error'); return; }
        if (pendingInventory && pendingInventory.request.productId !== productId) {
          setProductManagementFeedback('另一項商品仍有庫存操作待確認，請先開啟該商品的庫存視窗核對。','error');
          return;
        }
        const product = adminProductCatalog.find(
          (item) => String(item.id || "").trim() === String(productId || "").trim(),
        );
        if (!product) {
          setProductManagementFeedback("找不到商品，請重新整理後再試。", "error");
          return;
        }
        const modal = document.getElementById("productInventoryAdjustmentModal");
        const input = document.getElementById("productInventoryAdjustmentQuantity");
        const submit = document.getElementById("productInventoryAdjustmentSubmit");
        const mode = requestedMode === "reconcile"
          ? "reconcile"
          : Number.isInteger(product.stock)
            ? "restock"
            : "initialize";
        adminInventoryAdjustmentContext = {
          productId: product.id,
          productName: getAdminProductDisplayName(product),
          mode,
          inventoryUnit: product.inventoryUnit,
          adminReservedStock: product.adminReservedStock || 0,
          stock: Number.isInteger(product.stock) ? product.stock : null,
          pendingOrderQuantity: 0,
          requestKey: createAdminInventoryRequestKey(),
          ready: false,
          touchedFields: {},
        };
        setFruitInventoryFields(null,product.adminReservedStock||0,true);
        if (input) {
          input.value = "";
          input.disabled = true;
          input.min = "0";
        }
        if (submit) submit.disabled = true;
        showCatalogModal(modal);
        document.getElementById("productInventoryAdjustmentSummary").hidden = false;
        setProductInventoryAdjustmentFeedback("正在確認最新庫存與既有訂單…");
        renderProductInventoryAdjustmentPreview();

        if (pendingInventory) {
          adminInventoryAdjustmentContext = {...pendingInventory.context,ready:true,legacyFruitReconcile:pendingInventory.context.mode==='reconcile' && !pendingInventory.request.boxReconcile};
          if (input) { input.value=String(pendingInventory.request.boxRestock?.boxes ?? pendingInventory.request.boxReconcile?.boxes ?? pendingInventory.request.quantity); input.disabled=true; }
          setFruitInventoryFields(pendingInventory.request.boxRestock || pendingInventory.request.boxReconcile || pendingInventory.context.boxRestockDefaults,pendingInventory.request.bGradeReserve??pendingInventory.context.adminReservedStock,true);
          if (submit) submit.disabled=false;
          setProductInventoryAdjustmentFeedback('上次庫存操作尚待核對；按確認會查詢原操作，不會另外補貨。');
          renderProductInventoryAdjustmentPreview();
          return;
        }

        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        try {
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "adminReadProductInventoryContext",
              adminSessionToken,
              catalogVersion: adminProductCatalogVersion,
              productId: product.id,
            }),
          });
          const result = await response.json();
          if (
            !response.ok ||
            result?.ok !== true ||
            result?.action !== "adminReadProductInventoryContext"
          ) {
            const failure = new Error(
              result?.error || "INVENTORY_CONTEXT_READ_FAILED",
            );
            failure.details = result || {};
            throw failure;
          }
          if (
            !adminInventoryAdjustmentContext ||
            adminInventoryAdjustmentContext.productId !== product.id
          ) {
            return;
          }
          if (![2,3].includes(result.inventoryPolicyVersion) || !Number.isSafeInteger(result.pendingOrderQuantity) || result.pendingOrderQuantity < 0) {
            throw new Error("INVENTORY_CLIENT_REFRESH_REQUIRED");
          }
          const serverStock = Number.isInteger(result.stock) ? result.stock : null;
          adminInventoryAdjustmentContext.groupReservationsUnavailable = result.groupReservationsUnavailable === true;
          if (result.groupReservationsUnavailable && (mode === "reconcile" || serverStock === null)) {
            throw new Error("INVENTORY_GROUP_RESERVATIONS_UNAVAILABLE");
          }
          adminInventoryAdjustmentContext.stock = serverStock;
          adminInventoryAdjustmentContext.inventoryUnit = result.inventoryUnit || "box";
          adminInventoryAdjustmentContext.inventoryPolicyVersion = result.inventoryPolicyVersion;
          adminInventoryAdjustmentContext.adminReservedStock = result.adminReservedStock || 0;
          adminInventoryAdjustmentContext.boxRestockDefaults = result.boxRestockDefaults;
          if(result.inventoryUnit==='fruit' && (result.boxRestockVersion!==1 || (mode==='reconcile' && result.boxReconcileVersion!==1)))throw new Error('INVENTORY_CLIENT_REFRESH_REQUIRED');
          setFruitInventoryFields(result.boxRestockDefaults,result.adminReservedStock||0,false);
          adminInventoryAdjustmentContext.allowsShortage = result.allowsShortage === true;
          adminInventoryAdjustmentContext.catalogVersion = result.catalogVersion || adminProductCatalogVersion;
          adminInventoryAdjustmentContext.pendingOrderQuantity = Math.max(
            0,
            Number(result.pendingOrderQuantity || 0),
          );
          if (mode === "reconcile" && serverStock === null) {
            throw new Error("INVENTORY_NOT_INITIALIZED");
          }
          if (mode !== "reconcile") {
            adminInventoryAdjustmentContext.mode = Number.isInteger(serverStock)
              ? "restock"
              : "initialize";
          }
          adminInventoryAdjustmentContext.ready = true;
          if (input) {
            input.disabled = false;
            input.value = "";
            input.focus();
          }
          if (submit) submit.disabled = false;
          setProductInventoryAdjustmentFeedback(result.groupReservationsUnavailable
            ? "團單預留暫時無法核對，仍可補貨。若團單已停用，請先恢復功能再盤點。若已啟用，請核對母單與子單關聯。"
            : "");
          renderProductInventoryAdjustmentPreview();
        } catch (error) {
          console.error("讀取商品庫存內容失敗", error);
          if (adminInventoryAdjustmentContext?.productId === product.id && !adminInventoryAdjustmentContext.ready) {
            document.getElementById("productInventoryAdjustmentSummary").hidden = true;
          }
          const details = error.details || {};
          const message = error.message === "INVENTORY_GROUP_RESERVATIONS_UNAVAILABLE"
            ? "團單預留暫時無法核對，已暫停盤點與首批設定。若團單已停用，請先恢復功能。若已啟用，請核對母單與子單關聯。"
            : ["INVENTORY_PENDING_CHANGED", "INVENTORY_CLIENT_REFRESH_REQUIRED"].includes(error.message)
            ? "訂單占用量或系統版本已更新，請關閉視窗並重新整理後再試。"
            : error.message === "PRODUCT_CATALOG_STALE"
            ? "庫存已更新，請關閉後重新整理商品。"
            : error.message === "PENDING_ORDER_ITEMS_UNREADABLE"
              ? `訂單 ${String(details.orderNo || "").trim() || "（未提供編號）"}（第 ${Number(details.orderRowNumber || 0) || "?"} 列）的商品格式無法辨識，為避免少扣庫存，本次未更新。`
              : error.message === "ADMIN_SESSION_REQUIRED"
                ? "管理員登入已失效，請重新登入後再試。"
                : "無法確認最新庫存，請稍後再試。";
          setProductInventoryAdjustmentFeedback(
            message,
            "error",
          );
        }
      }

      function handleFruitInventoryFieldInput(event) {
        const context=adminInventoryAdjustmentContext;
        if(context?.inventoryUnit==='fruit') {
          context.touchedFields=context.touchedFields||{};
          context.touchedFields[event.target.id]=true;
        }
        renderProductInventoryAdjustmentPreview();
      }
      function setFruitInventoryFields(defaults,reserve,disabled) {
        [['fruitBoxNetJin',defaults?.netJin??32],['fruitBoxMidLiang',defaults?.midLiang??''],['fruitBGradeReserve',reserve??0]].forEach(([id,value])=>{
          const field=document.getElementById(id);if(field){field.value=String(value);field.disabled=disabled;field.removeAttribute('aria-invalid');}
          const error=document.getElementById(id+'Error');if(error){error.hidden=true;error.textContent='';}
        });
        const details=document.getElementById('fruitBoxConversionDetails');
        if(details)details.open=defaults!=null && defaults.midLiang==null;
        const hint=document.getElementById('fruitBoxMidLiangHint');
        if(hint)hint.hidden=!(defaults!=null && defaults.midLiang==null);
      }
      function readFruitInventoryForm(context) {
        const value=id=>String(document.getElementById(id)?.value??'').trim();
        const restock=context.mode==='restock',recount=context.mode==='reconcile'&&!context.legacyFruitReconcile,byBox=restock||recount;
        const entered=value('productInventoryAdjustmentQuantity');
        const number=(recount?/^\d+(?:\.\d+)?$/:/^\d+$/).test(entered)?Number(entered):NaN;
        const before=Number(context.stock||0),reserved=Number(context.adminReservedStock||0),pending=Number(context.pendingOrderQuantity||0);
        let quantity=number,boxInput,conversionValid=true;
        if(byBox){
          const netJin=Number(value('fruitBoxNetJin')),midLiang=Number(value('fruitBoxMidLiang'));
          const net=Math.round(netJin*100),mid=Math.round(midLiang*100);
          quantity=Math.floor(number*net*16/mid);boxInput={boxes:number,netJin,midLiang};
          conversionValid=(recount?Number.isSafeInteger(number*2):Number.isSafeInteger(number))&&number>=(restock?1:0)&&number<=10000&&netJin>0&&netJin<=100&&midLiang>=1&&midLiang<=64&&Math.abs(net-netJin*100)<0.000001&&Math.abs(mid-midLiang*100)<0.000001&&Number.isSafeInteger(quantity)&&quantity>=(restock?1:0);
        }
        if(restock){
          const bGrade=number*3;
          return {quantity,reserved:reserved+bGrade,after:before+quantity,bGrade,
            valid:conversionValid&&Number.isSafeInteger(reserved+bGrade),request:{boxRestock:boxInput}};
        }
        const reserveText=value('fruitBGradeReserve'),bGrade=/^\d+$/.test(reserveText)?Number(reserveText):NaN;
        const after=quantity-pending;
        return {quantity,reserved:bGrade,after,bGrade,
          valid:conversionValid&&Number.isSafeInteger(quantity)&&quantity>=0&&Number.isSafeInteger(bGrade)&&bGrade>=0&&(after>=0||context.allowsShortage),
          request:{bGradeReserve:bGrade,expectedReservedStock:reserved,...(recount?{boxReconcile:boxInput}:{})}};
      }
      function renderFruitInventoryPreview(context) {
        const mode=context.mode,restock=mode==='restock',recount=mode==='reconcile'&&!context.legacyFruitReconcile,byBox=restock||recount,plan=readFruitInventoryForm(context);
        const value=id=>String(document.getElementById(id)?.value??'').trim();
        const quantityId='productInventoryAdjustmentQuantity',entered=value(quantityId),errors={};
        const touched=context.touchedFields||{};
        const weightValid=(text,min,max)=>text!=='' && Number.isFinite(Number(text)) && Number(text)>=min && Number(text)<=max && Math.abs(Number(text)*100-Math.round(Number(text)*100))<0.000001;
        if(context.ready) {
          if(entered!=='' || touched[quantityId]) {
            const number=Number(entered),format=(recount?/^\d+(?:\.\d+)?$/:/^\d+$/).test(entered);
            if(!format || !(recount?Number.isSafeInteger(number*2):Number.isSafeInteger(number)) || number<(restock?1:0) || (byBox && number>10000))
              errors[quantityId]=restock?'請輸入 1～10000 的整數箱數。':recount?'請輸入 0～10000 箱，以半箱為單位，例如 0.5、1、1.5。':'請輸入 0 以上的整數顆數。';
          }
          if(byBox) {
            if((entered!=='' || touched.fruitBoxNetJin) && !weightValid(value('fruitBoxNetJin'),0.01,100))errors.fruitBoxNetJin='請填入 0.01～100 斤的淨重，最多兩位小數。';
            if((entered!=='' || touched.fruitBoxMidLiang) && !weightValid(value('fruitBoxMidLiang'),1,64))errors.fruitBoxMidLiang='請填入 1～64 兩的單顆中間重量，最多兩位小數。';
          }
          if(!restock && (entered!=='' || touched.fruitBGradeReserve) && (!/^\d+$/.test(value('fruitBGradeReserve')) || !Number.isSafeInteger(Number(value('fruitBGradeReserve'))))) {
            errors.fruitBGradeReserve='請輸入 0 以上的整數顆數。';
          }
          if(entered!=='' && !Object.keys(errors).length && !restock && plan.after<0 && !context.allowsShortage)
            errors[quantityId]=`現場數量不足，已訂未寄尚缺 ${Math.abs(plan.after)} 顆。`;
        }
        const quantityField=document.getElementById(quantityId);
        quantityField.min=restock?'1':'0';quantityField.step=recount?'0.5':'1';quantityField.inputMode=recount?'decimal':'numeric';
        if(byBox)quantityField.max='10000';else quantityField.removeAttribute('max');
        for(const id of [quantityId,'fruitBoxNetJin','fruitBoxMidLiang','fruitBGradeReserve']) {
          const field=document.getElementById(id),error=document.getElementById(id+'Error');
          if(field)field.setAttribute('aria-invalid',String(!!errors[id]));
          if(error){error.textContent=errors[id]||'';error.hidden=!errors[id];}
        }
        if(errors.fruitBoxNetJin || errors.fruitBoxMidLiang)document.getElementById('fruitBoxConversionDetails').open=true;
        document.getElementById('fruitBoxConversionHint').innerText=recount?'可輸入半箱，例如 0.5、1、1.5 箱。換算捨去不足一顆的小數；B級預留沿用原值，可另行調整。':'整批換算後捨去不足一顆的小數；整顆零頭仍保留。每箱預留 3 顆 B級。';
        document.getElementById('productInventoryAdjustmentTitle').innerText=restock?'按箱補貨':mode==='reconcile'?'盤點修正':'設定首批庫存';
        document.getElementById('productInventoryAdjustmentDescription').innerText=context.productName+'｜'+(restock?'輸入進貨箱數，系統估算顆數並每箱預留 3 顆 B級。':recount?'請填現場全部箱數（含已訂未寄，可輸入半箱），系統估算顆數後扣除訂單占用；B級預留僅供管理員接單，出貨須再確認。':'請填現場全部顆數（含已訂未寄），系統扣除訂單占用；B級預留是管理員接單額度，出貨須再確認。');
        document.getElementById('productInventoryAdjustmentQuantityLabel').innerText=restock?'本次進貨箱數':recount?'現場剩餘箱數（含已訂未寄）':'現場實際總數（顆，含已訂未寄）';
        const submit=document.getElementById('productInventoryAdjustmentSubmit');
        submit.innerText=restock?'確認補貨':'確認盤點';
        submit.disabled=!context.ready||!plan.valid||adminInventoryAdjustmentSubmitting;
        const row=(label,value,total=false)=>`<div class="inventory-adjustment-summary-row${total?' total':''}"><span>${label}</span><strong>${escapeHtml(value)} 顆</strong></div>`;
        const summary=document.getElementById('productInventoryAdjustmentSummary');
        summary.innerHTML=!context.ready?'正在讀取最新庫存…':entered===''?(restock?'輸入箱數後，顯示預估入庫與可售顆數。':recount?'輸入現場箱數後，顯示預估盤點結果。':'輸入現場顆數後，顯示盤點結果。'):!plan.valid?
          (Object.keys(errors).length?'請完成標示欄位後查看試算。':byBox?'請核對箱數、換算重量與 B級預留。':'請核對現場顆數與 B級預留。'):
          row(restock?'本次預估入庫':recount?'現場預估總顆數':'現場實際總數',plan.quantity)+
          (!restock?row('扣除已訂未寄占用（含團購）',context.pendingOrderQuantity):row('本批 B級預留',plan.bGrade))+
          row('更新後帳面剩餘（未扣 B級預留）',plan.after)+row('更新後 B級預留',plan.reserved)+
          (plan.after<0?row('超賣缺口（可儲存）',Math.abs(plan.after)):'')+row('前台可售',Math.max(0,plan.after-plan.reserved),true);
      }
      function renderProductInventoryAdjustmentPreview() {
        const context = adminInventoryAdjustmentContext;
        const fruit=context?.inventoryUnit==='fruit';
        const boxFields=document.getElementById('fruitBoxRestockFields'),reserveFields=document.getElementById('fruitBGradeFields');
        if(boxFields)boxFields.hidden=!fruit||!(context.mode==='restock'||(context.mode==='reconcile'&&!context.legacyFruitReconcile));
        if(reserveFields)reserveFields.hidden=!fruit||context.mode==='restock';
        if(fruit){renderFruitInventoryPreview(context);return;}
        const unit = getAdminInventoryUnitLabel(context);
        const title = document.getElementById("productInventoryAdjustmentTitle");
        const description = document.getElementById(
          "productInventoryAdjustmentDescription",
        );
        const label = document.getElementById(
          "productInventoryAdjustmentQuantityLabel",
        );
        const input = document.getElementById("productInventoryAdjustmentQuantity");
        const summary = document.getElementById(
          "productInventoryAdjustmentSummary",
        );
        const submit = document.getElementById("productInventoryAdjustmentSubmit");
        if (!context || !title || !description || !label || !summary) return;

        const mode = context.mode;
        title.innerText = mode === "initialize"
          ? "設定首批庫存"
          : mode === "reconcile"
            ? "盤點修正"
            : "新增庫存";
        description.innerText = mode === "initialize"
          ? `${context.productName}｜輸入現場確認的總數，系統會扣除尚未出貨的既有訂單。`
          : mode === "reconcile"
            ? `${context.productName}｜輸入現場實際總數（含已訂未寄），系統會扣除未寄訂單與團購預留。`
            : `${context.productName}｜只輸入這一批新到貨的${unit}數；既有訂單已占用庫存，不會再次扣除。`;
        label.innerText = mode === "initialize"
          ? "現場實際總數"
          : mode === "reconcile"
            ? "現場實際總數（含已訂未寄）"
            : "本次新增庫存";
        if (input) input.min = mode === "restock" ? "1" : "0";
        if (submit) {
          submit.innerText = mode === "initialize"
            ? "確認設定"
            : mode === "reconcile"
              ? "確認修正"
              : "確認補貨";
        }

        const quantityText = String(input?.value || "").trim();
        const quantity = /^\d+$/.test(quantityText) ? Number(quantityText) : null;
        if (!context.ready || quantity === null) {
          if (submit) submit.disabled = true;
          summary.innerHTML = context.ready
            ? `<div class="inventory-adjustment-summary-row"><span>目前可售庫存</span><strong>${context.stock === null ? "未設定" : escapeHtml(context.stock) + " " + unit}</strong></div>
               <div class="inventory-adjustment-summary-row"><span>已訂未寄占用（含團購預留）</span><strong>${context.groupReservationsUnavailable ? "待核對" : escapeHtml(context.pendingOrderQuantity) + " " + unit}</strong></div>
               <div class="inventory-adjustment-summary-row"><span>請輸入${mode === "restock" ? "本次新到貨數量" : "現場實際總數"}</span><strong>—</strong></div>`
            : '<div class="inventory-adjustment-summary-row"><span>讀取中</span><strong>—</strong></div>';
          return;
        }

        if (mode === "initialize" || mode === "reconcile") {
          const pending = context.pendingOrderQuantity;
          const shortage = Math.max(0, pending - quantity);
          const after = quantity - pending;
          if (submit) submit.disabled = shortage > 0 && !context.allowsShortage;
          summary.innerHTML = `
            <div class="inventory-adjustment-summary-row"><span>現場實際總數</span><strong>${escapeHtml(quantity)} ${unit}</strong></div>
            <div class="inventory-adjustment-summary-row"><span>已訂未寄占用（含團購預留）</span><strong>− ${escapeHtml(pending)} ${unit}</strong></div>
            ${shortage ? `<div class="inventory-adjustment-summary-row shortage"><span>${context.allowsShortage ? "超賣缺口（可儲存）" : "尚缺（不足，無法儲存）"}</span><strong>${escapeHtml(shortage)} ${unit}</strong></div>` : ""}
            <div class="inventory-adjustment-summary-row total"><span>${mode === "reconcile" ? "修正後" : "設定後"}${after < 0 ? "超賣" : "可售庫存"}</span><strong>${escapeHtml(Math.abs(after))} ${unit}</strong></div>
          `;
          return;
        }

        if (submit) submit.disabled = !Number.isSafeInteger(quantity) || quantity < 1;
        const before = Number(context.stock || 0);
        const after = mode === "restock" ? before + quantity : quantity;
        summary.innerHTML = `
          <div class="inventory-adjustment-summary-row"><span>${before < 0 ? "目前超賣" : "目前可售庫存"}</span><strong>${escapeHtml(Math.abs(before))} ${unit}</strong></div>
          <div class="inventory-adjustment-summary-row"><span>已訂未寄占用（含團購預留，不重複扣除）</span><strong>${context.groupReservationsUnavailable ? "待核對" : escapeHtml(context.pendingOrderQuantity) + " " + unit}</strong></div>
          ${mode === "restock" ? `<div class="inventory-adjustment-summary-row"><span>本次新增</span><strong>＋ ${escapeHtml(quantity)} ${unit}</strong></div>` : ""}
          <div class="inventory-adjustment-summary-row total"><span>補貨後${after < 0 ? "超賣" : "可售庫存"}</span><strong>${escapeHtml(Math.abs(after))} ${unit}</strong></div>
        `;
      }

      function closeProductInventoryAdjustmentModal() {
        if (adminInventoryAdjustmentSubmitting) return;
        document
          .getElementById("productInventoryAdjustmentModal")
          ?.classList.remove("open");
        adminInventoryAdjustmentContext = null;
      }

      const ADMIN_PENDING_INVENTORY_KEY = 'sanheyuan:inventory-save:pending:v1';
      function readPendingInventorySave() {
        const raw = sessionStorage.getItem(ADMIN_PENDING_INVENTORY_KEY);
        if (!raw) return null;
        const pending = JSON.parse(raw);
        if (!pending?.request?.requestKey || !pending.request.productId || !pending.context) throw new Error('INVENTORY_LOCAL_STATE_INVALID');
        return pending;
      }

      async function readInventorySaveResult(pending, token, measurement) {
        const response = await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
          method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
          body:JSON.stringify({action:'adminReadInventoryAdjustmentResult',requestKey:pending.request.requestKey,adminSessionToken:token,diagnosticRequestId:measurement?.requestId})
        },20000);
        const result=await response.json();
        if(!response.ok || result?.ok!==true || result.action!=='adminReadInventoryAdjustmentResult' || result.requestKey!==pending.request.requestKey) throw new Error('INVENTORY_RESULT_UNCONFIRMED');
        return result;
      }

      function checkedInventorySaveResult(pending,result,sameDraft) {
        if(result.state==='committed' && Array.isArray(result.products) && result.catalogVersion &&
            result.adjustment?.productId===pending.request.productId && result.adjustment.mode===pending.request.mode && result.adjustment.enteredQuantity===pending.request.quantity) {
          sessionStorage.removeItem(ADMIN_PENDING_INVENTORY_KEY);
          if(!sameDraft) throw new Error('INVENTORY_PREVIOUS_CONFIRMED');
          return {...result,action:'adminAdjustProductInventory'};
        }
        if(result.state==='rolled_back') {
          sessionStorage.removeItem(ADMIN_PENDING_INVENTORY_KEY);
          throw new Error('INVENTORY_PREVIOUS_ROLLED_BACK');
        }
        throw new Error(result.state==='review_required'?'INVENTORY_REVIEW_REQUIRED':'INVENTORY_RESULT_UNCONFIRMED');
      }

      async function sendOrReconcileInventorySave(payload,context,measurement) {
        const token=payload.adminSessionToken;
        const same=(a,b)=>a.productId===b.productId && a.mode===b.mode && a.quantity===b.quantity && JSON.stringify(a.boxRestock||null)===JSON.stringify(b.boxRestock||null) && JSON.stringify(a.boxReconcile||null)===JSON.stringify(b.boxReconcile||null) && a.bGradeReserve===b.bGradeReserve;
        let pending=readPendingInventorySave();
        if(pending) {
          setProductInventoryAdjustmentFeedback('正在核對上一筆庫存操作…');
          const result=await readInventorySaveResult(pending,token,measurement);
          if(result.state!=='not_found' || !same(pending.request,payload)) return checkedInventorySaveResult(pending,result,same(pending.request,payload));
          // An explicit retry can resend only the original audited key/payload.
        } else {
          const {adminSessionToken,...request}=payload;
          pending={request,context:{...context}};
          sessionStorage.setItem(ADMIN_PENDING_INVENTORY_KEY,JSON.stringify(pending));
        }
        try {
          const response=await fetchWithTimeout(GAS_ORDERS_API_URL,{
            method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
            body:JSON.stringify({...pending.request,adminSessionToken:token,diagnosticRequestId:measurement?.requestId})
          },20000,true);
          const result=await response.json();
          if(response.ok && result?.ok===true && result.action==='adminAdjustProductInventory') {
            return checkedInventorySaveResult(pending,{...result,state:'committed'},true);
          }
          const rejected=['INVENTORY_GROUP_RESERVATIONS_UNAVAILABLE','REQUEST_INVALID','ADMIN_SESSION_REQUIRED','PRODUCT_CATALOG_STALE','INVENTORY_UPDATE_BUSY','INVENTORY_STOCK_CHANGED','INVENTORY_PENDING_CHANGED','INVENTORY_CLIENT_REFRESH_REQUIRED','INVENTORY_ALREADY_INITIALIZED','INVENTORY_NOT_INITIALIZED','INITIAL_STOCK_INSUFFICIENT','INVENTORY_QUANTITY_INVALID','INVENTORY_RESERVED_CHANGED','INVENTORY_RESERVED_INVALID','PRODUCT_NOT_FOUND','PENDING_ORDER_ITEMS_UNREADABLE'];
          if(response.ok && result?.ok===false && result.action==='adminAdjustProductInventory' && rejected.includes(result.error)) {
            sessionStorage.removeItem(ADMIN_PENDING_INVENTORY_KEY);
            return result;
          }
        } catch(error) { /* Reconcile every unknown mutation response before retry. */ }
        setProductInventoryAdjustmentFeedback('回覆中斷，正在核對庫存操作；不會再次補貨…');
        return checkedInventorySaveResult(pending,await readInventorySaveResult(pending,token,measurement),true);
      }

      async function submitProductInventoryAdjustment() {
        if (adminInventoryAdjustmentSubmitting) return;
        const context = adminInventoryAdjustmentContext;
        const input = document.getElementById("productInventoryAdjustmentQuantity");
        const submit = document.getElementById("productInventoryAdjustmentSubmit");
        const quantityText = String(input?.value || "").trim();
        const fruitPlan=context?.inventoryUnit==='fruit'?readFruitInventoryForm(context):null;
        const quantity = fruitPlan ? fruitPlan.quantity : /^\d+$/.test(quantityText) ? Number(quantityText) : null;
        if(fruitPlan && !fruitPlan.valid){setProductInventoryAdjustmentFeedback('請檢查數量、換算重量與 B級預留；預留請填 0 以上的整數顆數。','error');return;}
        if (!context?.ready || !Number.isSafeInteger(quantity)) {
          setProductInventoryAdjustmentFeedback("請輸入0以上的整數。", "error");
          return;
        }
        if (context.mode === "restock" && quantity < 1) {
          setProductInventoryAdjustmentFeedback(`補貨數量至少為 1 ${getAdminInventoryUnitLabel(context)}。`, "error");
          return;
        }
        if (
          (context.mode === "initialize" || context.mode === "reconcile") &&
          quantity < context.pendingOrderQuantity && !context.allowsShortage
        ) {
          setProductInventoryAdjustmentFeedback(
            `現場數量不足，已訂未寄占用（含團購預留）尚缺 ${context.pendingOrderQuantity - quantity} ${getAdminInventoryUnitLabel(context)}。`,
            "error",
          );
          return;
        }

        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        adminInventoryAdjustmentSubmitting = true;
        const inventoryFlow = window.AdminDiagnostics?.beginFlow?.("save");
        const inventoryMeasurement = inventoryFlow ? {
          flow: inventoryFlow, requestId: "adminAdjustProductInventory_" + inventoryFlow.flowId.replace(/-/g, ""),
        } : undefined;
        window.AdminDiagnostics?.bindRequestToFlow?.(inventoryMeasurement?.requestId, inventoryFlow);
        let inventoryUiUpdated = false;
        let inventoryConfirmed = false;
        let inventoryFailureCode = "UNCONFIRMED";
        adminProductCatalogMutationEpoch++;
        try {
          if (input) input.disabled = true;
          if (submit) submit.disabled = true;
          setProductInventoryAdjustmentFeedback("庫存更新中…");
          const result = await sendOrReconcileInventorySave({
            action: "adminAdjustProductInventory", adminSessionToken,
            catalogVersion: context.catalogVersion || adminProductCatalogVersion, requestKey: context.requestKey,
            expectedStock: context.stock,
            productId: context.productId, mode: context.mode, inventoryPolicyVersion: context.inventoryPolicyVersion,
            expectedPendingQuantity: context.pendingOrderQuantity, quantity, note: "",
            ...(fruitPlan ? fruitPlan.request : {}),
          }, context, inventoryMeasurement);
          if (
            result?.ok !== true ||
            result?.action !== "adminAdjustProductInventory" ||
            !Array.isArray(result.products)
          ) {
            const failure = new Error(result?.error || "INVENTORY_UPDATE_FAILED");
            failure.details = result;
            throw failure;
          }
          inventoryConfirmed = true;
          window.AdminDiagnostics?.markFlow?.(inventoryFlow, "save_confirmed", { requestId: inventoryMeasurement?.requestId });
          adminProductCatalog = result.products.slice();
          adminProductCatalogVersion = String(result.catalogVersion || "");
          setAdminProductCatalogState(true, "✅ 管理員商品目錄讀取成功");
          document
            .getElementById("productInventoryAdjustmentModal")
            ?.classList.remove("open");
          adminInventoryAdjustmentContext = null;
          renderProductManagement();
          refreshNewOrderProductOptions();
          updateNewOrderAmountPreview();
          const adjustment = result.adjustment || {};
          const adjustedProduct = result.products.find(p=>p.id===adjustment.productId);
          const currentStock = adjustedProduct?.stock;
          const unit = getAdminInventoryUnitLabel(adjustedProduct);
          const currentStockText = currentStock < 0 ? `超賣 ${Math.abs(currentStock)} ${unit}` : unit==='顆'?`帳面剩餘 ${currentStock} 顆，B級預留 ${adjustedProduct.adminReservedStock||0} 顆，前台可售 ${Math.max(0,currentStock-(adjustedProduct.adminReservedStock||0))} 顆`:`可售庫存 ${currentStock} ${unit}`;
          const successText = adjustment.mode === "initialize"
            ? `✅ 首批庫存已設定，${currentStockText}`
            : adjustment.mode === "reconcile"
              ? `✅ 盤點完成，${currentStockText}`
              : `✅ 已新增 ${adjustment.enteredQuantity} ${unit}，現在${currentStockText}`;
          setProductManagementFeedback(successText, "success");
          inventoryUiUpdated = true;
        } catch (error) {
          inventoryFailureCode = inventoryConfirmed ? "SAVE_UI_UPDATE_FAILED" : error.message || "UNCONFIRMED";
          console.error("商品庫存更新失敗", error);
          const details = error.details || {};
          const recoveryMessages = {
            INVENTORY_GROUP_RESERVATIONS_UNAVAILABLE: '團單預留暫時無法核對，庫存尚未更新。若團單已停用，請先恢復功能。若已啟用，請核對母單與子單關聯。',
            INVENTORY_RESULT_UNCONFIRMED: '尚未確認庫存結果，原數量已保留；再按確認只會先查原操作。',
            INVENTORY_REVIEW_REQUIRED: '原庫存操作紀錄尚未完成，不能自動判定或再次補貨；請先核對庫存紀錄。',
            INVENTORY_PREVIOUS_CONFIRMED: '上一筆庫存操作已確認完成；目前輸入尚未送出，請重新開啟此商品庫存視窗。',
            INVENTORY_PREVIOUS_ROLLED_BACK: '上一筆庫存操作已回復，沒有完成；輸入已保留，請重新確認最新庫存後再操作。',
            INVENTORY_STOCK_CHANGED: '這項商品的庫存已變動，盤點尚未套用；原數量已保留，請先重新確認目前庫存。',
            INVENTORY_RESERVED_CHANGED: 'B級預留已由其他操作更新，請關閉視窗並重新讀取後再盤點。',
            INVENTORY_RESERVED_INVALID: 'B級預留請填 0 以上的有效整數顆數。',
            INVENTORY_LOCAL_STATE_INVALID: '此裝置的庫存核對資料無法讀取，本次沒有送出新的操作。'
          };
          const message = recoveryMessages[error.message] || (["INVENTORY_PENDING_CHANGED", "INVENTORY_CLIENT_REFRESH_REQUIRED"].includes(error.message)
            ? "訂單占用量或系統版本已更新，請關閉視窗並重新整理後再試。"
            : error.message === "PRODUCT_CATALOG_STALE"
            ? "庫存已被其他訂單更新，請重新整理後再試。"
            : error.message === "INITIAL_STOCK_INSUFFICIENT"
              ? `現場數量不足，已訂未寄占用（含團購預留）尚缺 ${Number(details.shortage || 0)} 盒。`
              : error.message === "INVENTORY_UPDATE_BUSY"
                ? "目前有訂單或庫存正在更新，請稍後再試。"
                : error.message === "PENDING_ORDER_ITEMS_UNREADABLE"
                  ? "部分舊訂單商品格式無法辨識，為避免少扣庫存，本次未更新。"
                  : "尚未確認庫存結果，輸入已保留，請先核對原操作。");
          setProductInventoryAdjustmentFeedback(inventoryConfirmed
            ? "庫存已儲存，畫面更新未完成；請重新讀取商品確認，勿再次補貨。"
            : message, "error");
          const blocked = error.message === 'INVENTORY_GROUP_RESERVATIONS_UNAVAILABLE';
          if (blocked) {
            context.ready = false;
            document.getElementById('productInventoryAdjustmentSummary').hidden = true;
          }
          if (input) input.disabled = blocked || Boolean(sessionStorage.getItem(ADMIN_PENDING_INVENTORY_KEY));
          if (submit) submit.disabled = blocked;
        } finally {
          adminInventoryAdjustmentSubmitting = false;
          adminProductCatalogMutationEpoch++;
          if (inventoryUiUpdated) window.AdminDiagnostics?.markFlow?.(inventoryFlow, "ui_updated");
          window.AdminDiagnostics?.finishFlow?.(inventoryFlow, {
            outcome: inventoryUiUpdated ? "success" : "failure",
            code: inventoryUiUpdated ? "OK" : inventoryFailureCode,
          });
        }
      }

      let productImageSaveInFlight = false;
      async function saveProductWithSelectedImage(container, save) {
        if (productImageSaveInFlight || productManagementSaveInFlight) return false;
        productImageSaveInFlight = true;
        const controls = [...document.querySelectorAll(
          '#product-page-section button, #product-page-section input, #product-page-section select, #product-page-section textarea, #productAddModal button, #productAddModal input, #productAddModal select, #productAddModal textarea'
        )].map(element => ({ element, disabled: element.disabled }));
        controls.forEach(({element}) => { element.disabled = true; });
        try {
          for (const input of container.querySelectorAll('[data-product-image-file]')) {
            if (input?.files?.length && !await uploadSelectedProductImage(input)) {
              setProductManagementFeedback('照片未能上傳，商品尚未儲存；編輯內容已保留。', 'error');
              return false;
            }
          }
          return await save();
        } finally {
          controls.forEach(({element, disabled}) => { element.disabled = disabled; });
          productImageSaveInFlight = false;
        }
      }

      async function saveProductAddModal() {
        const modal = document.getElementById("productAddModal");
        const fields = document.getElementById("productAddModalFields");
        const feedback = document.getElementById("productAddModalFeedback");
        if (!fields) return;

        const product = readProductManagementCard(fields);
        const validationMessage = validateProductManagementProducts(adminProductCatalog.concat(product), product);
        if (validationMessage) {
          if (feedback) {
            feedback.className = "product-management-feedback error";
            feedback.innerText = validationMessage;
          }
          return;
        }

        const saved = await saveProductWithSelectedImage(fields, () => {
          product.imageUrl = readProductManagementCard(fields).imageUrl;
          return saveProductManagementPayload({ products: applyAdminProductAutoSort(adminProductCatalog.concat(product)) });
        });
        if (saved) modal?.classList.remove("open");
      }

      function readProductManagementCard(card) {
        const getValue = (field) =>
          String(
            card.querySelector(`[data-product-field="${field}"]`)?.value || "",
          ).trim();
        const cardProductId = String(
          card?.dataset?.productId ||
            card?.closest?.(".product-admin-card")?.dataset?.productId ||
            "",
        ).trim();
        const existingProduct = cardProductId
          ? adminProductCatalog.find(
              (product) => String(product.id || "") === cardProductId,
            )
          : null;
        const stockText = card.querySelector('[data-product-field="stock"]')?getValue("stock"):String(existingProduct?.stock??'');
        const stock =
          stockText === ""
            ? null
            : Number.isSafeInteger(Number(stockText))
              ? Number(stockText)
              : NaN;
        const reservedStockText = card.querySelector('[data-product-field="adminReservedStock"]')?getValue("adminReservedStock"):String(existingProduct?.adminReservedStock??0);
        const adminReservedStock =
          stock === null
            ? 0
            : Number.isInteger(Number(reservedStockText)) &&
                Number(reservedStockText) >= 0
              ? Number(reservedStockText)
              : NaN;
        const status = normalizeAdminProductStatus(getValue("status"));

        return {
          id: String(existingProduct?.id || ""),
          code: normalizeAdminProductCode(existingProduct?.code || ""),
          variety: getValue("variety") || existingProduct?.variety || '',
          category: normalizeAdminProductCategory(getValue("category")),
          grade: getValue("variety") === "日本蜜柑" ? getValue("count") : getValue("grade") || existingProduct?.grade || '',
          count: card.querySelector('[data-product-field="count"]')?.dataset?.countUnit === "fruit" ? `${getValue("count")}顆` : getValue("count"),
          shippingRule: getValue("shippingRule"),
          productSeries: getValue("productSeries"),
          imageUrl: getValue("imageUrl"),
          includesIndividualPackaging: existingProduct?.includesIndividualPackaging === true,
          inventoryUnit: existingProduct?.inventoryUnit || "box",
          price: Number(getValue("price")),
          stock,
          adminReservedStock,
          active: status === "上架",
          status,
          sortOrder: 0,
        };
      }

      function validateProductManagementProducts(products, newProduct = null) {
        const seenIds = new Set();
        const seenCodes = new Set();
        for (const product of products) {
          const requiredStrings = [
            product.variety,
            product.category,
            product.grade,
            product.count,
          ];
          if (['牛奶梨','蔗香梨'].includes(product.variety) && (!/^\d+顆$/.test(product.count) || !Number.isSafeInteger(Number(product.count.slice(0,-1))) || Number(product.count.slice(0,-1)) < 1)) return '每盒顆數需為 1 以上的整數。';
          if (requiredStrings.some((value) => !String(value || "").trim())) {
            return "請填寫完整的商品規格。";
          }
          const isNew = product === newProduct;
          if (!isNew && (!product.id || !product.code)) return "商品識別資料不完整，請重新整理。";
          if (parseGroupShippingRule(getAdminProductShippingRule(product)) && product.status!=="停售" && !isGroupShippingReady(parseGroupShippingRule(product.shippingRule).shipping)) return "群組運費尚未設定完整，請先以停售儲存。";
          if (!parseGroupShippingRule(getAdminProductShippingRule(product)) && !["standard_3", "half_6", "full_1"].includes(getAdminProductShippingRule(product))) return "請選擇有效的運費規則。";
          if (product.variety === "日本蜜柑" && !["禮盒版", "Ｑ版", "火燒柑"].includes(product.productSeries)) return "請選擇日本蜜柑的商品系列。";
          if (isNew && product.variety === "日本蜜柑" && !getAvailableMikanPackagingOptions(product.count).includes(product.productSeries)) {
            return "這個斤數的包裝已存在，請在原商品卡更新照片，或選擇其他包裝。";
          }
          if (String(product.imageUrl || "").length > 1000 || (product.imageUrl && !String(product.imageUrl).startsWith("https://"))) return "商品照片網址格式無效，請重新上傳。";
          if (!Number.isInteger(product.price) || product.price <= 0) {
            return "價格需為正整數。";
          }
          if (
            product.stock !== null &&
            !Number.isSafeInteger(product.stock)
          ) {
            return "庫存需為整數；負數代表超賣，留空代表未控管。";
          }
          if (
            !Number.isInteger(product.adminReservedStock) ||
            product.adminReservedStock < 0 ||
            (product.stock === null && product.adminReservedStock !== 0)
          ) {
            return "保留給後台的庫存需為 0 以上整數；不限量商品請填 0。";
          }
          if ((!isNew && seenIds.has(product.id)) || (!isNew && seenCodes.has(product.code))) {
            return "id 和 code 不可重複。";
          }
          if (!isNew) { seenIds.add(product.id); seenCodes.add(product.code); }
        }
        return "";
      }

      function getProductManagementProductsWithCard(card, nextProduct) {
        const cardProductId = card?.dataset.productId || "";
        const existingProducts = adminProductCatalog.filter(
          (product) => product.id !== cardProductId,
        );
        return applyAdminProductAutoSort(existingProducts.concat(nextProduct));
      }

      async function saveProductManagementCard(button) {
        const card = button?.closest(".product-admin-card");
        if (!card) return;
        const product = readProductManagementCard(card);
        const products = getProductManagementProductsWithCard(card, product);
        const validationMessage = validateProductManagementProducts(products);
        if (validationMessage) {
          setProductManagementFeedback(validationMessage, "error");
          return;
        }

        const before = card.productEditBase || adminProductCatalog.find(p => p.id === product.id);
        if (!before) return;
        await saveProductWithSelectedImage(card, () => {
          product.imageUrl = readProductManagementCard(card).imageUrl;
          return saveProductManagementPayload({productId:product.id,changes:productManagementChanges(before, product).filter(change => card.dataset.shared !== 'true' || change.field !== 'adminReservedStock')});
        });
      }

      async function stopProductGroup(variety) {
        if (productUiHasDraft() || readPendingProductSave()) {
          setProductManagementFeedback("請先完成或取消目前的商品編輯，再將群組停售。", "error");
          return false;
        }
        const affected = adminProductCatalog.filter(product =>
          product.variety === variety && normalizeAdminProductStatus(product.status) !== "停售");
        if (!affected.length) return false;
        if (!await confirmProductSetting(`將「${variety}」的 ${affected.length} 項商品全部設為停售？`)) return false;
        if (productUiHasDraft() || readPendingProductSave()) {
          setProductManagementFeedback("請先完成目前的商品編輯，再將群組停售。", "error");
          return false;
        }

        const products = adminProductCatalog.map(product =>
          product.variety === variety && normalizeAdminProductStatus(product.status) !== "停售"
            ? { ...product, status: "停售" }
            : product);
        const saved = await saveProductManagementPayload({ products });
        if (saved) setProductManagementFeedback(`已將「${variety}」的 ${affected.length} 項商品設為停售。`, "success");
        return saved;
      }

      async function deactivateProductManagementCard(productId) {
        const product = adminProductCatalog.find(p => p.id === productId);
        if (!product) return;
        await saveProductManagementPayload({productId,changes:productManagementChanges(product,{...product,status:'停售'})});
      }

      const PRODUCT_MANAGEMENT_PATCH_FIELDS = ['price','adminReservedStock','status','shippingRule','productSeries','imageUrl','includesIndividualPackaging'];
      const PRODUCT_MANAGEMENT_PENDING_KEY = 'sanheyuan:product-save:pending:v1';
      function productManagementChanges(before, after) {
        return PRODUCT_MANAGEMENT_PATCH_FIELDS.filter(field => before[field] !== after[field])
          .map(field => ({field, before:before[field], after:after[field]}));
      }

      function applyConfirmedProductCatalog(result) {
        adminProductCatalog = result.products.slice();
        adminProductCatalogVersion = String(result.catalogVersion || '');
        setAdminProductCatalogState(true, '✅ 管理員商品目錄讀取成功');
        refreshNewOrderProductOptions();
        updateNewOrderAmountPreview();
      }

      function readPendingProductSave() {
        const raw = sessionStorage.getItem(PRODUCT_MANAGEMENT_PENDING_KEY);
        if (!raw) return null;
        const pending = JSON.parse(raw);
        if (!pending || !pending.requestKey || !pending.productId || !Array.isArray(pending.changes)) throw new Error('PRODUCT_SAVE_LOCAL_STATE_INVALID');
        return pending;
      }

      async function readProductSaveResult(pending, token, measurement) {
        const response = await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
          method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'},
          body:JSON.stringify({action:'adminReadProductSaveResult',requestKey:pending.requestKey,adminSessionToken:token,diagnosticRequestId:measurement?.requestId})
        }, 20000);
        const result = await response.json();
        if (!response.ok || result?.ok !== true || result.action !== 'adminReadProductSaveResult' || result.requestKey !== pending.requestKey) throw new Error('PRODUCT_SAVE_UNCONFIRMED');
        return result;
      }

      function finishProductFieldSave(pending, result, sameDraft, measurement) {
        if (!['committed','rejected','review_required'].includes(result.state)) {
          setProductManagementFeedback('尚在確認儲存結果，修改內容已保留；再次按儲存會查詢原操作，不會重複送出。', 'error');
          return false;
        }
        if (!Array.isArray(result.products) || !result.catalogVersion) throw new Error('PRODUCT_SAVE_UNCONFIRMED');
        if (sameDraft && result.state === 'committed') {
          if (measurement) measurement.confirmed = true;
          window.AdminDiagnostics?.markFlow?.(measurement?.flow, "save_confirmed", { requestId: measurement?.requestId });
        }
        sessionStorage.removeItem(PRODUCT_MANAGEMENT_PENDING_KEY);
        applyConfirmedProductCatalog(result);
        if (result.state === 'committed') {
          setProductManagementFeedback(sameDraft ? '✅ 已確認商品修改儲存成功' : '✅ 上一筆修改已確認成功；目前修改仍保留，請再按儲存送出。', 'success');
          return sameDraft;
        }
        const fieldNames={price:'售價',adminReservedStock:'B級預留量',status:'販售狀態',shippingRule:'運費規則',productSeries:'系列',imageUrl:'照片',includesIndividualPackaging:'獨立包裝'};
        const conflicts = Array.isArray(result.conflicts) ? result.conflicts : [];
        for (const card of document.querySelectorAll('.product-admin-card.editing')) {
          if (!card.productEditBase) continue;
          // Only conflicting fields are rebased for an explicit second save.
          // Unchanged draft fields must not overwrite another operator's edits.
          conflicts.filter(c=>(c.productId||pending.productId)===card.dataset.productId).forEach(c => { card.productEditBase[c.field]=c.current; if(c.field==='adminReservedStock' && card.closest('.product-grade-family'))card.closest('.product-grade-family').gradeReserveBase=c.current; });
        }
        for (const family of document.querySelectorAll('.product-grade-family.editing')) {
          const conflict = conflicts.find(c => (c.productId || pending.productId) === family.dataset.productId && c.field === 'adminReservedStock');
          if (conflict) family.gradeReserveBase = conflict.current;
        }
        setProductManagementFeedback(conflicts.length
          ? (result.state==='review_required' ? '前次儲存結果無法完整確認，目前狀態如下：' : '未儲存：') + conflicts.map(c => `${fieldNames[c.field] || c.field}已改為「${c.current}」，你的修改為「${c.requested}」`).join('；') + '。輸入已保留，確認仍要套用後再按儲存。'
          : '本次未儲存，輸入已保留。錯誤：' + String(result.error || 'PRODUCT_SAVE_REJECTED'), 'error');
        return false;
      }

      async function performProductFieldSave(plan, measurement) {
        const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || '').trim();
        if (!token) { setProductManagementFeedback('登入已過期，修改內容會保留；請恢復登入後再儲存。','error'); return false; }
        let pending;
        const signature = value => JSON.stringify({productId:value.productId,changes:value.changes});
        try {
          pending = readPendingProductSave();
          if (pending) {
            setProductManagementFeedback('正在核對上一筆儲存結果…');
            const checked = await readProductSaveResult(pending,token,measurement);
            const sameDraft = signature(pending)===signature(plan);
            if (checked.state !== 'not_found' || !sameDraft) return finishProductFieldSave(pending,checked,sameDraft,measurement);
            // An explicit retry after readback may resend only this same durable
            // key. If the delayed original arrives later, the server deduplicates.
          } else {
            if (!plan.changes.length) { setProductManagementFeedback('商品內容沒有變更。'); return false; }
            pending = {...plan,inventoryPolicyVersion:3,requestKey:createAdminInventoryRequestKey().replace(/^inventory_/, 'product_')};
            sessionStorage.setItem(PRODUCT_MANAGEMENT_PENDING_KEY, JSON.stringify(pending));
          }
          setProductManagementFeedback('儲存中…');
          let result;
          try {
            const response = await fetchWithTimeout(GAS_ORDERS_API_URL, {
              method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
              body:JSON.stringify({...pending,action:'adminUpdateProductFields',adminSessionToken:token,diagnosticRequestId:measurement?.requestId})
            },20000,true);
            result = await response.json();
            if (!response.ok || result?.ok !== true || result.action !== 'adminUpdateProductFields' || result.requestKey !== pending.requestKey) {
              if (result?.action==='adminUpdateProductFields' && ['ADMIN_SESSION_REQUIRED','REQUEST_INVALID','PRODUCT_MANAGEMENT_UPDATE_BUSY','INVENTORY_CLIENT_REFRESH_REQUIRED'].includes(result.error)) {
                sessionStorage.removeItem(PRODUCT_MANAGEMENT_PENDING_KEY);
                setProductManagementFeedback(result.error==='PRODUCT_MANAGEMENT_UPDATE_BUSY' ? '目前另一筆操作尚未完成，本次沒有送入儲存；輸入已保留。' : '本次未儲存，輸入已保留。錯誤：'+result.error,'error');
                return false;
              }
              throw new Error('PRODUCT_SAVE_UNCONFIRMED');
            }
          } catch (error) {
            setProductManagementFeedback('回覆中斷，正在核對儲存結果；請保留此頁…');
            result = await readProductSaveResult(pending,token,measurement);
          }
          return finishProductFieldSave(pending,result,true,measurement);
        } catch (error) {
          setProductManagementFeedback(measurement?.confirmed
            ? '商品已儲存，畫面更新未完成；請重新讀取商品確認。'
            : '尚未確認儲存結果，修改內容已保留；再次按儲存會先核對原操作。','error');
          return false;
        }
      }

      let productManagementSaveInFlight = false;
      async function saveProductManagementPayload(payloadPatch) {
        // A second click must not send another catalog write or report another
        // form's save as successful. Keep the first operation's feedback intact.
        if (productManagementSaveInFlight) return false;
        productManagementSaveInFlight = true;
        const productFlow = window.AdminDiagnostics?.beginFlow?.("save");
        const productMeasurement = {
          flow: productFlow,
          requestId: productFlow ? (payloadPatch.productId && Array.isArray(payloadPatch.changes)
            ? "adminUpdateProductFields_" : "adminUpdateProductManagement_") + productFlow.flowId.replace(/-/g, "") : undefined,
          confirmed: false,
        };
        window.AdminDiagnostics?.bindRequestToFlow?.(productMeasurement?.requestId, productFlow);
        adminProductCatalogMutationEpoch++;
        let controls = [];
        let saved = false;
        let productFailureCode = "UNCONFIRMED";
        try {
          controls = [...document.querySelectorAll(
            '#product-page-section button, #product-page-section input, #product-page-section select, #product-page-section textarea, #productAddModal button, #productAddModal input, #productAddModal select, #productAddModal textarea'
          )].map(element => ({ element, disabled: element.disabled }));
          controls.forEach(({element}) => { element.disabled = true; });
          saved = payloadPatch.productId && Array.isArray(payloadPatch.changes)
            ? await performProductFieldSave(payloadPatch, productMeasurement)
            : await performProductManagementSave(payloadPatch, productMeasurement);
          return saved;
        } finally {
          productManagementSaveInFlight = false;
          adminProductCatalogMutationEpoch++;
          try {
            let restoreError;
            controls.forEach(({element, disabled}) => {
              try { element.disabled = disabled; } catch (error) { restoreError ||= error; }
            });
            if (restoreError) throw restoreError;
            if (saved) {
              for(const family of document.querySelectorAll('.product-grade-family.editing')){
                if(family.dataset.productId!==payloadPatch.productId)continue;
                family.classList.remove('editing');
                family.querySelectorAll('.product-admin-card').forEach(card=>card.classList.remove('editing'));
              }
              for (const card of document.querySelectorAll('.product-admin-card.editing')) {
                if (card.dataset.productId === payloadPatch.productId) card.classList.remove('editing');
              }
              renderProductManagement();
              window.AdminDiagnostics?.markFlow?.(productFlow, "ui_updated");
            }
          } catch (error) {
            saved = false;
            productFailureCode = "SAVE_UI_UPDATE_FAILED";
            setProductManagementFeedback(productMeasurement.confirmed
              ? "商品已儲存，畫面更新未完成；請重新讀取商品確認。"
              : "畫面操作控制更新未完成；輸入已保留，請重新讀取商品後再試。", "error");
            throw error;
          } finally {
            window.AdminDiagnostics?.finishFlow?.(productFlow, {
              outcome: saved ? "success" : "failure",
              code: saved ? "OK" : productMeasurement?.confirmed ? "SAVE_UI_UPDATE_FAILED" : productFailureCode,
            });
          }
        }
      }

      async function performProductManagementSave(payloadPatch, measurement) {
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();

        if (!adminSessionToken) {
          setProductManagementFeedback(
            "登入已過期，請重新登入 LINE。",
            "error",
          );
          return false;
        }

        setProductManagementFeedback("儲存中...");

        try {
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: {
              "Content-Type": "text/plain;charset=utf-8",
            },
            body: JSON.stringify({
              action: "adminUpdateProductManagement",
              inventoryPolicyVersion: 3,
              diagnosticRequestId: measurement?.requestId,
              adminSessionToken,
              catalogVersion: adminProductCatalogVersion,
              ...payloadPatch,
            }),
          });
          const result = await response.json();

          if (
            !response.ok ||
            result?.ok !== true ||
            result?.action !== "adminUpdateProductManagement" ||
            ((payloadPatch.variantFamily || payloadPatch.variantGroup) && result.variantFamilySaved !== true) ||
            !Array.isArray(result.products)
          ) {
            throw new Error(result?.error || "PRODUCT_MANAGEMENT_SAVE_FAILED");
          }

          if (measurement) measurement.confirmed = true;
          window.AdminDiagnostics?.markFlow?.(measurement?.flow, "save_confirmed", { requestId: measurement?.requestId });
          adminProductCatalog = result.products.slice();
          adminProductCatalogVersion = String(result.catalogVersion || "");
          adminSiteSettings = {
            ...adminSiteSettings,
            ...(result.siteSettings || {}),
          };
          setAdminProductCatalogState(true, "✅ 管理員商品目錄讀取成功");
          setProductManagementFeedback("✅ 已儲存商品管理設定", "success");
          renderProductManagement();
          refreshNewOrderProductOptions();
          updateNewOrderAmountPreview();
          return true;
        } catch (error) {
          console.error("商品管理儲存失敗", error);
          setProductManagementFeedback(
            measurement?.confirmed
              ? "商品已儲存，畫面更新未完成；請重新讀取商品確認。"
              : error.message === "PRODUCT_CATALOG_STALE"
              ? "商品資料版本已變更，尚未確認這次修改；請保留目前內容，先核對最新商品資料。"
              : error.message === "PRODUCT_STOCK_SEPARATE_ACTION_REQUIRED"
                ? "庫存請使用商品卡內的「設定首批庫存／＋補貨／盤點修正」。"
              : error.message === "PRODUCT_MANAGEMENT_UPDATE_BUSY"
                ? "目前有訂單或庫存正在更新，請稍後再試。"
                : "尚未確認儲存結果；目前輸入已保留，請先核對商品資料，避免重複儲存。",
            "error",
          );
          return false;
        }
      }

      function getActiveAdminProducts() {
        return adminProductCatalog
          .filter((product) => isAdminProductAvailableForOrderOption(product))
          .sort(compareAdminProductsForOrderOptions);
      }

      function getDefaultAdminProduct() {
        return getActiveAdminProducts()[0] || null;
      }

      function buildAdminProductOptionsHtml(selectedCode = "", preserveExisting = true, groupOrder = false) {
        const products = getActiveAdminProducts().filter(p => !groupOrder || p.shippingRule !== 'with_main');
        const selectedExistingProduct = getProductByCode(selectedCode);
        let unavailable = "";
        if (preserveExisting && selectedCode && (!selectedExistingProduct || (groupOrder && selectedExistingProduct.shippingRule === "with_main"))) {
          const label = selectedExistingProduct ? "原隨寄品不適用團單" : "找不到原商品";
          unavailable = `<option value="${escapeHtml(selectedCode)}" selected disabled>${label}｜${escapeHtml(selectedCode)}</option>`;
        } else if (
          preserveExisting && selectedExistingProduct &&
          !products.some((product) => product.code === selectedExistingProduct.code)
        ) {
          products.unshift(selectedExistingProduct);
        }
        const selectedProduct = unavailable ? null : products.some(
          (product) => product.code === selectedExistingProduct?.code,
        )
          ? selectedExistingProduct.code
          : products[0]?.code || "";

        return unavailable + products
          .map(
            (product) =>
              `<option value="${escapeHtml(product.code)}" ${product.code === selectedProduct ? "selected" : ""}>${escapeHtml(catalogOptionText_(product))}${isAdminProductSellable(product) ? "" : "｜已停售（僅可保留或減量）"}</option>`,
          )
          .join("");
      }

      function setAdminProductCatalogState(ready, message, isError = false) {
        adminProductsReady = ready === true;
        const trigger = document.querySelector(".btn-add-order-trigger");
        const status = document.getElementById("adminProductCatalogStatus");

        if (trigger) {
          trigger.disabled = adminProductCatalogLoadPromise !== null;
          trigger.setAttribute("aria-disabled", trigger.disabled ? "true" : "false");
          trigger.title = adminProductsReady ? "" : "開啟新增訂單時會讀取最新商品。";
        }

        if (status) {
          status.className = `gas-test-status${isError ? " error" : ""}`;
          status.innerText = isError ? message : "";
        }
        if (ready === true) refreshAdminContentProductOptions();
        if (isError) setAdminStatusPanelVisible(true);
      }

      let adminCreateGroupsReady = false;
      let adminCreateGroupsRefreshing = false;

      function getNewOrderGroupId() {
        return GROUP_ORDERS_ENABLED ? String(document.getElementById("new-group-order")?.value || "") : "";
      }

      function getNewOrderGroupPaymentState(group) {
        const children = (group?.children || []).filter(child => !child.cancelled);
        return children.length && children.every(child => child.paymentStatus === "已付款") ? "bank_paid" : "bank_unpaid";
      }

      function renderNewOrderGroupChoices(selectedId = getNewOrderGroupId()) {
        const select = document.getElementById("new-group-order");
        if (!select) return;
        const available = adminGroupOrders.filter(group => !group.seasonReadOnly && group.status === "open");
        select.innerHTML = '<option value="">一般訂單</option>' + available.map(group => {
          const remaining = (group.items || []).reduce((sum, item) => sum + Number(item.remainingQty || 0), 0);
          return `<option value="${escapeHtml(group.groupOrderId)}">${escapeHtml(group.groupName)}｜剩餘 ${remaining} 盒</option>`;
        }).join("");
        if (selectedId && !available.some(group => group.groupOrderId === selectedId)) {
          select.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(selectedId)}" disabled>原團體已結束或無法讀取，請重新選擇</option>`);
        }
        select.value = selectedId;
        const pending = loadPendingAdminGroupCreateRequest();
        select.disabled = adminCreateGroupsRefreshing || pending?.action === "adminCreateGroupOrderChild";
      }

      async function refreshNewOrderGroups(selectedId = getNewOrderGroupId()) {
        if (!GROUP_ORDERS_ENABLED || adminCreateGroupsRefreshing) return false;
        adminCreateGroupsRefreshing = true;
        adminCreateGroupsReady = false;
        renderNewOrderGroupChoices(selectedId);
        try {
          const groups = await fetchAdminGroupOrders();
          adminCreateGroupsReady = Array.isArray(groups);
          if (adminCreateGroupsReady) renderNewOrderGroupChoices(selectedId);
          return adminCreateGroupsReady;
        } finally {
          adminCreateGroupsRefreshing = false;
          renderNewOrderGroupChoices(selectedId);
          syncNewOrderGroupContext();
          refreshNewOrderProductOptions();
          updateNewOrderAmountPreview();
        }
      }

      function syncNewOrderGroupContext(fillBuyer = false) {
        const id = getNewOrderGroupId();
        const group = getGroupOrderById(id);
        const payment = document.getElementById("new-payment-method");
        if (payment) {
          payment.disabled = !!id;
          if (id) payment.value = getNewOrderGroupPaymentState(group);
        }
        for (const field of ["admin-sync-customer-profile", "new-oa-text-order-marker"]) {
          const input = document.getElementById(field);
          if (input) {
            input.disabled = !!id;
            const wrap = input.closest(field === "admin-sync-customer-profile" ? "label" : ".form-group");
            if (wrap) wrap.hidden = !!id;
          }
        }
        const hint = document.getElementById("new-group-order-hint");
        if (hint) hint.textContent = id
          ? !adminCreateGroupsReady ? "團體資料尚未確認，請重新讀取團體後再送出。"
            : !group || group.status !== "open" ? "這個團體目前無法新增收件人。"
            : `${group.groupName}｜僅分配母單已預留商品，不重複扣庫存。付款依母單狀態鎖定，實際狀態由送出時確認。`
          : "一般訂單直接扣庫存；選擇團體後，改從母單預留額度分配。";
        const title = document.getElementById("new-order-items-title");
        if (title) title.textContent = id ? "四、本收件人商品（母單剩餘可分配）" : "四、商品內容";
        if (fillBuyer && group) {
          document.getElementById("new-sender-name").value = group.buyerName || "";
          document.getElementById("new-sender-phone").value = group.buyerPhone || "";
          document.getElementById("new-sender-same-as-recipient").checked = false;
        }
      }

      function changeNewOrderGroup() {
        syncNewOrderGroupContext(true);
        const submitButton = document.getElementById("new-order-submit");
        if (adminProductsReady && submitButton && !submitButton.disabled) submitButton.innerText = getNewOrderGroupId() ? "建立收件子單" : "建立訂單";
        resetModalProductRows();
        updateNewOrderAmountPreview();
        persistAdminCreateDraft();
      }

      function buildNewOrderProductOptionsHtml(selectedCode = "") {
        const id = getNewOrderGroupId();
        if (!id) return buildAdminProductOptionsHtml(selectedCode, false);
        const group = getGroupOrderById(id);
        const items = group?.status === "open" ? group.items || [] : [];
        const options = items.filter(item => Number(item.remainingQty) > 0).map(item => {
          const product = getProductByCode(item.code);
          if (!product || product.shippingRule === "with_main") return "";
          const label = [product.variety, product.productSeries, product.grade, product.count].filter(Boolean).join(" ");
          return `<option value="${escapeHtml(item.code)}" ${normalizeAdminProductCode(item.code) === normalizeAdminProductCode(selectedCode) ? "selected" : ""}>${escapeHtml(label || item.code)}｜$${escapeHtml(product.price)}｜剩餘可分配 ${Number(item.remainingQty)} 盒</option>`;
        }).filter(Boolean);
        return options.length ? options.join("") : '<option value="" disabled selected>母單目前沒有可分配商品</option>';
      }

      function updateNewOrderGroupQuantityLimits() {
        const id = getNewOrderGroupId();
        const group = getGroupOrderById(id);
        document.querySelectorAll("#modal-product-list .product-edit-row").forEach(row => {
          const code = row.querySelector(".modal-spec-select")?.value;
          const qty = row.querySelector(".modal-qty-input");
          if (!qty) return;
          const item = group?.items?.find(item => normalizeAdminProductCode(item.code) === normalizeAdminProductCode(code));
          if (id) qty.max = String(item?.remainingQty || 0);
          else qty.removeAttribute("max");
        });
      }

      function restorePendingGroupChildForm() {
        const pending = loadPendingAdminGroupCreateRequest();
        if (pending?.action !== "adminCreateGroupOrderChild") return;
        const p = pending.payload;
        renderNewOrderGroupChoices(p.groupOrderId);
        const fields = {"new-name":"recipientName", "new-phone":"recipientPhone", "new-address":"recipientAddress", "new-sender-name":"buyerName", "new-sender-phone":"buyerPhone", "new-expected-shipping-date":"expectedShippingDate", "new-delivery-time-slot":"deliveryTimeSlot", "new-discount-amount":"discountAmount", "new-discount-reason":"discountReason", "new-note":"customerNote", "new-admin-note":"adminNote"};
        for (const [id, key] of Object.entries(fields)) document.getElementById(id).value = String(p[key] ?? "");
        restoreAdminCreateDraftItems({items:p.items});
        document.getElementById("new-order-submit").formNoValidate = true;
        document.getElementById("new-order-feedback").textContent = "上一筆團體子單結果尚未確認；再次送出會核對同一筆，不會重複建立。";
      }

      function refreshNewOrderProductOptions() {
        const rows = [...document.querySelectorAll("#modal-product-list .product-edit-row")];
        if (!rows.length) { resetModalProductRows(); return; }
        for (const row of rows) {
          const select = row.querySelector(".modal-spec-select");
          if (!select) continue;
          const code = select.value;
          select.innerHTML = buildNewOrderProductOptionsHtml(code);
          if ([...select.options].some(option => option.value === code)) select.value = code;
          else {
            // Never silently switch a removed product in an unfinished order.
            const option = document.createElement("option");
            option.value = "";
            option.textContent = "原商品已無法訂購，請重新選擇";
            option.disabled = true;
            option.selected = true;
            select.prepend(option);
          }
        }
      }

      function resetModalProductRows() {
        const list = document.getElementById("modal-product-list");
        if (!list) return;
        list.innerHTML = "";
        addModalProductRow();
      }

      function normalizeMoney(value) {
        const amount = parseInt(String(value ?? "0").replace(/,/g, ""), 10);
        return Number.isFinite(amount) && amount > 0 ? amount : 0;
      }

      function formatMoney(value) {
        return String(Math.max(normalizeMoney(value), 0));
      }

      function getProductByCode(code) {
        const normalizedCode = normalizeAdminProductCode(code);
        return (
          adminProductCatalog.find(
            (product) =>
              normalizeAdminProductCode(product.code) === normalizedCode,
          ) || null
        );
      }

      function normalizeAdminProductCode(code) {
        return String(code ?? "")
          .replace(/\s+/g, "")
          .toUpperCase();
      }

      function parsePositiveIntegerQuantity(value) {
        if (typeof value !== "number" && typeof value !== "string") return null;
        const text = String(value).trim();
        if (!/^\d+$/.test(text)) return null;
        const qty = Number(text);
        return Number.isInteger(qty) && qty > 0 ? qty : null;
      }

      function getProductById(productId) {
        return (
          adminProductCatalog.find((product) => product.id === productId) ||
          null
        );
      }

      function normalizeOrderItem(item) {
        const code = item.productCode || item.code || item.spec || "";
        const product = getProductByCode(code);

        if (!product) return null;

        const qty = parsePositiveIntegerQuantity(item.qty);
        if (qty === null) return null;

        return {
          productId: product.id,
          productCode: product.code,
          productName: getAdminProductDisplayName(product),
          weight: "",
          count: product.count,
          category: normalizeAdminProductCategory(product.category),
          shippingRule: getAdminProductShippingRule(product),
          shippingProfile:variantProfile(product.variety),
          variety: product.variety,
          unitPrice: product.price,
          qty,
        };
      }

      function isOffshoreShippingAddress(address) {
        const text = String(address || "");
        return OFFSHORE_SHIPPING_KEYWORDS.some((keyword) =>
          text.includes(keyword),
        );
      }

      function calculateShippingFeeByAddress(shippingUnits, address) {
        if (!shippingUnits || shippingUnits <= 0) return 0;

        const fullGroups = Math.floor(shippingUnits / 3);
        const remainder = shippingUnits - fullGroups * 3;

        if (isOffshoreShippingAddress(address)) {
          const remainderFee =
            remainder === 0 ? 0 : remainder <= 1 ? 300 : 350;
          return fullGroups * 400 + remainderFee;
        }

        if (remainder === 0) return 0;
        return remainder <= 1 ? 150 : 250;
      }

      function hasIncompleteAdminTwoPieceSelection(items) {
        const twoPieceBoxes = (Array.isArray(items) ? items : []).reduce(
          (sum, item) => {
            const product = getProductByCode(item?.code || item?.productCode);
            return (
              sum +
              (product &&
              normalizeAdminProductCategory(product.category) === "兩粒禮盒"
                ? Number(item?.qty || 0)
                : 0)
            );
          },
          0,
        );
        return twoPieceBoxes > 0 && twoPieceBoxes % 2 !== 0;
      }

      function calculateOrderAmount(
        items,
        paymentMethod,
        discountAmount = 0,
        address = "",
      ) {
        if (!adminProductsReady) {
          return {
            items: [],
            subtotal: 0,
            totalBoxes: 0,
            shippingFee: 0,
            codFee: 0,
            originalTotal: 0,
            discount: 0,
            finalTotal: 0,
            valid: false,
          };
        }

        const normalizedItems = Array.isArray(items)
          ? items.map(normalizeOrderItem)
          : [];
        const hasInvalidProduct = normalizedItems.some((item) => !item);

        if (hasInvalidProduct) {
          return {
            items: [],
            subtotal: 0,
            totalBoxes: 0,
            shippingFee: 0,
            codFee: 0,
            originalTotal: 0,
            discount: 0,
            finalTotal: 0,
            valid: false,
          };
        }

        const subtotal = normalizedItems.reduce((sum, item) => {
          return sum + item.unitPrice * item.qty;
        }, 0);

        const totalBoxes = normalizedItems.reduce((sum, item) => {
          return sum + item.qty;
        }, 0);

        const shippingUnits = normalizedItems.reduce((sum, item) => {
          return (
            sum +
            item.qty * shippingRuleUnits(getAdminProductShippingRule(item))
          );
        }, 0);
        let shippingFee;
        try { shippingFee=calculateSeasonalShipping(normalizedItems,isOffshoreShippingAddress(address),units=>calculateShippingFeeByAddress(units,address),adminSiteSettings.seasonalShippingRates); }
        catch(error){return {items:normalizedItems,subtotal,totalBoxes,shippingFee:null,codFee:0,originalTotal:null,discount:0,finalTotal:null,valid:false,shippingError:error.message};}
        const codFee =
          paymentMethod === "貨到付款" ||
          paymentMethod === "銀行轉帳＋追加款貨到付款"
            ? 30
            : 0;
        const originalTotal = subtotal + shippingFee + codFee;
        const discount = normalizeMoney(discountAmount);
        const finalTotal = Math.max(originalTotal - discount, 0);

        return {
          items: normalizedItems,
          subtotal,
          totalBoxes,
          shippingFee,
          codFee,
          originalTotal,
          discount,
          finalTotal,
          valid: true,
        };
      }

      function formatOperationTime(date = new Date()) {
        const pad = (num) => String(num).padStart(2, "0");
        return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
      }

      function setAdminRefreshState(isRefreshing, message) {
        const button = document.getElementById("adminRefreshOrdersBtn");
        const meta = document.getElementById("adminRefreshMeta");
        if (button) {
          button.disabled =
            !!isRefreshing || button.dataset.syncReady !== "true";
          button.setAttribute("aria-disabled", String(button.disabled));
          button.innerText = isRefreshing ? "同步中..." : "同步最新訂單";
        }
        if (meta && message) {
          meta.innerText = message;
        }
      }

      function initializeAdminManualRefreshControl() {
        const button = document.getElementById("adminRefreshOrdersBtn");
        if (!button || button.dataset.syncReady === "true") return;
        button.dataset.syncReady = "true";
        button.addEventListener("click", () => {
          void refreshAdminOrdersManually();
        });
        button.disabled = false;
        button.setAttribute("aria-disabled", "false");
        button.innerText = "同步最新訂單";
      }

      function updateAdminRefreshMeta(date = new Date(), syncedCount = null) {
        adminLastSyncAt = Date.now();
        if (adminLiveSyncInitialized && !adminLiveSyncRunning) scheduleAdminLiveOrderSync();
        const countMessage = Number.isFinite(syncedCount)
          ? `｜同步 ${Math.max(0, syncedCount)} 筆`
          : "";
        setAdminRefreshState(
          false,
          `最後更新：${formatOperationTime(date)}${countMessage}`,
        );
      }

      function hasBlockingAdminRefreshWork() {
        if (adminBatchProcessing || adminCreateOrderSubmitting) return true;
        return !!document.querySelector(
          [
            '.card[data-content-editing="true"]',
            '.admin-workflow-editor[data-saving="true"]',
            '.admin-note-editor[data-saving="true"]',
            '.admin-mark-shipped-panel[data-saving="true"]',
            '.card[data-notification-saving="true"]',
          ].join(","),
        );
      }

      function normalizeAdminCardViewMode(mode) {
        const normalized = String(mode || "").trim().toLowerCase();
        return ADMIN_CARD_VIEW_MODES.has(normalized) ? normalized : "full";
      }

      function getSavedAdminCardViewMode() {
        try {
          return normalizeAdminCardViewMode(
            window.localStorage.getItem(ADMIN_CARD_VIEW_MODE_KEY),
          );
        } catch (error) {
          return "full";
        }
      }

      function getAdminCardViewModeLabel(mode) {
        return {
          full: "完整卡片",
          compact: "精簡卡片",
          list: "清單模式",
        }[normalizeAdminCardViewMode(mode)];
      }

      function adminCardHasBlockingWork(card) {
        if (!card) return false;
        return (
          card.dataset.contentEditing === "true" ||
          card.dataset.customerEditing === "true" ||
          !!card.querySelector(
            [
              '.admin-note-editor[data-open="true"]',
              '.admin-list-inline-editor',
              '.admin-workflow-editor[data-saving="true"]',
              '.admin-note-editor[data-saving="true"]',
              '.admin-mark-shipped-panel[data-saving="true"]',
            ].join(","),
          ) ||
          card.dataset.notificationSaving === "true"
        );
      }

      function hasBlockingAdminCardViewSwitchWork() {
        if (adminBatchProcessing || adminCreateOrderSubmitting) return true;
        return [...document.querySelectorAll("#cards-container .card")].some(
          adminCardHasBlockingWork,
        );
      }

      function syncAdminCardExpandButton(card) {
        const button = card?.querySelector(":scope > .admin-card-view-expand");
        if (!button) return;
        const isExpanded = card.classList.contains("is-view-expanded");
        button.setAttribute("aria-expanded", isExpanded ? "true" : "false");
        if (isExpanded) {
          button.innerText = adminCardViewMode === "list" ? "收合" : "收合卡片";
        } else {
          button.innerText = adminCardViewMode === "list" ? "展開" : "展開處理";
        }
      }

      function syncAdminCardListExpandedState(options = {}) {
        const listScroll = document.getElementById("adminCardListScroll");
        if (!listScroll) return false;
        const expandedCard =
          adminCardViewMode === "list"
            ? document.querySelector(
                "#cards-container > .card.is-view-expanded",
              )
            : null;
        const hasExpandedCard = !!expandedCard;
        listScroll.classList.toggle("has-expanded-card", hasExpandedCard);
        if (hasExpandedCard && options.resetHorizontal !== false) {
          listScroll.scrollLeft = 0;
        }
        return hasExpandedCard;
      }

      function rememberAdminCardListPosition(card) {
        const listScroll = document.getElementById("adminCardListScroll");
        if (!card || !listScroll) return;
        card.dataset.listScrollLeft = String(listScroll.scrollLeft || 0);
        card.dataset.listPageScrollY = String(
          window.scrollY || window.pageYOffset || 0,
        );
      }

      function restoreAdminCardListPosition(card) {
        if (!card || adminCardViewMode !== "list") return;
        const listScroll = document.getElementById("adminCardListScroll");
        const savedScrollLeft = Number(card.dataset.listScrollLeft || 0);
        const savedPageScrollY = Number(card.dataset.listPageScrollY || 0);
        delete card.dataset.listScrollLeft;
        delete card.dataset.listPageScrollY;
        const restorePosition = () => {
          if (listScroll) listScroll.scrollLeft = savedScrollLeft;
          window.scrollTo(window.scrollX || 0, savedPageScrollY);
        };
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            restorePosition();
            window.setTimeout(restorePosition, 0);
          });
        });
      }

      function expandAdminCardFromListRow(card, options = {}) {
        if (!card || adminCardViewMode !== "list") return false;
        rememberAdminCardListPosition(card);
        document
          .querySelectorAll("#cards-container > .card.is-view-expanded")
          .forEach((expandedCard) => {
            if (expandedCard !== card) {
              expandedCard.classList.remove("is-view-expanded");
              syncAdminCardExpandButton(expandedCard);
            }
          });
        card.classList.add("is-view-expanded");
        syncAdminCardExpandButton(card);
        syncAdminCardListExpandedState();
        if (options.scroll !== false && window.matchMedia("(max-width: 767px)").matches) {
          window.requestAnimationFrame(() => {
            card.scrollIntoView({ behavior: "smooth", block: "start" });
          });
        }
        return true;
      }

      function handleAdminListRowClick(event, card) {
        if (!card || !['list','compact'].includes(adminCardViewMode)) return false;
        if (event?.target?.closest?.("button, input, select, textarea, a, summary, details, [contenteditable='true']")) return false;
        const expanded = card.classList.contains('is-view-expanded');
        if (!expanded && adminCardViewMode !== 'list') return false;
        if (expanded && !event?.target?.closest?.('.row-top, .main-customer-block, .product-section, .order-note, .discount-badge')) return false;
        const now = Date.now();
        const previousTapAt = Number(card.dataset.listRowTapAt || 0);
        card.dataset.listRowTapAt = String(now);
        if (!previousTapAt || now - previousTapAt > 500) return false;
        delete card.dataset.listRowTapAt;
        event?.preventDefault();
        if (expanded && card.querySelector('.admin-workflow-save:not(:disabled)')) {
          const status = document.getElementById('adminCardViewStatus');
          if (status) status.innerText = '請先儲存或取消目前的修改';
          return false;
        }
        return expanded ? toggleAdminCardViewExpanded(card) : expandAdminCardFromListRow(card);
      }

      function openAdminListQuickEditor(event, card, field) {
        event?.preventDefault();
        event?.stopPropagation();
        if (!card || adminCardViewMode !== 'list' || !['date','payment'].includes(field)) return false;
        const selector = field === 'date' ? '.admin-workflow-date' : '.admin-workflow-payment';
        const input = card.querySelector(selector);
        if (!input || input.disabled) return false;
        const anotherDraft = [...document.querySelectorAll('#cards-container .card')].some(other => other !== card && (adminCardHasBlockingWork(other) || other.querySelector('.admin-workflow-save:not(:disabled)')));
        if (adminBatchProcessing || adminCreateOrderSubmitting || anotherDraft) {
          const status = document.getElementById('adminCardViewStatus');
          if (status) status.innerText = '請先完成或取消目前的編輯／處理';
          return false;
        }
        if (card.querySelector('.admin-list-inline-editor')) return false;
        const editor = input.closest('.admin-workflow-editor');
        if (!editor || adminWorkflowIsDirty(editor) || adminCardHasBlockingWork(card)) return false;
        const placeholder = document.createComment('inline workflow original location');
        editor.before(placeholder);
        const panel = document.createElement('div');
        panel.className = 'admin-list-inline-editor';
        panel.dataset.field = field;
        panel.setAttribute('role','group');
        panel.setAttribute('aria-label',field === 'date' ? '編輯出貨日期' : '編輯付款狀態');
        const cell = card.querySelector(field === 'date' ? '.admin-card-list-date' : '.admin-card-list-payment');
        if (!cell) { placeholder.replaceWith(editor); return false; }
        cell.classList.add('is-inline-editing');
        cell.append(panel);
        panel.append(editor);
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'admin-list-inline-cancel';
        cancel.textContent = '取消';
        cancel.addEventListener('click', event => {
          event.stopPropagation();
          if (editor.dataset.saving === 'true') return;
          input.value = field === 'date' ? editor.dataset.baselineDate || '' : editor.dataset.baselinePayment || '';
          adminWorkflowRefreshDirtyState(editor);
          placeholder.replaceWith(editor);
          panel.remove();
          cell.classList.remove('is-inline-editing');
          card.querySelector(field === 'date' ? '.admin-card-list-date' : '.admin-card-list-payment')?.focus();
        });
        panel.append(cancel);
        input.setAttribute('aria-label',field === 'date' ? '確定出貨日期' : '付款狀態');
        input.focus();
        try { input.showPicker?.(); } catch { /* Focused control remains available when native picker cannot open. */ }
        return true;
      }

      function handleAdminListQuickEditKey(event, card, field) {
        if (!['Enter',' '].includes(event?.key)) return false;
        return openAdminListQuickEditor(event,card,field);
      }

      function getAdminListRequestedShippingLabel({requestedShippingStartDate,requestedShippingEndDate,requestedShippingBatchLabel}) {
        const start = String(requestedShippingStartDate || '').trim();
        const end = String(requestedShippingEndDate || '').trim();
        const shortDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${Number(value.slice(5,7))}/${Number(value.slice(8,10))}` : value;
        if (start && end && start !== end) {
          return start.slice(0,4) === end.slice(0,4) ? `${shortDate(start)}～${shortDate(end)}` : `${start}～${end}`;
        }
        return shortDate(start || end) || String(requestedShippingBatchLabel || '').trim() || '未指定';
      }

      function getAdminListSourceLabel(source,groupOrderId) {
        const value=String(source || '').trim();
        if (String(groupOrderId || '').trim() || value === '團體訂單') return '團體訂單';
        if (['管理端','管理員新增','管理員建單','管理員新增訂單'].includes(value)) return '管理員新增';
        if (/line/i.test(value)) return 'LINE 表單';
        return value || '未註明';
      }

      function getAdminListSourceIdentity(order) {
        const source=String(order?.orderSource || '').trim();
        const isAdmin=['管理端','管理員新增','管理員建單','管理員新增訂單'].includes(source);
        const value=String(isAdmin ? order?.createdBy ?? '' : order?.lineDisplayName ?? '').trim();
        return {name:value || '—',title:(isAdmin ? '建立者：' : 'LINE 名稱：')+(value || (isAdmin ? '未記錄' : '未取得'))};
      }

      function handleAdminListRowKeydown(event, card) {
        if (!event || !["Enter", " "].includes(event.key)) return false;
        event.preventDefault();
        return expandAdminCardFromListRow(card);
      }

      function syncAdminCardViewControls() {
        const container = document.getElementById("cards-container");
        const listHeader = document.getElementById("adminCardListHeader");
        const listScroll = document.getElementById("adminCardListScroll");
        if (container) {
          container.classList.remove(
            "admin-card-view-full",
            "admin-card-view-compact",
            "admin-card-view-list",
          );
          container.classList.add(`admin-card-view-${adminCardViewMode}`);
          container.dataset.cardViewMode = adminCardViewMode;
          container
            .querySelectorAll(":scope > .card")
            .forEach(syncAdminCardExpandButton);
        }
        if (listHeader) {
          listHeader.hidden = adminCardViewMode !== "list";
          listHeader.setAttribute(
            "aria-hidden",
            adminCardViewMode === "list" ? "false" : "true",
          );
        }
        if (listScroll) {
          listScroll.classList.toggle(
            "is-list-mode",
            adminCardViewMode === "list",
          );
        }
        syncAdminCardListExpandedState({ resetHorizontal: false });
        document
          .querySelectorAll("[data-admin-card-view]")
          .forEach((button) => {
            const isActive =
              button.dataset.adminCardView === adminCardViewMode;
            button.classList.toggle("active", isActive);
            button.setAttribute("aria-pressed", isActive ? "true" : "false");
          });
        const status = document.getElementById("adminCardViewStatus");
        if (status) {
          status.classList.remove("is-warning");
          status.innerText = "";
        }
      }

      function setAdminCardViewMode(mode, options = {}) {
        const nextMode = normalizeAdminCardViewMode(mode);
        const status = document.getElementById("adminCardViewStatus");
        if (!options.force && hasBlockingAdminCardViewSwitchWork()) {
          if (status) {
            status.classList.add("is-warning");
            status.innerText = "請先完成或取消目前的編輯／處理";
          }
          return false;
        }
        adminCardViewMode = nextMode;
        document
          .querySelectorAll("#cards-container > .card.is-view-expanded")
          .forEach((card) => card.classList.remove("is-view-expanded"));
        if (options.persist !== false) {
          try {
            window.localStorage.setItem(
              ADMIN_CARD_VIEW_MODE_KEY,
              adminCardViewMode,
            );
          } catch (error) {
            // 瀏覽器封鎖儲存時仍可在本次頁面使用。
          }
        }
        syncAdminCardViewControls();
        return true;
      }

      function initializeAdminCardViewMode() {
        const initialMode = window.matchMedia("(min-width: 768px)").matches
          ? "list"
          : getSavedAdminCardViewMode();
        return setAdminCardViewMode(initialMode, {
          force: true,
          persist: false,
        });
      }

      function toggleAdminCardViewExpanded(card) {
        if (!card || adminCardViewMode === "full") return false;
        if (
          card.classList.contains("is-view-expanded") &&
          adminCardHasBlockingWork(card)
        ) {
          const status = document.getElementById("adminCardViewStatus");
          if (status) {
            status.classList.add("is-warning");
            status.innerText = "請先完成或取消這張訂單的編輯／處理";
          }
          return false;
        }
        const wasExpanded = card.classList.contains("is-view-expanded");
        if (!wasExpanded && adminCardViewMode === "list") {
          rememberAdminCardListPosition(card);
        }
        card.classList.toggle("is-view-expanded");
        syncAdminCardExpandButton(card);
        syncAdminCardListExpandedState();
        if (wasExpanded && adminCardViewMode === "list") {
          restoreAdminCardListPosition(card);
        }
        return true;
      }

      function ensureAdminCardExpandedForEditing(card) {
        if (!card || adminCardViewMode === "full") return;
        card.classList.add("is-view-expanded");
        syncAdminCardExpandButton(card);
        syncAdminCardListExpandedState();
      }

      function setOperationText(card, selector, value) {
        const target = card.querySelector(selector);
        if (target) target.innerText = value;
      }

      function updateOperationMeta(cardId, options = {}) {
        const card = document.getElementById(cardId);
        if (!card) return;
        const nowText = formatOperationTime();
        if (options.modified !== false) {
          setOperationText(card, ".last-editor", currentAdminName);
          setOperationText(card, ".last-edited-at", nowText);
        }
        if (options.notified) {
          setOperationText(card, ".last-notified-at", nowText);
        }
      }

      function getPendingNoticeFields(card) {
        return (card.dataset.pendingNoticeFields || "")
          .split("|")
          .map((field) => field.trim())
          .filter(Boolean);
      }

      function setPendingNoticeFields(card, fields) {
        const uniqueFields = [...new Set(fields.filter(Boolean))];
        card.dataset.pendingNoticeFields = uniqueFields.join("|");
        renderNoticePrompt(card);
        updateNotifyButton();
      }

      function isLineOrder(card) {
        return (
          card?.dataset.canLineNotify === "true" ||
          (card?.dataset.source === "line" &&
            !!(card.dataset.lineUserId || "").trim())
        );
      }

      function getOrderNotificationActionLabel(card) {
        const canLineNotify = isLineOrder(card);
        if (!canLineNotify) return "";
        const notificationType = String(
          card?.dataset.lastNotificationType || "",
        ).trim();
        if (notificationType === "change_notice") {
          return "發送異動通知";
        }
        if (notificationType === "shipment_notice") {
          return "重新發送寄出通知";
        }
        return "重新發送通知";
      }

      function updateNotifyButton() {
        syncBatchSelectionUi();
      }

      function renderNoticePrompt(card) {
        const alertBox = card.querySelector(".order-change-alert");
        const list = card.querySelector(".order-change-list");
        const title = card.querySelector(".order-change-title");
        const button = card.querySelector(".btn-resend-notice");
        if (!alertBox || !list) return;

        const fields = getPendingNoticeFields(card);
        if (!fields.length) {
          alertBox.style.display = "none";
          list.innerHTML = "";
          updateNotifyButton();
          return;
        }

        list.innerHTML = fields
          .map(
            (field) =>
              `<span class="order-change-chip">${escapeHtml(field)}</span>`,
          )
          .join("");
        if (title) {
          title.innerText =
            card.dataset.lastNotificationType === "shipment_notice"
              ? "⚠️ 寄出通知尚未完成"
              : "⚠️ 待處理通知事件";
        }
        if (button) {
          button.hidden = false;
          button.disabled = false;
          button.innerText = getOrderNotificationActionLabel(card);
        }
        alertBox.style.display = "block";
        updateNotifyButton();
      }

      function completeOrderChange(card) {
        if (!card) return;
        setPendingNoticeFields(card, []);
        card.dataset.needsReconfirm = "false";
        updateOperationMeta(card.id, {
          modified: false,
          notified: isLineOrder(card),
        });
        applyDerivedOrderStatus(card.id);
        renderNoticePrompt(card);
        updateNotifyButton();
      }

      function completeOrderNotification(card) {
        completeOrderChange(card);
      }

      function registerOrderModification(
        cardId,
        changedFields = [],
        options = {},
      ) {
        const card = document.getElementById(cardId);
        if (!card) return;

        updateOperationMeta(cardId);

        const shouldReconfirm =
          options.wasArranged === true &&
          changedFields.length > 0 &&
          card.dataset.orderAction !== "取消訂單" &&
          card.dataset.shipped !== "true";

        if (!shouldReconfirm) return;

        card.dataset.needsReconfirm = "true";
        setPendingNoticeFields(
          card,
          getPendingNoticeFields(card).concat(changedFields),
        );
        applyCardStatusChange(cardId, "待確認");
      }

      async function queueOrderForNotification(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        const fields = getPendingNoticeFields(card);
        if (!fields.length) return;

        if (card.dataset.orderNo) {
          triggerUpdateFeedback(
            cardId,
            "此通知入口已停用，請重新讀取訂單後使用指定操作。",
          );
          return;
        }

        completeOrderChange(card);
        triggerUpdateFeedback(
          cardId,
          isLineOrder(card) ? "✅ 通知已重新發送" : "✅ 已完成電話通知",
        );
      }

      function updateDiscountDisplay(card, originalTotal, finalTotal) {
        const discountAmount = normalizeMoney(card.dataset.discountAmount || 0);
        const discountReason = (card.dataset.discountReason || "").trim();
        const originalEl = card.querySelector(".original-amount");
        const discountEl = card.querySelector(".discount-badge");

        if (originalEl) {
          originalEl.innerText = `$${formatMoney(originalTotal)}`;
          originalEl.style.display = discountAmount > 0 ? "block" : "none";
        }
        if (discountEl) {
          const label = discountReason || "優惠";
          discountEl.innerText = `🏷 ${label} -${formatMoney(discountAmount)}`;
          discountEl.style.display =
            discountAmount > 0 ? "inline-block" : "none";
        }

        const secondaryTotal = card.querySelector(".order-final-amount");
        const amountDiv = secondaryTotal || card.querySelector(".amount");
        if (amountDiv) {
          amountDiv.innerText = `$${secondaryTotal ? formatAdminMoney(finalTotal) : formatMoney(finalTotal)}`;
        }
      }

      function getAdminServerDateRange() {
        if (currentDateFilter === "今日") {
          const today = getTaipeiToday();
          return { dateStart: today, dateEnd: today };
        }
        if (currentDateFilter === "明天") {
          const tomorrow = addDaysToDateString(getTaipeiToday(), 1);
          return { dateStart: tomorrow, dateEnd: tomorrow };
        }
        if (currentDateFilter === "本週") {
          const range = getCurrentWeekRange();
          return { dateStart: range.start, dateEnd: range.end };
        }
        if (currentDateFilter === "下週") {
          const range = getNextWeekRange();
          return { dateStart: range.start, dateEnd: range.end };
        }
        if (currentDateFilter === "指定單日") {
          const selectedDate = normalizeAdminDateValue(
            document.getElementById("singleShippingDateInput")?.value || "",
          );
          return { dateStart: selectedDate, dateEnd: selectedDate };
        }
        if (currentDateFilter === "自訂") {
          return {
            dateStart: normalizeAdminDateValue(
              document.getElementById("customDateStart")?.value || "",
            ),
            dateEnd: normalizeAdminDateValue(
              document.getElementById("customDateEnd")?.value || "",
            ),
          };
        }
        return { dateStart: "", dateEnd: "" };
      }

      async function performAdminOrdersFetchFromGas(options = {}) {
        const silent = options && options.silent === true;
        const adminReadStatusEl = document.getElementById("adminReadStatus");
        const observabilityRequestId =
          options.requestId || createAdminDiagnosticRequestId("adminReadOrders");
        const observabilityStartedAt = Date.now();
        recordAdminReadBreadcrumb("FETCH_START", {
          requestId: observabilityRequestId,
        });

        try {
          const baseUrl = String(GAS_ORDERS_API_URL || "").trim();
          const adminSessionToken = String(
            (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
          ).trim();

          if (adminReadStatusEl && !silent) {
            setAdminStatusPanelVisible(true);
            adminReadStatusEl.className = "gas-test-status";
            adminReadStatusEl.innerText = "讀取管理員完整訂單中...";
          }

          if (!baseUrl || !adminSessionToken) {
            throw new Error("ADMIN_SESSION_REQUIRED");
          }

          const response = await fetchAdminRecoverableResponse(
            baseUrl,
            {
              method: "POST",
              headers: {
                "Content-Type": "text/plain;charset=utf-8",
              },
              body: JSON.stringify({
                action: "adminReadOrders",
                adminSessionToken,
                viewMode: "complete",
                requestId: observabilityRequestId,
              }),
            },
            ADMIN_READ_ORDERS_TIMEOUT_MS,
            options.networkRecovery === true
              ? { totalBudgetMs: 10000, maxAttempts: 1 }
              : {},
          );

          if (!response.ok) {
            recordAdminReadBreadcrumb("HTTP_ERROR", {
              requestId: observabilityRequestId,
              elapsedMs: Date.now() - observabilityStartedAt,
              errorStage: "FRONTEND_FETCH",
              errorCode: `HTTP_${response.status}`,
            });
          }

          let payload;
          try {
            payload = await response.json();
          } catch (parseError) {
            parseError.adminFrontendStage = "FRONTEND_PARSE";
            throw parseError;
          }

          const adminDisplayName = String(
            payload?.admin?.displayName || "",
          ).trim();
          if (adminDisplayName) {
            currentAdminName = adminDisplayName;
            (window.AdminSessionStorage || sessionStorage).setItem(ADMIN_DISPLAY_NAME_KEY, adminDisplayName);
          }

          if (
            payload &&
            payload.ok === false &&
            payload.action === "adminReadOrders" &&
            payload.error === "ADMIN_SESSION_REQUIRED"
          ) {
            const sessionError = new Error("ADMIN_SESSION_REQUIRED");
            sessionError.adminBackendError = true;
            throw sessionError;
          }

          if (
            !payload ||
            payload.ok !== true ||
            payload.action !== "adminReadOrders" ||
            !Array.isArray(payload.orders)
          ) {
            const backendError = new Error("ADMIN_ORDERS_READ_FAILED");
            backendError.adminBackendError = true;
            throw backendError;
          }

          const orders = payload.orders;
          clearAdminNetworkRecoveryPending("orders");
          Object.defineProperty(orders, "adminReadMeta", {
            value: {
              searchMode: payload.searchMode === true,
              query: String(payload.query || ""),
              truncated: payload.truncated === true,
              serverFiltered: payload.serverFiltered === true,
              totalCount: Math.max(0, Number(payload.totalCount) || 0),
              page: Math.max(1, Number(payload.page) || 1),
              pageSize: Math.max(
                1,
                Number(payload.pageSize) || ADMIN_ORDERS_PER_PAGE,
              ),
              totalPages: Math.max(1, Number(payload.totalPages) || 1),
              statusCounts: {
                pending: Math.max(
                  0,
                  Number(payload.statusCounts?.pending) || 0,
                ),
                notice: Math.max(
                  0,
                  Number(payload.statusCounts?.notice) || 0,
                ),
              },
            },
            enumerable: false,
          });
          if (adminReadStatusEl && !silent) {
            adminReadStatusEl.className = "gas-test-status";
            adminReadStatusEl.innerText = "";
          }
          if (!silent) setAdminStatusPanelVisible(false);

          updateAdminRefreshMeta();
          recordAdminReadBreadcrumb("FETCH_SUCCESS", {
            requestId: observabilityRequestId,
            elapsedMs: Date.now() - observabilityStartedAt,
            orderCount: orders.length,
          });
          return orders;
        } catch (error) {
          const classification = classifyAdminReadFrontendError(error);
          recordAdminReadBreadcrumb(classification.event, {
            requestId: observabilityRequestId,
            elapsedMs: Date.now() - observabilityStartedAt,
            errorStage:
              String(error && error.message) === "ADMIN_SESSION_REQUIRED"
                ? "SESSION"
                : classification.stage,
            errorCode: normalizeAdminReadErrorCode(
              error && error.message,
              classification.event,
            ),
            timing: {
              transportMs: Math.max(0, Number(error?.elapsedMs) || 0),
              attempts: Math.max(0, Number(error?.attempts) || 0),
            },
          });
          if (String(error && error.message) === "ADMIN_SESSION_REQUIRED") {
            (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
            showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
            return null;
          }

          if (isAdminNetworkRecoveryError(error)) {
            setAdminNetworkRecoveryPending("orders");
          } else {
            clearAdminNetworkRecoveryPending("orders");
          }

          const failureMessage = getAdminOrderReadFailureMessage(error);
          adminLastOrderReadFailureMessage = failureMessage;

          if (adminReadStatusEl && !silent) {
            setAdminStatusPanelVisible(true);
            adminReadStatusEl.className = "gas-test-status error";
            adminReadStatusEl.innerText = failureMessage;
          }

          if (!silent) {
            showAdminAuthOverlay(
              failureMessage,
              false,
              true,
            );
          }

          return null;
        }
      }

      async function decodeAdminSnapshotGzipBase64Json(base64Data) {
        if (
          typeof base64Data !== "string" ||
          typeof DecompressionStream !== "function"
        ) {
          throw new Error("ADMIN_ORDER_SNAPSHOT_ENCODING_UNSUPPORTED");
        }
        const binary = atob(base64Data);
        const bytes = Uint8Array.from(binary, (character) =>
          character.charCodeAt(0),
        );
        const text = await new Response(
          new Blob([bytes])
            .stream()
            .pipeThrough(new DecompressionStream("gzip")),
        ).text();
        return JSON.parse(text);
      }

      function getAdminOrderSnapshotKnownChunks() {
        return adminOrderSnapshotManifest.map((entry) => ({
          bucketId: Number(entry?.bucketId),
          checksum: String(entry?.checksum || ""),
        }));
      }

      function clearAdminOrderSnapshotSessionCache() {
        sessionStorage.removeItem(ADMIN_ORDER_SNAPSHOT_SESSION_CACHE_KEY);
        adminOrderSnapshotEncodedChunks.clear();
      }

      function persistAdminOrderSnapshotSessionCache() {
        if (
          !adminOrderSnapshotVersion ||
          !adminOrderSnapshotManifest.length ||
          adminOrderSnapshotManifest.some(
            entry => !adminOrderSnapshotEncodedChunks.has(Number(entry.bucketId)),
          )
        ) return false;
        try {
          sessionStorage.setItem(
            ADMIN_ORDER_SNAPSHOT_SESSION_CACHE_KEY,
            JSON.stringify({
              version: adminOrderSnapshotVersion,
              manifest: adminOrderSnapshotManifest,
              chunks: adminOrderSnapshotManifest.map(entry => ({
                bucketId: Number(entry.bucketId),
                checksum: String(entry.checksum || ""),
                data: adminOrderSnapshotEncodedChunks.get(Number(entry.bucketId)),
              })),
            }),
          );
          return true;
        } catch (cacheError) {
          clearAdminOrderSnapshotSessionCache();
          return false;
        }
      }

      async function restoreAdminOrderSnapshotSessionCache(expectedPayload) {
        // Only publish restored state after every chunk has passed validation.
        const discard = () => {
          adminOrderSnapshotChunks.clear();
          adminOrderSnapshotEncodedChunks.clear();
          adminOrderSnapshotManifest = [];
          adminOrderSnapshotVersion = "";
          try { clearAdminOrderSnapshotSessionCache(); } catch {}
          return false;
        };
        try {
          const cached = JSON.parse(
            sessionStorage.getItem(ADMIN_ORDER_SNAPSHOT_SESSION_CACHE_KEY) || "null",
          );
          const expectedManifest = expectedPayload?.manifest;
          const version = String(expectedPayload?.version || "");
          const orderCount = Number(expectedPayload?.orderCount);
          if (
            expectedPayload?.stale === true || !version || !cached ||
            String(cached.version || "") !== version ||
            !Number.isInteger(orderCount) || orderCount < 0 ||
            !Array.isArray(expectedManifest) ||
            !Array.isArray(cached.manifest) || !Array.isArray(cached.chunks) ||
            cached.manifest.length !== expectedManifest.length ||
            cached.chunks.length !== expectedManifest.length
          ) return discard();

          const uniqueBuckets = entries => {
            const ids = entries.map(entry => Number(entry?.bucketId));
            return ids.every(id => Number.isInteger(id) && id >= 0) &&
              new Set(ids).size === ids.length;
          };
          if (![expectedManifest, cached.manifest, cached.chunks].every(uniqueBuckets)) {
            return discard();
          }
          const decodedChunks = new Map();
          const encodedChunks = new Map();
          let restoredCount = 0;
          for (const entry of expectedManifest) {
            const bucketId = Number(entry.bucketId);
            const checksum = String(entry.checksum || "");
            const stored = cached.manifest.find(item => Number(item.bucketId) === bucketId);
            const chunk = cached.chunks.find(item => Number(item.bucketId) === bucketId);
            if (!stored || !chunk || !/^[a-f0-9]{64}$/.test(checksum) ||
                stored.checksum !== checksum || chunk.checksum !== checksum) {
              return discard();
            }
            const bytes = Uint8Array.from(atob(chunk.data), char => char.charCodeAt(0));
            const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
            const actualChecksum = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
            if (actualChecksum !== checksum) return discard();
            const decoded = await decodeAdminSnapshotGzipBase64Json(chunk.data);
            if (Number(decoded?.bucketId) !== bucketId || !Array.isArray(decoded?.orders) ||
                !Number.isInteger(entry.orderCount) || entry.orderCount < 0 ||
                decoded.orders.length !== entry.orderCount) return discard();
            decodedChunks.set(bucketId, decoded.orders);
            encodedChunks.set(bucketId, chunk.data);
            restoredCount += decoded.orders.length;
          }
          if (restoredCount !== orderCount) return discard();
          adminOrderSnapshotChunks.clear();
          adminOrderSnapshotEncodedChunks.clear();
          for (const [id, orders] of decodedChunks) adminOrderSnapshotChunks.set(id, orders);
          for (const [id, data] of encodedChunks) adminOrderSnapshotEncodedChunks.set(id, data);
          adminOrderSnapshotManifest = expectedManifest.slice();
          adminOrderSnapshotVersion = version;
          return true;
        } catch (cacheError) {
          return discard();
        }
      }

      function parseAdminSortTime(value) {
        const raw = String(value || "").trim();
        if (!raw) return 0;

        const taipeiDisplayMatch = raw.match(
          /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})\s*(上午|下午)\s*(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/,
        );
        if (taipeiDisplayMatch) {
          const [, year, month, day, period, rawHour, minute, second = "0"] =
            taipeiDisplayMatch;
          let hour = Number(rawHour);
          if (period === "上午" && hour === 12) hour = 0;
          if (period === "下午" && hour < 12) hour += 12;
          const time = Date.UTC(
            Number(year),
            Number(month) - 1,
            Number(day),
            hour,
            Number(minute),
            Number(second),
          );
          return Number.isFinite(time) ? time : 0;
        }

        const time = Date.parse(raw);
        return Number.isFinite(time) ? time : 0;
      }

      function compareAdminOrdersByCreatedAtDesc(left, right) {
        const leftTime = parseAdminSortTime(left?.createdAt);
        const rightTime = parseAdminSortTime(right?.createdAt);
        if (leftTime !== rightTime) return rightTime - leftTime;
        return String(right?.orderNo || "").localeCompare(
          String(left?.orderNo || ""),
        );
      }

      function attachAdminOrderSnapshotReadMeta(orders, payload = {}, baseSorted = false) {
        // Keep the published chunk cache unchanged. Durable server-side deltas
        // are applied afresh on every read, including unchanged/base-cache hits.
        const baseCount = orders.length;
        const byOrderNo = new Map(orders.map(order => [String(order.orderNo || ""), order]));
        const pendingOrders = payload.pendingOrders || [];
        for (const order of pendingOrders) {
          const orderNo = String(order?.orderNo || "").trim();
          if (!orderNo) throw new Error("ADMIN_ORDER_SNAPSHOT_PENDING_INVALID");
          byOrderNo.set(orderNo, order);
        }
        // A fresh array from flattenAdminOrderSnapshotChunks is already sorted.
        // Deltas and duplicate legacy identifiers still take the full merge path.
        if (!baseSorted || pendingOrders.length || byOrderNo.size !== baseCount) {
          orders = [...byOrderNo.values()].sort(compareAdminOrdersByCreatedAtDesc);
        }
        Object.defineProperty(orders, "adminReadMeta", {
          value: {
            searchMode: false,
            query: "",
            truncated: false,
            serverFiltered: false,
            totalCount: Math.max(orders.length, Number(payload.orderCount) || 0),
            snapshotBaseCount: baseCount,
            snapshotLiveVersion: String(payload.liveVersion || payload.version || ""),
            page: 1,
            pageSize: Math.max(1, orders.length || ADMIN_ORDERS_PER_PAGE),
            totalPages: 1,
            statusCounts: { pending: 0, notice: 0 },
            snapshotVersion: String(payload.version || ""),
            snapshotSource: String(payload.snapshotTier || payload.source || ""),
            snapshotStale: payload.stale === true,
          },
          enumerable: false,
        });
        return orders;
      }

      function flattenAdminOrderSnapshotChunks(manifest) {
        const orders = [];
        manifest
          .slice()
          .sort((left, right) => Number(left.bucketId) - Number(right.bucketId))
          .forEach((entry) => {
            const bucketOrders = adminOrderSnapshotChunks.get(
              Number(entry.bucketId),
            );
            if (Array.isArray(bucketOrders)) orders.push(...bucketOrders);
          });
        return orders.sort(compareAdminOrdersByCreatedAtDesc);
      }

      async function mergeAdminOrderSnapshotPayload(payload) {
        if (payload?.source === "drive") {
          const fallback = await decodeAdminSnapshotGzipBase64Json(payload.data);
          if (!Array.isArray(fallback?.orders)) {
            throw new Error("ADMIN_ORDER_SNAPSHOT_DRIVE_INVALID");
          }
          adminOrderSnapshotChunks.clear();
          clearAdminOrderSnapshotSessionCache();
          adminOrderSnapshotManifest = [];
          adminOrderSnapshotVersion = String(
            fallback.version || payload.version || "",
          );
          return attachAdminOrderSnapshotReadMeta(
            fallback.orders.slice().sort(compareAdminOrdersByCreatedAtDesc),
            {
              ...payload,
              version: adminOrderSnapshotVersion,
              orderCount: fallback.orderCount,
              stale: true,
            },
          );
        }

        if (!Array.isArray(payload?.manifest) || !Array.isArray(payload?.chunks)) {
          throw new Error("ADMIN_ORDER_SNAPSHOT_RESPONSE_INVALID");
        }
        for (const chunk of payload.chunks) {
          if (chunk?.encoding !== "gzip-base64") {
            throw new Error("ADMIN_ORDER_SNAPSHOT_ENCODING_INVALID");
          }
          const decoded = await decodeAdminSnapshotGzipBase64Json(chunk.data);
          if (
            Number(decoded?.bucketId) !== Number(chunk.bucketId) ||
            !Array.isArray(decoded?.orders)
          ) {
            throw new Error("ADMIN_ORDER_SNAPSHOT_CHUNK_INVALID");
          }
          adminOrderSnapshotChunks.set(Number(chunk.bucketId), decoded.orders);
          adminOrderSnapshotEncodedChunks.set(Number(chunk.bucketId), chunk.data);
        }
        const validBucketIds = new Set(
          payload.manifest.map((entry) => Number(entry.bucketId)),
        );
        [...adminOrderSnapshotChunks.keys()].forEach((bucketId) => {
          if (!validBucketIds.has(bucketId)) {
            adminOrderSnapshotChunks.delete(bucketId);
            adminOrderSnapshotEncodedChunks.delete(bucketId);
          }
        });
        adminOrderSnapshotManifest = payload.manifest.slice();
        adminOrderSnapshotVersion = String(payload.version || "");
        const orders = flattenAdminOrderSnapshotChunks(adminOrderSnapshotManifest);
        if (orders.length !== Math.max(0, Number(payload.orderCount) || 0)) {
          throw new Error("ADMIN_ORDER_SNAPSHOT_COUNT_MISMATCH");
        }
        persistAdminOrderSnapshotSessionCache();
        return attachAdminOrderSnapshotReadMeta(orders, payload, true);
      }

      async function acceptAdminStartupWorkspace(payload, contextIsCurrent) {
        // Validate into temporary maps. A corrupt response or a session/mutation
        // change during decompression must never publish a partial workspace.
        const invalid = () => { throw new Error("ADMIN_STARTUP_WORKSPACE_INVALID"); };
        const integer = value => Number.isSafeInteger(value) && value >= 0;
        if (payload?.ok !== true || payload.action !== "adminReadOrderSnapshot" ||
            payload.source !== "firestore" || payload.stale === true || payload.unchanged === true ||
            payload.schemaVersion !== 1 || typeof payload.version !== "string" || !payload.version ||
            typeof payload.liveVersion !== "string" || !payload.liveVersion ||
            !integer(payload.orderCount) || !integer(payload.bucketCount) ||
            payload.bucketCount < 1 || payload.bucketCount > 128 ||
            !Array.isArray(payload.manifest) || !Array.isArray(payload.chunks) ||
            payload.manifest.length !== payload.bucketCount || payload.chunks.length !== payload.bucketCount ||
            (payload.pendingOrders !== undefined && !Array.isArray(payload.pendingOrders))) invalid();
        const uniqueBuckets = entries => entries.every(entry => integer(entry?.bucketId)) &&
          new Set(entries.map(entry => entry.bucketId)).size === entries.length;
        if (!uniqueBuckets(payload.manifest) || !uniqueBuckets(payload.chunks)) invalid();
        const decodedChunks = new Map(), encodedChunks = new Map(), orderNos = new Set();
        const orders = [];
        let encodedSize = 0;
        for (const entry of payload.manifest) {
          const chunk = payload.chunks.find(item => item.bucketId === entry.bucketId);
          if (!chunk || !/^[a-f0-9]{64}$/.test(entry.checksum) || chunk.checksum !== entry.checksum ||
              chunk.encoding !== "gzip-base64" || typeof chunk.data !== "string" ||
              !integer(entry.orderCount)) invalid();
          encodedSize += chunk.data.length;
          if (encodedSize > 8 * 1024 * 1024) invalid();
          const bytes = Uint8Array.from(atob(chunk.data), char => char.charCodeAt(0));
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
          if (Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("") !== entry.checksum) invalid();
          const decoded = await decodeAdminSnapshotGzipBase64Json(chunk.data);
          if (decoded?.bucketId !== entry.bucketId || !Array.isArray(decoded.orders) ||
              decoded.orders.length !== entry.orderCount) invalid();
          for (const order of decoded.orders) {
            const orderNo = typeof order?.orderNo === "string" ? order.orderNo.trim() : "";
            if (!orderNo || orderNos.has(orderNo)) invalid();
            orderNos.add(orderNo); orders.push(order);
          }
          decodedChunks.set(entry.bucketId, decoded.orders);
          encodedChunks.set(entry.bucketId, chunk.data);
        }
        if (orders.length !== payload.orderCount) invalid();
        const pendingNos = new Set();
        for (const order of payload.pendingOrders || []) {
          const orderNo = typeof order?.orderNo === "string" ? order.orderNo.trim() : "";
          if (!orderNo || pendingNos.has(orderNo)) invalid();
          pendingNos.add(orderNo);
        }
        const result = attachAdminOrderSnapshotReadMeta(orders, payload);
        if (!contextIsCurrent()) throw new Error("ADMIN_STARTUP_CONTEXT_CHANGED");
        adminOrderSnapshotChunks.clear();
        adminOrderSnapshotEncodedChunks.clear();
        for (const [id, items] of decodedChunks) adminOrderSnapshotChunks.set(id, items);
        for (const [id, data] of encodedChunks) adminOrderSnapshotEncodedChunks.set(id, data);
        adminOrderSnapshotManifest = payload.manifest.slice();
        adminOrderSnapshotVersion = payload.version;
        persistAdminOrderSnapshotSessionCache();
        return result;
      }

      function getAdminOrderPageFilter(page = adminCurrentPage) {
        const dates = getAdminServerDateRange();
        const query = String(document.getElementById("searchBar")?.value || "").trim();
        if (query.length > 100) throw new Error("ADMIN_ORDER_SEARCH_QUERY_INVALID");
        return {
          query, statusFilter: currentFilterStatus || "全部",
          notificationFilter: currentNotificationFilter || "全部",
          ...dates, page: Math.max(1, Number(page) || 1), pageSize: ADMIN_ORDERS_PER_PAGE,
          emptyDateSelection: ["自訂", "指定單日"].includes(currentDateFilter) && !dates.dateStart && !dates.dateEnd,
        };
      }

      function adminOrderViewHasDraft() {
        return hasBlockingAdminRefreshWork() || !!document.querySelector(
          '.modal-overlay.open, .card[data-customer-editing="true"], .admin-workflow-save:not(:disabled), .admin-note-editor[data-open="true"], #cards-container input:focus, #cards-container select:focus',
        );
      }

      function hasAdminOrderPageRequestForCurrentSession() {
        const token = (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        return [...adminOrderPageRequests.keys()].some(key => JSON.parse(key)[0] === token);
      }

      function attachAdminOrderPageMeta(payload) {
        const orders = payload.orders.slice();
        Object.defineProperty(orders, "adminReadMeta", { value: {
          serverFiltered: true, totalCount: payload.totalCount, page: payload.page,
          pageSize: payload.pageSize, totalPages: payload.totalPages,
          statusCounts: payload.statusCounts, globalStatusCounts: payload.globalStatusCounts,
          globalOrderCount: payload.globalOrderCount, filter: payload.filter,
          snapshotVersion: payload.version, snapshotLiveVersion: payload.liveVersion,
          snapshotStale: false, pageComplete: true,
        }, enumerable: false });
        return orders;
      }

      function adminOrderPageViewChanged(nextMeta = {}) {
        if (nextMeta.serverFiltered !== true) return false;
        return adminOrderReadMeta.serverFiltered !== true || nextMeta.page !== adminOrderReadMeta.page ||
          ["query", "statusFilter", "notificationFilter", "dateStart", "dateEnd"].some(field =>
            String(nextMeta.filter?.[field] || "") !== String(adminOrderReadMeta.filter?.[field] || ""));
      }

      async function fetchAdminOrderPageFromGas(options = {}) {
        let filter;
        try { filter = options.filter || getAdminOrderPageFilter(options.page); }
        catch (error) { adminLastOrderReadFailureMessage = "搜尋文字請勿超過 100 字。"; return null; }
        if (filter.emptyDateSelection && adminInitialOrdersReady && adminOrderReadMeta.snapshotLiveVersion) {
          return attachAdminOrderPageMeta({ orders: [], totalCount: 0, page: 1, pageSize: ADMIN_ORDERS_PER_PAGE,
            totalPages: 1, statusCounts: {}, globalStatusCounts: adminOrderReadMeta.globalStatusCounts || {},
            globalOrderCount: adminOrderReadMeta.globalOrderCount || 0, filter,
            version: adminOrderReadMeta.snapshotVersion, liveVersion: adminOrderReadMeta.snapshotLiveVersion });
        }
        const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim();
        const mutationRevision = adminOrderMutationRevision;
        const key = JSON.stringify([token, filter, mutationRevision]);
        if (adminOrderPageRequests.has(key)) return adminOrderPageRequests.get(key);
        const requestId = (options.initialDeliveryRecovery === true && adminLoginOrderBootstrap?.requestId)
          || options.requestId || createAdminDiagnosticRequestId("adminReadOrderSnapshot");
        window.AdminDiagnostics?.bindRequestToFlow?.(requestId, options.flow || window.adminStartupFlow);
        const startedAt = Date.now();
        const work = (async () => {
          recordAdminReadBreadcrumb("FETCH_START", { requestId });
          try {
            if (!token) throw new Error("ADMIN_SESSION_REQUIRED");
            const { emptyDateSelection, ...queryFilter } = filter;
            const read = async () => {
              const response = await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
                method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "adminReadOrderSnapshot", viewMode: "page", ...queryFilter,
                  adminSessionToken: token, requestId }),
              }, ADMIN_ORDER_SNAPSHOT_ATTEMPT_TIMEOUT_MS, {
                totalBudgetMs: ADMIN_ORDER_SNAPSHOT_ATTEMPT_TIMEOUT_MS, maxAttempts: 1,
                deliveryRecovery: options.initialDeliveryRecovery === true,
                flow: options.flow || window.adminStartupFlow,
              });
              if (!response.ok) throw new Error(`HTTP_${response.status}`);
              return response.json();
            };
            let payload;
            const bootstrap = options.initialDeliveryRecovery === true ? adminLoginOrderBootstrap : null;
            if (bootstrap) {
              adminLoginOrderBootstrap = null;
              if (bootstrap.token !== token || bootstrap.mutationRevision !== mutationRevision ||
                  JSON.stringify(bootstrap.filter) !== JSON.stringify(filter)) throw new Error("ADMIN_STARTUP_CONTEXT_CHANGED");
              payload = bootstrap.payload;
            } else {
              payload = await read();
              if (payload?.error === "ADMIN_ORDER_SNAPSHOT_VERSION_NOT_READY") payload = await read();
            }
            if ((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== token || mutationRevision !== adminOrderMutationRevision) return null;
            if (payload?.error === "ADMIN_SESSION_REQUIRED") throw new Error("ADMIN_SESSION_REQUIRED");
            if (payload?.ok !== true || payload.action !== "adminReadOrderSnapshot") throw new Error(payload?.error || "ADMIN_ORDER_SNAPSHOT_PAGE_UNAVAILABLE");
            const integer = value => Number.isInteger(value) && value >= 0;
            if (payload.viewMode !== "page" || payload.pageComplete !== true || payload.serverFiltered !== true || payload.stale === true ||
                !Array.isArray(payload.orders) || !payload.version || !payload.liveVersion ||
                !integer(payload.totalCount) || !integer(payload.globalOrderCount) || payload.globalOrderCount < payload.totalCount ||
                payload.pageSize !== ADMIN_ORDERS_PER_PAGE || payload.totalPages !== Math.max(1, Math.ceil(payload.totalCount / payload.pageSize)) ||
                !integer(payload.page) || payload.page !== Math.min(Math.max(1, Number(filter.page) || 1), payload.totalPages) ||
                !payload.filter || ["query", "statusFilter", "notificationFilter", "dateStart", "dateEnd"].some(field =>
                  String(payload.filter[field] || "") !== (field === "query" ? String(filter[field] || "").trim().toLowerCase() : String(filter[field] || ""))) ||
                payload.orders.length !== Math.min(payload.pageSize, Math.max(0, payload.totalCount - (payload.page - 1) * payload.pageSize)) ||
                new Set(payload.orders.map(order => String(order?.orderNo || "").trim())).size !== payload.orders.length ||
                payload.orders.some(order => !String(order?.orderNo || "").trim())) throw new Error("ADMIN_ORDER_SNAPSHOT_PAGE_INVALID");
            markAdminSessionVerified(token);
            clearAdminNetworkRecoveryPending("orders");
            adminLastOrderReadFailureMessage = "";
            recordAdminReadBreadcrumb("FETCH_SUCCESS", { requestId, elapsedMs: Date.now() - startedAt,
              orderCount: payload.orders.length, timing: { ...payload.timing, serverMs: payload.elapsedMs } });
            return attachAdminOrderPageMeta(filter.emptyDateSelection
              ? { ...payload, orders: [], totalCount: 0, totalPages: 1, page: 1, filter }
              : payload);
          } catch (error) {
            if ((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== token) return null;
            if (error?.message === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              clearAdminOrderSnapshotSessionCache();
              setAdminAuthRetryButtonMode(false);
              showAdminAuthOverlay("登入已過期，請重新登入後繼續。", true);
            } else {
              setAdminNetworkRecoveryPending("orders");
              adminLastOrderReadFailureMessage = getAdminOrderReadFailureMessage(error);
              if (options.silent !== true) {
                const status = document.getElementById("adminReadStatus");
                if (status) { status.innerText = adminLastOrderReadFailureMessage; status.className = "gas-test-status warning"; setAdminStatusPanelVisible(true); }
                showAdminAuthOverlay(adminLastOrderReadFailureMessage, false, true);
              }
            }
            const classification = classifyAdminReadFrontendError(error);
            recordAdminReadBreadcrumb(classification.event, { requestId, elapsedMs: Date.now() - startedAt,
              errorStage: classification.stage, errorCode: normalizeAdminReadErrorCode(error?.message, classification.event) });
            return null;
          }
        })();
        adminOrderPageRequests.set(key, work);
        try { return await work; }
        finally { if (adminOrderPageRequests.get(key) === work) adminOrderPageRequests.delete(key); }
      }

      function applyPendingAdminCompleteWorkspace() {
        const pending = adminPendingCompleteWorkspace;
        if (!pending) return false;
        const contextChange = getAdminWorkspaceContextChangeCode(pending);
        if (contextChange) {
          adminPendingCompleteWorkspace = null;
          window.AdminDiagnostics?.finishFlow?.(pending.flow, { outcome: "interrupted", code: contextChange });
          queueAdminCompleteWorkspaceLoad(1000);
          return false;
        }
        const waitCode = adminOrderViewHasDraft() ? "WORKSPACE_WAIT_DRAFT"
          : selectedOrderNos.size ? "WORKSPACE_WAIT_SELECTION"
            : document.visibilityState === "hidden" ? "WORKSPACE_WAIT_HIDDEN" : "";
        if (waitCode) {
          window.AdminDiagnostics?.markFlow?.(pending.flow, "waiting_ui", { outcome: "started", code: waitCode });
          return false;
        }
        try {
          const page = adminCurrentPage;
          const orders = pending.orders;
          orders.adminReadMeta.page = page;
          adminOrderWorkspaceComplete = true;
          if (!renderAdminOrders(orders)) throw new Error("ADMIN_ORDER_WORKSPACE_RENDER_FAILED");
          adminOrderPageNeedsRefresh = false;
          updateStatsCounters(); updateNotifyButton(); applyReadOnlyModeToRealOrders();
          setAdminSearchStatus(String(document.getElementById("searchBar")?.value || "").trim()
            ? `已從完整訂單中找到 ${getFilteredAdminCards().length} 筆。` : "");
          adminPendingCompleteWorkspace = null;
          if (pending.token === adminCompleteWorkspaceRetry.token) {
            adminCompleteWorkspaceRetry.failures = 0;
            adminCompleteWorkspaceRetry.nextAttemptAt = 0;
          }
          window.AdminDiagnostics?.markFlow?.(pending.flow, "ui_updated");
          window.AdminDiagnostics?.finishFlow?.(pending.flow, { outcome: "success", code: "OK" });
          return true;
        } catch (error) {
          adminOrderWorkspaceComplete = false;
          adminPendingCompleteWorkspace = null;
          recordAdminCompleteWorkspaceFailure(pending.token);
          window.AdminDiagnostics?.finishFlow?.(pending.flow, { outcome: "failure", code: "WORKSPACE_RENDER_FAILED" });
          queueAdminCompleteWorkspaceLoad();
          return false;
        }
      }

      // Classify the existing no-overwrite guard without logging session or version values.
      function getAdminWorkspaceContextChangeCode(context) {
        if (context.token !== (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)) return "WORKSPACE_SESSION_CHANGED";
        if (context.queryRevision !== adminOrderQueryRequestId) return "WORKSPACE_QUERY_CHANGED";
        if (context.mutationRevision !== adminOrderMutationRevision) return "WORKSPACE_MUTATION_CHANGED";
        if (context.viewVersion !== adminOrderReadMeta.snapshotLiveVersion) return "WORKSPACE_VERSION_CHANGED";
        return "";
      }

      const ADMIN_COMPLETE_WORKSPACE_MAX_FAILURES = 3;
      let adminCompleteWorkspaceRetry = { token: null, failures: 0, nextAttemptAt: 0 };

      function resetAdminCompleteWorkspaceRetry() {
        if (adminCompleteWorkspaceTimer !== null) window.clearTimeout(adminCompleteWorkspaceTimer);
        adminCompleteWorkspaceTimer = null;
        adminCompleteWorkspaceRetry = { token: (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY), failures: 0, nextAttemptAt: 0 };
      }

      function syncAdminCompleteWorkspaceRetrySession() {
        if (adminCompleteWorkspaceRetry.token !== (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)) resetAdminCompleteWorkspaceRetry();
      }

      function recordAdminCompleteWorkspaceFailure(token) {
        if (token !== adminCompleteWorkspaceRetry.token) return;
        adminCompleteWorkspaceRetry.failures++;
        adminCompleteWorkspaceRetry.nextAttemptAt = Date.now() + 30000 * Math.pow(2, adminCompleteWorkspaceRetry.failures - 1);
      }

      function queueAdminCompleteWorkspaceLoad(delay = 0) {
        syncAdminCompleteWorkspaceRetrySession();
        if (!adminCompleteWorkspaceRetry.token || adminCompleteWorkspaceRetry.failures >= ADMIN_COMPLETE_WORKSPACE_MAX_FAILURES) return;
        if (adminOrderWorkspaceComplete || adminCompleteWorkspacePromise || adminPendingCompleteWorkspace || adminCompleteWorkspaceTimer !== null) return;
        adminCompleteWorkspaceTimer = window.setTimeout(() => {
          adminCompleteWorkspaceTimer = null;
          void loadAdminCompleteWorkspaceInBackground();
        }, Math.max(delay, adminCompleteWorkspaceRetry.nextAttemptAt - Date.now()));
      }

      async function loadAdminCompleteWorkspaceInBackground() {
        syncAdminCompleteWorkspaceRetrySession();
        if (!adminCompleteWorkspaceRetry.token || adminCompleteWorkspaceRetry.failures >= ADMIN_COMPLETE_WORKSPACE_MAX_FAILURES) return false;
        if (Date.now() < adminCompleteWorkspaceRetry.nextAttemptAt) { queueAdminCompleteWorkspaceLoad(); return false; }
        if (adminOrderWorkspaceComplete || adminCompleteWorkspacePromise || !adminInitialOrdersReady) return false;
        if (hasAdminOrderPageRequestForCurrentSession() || adminOrderRefreshUiOwner) { queueAdminCompleteWorkspaceLoad(1000); return false; }
        if (adminOrderViewHasDraft() || adminBrowserIsOffline() || document.visibilityState === "hidden") {
          queueAdminCompleteWorkspaceLoad(15000); return false;
        }
        const context = { token: (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY),
          queryRevision: adminOrderQueryRequestId, mutationRevision: adminOrderMutationRevision,
          viewVersion: adminOrderReadMeta.snapshotLiveVersion };
        const flow = window.AdminDiagnostics?.beginFlow?.("workspace");
        const work = (async () => {
          const orders = await fetchAdminOrdersFromGas({ completeWorkspace: true, silent: true, liveSync: true,
            networkRecovery: true, flow });
          if (!Array.isArray(orders) || orders.adminReadMeta?.snapshotStale) {
            recordAdminCompleteWorkspaceFailure(context.token);
            let contextChange = "";
            try { contextChange = getAdminWorkspaceContextChangeCode(context); }
            catch { /* Preserve one failed read when its diagnostic storage read fails. */ }
            window.AdminDiagnostics?.finishFlow?.(flow, {
              outcome: contextChange ? "interrupted" : "failure",
              code: contextChange || (Array.isArray(orders) ? "WORKSPACE_STALE_DATA" : "WORKSPACE_READ_FAILED"),
            });
            return false;
          }
          window.AdminDiagnostics?.markFlow?.(flow, "full_data");
          adminPendingCompleteWorkspace = { ...context, orders, flow };
          return applyPendingAdminCompleteWorkspace();
        })().catch(() => {
          recordAdminCompleteWorkspaceFailure(context.token);
          if (adminPendingCompleteWorkspace?.flow === flow) adminPendingCompleteWorkspace = null;
          let contextChange = "";
          try { contextChange = getAdminWorkspaceContextChangeCode(context); }
          catch { /* A diagnostic read must not rethrow the original storage failure. */ }
          window.AdminDiagnostics?.finishFlow?.(flow, {
            outcome: contextChange ? "interrupted" : "failure", code: contextChange || "WORKSPACE_LOAD_FAILED",
          });
          return false;
        });
        adminCompleteWorkspacePromise = work;
        try { return await work; }
        finally {
          if (adminCompleteWorkspacePromise === work) adminCompleteWorkspacePromise = null;
          if (!adminOrderWorkspaceComplete && !adminPendingCompleteWorkspace) queueAdminCompleteWorkspaceLoad(15000);
        }
      }

      async function fetchAdminOrderBootstrapFromGas() {
        const requestId = createAdminDiagnosticRequestId(
          "adminReadOrderSnapshotBootstrap",
        );
        window.AdminDiagnostics?.bindRequestToFlow?.(requestId, window.adminStartupFlow);
        const startedAt = Date.now();
        try {
          const baseUrl = String(GAS_ORDERS_API_URL || "").trim();
          const adminSessionToken = String(
            (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
          ).trim();
          if (!baseUrl || !adminSessionToken) {
            throw new Error("ADMIN_SESSION_REQUIRED");
          }
          const response = await fetchAdminRecoverableResponse(
            baseUrl,
            {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "adminReadOrderSnapshot",
                adminSessionToken,
                requestId,
                bootstrapOnly: true,
              }),
            },
            ADMIN_READ_ORDERS_TIMEOUT_MS,
            {
              totalBudgetMs: ADMIN_ORDER_SNAPSHOT_ATTEMPT_TIMEOUT_MS,
              maxAttempts: 1,
            },
          );
          if (!response.ok) throw new Error(`HTTP_${response.status}`);
          const payload = await response.json();
          if (payload?.error === "ADMIN_SESSION_REQUIRED") {
            throw new Error("ADMIN_SESSION_REQUIRED");
          }
          if (
            payload?.ok !== true ||
            payload?.action !== "adminReadOrderSnapshot"
          ) throw new Error(String(payload?.error || "ADMIN_ORDER_BOOTSTRAP_FAILED"));

          if (payload.bootstrap !== true) {
            const orders = payload.unchanged === true
              ? flattenAdminOrderSnapshotChunks(adminOrderSnapshotManifest)
              : await mergeAdminOrderSnapshotPayload(payload);
            return { orders, payload, fullSnapshot: true, cacheRestored: true };
          }
          if (payload.encoding !== "gzip-base64") {
            throw new Error("ADMIN_ORDER_BOOTSTRAP_ENCODING_INVALID");
          }
          const decoded = await decodeAdminSnapshotGzipBase64Json(payload.data);
          if (
            String(decoded?.version || "") !== String(payload.version || "") ||
            !Array.isArray(decoded?.orders)
          ) throw new Error("ADMIN_ORDER_BOOTSTRAP_INVALID");
          const previewOrders = attachAdminOrderSnapshotReadMeta(
            decoded.orders.slice().sort(compareAdminOrdersByCreatedAtDesc),
            payload,
          );
          const cacheRestored = await restoreAdminOrderSnapshotSessionCache(payload);
          const orders = cacheRestored
            ? attachAdminOrderSnapshotReadMeta(
                flattenAdminOrderSnapshotChunks(adminOrderSnapshotManifest), payload,
              )
            : previewOrders;
          markAdminSessionVerified();
          recordAdminReadBreadcrumb("FETCH_SUCCESS", {
            requestId,
            elapsedMs: Date.now() - startedAt,
            orderCount: orders.length,
            timing: { ...payload.timing, bootstrap: true },
          });
          return { orders, payload, fullSnapshot: cacheRestored, cacheRestored };
        } catch (error) {
          if (String(error?.message || "") === "ADMIN_SESSION_REQUIRED") {
            (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
            clearAdminOrderSnapshotSessionCache();
            showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          }
          return null;
        }
      }

      let adminOrderSnapshotReadPromise = null;
      async function performAdminOrderSnapshotFetch(options = {}) {
        const contextKey = JSON.stringify([(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY), adminOrderMutationRevision]);
        if (adminOrderSnapshotReadPromise) {
          const previous = adminOrderSnapshotReadPromise;
          if (!options.forceReload && !options.requiredVersion && previous.adminReadContext === contextKey) return previous;
          await previous;
          if (adminOrderSnapshotReadPromise === previous) adminOrderSnapshotReadPromise = null;
          return performAdminOrderSnapshotFetch(options);
        }
        const pending = performAdminOrderSnapshotFetchOnce(options);
        pending.adminReadContext = contextKey;
        adminOrderSnapshotReadPromise = pending;
        try { return await pending; }
        finally { if (adminOrderSnapshotReadPromise === pending) adminOrderSnapshotReadPromise = null; }
      }

      async function performAdminOrderSnapshotFetchOnce(options = {}) {
        const silent = options && options.silent === true;
        const forceReload = options && options.forceReload === true;
        const adminSessionToken = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim();
        const mutationRevision = adminOrderMutationRevision;
        const bootstrap = options.initialWorkspace === true ? adminLoginOrderBootstrap : null;
        if (bootstrap) adminLoginOrderBootstrap = null;
        const earlyRead = window.AdminEarlyStartupRead?.take?.({
          token: adminSessionToken,
          mutationRevision,
          eligible: !bootstrap && options.initialDeliveryRecovery === true &&
            options.initialWorkspace === true && forceReload && !options.requiredVersion,
        });
        let startupFilter = "";
        const startupContextIsCurrent = () => mutationRevision === adminOrderMutationRevision &&
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) === adminSessionToken &&
          startupFilter === JSON.stringify(getAdminOrderPageFilter(1));
        const adminReadStatusEl = document.getElementById("adminReadStatus");
        const requestId =
          bootstrap?.requestId || earlyRead?.requestId || options.requestId ||
          createAdminDiagnosticRequestId("adminReadOrderSnapshot");
        window.AdminDiagnostics?.bindRequestToFlow?.(requestId, options.flow || window.adminStartupFlow);
        const startedAt = Date.now();
        recordAdminReadBreadcrumb("FETCH_START", { requestId });

        try {
          const baseUrl = String(GAS_ORDERS_API_URL || "").trim();
          if (!baseUrl || !adminSessionToken) {
            throw new Error("ADMIN_SESSION_REQUIRED");
          }
          if (options.initialWorkspace === true) startupFilter = JSON.stringify(getAdminOrderPageFilter(1));
          if (adminReadStatusEl && !silent) {
            setAdminStatusPanelVisible(true);
            adminReadStatusEl.className = "gas-test-status";
            adminReadStatusEl.innerText = "讀取版本化訂單快照中...";
          }

          if (bootstrap && (bootstrap.workspace !== true || bootstrap.token !== adminSessionToken ||
              bootstrap.mutationRevision !== mutationRevision || JSON.stringify(bootstrap.filter) !== startupFilter)) {
            throw new Error("ADMIN_STARTUP_CONTEXT_CHANGED");
          }
          const response = bootstrap ? {ok: true, json: async () => bootstrap.payload}
            : earlyRead ? await earlyRead.response : await fetchAdminRecoverableResponse(
            baseUrl,
            {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "adminReadOrderSnapshot",
                adminSessionToken,
                requestId,
                requiredVersion: String(options.requiredVersion || "").trim(),
                knownVersion: forceReload ? "" : adminOrderSnapshotVersion,
                knownChunks: forceReload
                  ? []
                  : getAdminOrderSnapshotKnownChunks(),
              }),
            },
            ADMIN_READ_ORDERS_TIMEOUT_MS,
            options.networkRecovery === true
              ? {
                  totalBudgetMs: ADMIN_ORDER_SNAPSHOT_ATTEMPT_TIMEOUT_MS,
                  maxAttempts: 1,
                }
              : {},
          );

          if (!response.ok) {
            const httpError = new Error(`HTTP_${response.status}`);
            httpError.adminFrontendStage = "FRONTEND_FETCH";
            throw httpError;
          }
          let payload;
          try {
            payload = await response.json();
          } catch (parseError) {
            parseError.adminFrontendStage = "FRONTEND_PARSE";
            throw parseError;
          }
          if ((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== adminSessionToken) return null;
          if (payload?.error === "ADMIN_SESSION_REQUIRED") {
            throw new Error("ADMIN_SESSION_REQUIRED");
          }
          if (payload?.error === "ADMIN_ORDER_SNAPSHOT_VERSION_NOT_READY" && !options.publicationRetry && !bootstrap) {
            // The prior read completed with an explicit publication-race result.
            // Retry once against a fresh base; never replay a business mutation.
            return performAdminOrderSnapshotFetchOnce({ ...options, publicationRetry: true, forceReload: true });
          }
          if (
            payload?.ok !== true ||
            payload?.action !== "adminReadOrderSnapshot"
          ) {
            const backendError = new Error(
              String(payload?.error || "ADMIN_ORDER_SNAPSHOT_READ_FAILED"),
            );
            backendError.adminBackendError = true;
            throw backendError;
          }

          const adminDisplayName = String(
            payload?.admin?.displayName || "",
          ).trim();
          if (adminDisplayName) {
            currentAdminName = adminDisplayName;
            (window.AdminSessionStorage || sessionStorage).setItem(ADMIN_DISPLAY_NAME_KEY, adminDisplayName);
          }
          markAdminSessionVerified();
          const decodeStartedAt = Date.now();
          const orders = options.initialWorkspace === true
            ? await acceptAdminStartupWorkspace(payload, startupContextIsCurrent)
            : payload.unchanged === true
            ? attachAdminOrderSnapshotReadMeta(
                flattenAdminOrderSnapshotChunks(adminOrderSnapshotManifest),
                payload, true,
              )
            : await mergeAdminOrderSnapshotPayload(payload);
          if (mutationRevision !== adminOrderMutationRevision || (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== adminSessionToken) return null;
          clearAdminNetworkRecoveryPending("orders");
          if (
            payload.unchanged === true &&
            orders.adminReadMeta.snapshotBaseCount !== Math.max(0, Number(payload.orderCount) || 0)
          ) {
            throw new Error("ADMIN_ORDER_SNAPSHOT_COUNT_MISMATCH");
          }
          if (adminReadStatusEl && !silent) {
            adminReadStatusEl.className = payload.stale
              ? "gas-test-status warning"
              : "gas-test-status";
            adminReadStatusEl.innerText = payload.stale
              ? "Firestore 暫時不可用，已改用上一份備援快照。"
              : "";
          }
          if (!payload.stale && !silent) setAdminStatusPanelVisible(false);
          if (!options.liveSync) updateAdminRefreshMeta();
          recordAdminReadBreadcrumb("FETCH_SUCCESS", {
            requestId,
            elapsedMs: Date.now() - startedAt,
            orderCount: orders.length,
            timing: { ...payload.timing, serverMs: payload.elapsedMs,
              transportMs: response.transportTiming?.elapsedMs,
              attempts: response.transportTiming?.attempts,
              decodeMs: Date.now() - decodeStartedAt },
          });
          return orders;
        } catch (error) {
          if (String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim() !== adminSessionToken) return null;
          const classification = classifyAdminReadFrontendError(error);
          recordAdminReadBreadcrumb(classification.event, {
            requestId,
            elapsedMs: Date.now() - startedAt,
            errorStage:
              String(error && error.message) === "ADMIN_SESSION_REQUIRED"
                ? "SESSION"
                : classification.stage,
            errorCode: normalizeAdminReadErrorCode(
              error && error.message,
              classification.event,
            ),
            timing: {
              transportMs: Math.max(0, Number(error?.elapsedMs) || 0),
              attempts: Math.max(0, Number(error?.attempts) || 0),
            },
          });
          if (String(error && error.message) === "ADMIN_SESSION_REQUIRED") {
            (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
            clearAdminOrderSnapshotSessionCache();
            setAdminAuthRetryButtonMode(false);
            showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
            return null;
          }
          if (isAdminNetworkRecoveryError(error)) {
            setAdminNetworkRecoveryPending("orders");
          } else {
            clearAdminNetworkRecoveryPending("orders");
          }
          const failureMessage = getAdminOrderReadFailureMessage(error);
          adminLastOrderReadFailureMessage = failureMessage;
          if (adminReadStatusEl && !silent) {
            setAdminStatusPanelVisible(true);
            adminReadStatusEl.className = "gas-test-status error";
            adminReadStatusEl.innerText = failureMessage;
          }
          if (!silent) {
            showAdminAuthOverlay(
              failureMessage,
              false,
              true,
            );
          }
          return null;
        }
      }

      async function fetchAdminOrdersFromGas(options = {}) {
        if (seasonViewEnabled) return readSeasonCards(!!options.forceReload, options.routinePoll);
        const requestId = String(
          options.requestId || createAdminDiagnosticRequestId("adminReadOrders"),
        ).slice(0, 160);
        if (!ADMIN_ORDER_SNAPSHOT_CLIENT_ENABLED) {
          return performAdminOrdersFetchFromGas({ ...options, requestId });
        }
        if (!adminOrderWorkspaceComplete && options.completeWorkspace !== true) {
          return fetchAdminOrderPageFromGas({ ...options, requestId });
        }
        return performAdminOrderSnapshotFetch({ ...options, requestId });
      }

      async function fetchInitialAdminOrdersWithRecovery(options = {}) {
        if (seasonViewEnabled) return readSeasonCards();
        const combinedResponse = !!adminLoginOrderBootstrap;
        // A combined response retains the mode requested before LINE auth. For
        // an existing session, read the full workspace directly in one request.
        const workspace = adminLoginOrderBootstrap
          ? adminLoginOrderBootstrap.workspace === true
          : isAdminStartupWorkspaceEnabled();
        if (workspace) options = { ...options, initialWorkspace: true, completeWorkspace: true, forceReload: true };
        const firstResult = await fetchAdminOrdersFromGas({
          ...options,
          initialDeliveryRecovery: true,
          networkRecovery: true,
          requestId: createAdminDiagnosticRequestId(
            "adminReadOrderSnapshot",
          ),
        });
        if (Array.isArray(firstResult)) return firstResult;
        if (combinedResponse) return null; // A failed combined read is shown, never silently re-fetched.
        if (
          adminBrowserIsOffline() ||
          adminNetworkRecoveryPending !== "orders" ||
          !(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)
        ) return null;

        if (options.silent !== true) {
          showAdminAuthOverlay(
            "首次讀取沒有完成，系統會在 2 秒後自動再試...",
            false,
            false,
            false,
            true,
          );
        }
        await new Promise(resolve =>
          window.setTimeout(resolve, ADMIN_INITIAL_ORDER_RETRY_DELAY_MS),
        );
        if (
          adminBrowserIsOffline() ||
          !(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)
        ) return null;

        if (options.silent !== true) {
          showAdminAuthOverlay(
            "正在自動重新讀取訂單...",
            false,
            false,
            false,
            true,
          );
        }
        return fetchAdminOrdersFromGas({
          ...options,
          networkRecovery: true,
          requestId: createAdminDiagnosticRequestId(
            "adminReadOrderSnapshot",
          ),
        });
      }

      async function loadAdminOrdersForCurrentView(options = {}) {
        if (adminOrderViewHasDraft()) {
          setAdminSearchStatus("已保留目前編輯內容，請先儲存或取消後再切換查詢。", true);
          return false;
        }
        const page = Math.max(1, Number(options?.page ?? adminCurrentPage) || 1);
        const queryRevision = ++adminOrderQueryRequestId;
        if (adminPendingCompleteWorkspace) {
          window.AdminDiagnostics?.finishFlow?.(adminPendingCompleteWorkspace.flow, { outcome: "interrupted", code: "WORKSPACE_QUERY_CHANGED" });
        }
        adminPendingCompleteWorkspace = null;
        if (!adminOrderWorkspaceComplete) {
          adminOrderPageNeedsRefresh = true;
          const mutationRevision = adminOrderMutationRevision;
          const flow = window.AdminDiagnostics?.beginFlow?.("query");
          setAdminSearchStatus("正在查詢完整訂單，保留上次結果…");
          const orders = await fetchAdminOrdersFromGas({ page, silent: true, networkRecovery: true, flow });
          if (queryRevision !== adminOrderQueryRequestId || mutationRevision !== adminOrderMutationRevision || adminOrderViewHasDraft()) {
            window.AdminDiagnostics?.finishFlow?.(flow, { outcome: "failure", code: "UNCONFIRMED" });
            return false;
          }
          if (!Array.isArray(orders) || !renderAdminOrders(orders)) {
            setAdminSearchStatus(adminLastOrderReadFailureMessage || "查詢尚未完成，已保留上次結果，請再試一次。", true);
            window.AdminDiagnostics?.finishFlow?.(flow, { outcome: "failure", code: "UNCONFIRMED" });
            return false;
          }
          adminInitialOrdersReady = true;
          adminOrderPageNeedsRefresh = false;
          updateStatsCounters(); handleBatchCheckChange(); updateNotifyButton(); applyReadOnlyModeToRealOrders();
          updateAdminRefreshMeta(); hideAdminAuthOverlay();
          setAdminSearchStatus(String(document.getElementById("searchBar")?.value || "").trim()
            ? `已從完整訂單中找到 ${adminOrderReadMeta.totalCount} 筆。` : "");
          window.AdminDiagnostics?.markFlow?.(flow, "ui_updated");
          window.AdminDiagnostics?.finishFlow?.(flow, { outcome: "success", code: "OK" });
          queueAdminCompleteWorkspaceLoad();
          return true;
        }
        adminCurrentPage = page;
        updateStatsCounters();
        applyCurrentFilter();
        handleBatchCheckChange();
        updateNotifyButton();
        applyReadOnlyModeToRealOrders();
        const keyword = String(document.getElementById("searchBar")?.value || "").trim();
        setAdminSearchStatus(keyword ? `已從完整訂單中找到 ${getFilteredAdminCards().length} 筆。` : "");
        return true;
      }

      async function syncLatestAdminOrdersToSnapshot() {
        if (!ADMIN_ORDER_SNAPSHOT_CLIENT_ENABLED) {
          return { ok: true, syncedCount: 0, skipped: true };
        }
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        const requestId = createAdminDiagnosticRequestId(
          "adminSyncOrderSnapshot",
        );
        try {
          if (!GAS_ORDERS_API_URL || !adminSessionToken) {
            throw new Error("ADMIN_SESSION_REQUIRED");
          }
          const response = await fetchWithTimeout(
            GAS_ORDERS_API_URL,
            {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "adminSyncOrderSnapshot",
                adminSessionToken,
                requestId,
              }),
            },
            ADMIN_READ_ORDERS_TIMEOUT_MS,
          );
          const payload = await response.json();
          if (payload?.error === "ADMIN_SESSION_REQUIRED") {
            throw new Error("ADMIN_SESSION_REQUIRED");
          }
          if (
            !response.ok ||
            payload?.ok !== true ||
            payload?.action !== "adminSyncOrderSnapshot"
          ) {
            throw new Error(
              String(payload?.error || "ADMIN_ORDER_SNAPSHOT_SYNC_FAILED"),
            );
          }
          markAdminSessionVerified(adminSessionToken);
          return payload;
        } catch (error) {
          if (String(error?.message || "") === "ADMIN_SESSION_REQUIRED") {
            (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
            showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          }
          return null;
        }
      }

      let adminManualOrderRefreshPending = false;
      async function refreshAdminOrdersManually() {
        if (adminManualOrderRefreshPending || adminAuthBlocksDataLoad) return false;
        const editing = () => hasBlockingAdminRefreshWork() || !!document.querySelector(
          '.modal-overlay.open, .card[data-customer-editing="true"], .admin-workflow-save:not(:disabled), .admin-note-editor[data-open="true"], #cards-container .batch-check[data-order-no]:checked, #cards-container input:focus, #cards-container select:focus',
        );
        if (editing()) {
          alert("目前有訂單正在編輯或處理中，請先儲存或取消後再重新整理。");
          return false;
        }
        adminManualOrderRefreshPending = true;
        resetAdminCompleteWorkspaceRetry();
        const queryFlow = window.AdminDiagnostics?.beginFlow?.("query");
        let querySucceeded = false;
        const requestId = ++adminOrderQueryRequestId;
        const mutationRevision = adminOrderMutationRevision;
        const refreshUiOwner = {};
        adminOrderRefreshUiOwner = refreshUiOwner;
        try {
          setAdminRefreshState(true, "正在同步最新訂單...");
          // Authenticated reads include durable pending mutations even when the
          // base version is unchanged. Compaction is not a prerequisite to read.
          // Reuse checked chunks and join an existing read instead of queuing
          // a second full download behind it.
          const adminOrders = await fetchAdminOrdersFromGas({ silent: true, networkRecovery: true, flow: queryFlow });
          if (requestId !== adminOrderQueryRequestId || mutationRevision !== adminOrderMutationRevision) return false;
          if (adminAuthBlocksDataLoad) {
            setAdminRefreshState(false, "請先完成登入。");
            return false;
          }
          if (editing()) {
            setAdminRefreshState(false, "已保留目前編輯內容，稍後再同步。");
            return false;
          }
          if (!Array.isArray(adminOrders) || adminOrders.adminReadMeta?.snapshotStale) {
            setAdminRefreshState(false, adminLastOrderReadFailureMessage || "同步失敗，原本畫面已保留；請稍後再試。");
            return false;
          }
          const liveVersion = adminOrders.adminReadMeta?.snapshotLiveVersion;
          if (!adminInitialOrdersReady || adminOrderReadMeta.serverFiltered || !liveVersion || liveVersion !== adminOrderReadMeta.snapshotLiveVersion) {
            if (!renderAdminOrders(adminOrders)) {
              setAdminRefreshState(false, "重新整理失敗，原本畫面已保留；請稍後再試。");
              return false;
            }
            updateStatsCounters();
            syncAdminSearchMatches();
            applyCurrentFilter();
            handleBatchCheckChange();
            updateNotifyButton();
            applyReadOnlyModeToRealOrders();
          }
          adminInitialOrdersReady = true;
          adminOrderPageNeedsRefresh = false;
          clearAdminNetworkRecoveryPending("orders");
          adminLastOrderReadFailureMessage = "";
          const status = document.getElementById("adminReadStatus");
          if (status) { status.innerText = ""; setAdminStatusPanelVisible(false); }
          const addTrigger = document.querySelector(".btn-add-order-trigger");
          if (addTrigger) { addTrigger.disabled = false; addTrigger.setAttribute("aria-disabled", "false"); }
          hideAdminAuthOverlay();
          updateAdminRefreshMeta();
          queueAdminCompleteWorkspaceLoad();
          querySucceeded = true;
          return true;
        } catch (error) {
          if (requestId === adminOrderQueryRequestId) setAdminRefreshState(false, "同步失敗，原本畫面已保留；請稍後再試。");
          return false;
        } finally {
          adminManualOrderRefreshPending = false;
          try {
            if (adminOrderRefreshUiOwner === refreshUiOwner) {
              adminOrderRefreshUiOwner = null;
              setAdminRefreshState(false);
            }
            if (querySucceeded) window.AdminDiagnostics?.markFlow?.(queryFlow, "ui_updated");
          } catch (error) {
            querySucceeded = false;
            throw error;
          } finally {
            window.AdminDiagnostics?.finishFlow?.(queryFlow, { outcome: querySucceeded ? "success" : "failure", code: querySucceeded ? "OK" : "UNCONFIRMED" });
          }
        }
      }

      function reloadAdminPage() {
        if (hasBlockingAdminRefreshWork()) {
          alert("目前有訂單正在編輯或處理中，請先儲存或取消後再重新整理。");
          return;
        }

        document.querySelectorAll(".btn-refresh-orders").forEach((button) => {
          button.disabled = true;
          button.innerText = "整理中...";
        });
        window.location.reload();
      }

      async function refreshAdminOrdersFromOverlay(options = {}) {
        if (adminAuthBlocksDataLoad || adminOverlayRefreshPending) return false;
        if (adminInitialOrdersReady && adminOrderViewHasDraft()) return false;
        if (options.background !== true) resetAdminCompleteWorkspaceRetry();
        adminOverlayRefreshPending = true;
        const queryFlow = window.AdminDiagnostics?.beginFlow?.("query");
        let querySucceeded = false;
        const refreshUiOwner = {};
        adminOrderRefreshUiOwner = refreshUiOwner;
        try {
        setAdminRefreshState(true, "正在重新讀取訂單...");
        if (!options.background) showAdminAuthOverlay("正在重新讀取訂單...", false, true, true);
        const requestId = ++adminOrderQueryRequestId;
        const mutationRevision = adminOrderMutationRevision;
        const adminOrders = await fetchAdminOrdersFromGas({
          networkRecovery: options?.networkRecovery === true,
          silent: options.background === true,
          flow: queryFlow,
        });
        if (requestId !== adminOrderQueryRequestId || mutationRevision !== adminOrderMutationRevision || (adminInitialOrdersReady && adminOrderViewHasDraft())) return false;
        if (adminAuthBlocksDataLoad) {
          setAdminRefreshState(false, "請先完成登入。");
          return false;
        }
        if (options.background && (document.visibilityState === "hidden" || hasBlockingAdminRefreshWork() ||
            document.querySelector('.modal-overlay.open, .card[data-customer-editing="true"], .admin-workflow-save:not(:disabled), .admin-note-editor[data-open="true"], #cards-container .batch-check[data-order-no]:checked, #cards-container input:focus, #cards-container select:focus'))) {
          setAdminRefreshState(false, "已保留目前畫面，稍後再同步。");
          return false;
        }
        if (!Array.isArray(adminOrders) || !renderAdminOrders(adminOrders)) {
          const message = adminLastOrderReadFailureMessage || "完整訂單尚未載入，已保留原畫面；稍後會自動重試。";
          setAdminRefreshState(false, message);
          const status = document.getElementById("adminReadStatus");
          if (status) { status.innerText = message; status.className = "gas-test-status warning"; setAdminStatusPanelVisible(true); }
          if (!options.background) showAdminAuthOverlay(message, false, true);
          return false;
        }

        // A successful startup retry is the first live workspace, just like initial load.
        if (!adminInitialOrdersReady) {
          adminOrderWorkspaceComplete = adminOrders.adminReadMeta?.serverFiltered !== true;
        }
        updateStatsCounters();
        syncAdminSearchMatches();
        applyCurrentFilter();
        handleBatchCheckChange();
        updateNotifyButton();
        applyReadOnlyModeToRealOrders();
        updateAdminRefreshMeta();
        clearAdminNetworkRecoveryPending("orders");
        adminLastOrderReadFailureMessage = "";
        const status = document.getElementById("adminReadStatus");
        if (status) { status.innerText = ""; setAdminStatusPanelVisible(false); }
        adminInitialOrdersReady = true;
        adminOrderPageNeedsRefresh = false;
        const addTrigger = document.querySelector(".btn-add-order-trigger");
        if (addTrigger) { addTrigger.disabled = false; addTrigger.setAttribute("aria-disabled", "false"); }
        if (!adminAuthBlocksDataLoad) hideAdminAuthOverlay();
        queueAdminCompleteWorkspaceLoad();
        await reconcilePendingAdminShipment();
        querySucceeded = true;
        return true;
        } catch (error) {
          if (!adminStartupGuardEnabled || adminInitialOrdersReady) throw error;
          if (!adminAuthBlocksDataLoad) showAdminAuthOverlay("尚未取得最新訂單，請重新讀取。",false,true,false,true);
          return false;
        } finally {
          adminOverlayRefreshPending = false;
          try {
            if (adminOrderRefreshUiOwner === refreshUiOwner) {
              adminOrderRefreshUiOwner = null;
              setAdminRefreshState(false);
            }
            if (querySucceeded) window.AdminDiagnostics?.markFlow?.(queryFlow, "ui_updated");
          } catch (error) {
            querySucceeded = false;
            throw error;
          } finally {
            window.AdminDiagnostics?.finishFlow?.(queryFlow, { outcome: querySucceeded ? "success" : "failure", code: querySucceeded ? "OK" : "UNCONFIRMED" });
          }
        }
      }
      window.refreshAdminOrdersFromOverlay = refreshAdminOrdersFromOverlay;
      window.hideAdminAuthOverlay = hideAdminAuthOverlay;

      async function fetchAdminProductCatalogFromGas({ fresh = false, preserveDraft = false } = {}) {
        const adminSessionToken = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim();
        if (adminProductCatalogLoadPromise?.sessionToken === adminSessionToken) {
          if (!fresh) return adminProductCatalogLoadPromise;
          await adminProductCatalogLoadPromise;
          // A new opener must read after earlier in-flight data, not reuse an
          // older response that started before a product change.
          if (adminSessionToken !== String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim()) return null;
        }

        const readEpoch = adminProductCatalogMutationEpoch;
        const generation = ++productCatalogReadGeneration;
        const current = () => generation === productCatalogReadGeneration &&
          adminSessionToken === String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim();
        const loadPromise = (async () => {
        setAdminProductCatalogState(false, "讀取管理員商品目錄中...");
        adminProductCatalogLoading = true;
        adminProductCatalogReadFailed = false;
        renderProductManagement();
        renderShippingManifest();

        try {
          const payload = await requestAdminProductCatalog(adminSessionToken, false);
          if (!current()) return null;
          if (readEpoch !== adminProductCatalogMutationEpoch || productManagementSaveInFlight) {
            adminProductCatalogLoading = false;
            return preserveDraft ? null : adminProductCatalog;
          }
          markAdminSessionVerified(adminSessionToken);
          adminProductCatalog = payload.products.slice();
          adminProductCatalogVersion = String(payload.catalogVersion || "");
          adminProductCatalogLoading = false;
          adminSiteSettings = {
            ...adminSiteSettings,
            ...(payload.siteSettings || {}),
          };
          setAdminProductCatalogState(true, "✅ 管理員商品目錄讀取成功");
          renderProductManagement();
          renderShippingManifest();
          refreshNewOrderProductOptions();
          updateNewOrderAmountPreview();
          return adminProductCatalog;
        } catch (error) {
          if (!current()) return null;
          console.error("GAS 商品目錄讀取失敗", error);
          adminProductCatalogLoading = false;
          if (String(error?.message) === "ADMIN_SESSION_REQUIRED") {
            (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
            setAdminAuthRetryButtonMode(false);
            if (!preserveDraft) showAdminAuthOverlay("登入已過期，請重新登入後繼續。", true);
          }
          adminProductCatalogReadFailed = true;
          setAdminProductCatalogState(
            false,
            preserveDraft ? "商品目錄讀取失敗，請在目前表單重新讀取商品。" : "商品目錄讀取失敗，請再按新增訂單重試。",
            true,
          );
          renderProductManagement();
          return null;
        }
        })();

        loadPromise.sessionToken = adminSessionToken;
        adminProductCatalogLoadPromise = loadPromise;
        try {
          return await loadPromise;
        } finally {
          if (adminProductCatalogLoadPromise === loadPromise) {
            adminProductCatalogLoadPromise = null;
            adminProductCatalogLoading = false;
            refreshProductStatisticsDisplay();
            const trigger = document.querySelector(".btn-add-order-trigger");
            if (trigger) { trigger.disabled = false; trigger.setAttribute("aria-disabled", "false"); }
          }
        }
      }

      let productCatalogReadGeneration = 0;
      let productStatisticsFlight = null;
      let productStatisticsLoadedKey = "";
      let productStatisticsNotice = null;
      let productStatisticsGroups = null;
      let productStatisticsGroupRevision = 0;

      async function requestAdminProductCatalog(adminSessionToken, includeOperations) {
        const url = String(GAS_ORDERS_API_URL || "").trim();
        if (!url || !adminSessionToken) throw new Error("ADMIN_SESSION_REQUIRED");
        const response = await fetchAdminRecoverableResponse(url, {
          method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({action: "adminReadProductCatalog", adminSessionToken, includeOperations,
            requestId: createAdminDiagnosticRequestId("adminReadProductCatalog")}),
        }, ADMIN_READ_PRODUCT_CATALOG_TIMEOUT_MS);
        const payload = await response.json();
        if (response.ok === false || payload?.action !== "adminReadProductCatalog" || payload.ok !== true ||
            !Array.isArray(payload.products)) {
          throw new Error(String(payload?.error || "PRODUCT_CATALOG_READ_FAILED"));
        }
        return payload;
      }

      function getProductStatisticsKey() {
        // Per-page only. A refresh, session change or newer product/order version
        // invalidates an outstanding scan, including one for the same product.
        if (productStatisticsGroups !== adminGroupOrders) {
          productStatisticsGroups = adminGroupOrders;
          productStatisticsGroupRevision++;
        }
        return JSON.stringify([(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY), productCatalogReadGeneration, productStatisticsGroupRevision,
          adminProductCatalogVersion, adminProductCatalogMutationEpoch, adminOrderMutationRevision,
          adminOrderReadMeta.snapshotLiveVersion || "", adminOrderSnapshotVersion]);
      }

      function getCurrentProductOperations() {
        return productStatisticsLoadedKey && productStatisticsLoadedKey === getProductStatisticsKey() ? adminProductOperations : null;
      }

      function getProductStatisticsMessage() {
        return productStatisticsNotice?.key === getProductStatisticsKey() ? productStatisticsNotice.text : "";
      }

      function getProductStatisticsLabel(code) {
        const stats = getCurrentProductOperations();
        const item = stats?.byCode[code];
        if (item) return `已訂 ${item.bookedQty} · 已寄 ${item.shippedQty}${stats.complete ? "" : "（部分統計）"}${getProductStatisticsMessage() ? "（上次統計）" : ""}`;
        return productStatisticsFlight?.key === getProductStatisticsKey() ? "統計讀取中…" : "查看訂單統計";
      }

      function refreshProductStatisticsDisplay() {
        const button = document.getElementById?.("productStatisticsLoad");
        if (button) {
          const loading = productStatisticsFlight?.key === getProductStatisticsKey();
          button.disabled = loading || !adminProductsReady || productManagementSaveInFlight;
          button.textContent = loading ? "統計讀取中…" : getCurrentProductOperations() ? "更新訂單統計" : "讀取訂單統計";
        }
        const feedback = document.getElementById?.("productStatisticsFeedback");
        if (feedback) {
          const stats = getCurrentProductOperations();
          feedback.textContent = getProductStatisticsMessage() || (stats
            ? (stats.complete ? "已取得訂單統計，展開商品可查看明細。" : "部分訂單無法計入，展開商品可查看已取得的明細。") : "");
        }
        for (const chip of document.querySelectorAll?.("[data-product-stat-code]") || []) {
          chip.textContent = getProductStatisticsLabel(chip.dataset.productStatCode);
        }
        if (document.getElementById?.("productOperationsModal") && adminProductOperationsModalCode) renderProductOperationsModal();
      }

      async function loadProductOperations(force = false) {
        const token = (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        if (adminProductCatalogLoadPromise?.sessionToken === token) await adminProductCatalogLoadPromise;
        if (!token || token !== (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) ||
            !adminProductsReady || productManagementSaveInFlight) return null;
        const key = getProductStatisticsKey();
        if (productStatisticsFlight?.key === key) return productStatisticsFlight.promise;
        if (!force && getCurrentProductOperations() && !getProductStatisticsMessage()) return adminProductOperations;
        const flight = {key, promise: null};
        productStatisticsFlight = flight;
        productStatisticsNotice = null;
        flight.promise = (async () => {
          try {
            const payload = await requestAdminProductCatalog(token, true);
            if (key !== getProductStatisticsKey()) return null;
            if (String(payload.catalogVersion || "") !== adminProductCatalogVersion) {
              throw new Error("PRODUCT_STATISTICS_CATALOG_CHANGED");
            }
            const stats = payload.productOperations;
            if (!stats || stats.errorCode || typeof stats.complete !== "boolean" ||
                !stats.byCode || typeof stats.byCode !== "object" || Array.isArray(stats.byCode) ||
                !Object.values(stats.byCode).every(item => Number.isSafeInteger(item?.bookedQty) && item.bookedQty >= 0 &&
                  Number.isSafeInteger(item.shippedQty) && item.shippedQty >= 0 &&
                  Array.isArray(item.bookedOrders) && Array.isArray(item.shippedOrders))) {
              throw new Error("PRODUCT_OPERATIONS_READ_FAILED");
            }
            // Never apply the product rows, prices, stock or settings returned
            // by a statistics scan to the editable catalog or order form.
            adminProductOperations = stats;
            productStatisticsLoadedKey = key;
            return stats;
          } catch (error) {
            if (key !== getProductStatisticsKey()) return null;
            const messages = {
              PRODUCT_STATISTICS_CATALOG_CHANGED: "商品目錄已更新，請先重新整理商品，再讀取統計。",
              ADMIN_SESSION_REQUIRED: "登入已過期，請重新登入後再讀取統計。",
            };
            const specific = messages[error.message];
            if (specific) {
              productStatisticsLoadedKey = "";
              adminProductOperations = null;
            }
            productStatisticsNotice = {key, text: specific || (getCurrentProductOperations()
              ? "統計更新失敗，顯示上次統計。請重新讀取統計。" : "訂單統計讀取失敗，請重新讀取統計。")};
            return null;
          } finally {
            if (productStatisticsFlight === flight) {
              productStatisticsFlight = null;
              refreshProductStatisticsDisplay();
            }
          }
        })();
        refreshProductStatisticsDisplay();
        return flight.promise;
      }

      // Progress is separate from the shipment acknowledgement. Never repeat a
      // mutation on a timeout. Each wake can only claim already saved tasks.
      const activeNoticeGroups = new Map();
      let noticeTurns=Promise.resolve(), noticeSerial=0;
      // The page shares a single foreground turn per five notices. Shipping
      // submissions and UI interactions do not wait for this chain.
      function noticeTurn(group,quick) {
        const run=noticeTurns.then(async()=>{
          if (!groupCurrent(group)) throw Error("NOTICE_CANCELLED");
          const response=await fetchWithTimeout(GAS_ORDERS_API_URL,{
            method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},
            body:JSON.stringify({action:"adminDispatchNotices",adminSessionToken:group.owner,
              key:group.key,first:quick.first,count:quick.count,collect:!group.date && quick.count<=20})
          },30000,true);
          const answer=await response.json();
          if (!response.ok || answer?.action!=="adminDispatchNotices") throw Error("NOTICE_CHECK");
          return answer;
        });
        noticeTurns=run.catch(()=>{});
        return run;
      }
      let quickLineOwner = "", quickLineTasks = new Set();
      const noticeToken = () => (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
      function clearNoticeGroups() {
        activeNoticeGroups.clear();
        noticeTurns=Promise.resolve();noticeSerial=0;
        quickLineTasks.clear();
        document.getElementById("noticeProgress")?.replaceChildren();
      }
      function groupCurrent(group) {
        return activeNoticeGroups.get(group.key) === group && group.epoch === seasonListEpoch &&
          group.owner === noticeToken();
      }
      function showNoticeProgress(group, report, interrupted = false) {
        if (!groupCurrent(group)) return;
        const {total, sent, waiting, manual, review} = report;
        const title = group.date ? "已儲存出貨日期" : "已確認 " + total + " 張寄出";
        const info = group.label ? [group.label] : [];
        if (total > manual) info.push("LINE 已受理 " + sent + "／" + (total-manual));
        if (waiting) info.push(interrupted ? waiting + " 筆待背景核對" : waiting + " 筆處理中");
        if (manual) info.push(manual + " 筆需人工通知");
        if (review) info.push(review + " 筆待查核，請查看 LINE 通知");
        const parts=[title,...info].map(section=>{
          const part=document.createElement("span");
          part.textContent=section;
          if (!section.includes("待查核")) part.style.whiteSpace="nowrap";
          return part;
        });
        group.text.replaceChildren(...parts);
        group.element.classList.toggle("attention",Boolean((interrupted && waiting) || review || manual));
        group.report=report;
        if (sent===total && !group.clearTimer) group.clearTimer=setTimeout(()=>{
          if (groupCurrent(group)) {group.element.remove();activeNoticeGroups.delete(group.key);}
        },20000);
      }
      function reflectQuickNotices(orders) {
        for (const group of activeNoticeGroups.values()) {
          if (!groupCurrent(group)) {group.element.remove();activeNoticeGroups.delete(group.key);continue;}
          if (group.busy || (!group.report?.waiting && !group.report?.review)) continue;
          const view=group.nos.map(no=>orders.find(o=>o.orderNo===no));
          if (!view.every(o=>o && o.lastNotificationType===group.kind &&
              (group.date ? o.expectedShippingDate===group.date : o.orderStatus==="已寄出"))) continue;
          const count=s=>view.filter(o=>o.notificationStatus===s).length;
          const sent=count("sent"), manual=count("manual_required"), waiting=count("pending_send");
          if (sent < group.report.sent) continue;
          showNoticeProgress(group,{total:view.length, sent,manual,waiting,review:view.length-sent-manual-waiting},true);
        }
      }
      function beginNoticeGroup(key,quick,nos,owner,date) {
        if (!key || !quick || !owner || owner!==noticeToken() || quick.count!==nos.length ||
            !Number.isSafeInteger(quick.first) || quick.first<2 || activeNoticeGroups.has(key)) return;
        if (quickLineOwner!==owner) {clearNoticeGroups();quickLineOwner=owner;}
        const host=document.getElementById("noticeProgress");
        if (!host) return;
        const element=document.createElement("div"), text=document.createElement("span"), close=document.createElement("button");
        close.type="button";close.textContent="關閉";
        const group={key,owner,nos,date,kind:date?"schedule_notice":"shipment_notice",element,text,
          label:date?"":"第 "+(++noticeSerial)+" 批 · "+new Date().toLocaleTimeString("zh-TW",{hour12:false,hour:"2-digit",minute:"2-digit",second:"2-digit",timeZone:"Asia/Taipei"}),
          busy:true,epoch:seasonListEpoch};
        activeNoticeGroups.set(key,group);
        element.append(text,close);host.prepend(element);
        close.onclick=()=>{element.hidden=true;if(!group.busy) {element.remove();activeNoticeGroups.delete(key);}};
        const manual=quick.manual || 0;
        showNoticeProgress(group,{total:nos.length,sent:0,manual,waiting:nos.length-manual,review:0});
        void dispatchNoticeGroup(group,quick);
      }
      async function dispatchNoticeGroup(group,quick) {
        let interrupted=false, busyRetries=0;
        try {
          for (let round=0;round<Math.ceil(quick.count/5)+1 && group.report.waiting;) {
            if (!groupCurrent(group)) return;
            const answer=await noticeTurn(group,quick), r=answer?.report;
            if (!groupCurrent(group)) return;
            if (!answer.ok && answer.error==="NOTICE_BUSY" && busyRetries<2) {
              await new Promise(resolve=>setTimeout(resolve,[700,1800][busyRetries++]));
              continue;
            }
            round++;
            if (!answer.ok || !r ||
                ![r.sent,r.waiting,r.manual,r.review,r.ready].every(v=>Number.isInteger(v)&&v>=0) ||
                r.total!==quick.count || r.sent+r.waiting+r.manual+r.review!==quick.count ||
                r.ready>r.waiting || r.sent<group.report.sent) throw Error("NOTICE_CHECK");
            showNoticeProgress(group,r);
            if (!r.ready) break;
          }
        } catch {interrupted=true;}
        finally {
          if (groupCurrent(group)) {
            group.busy=false;
            if (group.report.waiting) showNoticeProgress(group,group.report,true);
            if (group.report.review || interrupted || group.report.waiting) {
              noticeNextCheck=0;
              scheduleLineNoticeCheck();
            }
            if (group.element.hidden) {group.element.remove();activeNoticeGroups.delete(group.key);}
            requestAdminWake(true);
          }
        }
      }

      let noticeChecking = false;
      let noticeNextCheck = 0;
      let noticeTimer;
      let noticePage = 0;
      let noticeFailures = 0, noticeOwner = "", noticePending = false;
      const NOTICE_NORMAL = 600000, NOTICE_BUSY = 30000;
      function scheduleLineNoticeCheck(orders) {
        window.clearTimeout(noticeTimer);
        const token = (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        if (token !== noticeOwner) {
          noticeOwner = token;
          if (quickLineOwner !== token) {clearNoticeGroups();quickLineOwner=token;}
          noticePage = noticeFailures = noticeNextCheck = 0;
          noticePending = false;
          const old = document.getElementById("line-notice-status");
          if (old) { old.replaceChildren(); old.hidden = true; }
        }
        if (Array.isArray(orders)) {
          const pending = orders.some(o => o?.notificationStatus === "pending_send" && o.lastNotificationMethod === "line_push");
          if (pending && !noticePending) noticeNextCheck = Math.min(noticeNextCheck,Date.now()+NOTICE_BUSY);
          noticePending = pending;
        }
        if (!token || noticeChecking || document.hidden || adminBrowserIsOffline() ||
            nextAdminSyncDelay() === null || !orderListVisible()) return;
        const delay = noticeNextCheck - Date.now();
        if (delay <= 0) void checkLineNotices(null,noticePage,true);
        else noticeTimer = window.setTimeout(() => scheduleLineNoticeCheck(),delay);
      }

      // Read separately. Never reload order cards or discard an open draft.
      async function checkLineNotices(retry, page = noticePage, automatic = false) {
        const box = document.getElementById("line-notice-status");
        const token = (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        if (!box || noticeChecking) return;
        if (!token) { box.hidden = true; box.replaceChildren(); return; }
        if (retry && !window.confirm("確認已查核訂單 " + retry.orderNo +
            "？補發會沿用原通知識別碼。若已另外聯絡客人，請取消。")) return;
        noticeChecking = true;
        window.clearTimeout(noticeTimer);
        const epoch = seasonListEpoch;
        const stillCurrent = () => epoch === seasonListEpoch && token ===
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        let publish = false, authError = false;
        const details = document.createElement("details");
        details.open = !!retry || !!box.querySelector("details[open]");
        const summary = document.createElement("summary");
        summary.style.cursor = "pointer";
        details.append(summary);
        const button = (parent, text, fn) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = text;
          b.className = "line-notice-action";
          b.addEventListener("click", fn);
          parent.append(b);
        };
        const labels = {order_confirmation:"客人下單確認", admin_new_order:"新單群組通知",
          admin_create_order:"代建群組通知", schedule_notice:"出貨日期", change_notice:"訂單異動",
          shipment_notice:"寄出通知", cancellation_notice:"取消通知"};
        const states = {retry:"暫時失敗，排程會補發", sending:"正在確認發送結果",
          accepted:"LINE 已受理，等待更新紀錄", queued:"等待排程處理",
          changed:"訂單或收件資料已變動，已停止補發", expired:"已超過安全重試時間，請人工核對"};
        try {
          box.querySelectorAll("button").forEach(b => b.disabled = true);
          const payload = retry ? {action:"adminRetryLineNotice", noticeId:retry.id, tries:retry.tries, confirm:true}
                                : {action:"adminListLineNotices"};
          const response = await fetchWithTimeout(GAS_ORDERS_API_URL, {
            method:"POST", headers:{"Content-Type":"text/plain;charset=utf-8"},
            body:JSON.stringify({...payload, page, adminSessionToken:token})
          }, 20000, true);
          const result = await response.json();
          if (!stillCurrent()) return;
          authError = [401,403].includes(response.status) ||
            ["ADMIN_SESSION_REQUIRED","ADMIN_ACCESS_DENIED"].includes(result?.errorCode || result?.error);
          if (!response.ok || !result?.ok || !Array.isArray(result.notices) ||
              !Number.isSafeInteger(result.total) || result.total < 0) throw Error("NOTICE_READ");
          noticeFailures = 0;
          quickLineTasks=new Set(result.notices.filter(n=>n.expedited).map(n=>n.kind+"|"+n.orderNo));
          const moving = result.notices.some(n => ["queued","retry","sending","accepted"].includes(n.state));
          noticeNextCheck = Date.now() + (moving || noticePending ? NOTICE_BUSY : NOTICE_NORMAL);
          publish = true;
          noticePage = result.page || 0;
          box.hidden = result.total === 0;
          summary.textContent = "LINE 通知有 " + result.total + " 筆待確認";
          for (const n of result.notices) {
            const row = document.createElement("div");
            const reason = n.http && n.http !== 409 ? "發送失敗，請先排除原因" : "結果不明，請先查核";
            const title = document.createElement("span");
            title.textContent = n.orderNo + " · " + (labels[n.kind] || "訂單通知");
            const message = document.createElement("span");
            message.textContent = (states[n.state] || reason) + (n.http ? " (" + n.http + ")" : "");
            row.append(title, message);
            if (n.canRetry) button(row, "查核後補發", () => checkLineNotices(n));
            details.append(row);
          }
          if (noticePage) button(details, "上一頁", () => checkLineNotices(null, noticePage - 1));
          if (result.total > (noticePage + 1)*30) button(details, "下一頁", () => checkLineNotices(null, noticePage + 1));
        } catch {
          if (!stillCurrent()) return;
          noticeFailures++;
          noticeNextCheck = Date.now() + (authError ? 60000 : [5000,15000,60000][Math.min(noticeFailures-1,2)]);
          publish = !automatic || authError || noticeFailures >= 3;
          if (publish) {
            box.hidden = false;
            details.open = true;
            summary.textContent = retry ? "補發結果尚未確認，請先重新查詢" :
              authError ? "LINE 通知查詢需要重新確認登入" : "暫時無法查詢 LINE 通知，稍後會自動再試";
          }
        } finally {
          noticeChecking = false;
          const current = (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          if (epoch === seasonListEpoch && token === current && publish) {
            button(details, "重新查詢", () => checkLineNotices());
            box.replaceChildren(details);
          } else {
            box.querySelectorAll("button").forEach(b => b.disabled = false);
          }
          if (!current || current !== token) {
            box.hidden = true;
            box.replaceChildren();
          }
          scheduleLineNoticeCheck();
        }
      }

      function renderAdminOrders(adminOrders) {
        scheduleLineNoticeCheck(adminOrders);
        if (Array.isArray(adminOrders)) reflectQuickNotices(adminOrders);
        const cardsContainer = document.getElementById("cards-container");

        if (!cardsContainer || !Array.isArray(adminOrders)) {
          return false;
        }

        try {
          const visibleAdminOrders = seasonViewEnabled ? adminOrders.slice() : mergePendingAdminSnapshotOrderOverlays(
            adminOrders,
          );
          const readMeta = adminOrders.adminReadMeta || {};
          adminOrderReadMeta = {
            ...readMeta,
            snapshotLiveVersion: String(readMeta.snapshotLiveVersion || ""),
            serverFiltered: readMeta.serverFiltered === true,
            totalCount: Math.max(0, Number(readMeta.totalCount) || 0),
            page: Math.max(1, Number(readMeta.page) || 1),
            pageSize: Math.max(
              1,
              Number(readMeta.pageSize) || ADMIN_ORDERS_PER_PAGE,
            ),
            totalPages: Math.max(1, Number(readMeta.totalPages) || 1),
            statusCounts: {
              pending: Math.max(
                0,
                Number(readMeta.statusCounts?.pending) || 0,
              ),
              notice: Math.max(
                0,
                Number(readMeta.statusCounts?.notice) || 0,
              ),
            },
          };
          adminCurrentPage = adminOrderReadMeta.page;
          Object.defineProperty(visibleAdminOrders, "adminReadMeta", { value: adminOrderReadMeta, configurable: true });
          latestAdminOrders = visibleAdminOrders;
          if (visibleAdminOrders.length === 0) {
            syncOrderDropdowns(0);
            cardsContainer.innerHTML = `
              <div class="status-msg">
                目前沒有符合條件的訂單
              </div>
            `;
            selectedOrderNos.clear();
            unconfirmedNotificationOrderNos.clear();
            updateAdminPagination(0);
            syncBatchSelectionUi();
            renderShippingManifest();
            window.AdminReopen?.rendered(adminOrders);
            return true;
          }
          applyCurrentFilter();
          window.AdminReopen?.rendered(adminOrders);
          return true;
        } catch (error) {
          const adminReadStatusEl = document.getElementById("adminReadStatus");

          if (adminReadStatusEl) {
            setAdminStatusPanelVisible(true);
            adminReadStatusEl.className = "gas-test-status error";
            adminReadStatusEl.innerText =
              "⚠️ 真實訂單卡渲染失敗，原畫面已保留。";
          }

          return false;
        }
      }

      function replaceAdminOrderLocally(order, restoreState = null) {
        const cardsContainer = document.getElementById("cards-container");
        const orderNo = String(order?.orderNo || "").trim();
        if (!cardsContainer || !orderNo) return false;

        try {
          adminOrderMutationRevision++;
          if (adminPendingCompleteWorkspace?.flow) {
            window.AdminDiagnostics?.finishFlow?.(adminPendingCompleteWorkspace.flow, { outcome: "interrupted", code: "WORKSPACE_MUTATION_CHANGED" });
          }
          adminPendingCompleteWorkspace = null;
          const nextOrders = latestAdminOrders.slice();
          Object.defineProperty(nextOrders, "adminReadMeta", { value: adminOrderReadMeta, configurable: true });
          const index = nextOrders.findIndex(
            (item) => String(item?.orderNo || "") === orderNo,
          );
          if (index === -1) {
            if (adminOrderReadMeta.serverFiltered === true) {
              preserveAdminOrderUntilSnapshot(order);
              adminOrderPageNeedsRefresh = true;
              refreshAdminOrdersInBackground();
              return true;
            }
            nextOrders.unshift(order);
          } else {
            nextOrders[index] = { ...nextOrders[index], ...order };
          }
          latestAdminOrders = nextOrders;
          scheduleLineNoticeCheck(nextOrders);
          moveAdminPageToOrder(orderNo);
          applyCurrentFilter();
          updateStatsCounters();
          handleBatchCheckChange();
          updateNotifyButton();
          applyReadOnlyModeToRealOrders();
          restoreAdminOrderCardAfterRender(restoreState || { orderNo });
          if (adminOrderReadMeta.serverFiltered === true) {
            adminOrderPageNeedsRefresh = true;
            refreshAdminOrdersInBackground();
          }
          return true;
        } catch (error) {
          return false;
        }
      }

      let adminLiveSyncTimer = null;
      let adminLiveSyncRunning = false;
      let adminLiveSyncInitialized = false;
      let adminLiveSyncFailures = 0;
      const ADMIN_LIVE_SYNC_INTERVAL_MS = 10000;
      const ADMIN_IDLE_PAUSE_MS = 900000;
      let adminLastActivity = Date.now(), adminWakeTimer = null;
      let adminWakeForced = false, adminLastSyncAt = 0;
      let adminLastResumeAt = 0;
      function orderListVisible() {
        return !!document.getElementById("order-page-section")?.offsetWidth;
      }
      function nextAdminSyncDelay() {
        const idle = Date.now() - adminLastActivity;
        if (idle >= ADMIN_IDLE_PAUSE_MS) return null;
        if (!orderListVisible() || idle >= 300000) return 60000;
        return idle >= 60000 ? 30000 : ADMIN_LIVE_SYNC_INTERVAL_MS;
      }
      function noteAdminActivity() {
        if (document.hidden) return;
        const prior = Date.now() - adminLastActivity;
        adminLastActivity = Date.now();
        if (prior >= 60000 && adminInitialOrdersReady) requestAdminWake();
      }
      // Coalesce focus, pageshow, visibility, network and same-origin tab signals.
      // An archive hint must not be lost if a read started before the hint.
      function requestAdminWake(force = false) {
        if (force) adminWakeForced = true;
        if (document.hidden || adminBrowserIsOffline() || !adminInitialOrdersReady) return;
        if (!force) adminLastActivity = Date.now();
        if (adminWakeTimer !== null) return;
        adminWakeTimer = window.setTimeout(async () => {
          adminWakeTimer = null;
          if (document.hidden || adminBrowserIsOffline() || adminAuthBlocksDataLoad ||
              adminNetworkRecoveryInFlight || adminPersistentSessionChangePending) return;
          if (adminLiveSyncRunning || adminManualOrderRefreshPending || seasonReloading) return;
          const urgent = adminWakeForced;
          adminWakeForced = false;
          if (!urgent && !adminResumeNeedsCheck && !adminOrderViewHasDraft() &&
              Date.now() - Math.max(adminLastResumeAt,adminLastSyncAt) < 1200 && adminLiveSyncTimer !== null) return;
          adminLastResumeAt = Date.now();
          if (getOpenAdminContentCards().length && (adminProductCatalogReadFailed ||
              Date.now() - lastEditCatalogRead >= 60000)) void startAdminContentCatalogSync();
          scheduleLineNoticeCheck();
          if (adminBatchProcessing || adminCreateOrderSubmitting || adminAddOrderOpening ||
              adminCreateProductsRefreshing || adminGroupOrderSubmitting) {
            scheduleAdminLiveOrderSync();
            return;
          }
          if (!canRunAdminLiveOrderSync() && (adminOrderViewHasDraft() || selectedOrderNos.size)) {
            // Check for archival without applying a snapshot on top of the draft.
            if (!seasonViewEnabled || hasAdminOrderPageRequestForCurrentSession()) return;
            adminLiveSyncRunning = true;
            try {
              const inspection = {inspectOnly:true, query:adminOrderQueryRequestId, mutation:adminOrderMutationRevision};
              try {
                const checked = await readSeasonCards(false,inspection);
                if (checked && !loadPendingAdminShipment()) markAdminSessionVerified();
              } finally { inspection.trace?.finish(); }
            } catch { /* No changes to the editor. Server still checks revision on save. */ }
            finally {
              adminLiveSyncRunning = false;
              scheduleAdminLiveOrderSync();
              if (adminWakeForced) requestAdminWake(true);
            }
            return;
          }
          scheduleAdminLiveOrderSync(0);
        }, 180);
      }

      function canRunAdminLiveOrderSync() {
        return !seasonReloading && ADMIN_ORDER_SNAPSHOT_CLIENT_ENABLED && (adminInitialOrdersReady || (adminInitialOrderLoadSettled && adminNetworkRecoveryPending === "orders")) &&
          !adminAuthBlocksDataLoad && document.visibilityState !== "hidden" &&
          !adminBrowserIsOffline() && !adminCompleteWorkspacePromise && (!adminOrderSnapshotReadPromise || !adminOrderWorkspaceComplete) &&
          !hasAdminOrderPageRequestForCurrentSession() &&
          !adminGroupOrderSubmitting && !adminAddOrderOpening &&
          !hasBlockingAdminRefreshWork() &&
          !document.querySelector('.modal-overlay.open, .card[data-content-editing="true"], .card[data-customer-editing="true"], .admin-workflow-save:not(:disabled), .admin-note-editor[data-open="true"], #cards-container .batch-check[data-order-no]:checked, #cards-container input:focus, #cards-container select:focus, .btn-refresh-orders:disabled');
      }

      function scheduleAdminLiveOrderSync(delay = nextAdminSyncDelay()) {
        if (adminLiveSyncTimer !== null) window.clearTimeout(adminLiveSyncTimer);
        adminLiveSyncTimer = null;
        if (delay === null || document.visibilityState === "hidden" || adminBrowserIsOffline()) return;
        adminLiveSyncTimer = window.setTimeout(runAdminLiveOrderSync, delay, delay === 0);
      }

      async function runAdminLiveOrderSync(immediate = false) {
        adminLiveSyncTimer = null;
        if (adminLiveSyncRunning || (!immediate && nextAdminSyncDelay() === null)) return;
        applyPendingAdminCompleteWorkspace();
        if (!canRunAdminLiveOrderSync()) {
          scheduleAdminLiveOrderSync();
          return;
        }
        adminLiveSyncRunning = true;
        const routinePoll = {query:adminOrderQueryRequestId, mutation:adminOrderMutationRevision};
        let pollError;
        const reconcileOnResume = adminResumeNeedsCheck;
        const queryRevision = adminOrderQueryRequestId;
        const mutationRevision = adminOrderMutationRevision;
        try {
          if (!adminInitialOrdersReady) {
            const recovered = await refreshAdminOrdersFromOverlay({ networkRecovery: true, background: true });
            adminLiveSyncFailures = recovered ? 0 : adminLiveSyncFailures + 1;
            return;
          }
          const orders = await fetchAdminOrdersFromGas({ silent: true, liveSync: true, networkRecovery: true, routinePoll });
          if (!Array.isArray(orders) || orders.adminReadMeta?.snapshotStale) {
            pollError = orders?.adminReadMeta?.snapshotStale ? "WORKSPACE_STALE_DATA" : "UNCONFIRMED";
            adminLiveSyncFailures++;
            if (!adminAuthBlocksDataLoad && !hasBlockingAdminRefreshWork()) {
              setAdminRefreshState(false, "自動同步暫時中斷，保留原訂單；稍後自動重試。");
            }
            return;
          }
          adminLiveSyncFailures = 0;
          // Recheck after I/O: a user may have started editing or a foreground
          // refresh may have overtaken this response. Never overwrite that work.
          if (queryRevision !== adminOrderQueryRequestId || mutationRevision !== adminOrderMutationRevision || !canRunAdminLiveOrderSync()) return;
          // A season revision identifies the archive boundary, not the contents of
          // each order. An ordinary edit can change a row without moving that boundary.
          const changedInSeason = seasonViewEnabled && JSON.stringify(orders) !== JSON.stringify(latestAdminOrders);
          if (changedInSeason && (adminOrderViewHasDraft() || selectedOrderNos.size)) return;
          if (changedInSeason || adminOrderPageNeedsRefresh || adminOrderPageViewChanged(orders.adminReadMeta) || orders.adminReadMeta?.snapshotLiveVersion !== adminOrderReadMeta.snapshotLiveVersion) {
            const page = adminCurrentPage;
            if (!renderAdminOrders(orders)) throw new Error("ADMIN_LIVE_SYNC_RENDER_FAILED");
            if (!adminOrderReadMeta.serverFiltered) adminCurrentPage = page;
            adminOrderPageNeedsRefresh = false;
            updateStatsCounters();
            applyCurrentFilter();
            syncAdminSearchMatches();
            handleBatchCheckChange();
            updateNotifyButton();
            applyReadOnlyModeToRealOrders();
          } else if (seasonViewEnabled) {
            window.AdminReopen?.rendered(orders,true);
          }
          if (seasonViewEnabled) {
            if (!adminResumeNeedsCheck || reconcileOnResume) markAdminSessionVerified();
            window.AdminReopen?.synced();
          }
          updateAdminRefreshMeta();
          queueAdminCompleteWorkspaceLoad();
          if (reconcileOnResume) await reconcilePendingAdminShipment();
        } catch (error) {
          pollError = error?.message || "WORKSPACE_READ_FAILED";
          adminLiveSyncFailures++;
          if (!adminAuthBlocksDataLoad) setAdminRefreshState(false, "自動同步暫時中斷，保留原訂單；稍後自動重試。");
        } finally {
          adminLiveSyncRunning = false;
          const delay = nextAdminSyncDelay();
          const backoff = adminLiveSyncFailures ? Math.min(30000, 3000 * Math.pow(2, adminLiveSyncFailures)) : 0;
          scheduleAdminLiveOrderSync(delay === null ? null : backoff && delay === ADMIN_LIVE_SYNC_INTERVAL_MS ? backoff : Math.max(delay, backoff));
          if (adminWakeForced) requestAdminWake(true);
          routinePoll.trace?.finish(pollError);
        }
      }

      function initializeAdminLiveOrderSync() {
        if (adminLiveSyncInitialized) return;
        adminLiveSyncInitialized = true;
        for (const type of ["pointerdown","keydown","input","wheel","touchstart","scroll"]) {
          document.addEventListener(type,noteAdminActivity,{capture:true,passive:true});
        }
        document.addEventListener("visibilitychange", () => {
          if (document.hidden) {
            window.clearTimeout(adminLiveSyncTimer);
            adminLiveSyncTimer = null;
            window.clearTimeout(noticeTimer);
          }
        });
        window.addEventListener("focus", () => requestAdminWake());
        window.addEventListener("online", () => { adminResumeNeedsCheck = true; requestAdminWake(); });
        window.addEventListener("offline", () => scheduleAdminLiveOrderSync());
        navigator.serviceWorker?.addEventListener("message", event => {
          if (event.data?.type === "sanheyuan-order-push" && /^[a-f0-9]{64}$/.test(event.data.eventId || ""))
            requestAdminWake(true);
        });
        scheduleAdminLiveOrderSync();
      }

      function refreshAdminOrdersInBackground() {
        if (adminBackgroundRefreshTimer) {
          window.clearTimeout(adminBackgroundRefreshTimer);
        }
        const requestId = ++adminBackgroundRefreshRequestId;
        const queryRequestId = ++adminOrderQueryRequestId;
        adminBackgroundRefreshTimer = window.setTimeout(async () => {
          adminBackgroundRefreshTimer = null;
          const mutationRevision = adminOrderMutationRevision;
          const adminOrders = await fetchAdminOrdersFromGas({ silent: true });
          if (
            requestId !== adminBackgroundRefreshRequestId ||
            queryRequestId !== adminOrderQueryRequestId || mutationRevision !== adminOrderMutationRevision
          ) return;
          if (!Array.isArray(adminOrders)) {
            setAdminRefreshState(false, "背景同步失敗，可繼續操作並稍後手動重新整理。");
            return;
          }
          if (adminOrderViewHasDraft() || selectedOrderNos.size) {
            setAdminRefreshState(false, "背景同步完成；目前編輯中的畫面保持不變。");
            return;
          }
          if (renderAdminOrders(adminOrders)) {
            adminOrderPageNeedsRefresh = false;
            updateStatsCounters();
            applyCurrentFilter();
            handleBatchCheckChange();
            updateNotifyButton();
            applyReadOnlyModeToRealOrders();
            updateAdminRefreshMeta();
            queueAdminCompleteWorkspaceLoad();
          } else {
            setAdminRefreshState(false, "背景同步失敗，可繼續操作並稍後手動重新整理。");
          }
        }, 500);
      }

      function applySingleOrderResponse(
        order,
        restoreState = null,
        options = {},
      ) {
        if (options.preserveUntilSnapshot === true) {
          preserveAdminOrderUntilSnapshot(order);
        }
        if (!replaceAdminOrderLocally(order, restoreState)) return false;
        if (options.refreshInBackground === true) {
          refreshAdminOrdersInBackground();
        }
        return true;
      }

      function getAdminSnapshotOverlayComparableFields() {
        return [
          "orderStatus",
          "itemsSummary",
          "paymentStatus",
          "expectedShippingDate",
          "lastUpdatedAt",
          "notificationStatus",
          "lastNotificationType",
        ];
      }

      function isAdminSnapshotOrderCurrent(sourceOrder, pendingOrder) {
        if (!sourceOrder || !pendingOrder) return false;
        return getAdminSnapshotOverlayComparableFields().every((field) => {
          const pendingValue = String(pendingOrder?.[field] ?? "").trim();
          if (field === "notificationStatus" && pendingValue === "pending_send" &&
              ["sent", "failed", "review_required", "manual_required", "skipped"].includes(sourceOrder[field])) return true;
          if (!pendingValue) return true;
          return String(sourceOrder?.[field] ?? "").trim() === pendingValue;
        });
      }

      function preserveAdminOrderUntilSnapshot(order) {
        const orderNo = String(order?.orderNo || "").trim();
        if (!orderNo) return false;
        adminOrderMutationRevision++;
        if (adminPendingCompleteWorkspace?.flow) {
          window.AdminDiagnostics?.finishFlow?.(adminPendingCompleteWorkspace.flow, { outcome: "interrupted", code: "WORKSPACE_MUTATION_CHANGED" });
        }
        adminPendingCompleteWorkspace = null;
        pendingAdminSnapshotOrderOverlays.set(orderNo, { ...order });
        return true;
      }

      function mergePendingAdminSnapshotOrderOverlays(adminOrders) {
        const visibleOrders = Array.isArray(adminOrders)
          ? adminOrders.slice()
          : [];
        pendingAdminSnapshotOrderOverlays.forEach((pendingOrder, orderNo) => {
          const index = visibleOrders.findIndex(
            (order) => String(order?.orderNo || "").trim() === orderNo,
          );
          if (
            index >= 0 &&
            isAdminSnapshotOrderCurrent(visibleOrders[index], pendingOrder)
          ) {
            pendingAdminSnapshotOrderOverlays.delete(orderNo);
            return;
          }
          if (index >= 0) {
            visibleOrders[index] = {
              ...visibleOrders[index],
              ...pendingOrder,
            };
          } else if (adminOrders.adminReadMeta?.serverFiltered !== true) {
            visibleOrders.unshift({ ...pendingOrder });
          }
        });
        return visibleOrders;
      }

      const ADMIN_PAYMENT_STATE_OPTIONS = [
        {
          paymentState: "cod",
          paymentMethod: "貨到付款",
          paymentStatus: "貨到付款",
          label: "貨到付款",
          className: "pay-neutral",
        },
        {
          paymentState: "bank_unpaid",
          paymentMethod: "銀行轉帳",
          paymentStatus: "未付款",
          label: "銀行轉帳－未付款",
          className: "pay-danger",
        },
        {
          paymentState: "bank_paid",
          paymentMethod: "銀行轉帳",
          paymentStatus: "已付款",
          label: "銀行轉帳－已付款",
          className: "pay-success",
        },
        {
          paymentState: "bank_paid_cod_balance",
          paymentMethod: "銀行轉帳＋追加款貨到付款",
          paymentStatus: "追加款貨到付款",
          label: "原款已匯款＋追加款貨到付款",
          className: "pay-neutral",
        },
        {
          paymentState: "other_seasonal",
          paymentMethod: "其他",
          paymentStatus: "季結",
          label: "其他－季結",
          className: "pay-neutral",
        },
      ];

      function getPaymentStateDefinition(paymentState) {
        const state = String(paymentState ?? "").trim();
        return (
          ADMIN_PAYMENT_STATE_OPTIONS.find(
            (option) => option.paymentState === state,
          ) || null
        );
      }

      function resolvePaymentStateFromStoredPair(paymentMethod, paymentStatus) {
        const method = String(paymentMethod ?? "").trim();
        const status = String(paymentStatus ?? "").trim();
        const definition = ADMIN_PAYMENT_STATE_OPTIONS.find((option) => {
          return (
            option.paymentMethod === method && option.paymentStatus === status
          );
        });
        return definition ? definition.paymentState : null;
      }

      function getPaymentLabelFromState(paymentState) {
        const definition = getPaymentStateDefinition(paymentState);
        return definition ? definition.label : "";
      }

      function getPaymentClassFromState(paymentState) {
        const definition = getPaymentStateDefinition(paymentState);
        return definition ? definition.className : "pay-neutral";
      }

      function buildAdminPaymentOptionsHtml(selectedPaymentState) {
        const selectedState = String(selectedPaymentState ?? "").trim();
        const optionsHtml = ADMIN_PAYMENT_STATE_OPTIONS.map((option) => {
          return `<option value="${escapeHtml(option.paymentState)}"${option.paymentState === selectedState ? " selected" : ""}>${escapeHtml(option.label)}</option>`;
        }).join("");
        return selectedState
          ? optionsHtml
          : `<option value=""></option>${optionsHtml}`;
      }

      // Same date and range rules as the season archive. A requested batch
      // alone is not an assigned shipping date.
      function getAdminExpectedDateLabel(value) {
        const parts = String(value || "").trim().split(/\s*(?:～|~|至)\s*/).map(normalizeAdminDateValue);
        if (parts.length > 2 || parts.some(d => !d || !adminWorkflowIsValidDate(d) ||
            d < "2000-01-01" || d > "2199-12-31") || (parts.length === 2 && parts[0] > parts[1])) return "";
        return parts.join("～");
      }

      function getAdminCardShippingDateMeta({
        orderStatus,
        expectedShippingDate,
        actualShippingDate,
        requestedShippingBatchLabel,
      }) {
        if (orderStatus === "已寄出") {
          return {
            label: "實際寄出",
            value: actualShippingDate || expectedShippingDate || "未填",
          };
        }

        if (orderStatus === "待確認") {
          return {
            label: "希望出貨",
            value:
              expectedShippingDate || requestedShippingBatchLabel || "未指定",
          };
        }

        return {
          label: "預計出貨",
          value: expectedShippingDate || "未填",
        };
      }

      function formatAdminNotificationDate(value) {
        const token = String(value || "").trim();
        const matched = token.match(/^\d{4}-(\d{2})-(\d{2})$/);
        return matched
          ? `${Number(matched[1])}/${Number(matched[2])}`
          : token || "尚未排定";
      }

      function buildAdminNaturalNotificationMessage(order, fields) {
        const pendingFields = [...new Set((fields || []).filter(Boolean))];
        const hasDate = pendingFields.includes("確定出貨日期");
        const changedDataFields = pendingFields.filter(
          (field) => field !== "確定出貨日期",
        );
        const shippingDate = formatAdminNotificationDate(
          order?.expectedShippingDate,
        );

        if (hasDate && changedDataFields.length) {
          return `您好，這筆訂單已更新${changedDataFields.join("、")}，並安排於 ${shippingDate} 寄出，請您協助確認，謝謝您。`;
        }
        if (hasDate) {
          return `您好，這筆訂單的出貨日期已調整為 ${shippingDate}，再請您留意收件，謝謝您。`;
        }

        if (changedDataFields.length === 1) {
          const field = changedDataFields[0];
          const currentValueByField = {
            收件人: String(order?.recipientName || "未提供").trim(),
            收件電話: String(order?.recipientPhone || "未提供").trim(),
            收件地址: String(order?.recipientAddress || "未提供").trim(),
            商品內容: String(order?.itemsDisplaySummary || order?.itemsSummary || "未提供")
              .trim()
              .replace(/\s*\n\s*/g, "、"),
            商品數量: String(order?.itemsDisplaySummary || order?.itemsSummary || "未提供")
              .trim()
              .replace(/\s*\n\s*/g, "、"),
            訂單金額: `$${formatAdminMoney(order?.finalAmount)}`,
            付款方式: formatReadOnlyPaymentLabel(
              order?.paymentMethod,
              order?.paymentStatus,
            ),
          };
          const currentValue = currentValueByField[field];
          if (currentValue) {
            return `您好，這筆訂單的${field}已更新為${currentValue}，請您協助確認，謝謝您。`;
          }
        }

        if (changedDataFields.length) {
          return `您好，這筆訂單已更新${changedDataFields.join("、")}，請您協助確認，謝謝您。`;
        }
        return "您好，這筆訂單資料已更新，請您協助確認，謝謝您。";
      }

      function normalizeAdminDeliveryTimeSlot(value) {
        const token = String(value ?? "").trim();
        return ["1", "2", "4"].includes(token) ? token : "4";
      }

      function formatAdminDeliveryTimeSlotLabel(value) {
        const labels = {
          1: "13:00 前",
          2: "14:00～18:00",
          4: "不指定",
        };
        return labels[normalizeAdminDeliveryTimeSlot(value)];
      }

      function buildAdminDeliveryTimeSlotOptionsHtml(value) {
        const selectedValue = normalizeAdminDeliveryTimeSlot(value);
        return [
          ["4", "不指定"],
          ["1", "13:00 前"],
          ["2", "14:00～18:00"],
        ]
          .map(
            ([optionValue, label]) =>
              `<option value="${optionValue}"${selectedValue === optionValue ? " selected" : ""}>${label}</option>`,
          )
          .join("");
      }

      function buildAdminOrderSearchText(order) {
        return [
          order?.orderNo,
          order?.recipientName,
          order?.recipientPhone,
          order?.recipientAddress,
          order?.buyerName,
          order?.buyerPhone,
          order?.groupOrderId,
          order?.groupName,
          order?.groupBuyerName,
          order?.groupBuyerPhone,
          order?.itemsSummary,
          order?.finalAmount,
          order?.paymentMethod,
          order?.paymentStatus,
          order?.customerNote,
          order?.adminNote,
          order?.lineDisplayName,
          order?.trackingNo,
          order?.orderStatus,
          order?.expectedShippingDate,
          order?.actualShippingDate,
          order?.requestedShippingStartDate,
          order?.requestedShippingEndDate,
          order?.changedFields,
          order?.notificationStatus,
        ]
          .map((value) => String(value ?? "").trim())
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
      }

      function buildAdminOrderFilterCard(order) {
        const status = String(order?.orderStatus || "待確認").trim();
        const dataset = {
          status,
          orderNo: String(order?.orderNo || "").trim(),
          groupOrderId: String(order?.groupOrderId || "").trim(),
          canLineNotify: order?.canLineNotify === true ? "true" : "false",
          notificationStatus: String(order?.notificationStatus || "").trim(),
          lastNotificationType: String(order?.lastNotificationType || "").trim(),
          pendingNoticeFields: String(order?.changedFields || "").trim(),
          expectedShippingDate: String(order?.expectedShippingDate || "").trim(),
          actualShippingDate: String(order?.actualShippingDate || "").trim(),
          requestedShippingStartDate: String(
            order?.requestedShippingStartDate || "",
          ).trim(),
          requestedShippingEndDate: String(
            order?.requestedShippingEndDate || "",
          ).trim(),
          requestedShippingSortOrder: String(
            order?.requestedShippingSortOrder || "",
          ).trim(),
          createdAt: String(order?.createdAt || "").trim(),
          lastUpdatedAt: String(order?.lastUpdatedAt || "").trim(),
          searchText: buildAdminOrderSearchText(order),
        };
        return {
          dataset,
          order,
          getAttribute(name) {
            return name === "data-status" ? status : "";
          },
        };
      }

      function shouldShowOrderChangeAlertForCard({
        isAdminCreatedOrder,
        orderStatus,
        lastNotificationType,
        isPendingNotification,
        isManualRescheduleDecision,
        shouldHideManualOrderConfirmationNotice,
        shouldHideCancellationNotice,
      }) {
        if (isAdminCreatedOrder) {
          return (
            orderStatus !== "已寄出" &&
            orderStatus !== "已取消" &&
            lastNotificationType === "change_notice" &&
            (isPendingNotification || isManualRescheduleDecision)
          );
        }

        return (
          orderStatus !== "已取消" &&
          !shouldHideManualOrderConfirmationNotice &&
          !shouldHideCancellationNotice &&
          (isPendingNotification || isManualRescheduleDecision)
        );
      }

      function buildAdminOrderCardHtml(order) {
        const statusMeta = getAdminOrderStatusMeta(order?.orderStatus);
        const orderStatus = String(order?.orderStatus ?? "").trim();
        const orderNo = String(order?.orderNo ?? "").trim();
        const expectedShippingDate = String(
          order?.expectedShippingDate ?? "",
        ).trim();
        const actualShippingDate = String(
          order?.actualShippingDate ?? "",
        ).trim();
        const requestedShippingBatchLabel = String(
          order?.requestedShippingBatchLabel ?? "",
        ).trim();
        const deliveryTimeSlot = normalizeAdminDeliveryTimeSlot(
          order?.deliveryTimeSlot,
        );
        const requestedShippingStartDate = normalizeAdminDateValue(
          order?.requestedShippingStartDate ?? "",
        );
        const requestedShippingEndDate = normalizeAdminDateValue(
          order?.requestedShippingEndDate ?? "",
        );
        const requestedShippingSortOrder = Number(
          order?.requestedShippingSortOrder,
        );
        const paymentStatus = String(order?.paymentStatus ?? "").trim();
        const notificationStatus = String(
          order?.notificationStatus ?? "",
        ).trim();
        const lastNotificationType = String(
          order?.lastNotificationType ?? "",
        ).trim();
        const orderSource = String(order?.orderSource ?? "").trim();
        const isAdminCreatedOrder = orderSource === "管理端";
        const notificationFieldLabels = {
          收件人姓名: "收件人",
          收件人: "收件人",
          收件人電話: "收件電話",
          收件電話: "收件電話",
          收件地址: "收件地址",
          商品: "商品內容",
          規格: "商品內容",
          數量: "商品數量",
          商品內容: "商品內容",
          商品數量: "商品數量",
          確定出貨日期: "確定出貨日期",
          出貨日期: "確定出貨日期",
          預計出貨日期: "確定出貨日期",
          折扣金額: "優惠金額",
          折扣原因: "優惠原因",
          訂單總金額: "訂單金額",
          付款方式: "付款方式",
        };
        // 顯示名稱可以轉成較易懂的文字，但送回後端做版本比對時必須保留
        // Orders「異動欄位」的原始值，否則「數量」與「商品數量」等別名
        // 會被誤判為訂單已再次變更，導致通知無法送出。
        const pendingNoticeFieldsRaw = [
          ...new Set(
            String(order?.changedFields ?? "")
              .split(/[|,、\r\n]+/)
              .map((field) => field.trim())
              .filter(Boolean),
          ),
        ];
        const pendingNoticeFields = [
          ...new Set(
            pendingNoticeFieldsRaw
              .map((field) => notificationFieldLabels[field] || "")
              .filter(Boolean),
          ),
        ];
        const pendingNoticeLabels = pendingNoticeFields.length
          ? pendingNoticeFields
          : isOpenNotificationStatus(notificationStatus) &&
              isCanonicalNotificationType(lastNotificationType)
            ? [getNotificationTypeLabel(lastNotificationType)]
            : [];
        const isPendingNotification =
          isOpenNotificationStatus(notificationStatus) &&
          isCanonicalNotificationType(lastNotificationType);
        const canLineNotify = order?.canLineNotify === true;
        const shouldHideManualOrderConfirmationNotice =
          lastNotificationType === "order_confirmation" && !canLineNotify;
        const shouldHideCancellationNotice =
          lastNotificationType === "cancellation_notice";
        const hasExpectedShippingDateChange =
          pendingNoticeFields.includes("確定出貨日期");
        const shippingDateNoticeMode = String(
          order?.shippingDateNoticeMode ?? "",
        ).trim();
        const isManualRescheduleDecision =
          hasExpectedShippingDateChange &&
          orderStatus === "已安排出貨" &&
          expectedShippingDate !== "" &&
          adminWorkflowIsValidDate(expectedShippingDate) &&
          actualShippingDate === "";
        const hasOpenInitialScheduleNotice =
          isPendingNotification && lastNotificationType === "schedule_notice";
        const shouldSendInitialShippingDateNotice =
          shippingDateNoticeMode === "initial" &&
          canLineNotify &&
          orderStatus === "已安排出貨" &&
          expectedShippingDate !== "" &&
          adminWorkflowIsValidDate(expectedShippingDate) &&
          actualShippingDate === "" &&
          (hasOpenInitialScheduleNotice || hasExpectedShippingDateChange);
        const shouldSendRescheduledShippingDateNotice =
          shippingDateNoticeMode === "reschedule" &&
          canLineNotify &&
          isManualRescheduleDecision;
        const shouldShowShippingDateNoticeActionButton =
          shouldSendInitialShippingDateNotice ||
          shouldSendRescheduledShippingDateNotice;
        const shippingDateNoticePreviewLabel =
          shippingDateNoticeMode === "reschedule"
            ? "出貨日期異動"
            : "出貨日期已確認";
        const quickTask = canLineNotify && !shouldSendRescheduledShippingDateNotice &&
          (quickLineTasks.has(lastNotificationType+"|"+orderNo) ||
          [...activeNoticeGroups.values()].some(g=>groupCurrent(g) && g.kind===lastNotificationType && g.nos.includes(orderNo) &&
            (!g.date || (g.date===expectedShippingDate && orderStatus==="已安排出貨"))));
        const shouldShowOrderChangeAlert =
          shouldShowOrderChangeAlertForCard({
            isAdminCreatedOrder,
            orderStatus,
            lastNotificationType,
            isPendingNotification,
            isManualRescheduleDecision,
            shouldHideManualOrderConfirmationNotice,
            shouldHideCancellationNotice,
          });
        const shouldShowAdminCreatedChangeAlert =
          isAdminCreatedOrder && shouldShowOrderChangeAlert;
        const shouldShowManualRescheduleContactText =
          isManualRescheduleDecision && !canLineNotify;
        const shouldBundleChangeNoticeWithFirstSchedule =
          orderStatus === "待確認" &&
          lastNotificationType === "change_notice" &&
          pendingNoticeLabels.length > 0;
        const shouldShowShipmentNoticeActionButton =
          orderStatus === "已寄出" &&
          isPendingNotification &&
          lastNotificationType === "shipment_notice";
        const shouldShowChangeNoticeActionButton =
          isPendingNotification &&
          lastNotificationType === "change_notice" &&
          canLineNotify &&
          !shouldBundleChangeNoticeWithFirstSchedule &&
          pendingNoticeLabels.length > 0 &&
          !(
            hasExpectedShippingDateChange &&
            shippingDateNoticeMode === "reschedule"
          );
        const cancelNotificationLabel = "";
        const adminWorkflowEditable =
          !!orderNo &&
          ["待確認", "已安排出貨"].includes(orderStatus) &&
          adminWorkflowIsValidDate(expectedShippingDate);
        const adminPaymentEditable = !!orderNo &&
          ['待確認','已安排出貨','已寄出'].includes(orderStatus) &&
          adminWorkflowIsValidDate(expectedShippingDate);
        const canScheduledMarkOrderShipped =
          !!orderNo &&
          orderStatus === "已安排出貨" &&
          actualShippingDate === "" &&
          expectedShippingDate !== "" &&
          adminWorkflowIsValidDate(expectedShippingDate);
        const canDirectMarkOrderShipped =
          !!orderNo &&
          orderStatus === "待確認" &&
          actualShippingDate === "" &&
          expectedShippingDate === "";
        const canMarkOrderShipped =
          canScheduledMarkOrderShipped || canDirectMarkOrderShipped;
        const canBatchMarkShipped = isBatchShippableOrder(order);
        const batchDisabledReason = canBatchMarkShipped
          ? ""
          : getBatchShippedDisabledReason(order);
        const recipientName = String(order?.recipientName ?? "").trim();
        const recipientPhone = String(order?.recipientPhone ?? "").trim();
        const recipientAddress = String(order?.recipientAddress ?? "").trim();
        const finalAmount = formatAdminMoney(order?.finalAmount);
        const codRaw = String(order?.codCollectionAmount ?? "").trim();
        const codAmount = order?.paymentState === "cod" && /^\d+$/.test(codRaw) && Number.isSafeInteger(Number(codRaw))
          ? formatAdminMoney(codRaw)
          : null;
        const showCodFirst = codAmount !== null && codAmount !== finalAmount;
        const discountAmountNumber = Number(order?.discountAmount);
        const hasDiscount =
          Number.isFinite(discountAmountNumber) && discountAmountNumber > 0;
        const finalAmountNumber = Number(order?.finalAmount);
        const originalAmountNumber = Number(order?.originalAmount);
        const displayOriginalAmount =
          hasDiscount &&
          Number.isFinite(originalAmountNumber) &&
          originalAmountNumber > finalAmountNumber
            ? originalAmountNumber
            : Number(finalAmountNumber || 0) + discountAmountNumber;
        const originalAmount = formatAdminMoney(displayOriginalAmount);
        const discountAmount = formatAdminMoney(order?.discountAmount);
        const discountReason = String(order?.discountReason ?? "").trim();
        const paymentLabel = formatReadOnlyPaymentLabel(
          order?.paymentMethod,
          order?.paymentStatus,
        );
        const paymentState = resolvePaymentStateFromStoredPair(
          order?.paymentMethod,
          order?.paymentStatus,
        );
        if (orderStatus === "已寄出" && paymentState === "bank_unpaid") {
          statusMeta.badgeClass += " state-badge-unpaid-shipped";
          statusMeta.badgeText = "已寄出・未收款";
        }
        const paymentClass = getPaymentClassFromState(paymentState);
        const listStatusLabel =
          {
            待確認: "新訂單",
            已安排出貨: "已排程",
            已寄出: paymentState === "bank_unpaid" ? "寄出・未收款" : "已寄出",
            已取消: "已取消",
          }[orderStatus] || statusMeta.badgeText;
        const listPaymentLabel =
          {
            cod: "貨到付款",
            bank_unpaid: "未付款",
            bank_paid: "已付款",
            bank_paid_cod_balance: "追加款到付",
            other_seasonal: "其他",
          }[paymentState] || paymentLabel;
        const listChangeTitle = pendingNoticeLabels.length
          ? `待處理：${pendingNoticeLabels.join("、")}`
          : "訂單資料異動待處理";
        const shippingDateMeta = getAdminCardShippingDateMeta({
          orderStatus,
          expectedShippingDate,
          actualShippingDate,
          requestedShippingBatchLabel,
        });
        const dateReminder = getAdminExpectedDateLabel(
          orderStatus === "已寄出" && actualShippingDate ? actualShippingDate : expectedShippingDate
        ) ? "" : '<small class="admin-date-reminder">日期待確認</small>';
        const searchText = buildAdminOrderSearchText(order);
        const customerNote = String(order?.customerNote ?? "").trim();
        const adminNote = String(order?.adminNote ?? "");
        const hasAdminNote = adminNote.trim().length > 0;
        const groupOrderId = String(order?.groupOrderId ?? "").trim();
        const groupName = String(order?.groupName ?? "").trim();
        const groupChildLabel = groupOrderId
          ? `👥 團體子單｜${groupName || groupOrderId}`
          : "";
        const groupChildBadgeHtml = groupChildLabel
          ? `<span class="group-child-badge" title="${escapeHtml(`母單：${groupName || groupOrderId}`)}">${escapeHtml(groupChildLabel)}</span>`
          : "";
        const orderSourceDisplay = groupOrderId
          ? `管理端－團體訂單 ${groupOrderId}`
          : orderSource;
        const lineDisplayName = String(order?.lineDisplayName ?? "").trim();
        const listSourceIdentity = getAdminListSourceIdentity(order);
        const createdAt = String(order?.createdAt ?? "").trim();
        const lastUpdatedAt = String(order?.lastUpdatedAt ?? "").trim();
        const listProductSummary = String(order?.itemsDisplaySummary || order?.itemsSummary || "未提供")
          .replace(/\s+/g, " ")
          .trim();
        const actualShippingDateRow = buildReadOnlyExtraRow(
          "實際寄出日期",
          actualShippingDate,
        );
        const trackingNoRow = buildReadOnlyExtraRow(
          "宅配單號",
          formatStoredShippingTrackingNumbersForDisplay(order?.trackingNo),
        );
        const canEditContent = ["待確認", "已安排出貨", "已寄出"].includes(
          orderStatus,
        );
        const canSelectOrder = orderStatus === "已安排出貨";
        const canCancelOrder = ["待確認", "已安排出貨"].includes(orderStatus);

        return `
          <div
            class="card ${escapeHtml(statusMeta.cardClass)}${isAdminCreatedOrder ? " admin-created-order" : ""}${shouldShowOrderChangeAlert ? " order-change-pending" : ""}"
            onclick="handleAdminListRowClick(event, this)"
            data-status="${escapeHtml(orderStatus)}"
            data-readonly="true"
            data-order-no="${escapeHtml(orderNo)}"
            data-order-source="${escapeHtml(orderSource)}"
            data-group-order-id="${escapeHtml(groupOrderId)}"
            data-can-line-notify="${canLineNotify ? "true" : "false"}"
            data-payment-state="${escapeHtml(paymentState || "")}"
            data-notification-status="${escapeHtml(notificationStatus)}"
            data-last-notification-type="${escapeHtml(lastNotificationType)}"
            data-shipping-date-notice-mode="${escapeHtml(shippingDateNoticeMode)}"
	            data-pending-notice-fields="${escapeHtml(pendingNoticeFieldsRaw.join("|"))}"
	            data-expected-shipping-date="${escapeHtml(expectedShippingDate)}"
	            data-actual-shipping-date="${escapeHtml(actualShippingDate)}"
	            data-requested-shipping-batch-label="${escapeHtml(requestedShippingBatchLabel)}"
	            data-requested-shipping-start-date="${escapeHtml(requestedShippingStartDate)}"
	            data-requested-shipping-end-date="${escapeHtml(requestedShippingEndDate)}"
	            data-requested-shipping-sort-order="${Number.isFinite(requestedShippingSortOrder) ? escapeHtml(requestedShippingSortOrder) : ""}"
	            data-created-at="${escapeHtml(createdAt)}"
	            data-last-updated-at="${escapeHtml(lastUpdatedAt)}"
	            data-edit-version="${escapeHtml(order.editVersion || "")}"
	            ${adminPaymentEditable ? 'data-admin-workflow-editor="true"' : ""}
            data-search-text="${escapeHtml(searchText)}"
          >
            <div class="row-top">
              <div class="order-no-wrapper">
                ${
                  canSelectOrder
                    ? `<input type="checkbox" class="batch-check" data-order-no="${escapeHtml(orderNo)}" data-batch-eligible="${canBatchMarkShipped ? "true" : "false"}"${canBatchMarkShipped ? "" : " disabled"}${canBatchMarkShipped ? "" : ` title="${escapeHtml(batchDisabledReason)}"`}${canBatchMarkShipped && selectedOrderNos.has(orderNo) ? " checked" : ""} />`
                    : ""
                }
                <div class="order-no">
                  <div>${escapeHtml(shippingDateMeta.label)} ${dateReminder}</div>
                  <div class="order-date-status"><div class="order-no-value">${escapeHtml(shippingDateMeta.value)}</div>                <div class="customer-status-row">
                  <span class="state-badge ${escapeHtml(statusMeta.badgeClass)}">${escapeHtml(statusMeta.badgeText)}</span>
                  ${groupChildBadgeHtml}
                </div></div>
                </div>
              </div>
              <div class="card-edit-actions">
                ${
                  canCancelOrder
                    ? `<button type="button" class="admin-cancel-order-trigger">取消訂單</button>`
                    : ""
                }
                ${
                  canEditContent
                    ? `<button type="button" class="admin-content-edit-trigger" onclick="enterAdminContentEdit(this.closest('.card'))">✏️ 修改資料</button>`
                    : ""
                }
              </div>
            </div>

            <div class="admin-card-list-summary" role="button" tabindex="0" title="連按兩下展開完整卡片" aria-label="展開 ${escapeHtml(recipientName || "未提供")} 的完整卡片" onkeydown="handleAdminListRowKeydown(event, this.closest('.card'))">
              <div class="admin-card-list-recipient">
                <strong>${escapeHtml(recipientName || "未提供")}</strong>
                <span>${escapeHtml(recipientPhone || "未提供")}</span>
              </div>
              <div class="admin-card-list-date" ${adminWorkflowEditable ? "role=\"button\" tabindex=\"0\" title=\"安排出貨日期\" aria-label=\"安排出貨日期\" onclick=\"if(event.target.closest('.admin-list-inline-editor'))return;openAdminListQuickEditor(event,this.closest('.card'),'date')\" onkeydown=\"if(event.target.closest('.admin-list-inline-editor')){event.stopPropagation();return;}handleAdminListQuickEditKey(event,this.closest('.card'),'date')\"" : ''}>
                <span>${escapeHtml(orderStatus === '待確認' ? '預計出貨' : shippingDateMeta.label)}</span>
                <strong>${escapeHtml(orderStatus === '待確認' ? expectedShippingDate || '未安排' : shippingDateMeta.value)}</strong>
                ${!expectedShippingDate && orderStatus !== '已寄出' ? `<small class="admin-list-requested-date" title="${escapeHtml(getAdminListRequestedShippingLabel({requestedShippingStartDate,requestedShippingEndDate,requestedShippingBatchLabel}))}"><span class="admin-list-requested-label">希望出貨</span><strong>${escapeHtml(getAdminListRequestedShippingLabel({requestedShippingStartDate,requestedShippingEndDate,requestedShippingBatchLabel}))}</strong></small>` : ''}
                ${dateReminder}
              </div>
              <div class="admin-card-list-status">
                <span class="state-badge ${escapeHtml(statusMeta.badgeClass)}" title="${escapeHtml(statusMeta.badgeText)}">${escapeHtml(listStatusLabel)}</span>
                ${groupChildBadgeHtml}
                ${shouldShowOrderChangeAlert ? `<span class="admin-card-list-change" title="${escapeHtml(listChangeTitle)}">資料異動</span>` : ""}
              </div>
              <div class="admin-card-list-source" title="${escapeHtml(orderSource || (groupOrderId ? '團體訂單' : '未註明'))}"><span>${escapeHtml(getAdminListSourceLabel(orderSource,groupOrderId))}</span><span class="admin-card-list-line-name" title="${escapeHtml(listSourceIdentity.title)}">${escapeHtml(listSourceIdentity.name)}</span></div>
              <div class="admin-card-list-product" title="${escapeHtml(listProductSummary)}">${escapeHtml(listProductSummary)}</div>
              <div class="admin-card-list-payment" ${adminPaymentEditable ? "role=\"button\" tabindex=\"0\" title=\"修改付款狀態\" aria-label=\"修改付款狀態\" onclick=\"if(event.target.closest('.admin-list-inline-editor'))return;openAdminListQuickEditor(event,this.closest('.card'),'payment')\" onkeydown=\"if(event.target.closest('.admin-list-inline-editor')){event.stopPropagation();return;}handleAdminListQuickEditKey(event,this.closest('.card'),'payment')\"" : ''}>
                <span class="payment-badge ${escapeHtml(paymentClass)}" title="${escapeHtml(paymentLabel)}">${escapeHtml(listPaymentLabel)}</span>
              </div>
              <div class="admin-card-list-amount">$${escapeHtml(finalAmount)}</div>
            </div>

            <div class="admin-content-editor-host"></div>

            <div class="admin-content-readonly">
            <div class="main-customer-block">
              <div class="customer-info-group">

                <div class="name">${escapeHtml(recipientName || "未提供")}</div>
                <div class="phone">${escapeHtml(recipientPhone || "未提供")}</div>
                <div class="address">${escapeHtml(recipientAddress || "未提供")}</div>
              </div>

              <div class="right-header-box">
                <div class="amount-payment-row">
                  <div class="amount">${showCodFirst
                    ? `<small>代收</small> <span style="display:inline-block;max-width:100%">$${escapeHtml(codAmount)}</span>`
                    : `$${escapeHtml(finalAmount)}`}</div>
                  <div class="payment-badge ${escapeHtml(paymentClass)}">${escapeHtml(paymentLabel)}</div>
                </div>
                ${showCodFirst ? `<small>訂單金額 <span class="order-final-amount">$${escapeHtml(finalAmount)}</span></small>` : ""}
                ${
                  hasDiscount
                    ? `<div class="original-amount">$${escapeHtml(originalAmount)}</div>`
                    : ""
                }
                ${!showCodFirst && codAmount !== null ? `<div class="cod-collection-amount">宅配代收 $${escapeHtml(codAmount)}</div>` : ""}

              </div>
            </div>

            ${
              customerNote
                ? `<div class="order-note">${formatMultilineHtml(customerNote)}</div>`
                : ""
            }
            ${
              hasDiscount
                ? `<div class="discount-badge">🏷 ${escapeHtml(discountReason || "優惠")} -${escapeHtml(discountAmount)}</div>`
                : ""
            }

            <div class="product-section">
              <div class="product-container-view">
                ${formatMultilineHtml(order?.itemsDisplaySummary || order?.itemsSummary || "未提供")}
              </div>
            </div>

            <details>
              <summary>出貨安排</summary>
              ${
                adminPaymentEditable
                  ? buildAdminWorkflowEditorHtml({
                      paymentOnly: !adminWorkflowEditable,
                      requestedShippingBatchLabel,
                      expectedShippingDate,
                      deliveryTimeSlot,
                      paymentMethod: order?.paymentMethod,
                      paymentStatus,
                      orderStatus,
                      canLineNotify,
                    })
                  : `
                    <div class="quick-operation-panel">
                      <div class="quick-operation-grid">
                        <div class="quick-operation-field">
                          <label>客人希望寄出批次</label>
                          <div>${escapeHtml(requestedShippingBatchLabel || "未指定")}</div>
                        </div>
                        <div class="quick-operation-field">
                          <label>確定出貨日期</label>
                          <div>${escapeHtml(expectedShippingDate || "未填")}</div>
                        </div>
                        <div class="quick-operation-field">
                          <label>黑貓配達時段</label>
                          <div>${escapeHtml(formatAdminDeliveryTimeSlotLabel(deliveryTimeSlot))}</div>
                        </div>
                        <div class="quick-operation-field">
                          <label>付款狀態</label>
                          <div>${escapeHtml(paymentLabel)}</div>
                        </div>
                      </div>
                    </div>
                    <div class="admin-workflow-unavailable">此筆目前不在 D1-3A 可編輯範圍。</div>
                  `
              }
              ${
                canMarkOrderShipped
                  ? buildAdminMarkOrderShippedHtml({
                      canBundleChangeNotice:
                        canLineNotify && pendingNoticeFields.length > 0,
                      canLineNotify,
                      pendingNoticeLabels,
                      directPendingShipment: canDirectMarkOrderShipped,
                      expectedShippingDate,
                      paymentState,
                    })
                  : ""
              }
              <div class="extra">
                ${actualShippingDateRow}
                ${trackingNoRow}
              </div>
            </details>

            <details>
              <summary>更多資訊</summary>
              <div class="extra">
                ${buildReadOnlyExtraRow("訂購人", order?.buyerName)}
                ${buildReadOnlyExtraRow("訂購人電話", order?.buyerPhone)}
                ${buildReadOnlyExtraRow("付款狀態", paymentLabel)}
                ${buildReadOnlyExtraRow("訂單來源", orderSourceDisplay)}
                ${
                  orderSource === "LINE表單"
                    ? buildReadOnlyExtraRow(
                        "LINE 名稱",
                        lineDisplayName || "未取得",
                      )
                    : ""
                }
              </div>
            </details>

            <details class="admin-internal-management">
              <summary class="admin-internal-management-summary">
                內部管理
                ${
                  hasAdminNote
                    ? `<span class="admin-internal-management-note-badge">1 則備註</span>`
                    : ""
                }
              </summary>
              <div class="extra">
                ${buildReadOnlyExtraRow("訂單編號", orderNo || "未提供")}
                ${
                  hasAdminNote
                    ? `
                      <div class="admin-internal-management-note-card">
                        <div class="admin-internal-management-note-title">管理員備註</div>
                        <div class="admin-internal-management-note-content">${escapeHtml(adminNote)}</div>
                      </div>
                    `
                    : buildReadOnlyExtraRow("管理員備註", "無")
                }
                ${buildReadOnlyExtraRow("異動欄位", order?.changedFields)}
                ${buildReadOnlyExtraRow("通知狀態", getNotificationStatusLabel(order?.notificationStatus))}
                ${buildReadOnlyExtraRow("最後通知類型", getNotificationTypeLabel(order?.lastNotificationType))}
                ${buildReadOnlyExtraRow("最後通知方式", order?.lastNotificationMethod)}
                ${buildReadOnlyExtraRow("最後修改人", order?.lastUpdatedBy)}
                ${buildReadOnlyExtraRow("最後修改時間", order?.lastUpdatedAt)}
                ${buildReadOnlyExtraRow("建立人", order?.createdBy)}
                ${buildReadOnlyExtraRow("建立時間", order?.createdAt)}
              </div>
            </details>
            </div>
            <button
              type="button"
              class="admin-card-view-expand"
              aria-expanded="false"
              onclick="toggleAdminCardViewExpanded(this.closest('.card'))"
            >展開處理</button>
            ${
              shouldShowOrderChangeAlert
                ? `
                  <div class="order-change-alert" style="display:block">
                    <div class="order-change-title">${
                      quickTask && (shouldShowShipmentNoticeActionButton || shouldShowShippingDateNoticeActionButton)
                        ? (notificationStatus==="pending_send"?"LINE 通知已登記，處理中":"請在 LINE 通知清單核對結果")
                        : shouldShowShipmentNoticeActionButton && notificationStatus==="manual_required"
                        ? "寄出已確認，請人工通知客戶"
                        : shouldShowAdminCreatedChangeAlert
                        ? "⚠️ 以下資訊已異動"
                        : shouldShowShipmentNoticeActionButton
                        ? "⚠️ 寄出通知尚未完成"
                        : shouldShowShippingDateNoticeActionButton &&
                            shippingDateNoticeMode === "initial"
                          ? "⚠️ 出貨日期通知尚未完成"
                          : shouldShowShippingDateNoticeActionButton &&
                              shippingDateNoticeMode === "reschedule"
                            ? "⚠️ 以下資訊已異動"
                            : shouldBundleChangeNoticeWithFirstSchedule
                              ? "⚠️ 待一併通知"
                              : "⚠️ 待處理通知事件"
                    }</div>
                    <div class="order-change-list">
                      ${pendingNoticeLabels
                        .map(
                          (field) =>
                            `<span class="order-change-chip">${escapeHtml(field)}</span>`,
                        )
                        .join("")}
                    </div>
                    ${
                      shouldShowShippingDateNoticeActionButton && !quickTask
                        ? `
                          <div class="admin-shipping-date-notice-preview">將發送：${escapeHtml(shippingDateNoticePreviewLabel)}</div>
                          <button type="button" class="admin-shipping-date-notice-action">${shippingDateNoticeMode === "reschedule" ? "發送異動通知" : "發送出貨日期通知"}</button>
                        `
                        : ""
                    }
                    ${
                      shouldShowChangeNoticeActionButton
                        ? `<button type="button" class="btn-resend-notice">發送異動通知</button>`
                        : ""
                    }
                    ${
                      shouldShowShipmentNoticeActionButton && !quickTask
                        ? canLineNotify
                          ? `<button type="button" class="btn-resend-notice">重新發送寄出通知</button>`
                          : ""
                        : ""
                    }
                    ${
                      shouldBundleChangeNoticeWithFirstSchedule
                        ? `<div class="admin-reschedule-manual-contact">確認出貨日期後會一併通知客戶。</div>`
                        : ""
                    }
                    ${
                      shouldShowManualRescheduleContactText
                        ? `<div class="admin-reschedule-manual-contact">此訂單無法透過 LINE 通知，請人工聯絡客戶。</div>`
                        : ""
                    }
                    <div class="admin-workflow-feedback admin-notification-feedback" aria-live="polite"></div>
                  </div>
                `
                : ""
            }
            ${
              cancelNotificationLabel
                ? `<div class="admin-cancel-task-badge">${escapeHtml(cancelNotificationLabel)}</div>`
                : ""
            }
          </div>
        `;
      }

      function getLatestAdminOrder(orderNo) {
        return (
          latestAdminOrders.find(
            (order) => String(order?.orderNo || "") === String(orderNo || ""),
          ) || null
        );
      }

      function openAdminCancelOrderModal(card) {
        if (
          !card?.matches('.card[data-readonly="true"][data-order-no]') ||
          adminCancelOrderSubmitting
        ) {
          return;
        }

        const orderNo = String(card.dataset.orderNo || "").trim();
        const order = getLatestAdminOrder(orderNo);
        const orderStatus = String(order?.orderStatus || "").trim();
        if (!order || !["待確認", "已安排出貨"].includes(orderStatus)) {
          return;
        }

        const modal = document.getElementById("adminCancelOrderModal");
        const body = document.getElementById("adminCancelOrderBody");
        const feedback = document.getElementById("adminCancelOrderFeedback");
        if (!modal || !body || !feedback) return;

        const recipientName = String(order.recipientName || "").trim();
        const itemsSummary = String(order.itemsDisplaySummary || order.itemsSummary || "").trim();
        const finalAmount = formatAdminMoney(order.finalAmount);
        const paymentLabel = formatReadOnlyPaymentLabel(
          order.paymentMethod,
          order.paymentStatus,
        );
        const expectedShippingDate = String(
          order.expectedShippingDate || "",
        ).trim();
        const canLineNotify = order?.canLineNotify === true;
        const cancelNoticeText = canLineNotify
          ? "會自動發送 LINE 取消通知。"
          : "此訂單無法透過 LINE 通知，取消後請人工聯絡客戶。";

        adminCancelOrderContext = {
          orderNo,
        };
        adminCancelOrderSetSaving(false);
        feedback.classList.remove("is-error");
        feedback.innerText = "";
        body.innerHTML = `
          <div style="display:grid; gap:10px; font-size:14px; line-height:1.7">
            <div><strong>訂單編號：</strong>${escapeHtml(orderNo || "未提供")}</div>
            <div><strong>收件人：</strong>${escapeHtml(recipientName || "未提供")}</div>
            <div><strong>商品／應收金額：</strong>${escapeHtml(itemsSummary || "未提供").replace(/\n/g, "<br>")}<br>$${escapeHtml(finalAmount)}</div>
            <div><strong>付款狀態：</strong>${escapeHtml(paymentLabel)}</div>
            <div><strong>確定出貨日期：</strong>${escapeHtml(expectedShippingDate || "尚未排定")}</div>
            <div style="margin-top:4px; padding:10px 12px; border-radius:10px; background:#fef2f2; color:#991b1b; font-weight:800">
              <div>${escapeHtml(cancelNoticeText)}</div>
              <div>取消後無法自行恢復。</div>
              <div>原訂單資料與付款狀態會保留。</div>
              <div>本次不會自動退款。</div>
            </div>
          </div>
        `;
        modal.classList.add("open");
      }

      function closeAdminCancelOrderModal() {
        if (adminCancelOrderSubmitting) return;

        const modal = document.getElementById("adminCancelOrderModal");
        const feedback = document.getElementById("adminCancelOrderFeedback");
        if (modal) modal.classList.remove("open");
        if (feedback) {
          feedback.classList.remove("is-error");
          feedback.innerText = "";
        }
        adminCancelOrderContext = null;
      }

      function adminCancelOrderSetSaving(isSaving) {
        adminCancelOrderSubmitting = !!isSaving;
        const submitButton = document.getElementById(
          "adminCancelOrderSubmitButton",
        );
        const backButton = document.getElementById(
          "adminCancelOrderBackButton",
        );
        const closeButton = document.querySelector(
          "#adminCancelOrderModal .modal-close-btn",
        );
        if (submitButton) {
          submitButton.disabled = !!isSaving;
          submitButton.innerText = isSaving ? "取消中…" : "確認取消訂單";
        }
        if (backButton) backButton.disabled = !!isSaving;
        if (closeButton) closeButton.disabled = !!isSaving;
      }

      function adminCancelOrderGetErrorMessage(errorCode) {
        if (adminMutationErrorMessage(errorCode)) return adminMutationErrorMessage(errorCode);
        const messages = {
          INVALID_ADMIN_CANCEL_REQUEST:
            "取消請求格式不正確，請重新整理後再試。",
          ADMIN_SESSION_REQUIRED: "登入已過期，請重新登入 LINE。",
          ORDER_NOT_FOUND: "訂單已不存在，請重新讀取。",
          ORDER_NO_NOT_UNIQUE: "訂單資料異常，請停止操作。",
          ADMIN_CANCEL_BUSY: "系統忙碌，請稍後再試。",
          ORDER_NOT_CANCELLABLE_SHIPPED: "已寄出的訂單不可取消。",
          ORDER_ALREADY_CANCELLED: "此訂單已取消。",
          ORDER_NOT_CANCELLABLE: "此訂單狀態不可取消。",
          ADMIN_CANCEL_WRITE_VERIFY_FAILED:
            "取消寫入未通過驗證，已嘗試復原，請重新讀取確認。",
          CANCEL_STOCK_RESTORE_BASELINE_INVALID:
            "此筆歷史商品格式無法安全回補庫存，請先由管理員確認庫存。",
          ADMIN_CANCEL_INVENTORY_RESTORE_FAILED:
            "庫存回補失敗，訂單尚未取消，請稍後再試。",
          ADMIN_CANCEL_ROLLBACK_FAILED:
            "取消結果無法確認，請停止操作並重新讀取訂單。",
          ADMIN_CANCEL_FAILED: "取消失敗，未套用前端變更。",
        };

        return messages[errorCode] || "取消失敗，請重新讀取後再試。";
      }

      function adminCancelOrderGetResultMessage(notificationStatus) {
        const messages = {
          sent: "訂單已取消，LINE 取消通知已發送。",
          pending_send: "訂單已取消，LINE 取消通知待發送。",
          failed: "訂單已取消，但取消小卡發送失敗，請至官方 LINE 確認。",
          manual_required: "訂單已取消，此訂單請人工聯絡客戶。",
          review_required: "訂單已取消，但取消通知需要人工確認。",
        };

        return messages[notificationStatus] || "訂單已取消。";
      }

      async function fetchAdminOrderByNoFromGas(orderNo) {
        const normalizedOrderNo = String(orderNo || "").trim();
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!normalizedOrderNo || !adminSessionToken) {
          throw new Error("ADMIN_SESSION_REQUIRED");
        }

        const response = await fetchWithTimeout(
          GAS_ORDERS_API_URL,
          {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "adminReadOrders",
              adminSessionToken,
              query: normalizedOrderNo,
              requestId: createAdminDiagnosticRequestId(
                "adminCancelOrderReadback",
              ),
            }),
          },
          ADMIN_READ_ORDERS_TIMEOUT_MS,
        );
        const payload = await response.json();
        if (payload?.error === "ADMIN_SESSION_REQUIRED") {
          throw new Error("ADMIN_SESSION_REQUIRED");
        }
        if (
          !response.ok ||
          payload?.ok !== true ||
          payload?.action !== "adminReadOrders" ||
          !Array.isArray(payload.orders)
        ) {
          throw new Error("ADMIN_CANCEL_READBACK_FAILED");
        }

        const exactMatches = payload.orders.filter(
          (order) =>
            String(order?.orderNo || "").trim() === normalizedOrderNo,
        );
        if (exactMatches.length > 1) {
          throw new Error("ORDER_NO_NOT_UNIQUE");
        }
        return exactMatches[0] || null;
      }

      function finishConfirmedAdminCancellation(
        orderNo,
        sourceOrder,
        notificationStatus,
        notificationWarning,
        feedback,
      ) {
        const orderNotificationStatus = String(
          notificationStatus || sourceOrder?.notificationStatus || "",
        ).trim();
        const resolvedNotificationStatus =
          CANCELLATION_NOTIFICATION_STATUSES.has(orderNotificationStatus)
            ? orderNotificationStatus
            : "review_required";
        const cancelledOrder = {
          ...getLatestAdminOrder(orderNo),
          ...(sourceOrder || {}),
          orderNo,
          orderStatus: "已取消",
          changedFields: "",
          notificationStatus: resolvedNotificationStatus,
          lastNotificationType:
            String(sourceOrder?.lastNotificationType || "").trim() ||
            "cancellation_notice",
        };

        if (
          !applySingleOrderResponse(cancelledOrder, null, {
            preserveUntilSnapshot: true,
          })
        ) {
          adminCancelOrderSetSaving(false);
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText =
              "訂單已取消，但畫面更新失敗，請重新整理確認最新資料。";
          }
          return false;
        }

        adminCancelOrderSetSaving(false);
        closeAdminCancelOrderModal();
        if (
          notificationWarning ||
          resolvedNotificationStatus !== "sent"
        ) {
          window.alert(
            adminCancelOrderGetResultMessage(resolvedNotificationStatus),
          );
        }
        return true;
      }

      async function recoverConfirmedAdminCancellation(orderNo, feedback) {
        if (feedback) {
          feedback.classList.remove("is-error");
          feedback.innerText = "取消結果確認中，請勿再次送出…";
        }
        try {
          const recoveredOrder = await fetchAdminOrderByNoFromGas(orderNo);
          if (String(recoveredOrder?.orderStatus || "").trim() !== "已取消") {
            return false;
          }
          return finishConfirmedAdminCancellation(
            orderNo,
            recoveredOrder,
            recoveredOrder.notificationStatus,
            "CANCELLATION_RESULT_RECOVERED",
            feedback,
          );
        } catch (error) {
          if (String(error?.message || "") === "ADMIN_SESSION_REQUIRED") {
            (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
            showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          }
          return false;
        }
      }

      async function adminCancelOrderSubmit() {
        if (adminCancelOrderSubmitting || !adminCancelOrderContext) return;

        const orderNo = String(adminCancelOrderContext.orderNo || "").trim();
        const feedback = document.getElementById("adminCancelOrderFeedback");
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();

        if (!orderNo) {
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText = "找不到訂單編號，請重新讀取後再試。";
          }
          return;
        }

        if (!adminSessionToken) {
          (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText = "登入已過期，請重新登入 LINE。";
          }
          return;
        }

        adminCancelOrderSetSaving(true);
        if (feedback) {
          feedback.classList.remove("is-error");
          feedback.innerText = "取消中…";
        }

        try {
          const response = await fetchWithTimeout(
            GAS_ORDERS_API_URL,
            {
              method: "POST",
              headers: {
                "Content-Type": "text/plain;charset=utf-8",
              },
              body: JSON.stringify({
                action: "adminCancelOrder",
                adminSessionToken,
                orderNo,
              }),
            },
            ADMIN_READ_ORDERS_TIMEOUT_MS,
          );
          const payload = await response.json();
          const notificationStatus = String(
            payload?.notificationStatus ||
              payload?.order?.notificationStatus ||
              "",
          ).trim();
          const notificationWarning = String(
            payload?.notificationWarning || "",
          ).trim();

          if (
            !response.ok ||
            !payload ||
            payload.ok !== true ||
            payload.action !== "adminCancelOrder" ||
            payload.orderNo !== orderNo ||
            payload.orderStatus !== "已取消"
          ) {
            const errorCode = String(payload?.errorCode || "");
            if (errorCode === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
            }
            if (await recoverConfirmedAdminCancellation(orderNo, feedback)) {
              return;
            }
            adminCancelOrderSetSaving(false);
            if (feedback) {
              feedback.classList.add("is-error");
              feedback.innerText = adminCancelOrderGetErrorMessage(errorCode);
            }
            return;
          }

          finishConfirmedAdminCancellation(
            orderNo,
            payload.order,
            notificationStatus,
            notificationWarning,
            feedback,
          );
        } catch (error) {
          if (await recoverConfirmedAdminCancellation(orderNo, feedback)) {
            return;
          }
          adminCancelOrderSetSaving(false);
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText =
              "取消結果尚未確認，請先重新讀取訂單，不要再次送出取消。";
          }
        }
      }

      function parseAdminEditableItemsSummary(itemsSummary) {
        const lines = String(itemsSummary || "")
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        const seenCodes = new Set();
        const items = [];

        if (!lines.length) return null;

        for (const line of lines) {
          const qtyMatch = line.match(/[×xX*]\s*(\d+)\s*(盒|瓶|組|袋|箱|包|罐|個|件|入|顆|塊|支|份)(?=\s*(?:[）)]|$|[，,]))/) || line.match(/[（(]\s*(\d+)\s*(盒)\s*[）)]$/);
          if (!qtyMatch) return null;

          const qty = Number(qtyMatch[1]);
          const priceMatch = line.match(/[（(]\s*\$\s*([\d,]+)/);
          const unitPrice = priceMatch
            ? Number(String(priceMatch[1] || "").replace(/,/g, ""))
            : null;
          const identity = line
            .replace(/[（(].*$/, "")
            .replace(/\s+/g, "")
            .toUpperCase();
          const matches = adminProductCatalog.filter((product) => {
            return [
              product.code,
              getAdminProductOrderDisplayName(product), ...(function aliases(p){
 const table={
  'JP-GIFT-5-5JIN':['pf6c74b16d04447d5ba86c02d868255d8','日本蜜柑 禮盒版 5斤','日本蜜柑 五斤 5斤','日本蜜柑 5斤｜禮盒版'],
  'JP-Q-5-5JIN':['p837cd5767e2c4449bcc32926e30857f0','日本蜜柑 Ｑ版 5斤','日本蜜柑 Ｑ版五斤 5斤','日本蜜柑 5斤｜Q版'],
  'PR-SPEC-0C-2':['pf79e1306e857494d877669f06373c019','香茅系列 優惠加購兩盒共12塊贈香茅純露噴霧一瓶 香茅艾草波比皂','香茅系列 香茅皂12塊贈露噴霧一瓶 香茅艾草波比皂','香茅艾草波比皂｜12塊贈純露噴霧一瓶']
 }
 const row=table[p.code]
 return row&&row[0]===p.id?row.slice(1):[]
})(product),
              getAdminProductDisplayName(product),
              product.grade,
            ].some(
              (value) =>
                String(value || "")
                  .replace(/\s+/g, "")
                  .toUpperCase() === identity,
            );
          });
          const resolvedMatches =
            matches.length > 1 && Number.isInteger(unitPrice) && unitPrice > 0
              ? matches.filter((product) => Number(product?.price) === unitPrice)
              : matches;

          if (
            resolvedMatches.length !== 1 ||
            !Number.isInteger(qty) ||
            qty <= 0 ||
            seenCodes.has(resolvedMatches[0]?.code)
          ) {
            return null;
          }

          seenCodes.add(resolvedMatches[0].code);
          items.push({ code: resolvedMatches[0].code, qty });
        }

        return items;
      }

      function parseAdminDisplayItemsSummary(itemsSummary) {
        const lines = String(itemsSummary || "")
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);

        if (!lines.length) return [];

        return lines.map((line) => {
          const qtyMatch = line.match(/[×xX*]\s*(\d+)\s*(盒|瓶|組|袋|箱|包|罐|個|件|入|顆|塊|支|份)(?=\s*(?:[）)]|$|[，,]))/) || line.match(/[（(]\s*(\d+)\s*(盒)\s*[）)]$/);
          return {
            label: line.replace(/[（(].*$/, "").trim() || "歷史商品",
            qty: qtyMatch ? Number(qtyMatch[1]) : 1, unit:qtyMatch?.[2] || "盒",
          };
        });
      }

      function buildLockedHistoricalProductRow(item) {
        return `
          <div class="admin-content-product-row">
            <select class="admin-content-product-code" disabled>
              <option>${escapeHtml(item.label)}</option>
            </select>
            <input type="number" class="admin-content-product-qty" value="${escapeHtml(item.qty)}" disabled>
            <button type="button" class="admin-content-product-delete" disabled>🗑️</button>
          </div>
        `;
      }

      function buildAdminContentProductRow(item = null, disabled = false, groupOrder = false) {
        const selectedCode = item?.code || (groupOrder
          ? getActiveAdminProducts().find(product => product.shippingRule !== "with_main")?.code
          : getDefaultAdminProduct()?.code);
        if (!selectedCode) return "";
        const disabledAttribute = disabled ? "disabled" : "";

        return `
          <div class="admin-content-product-row">
            <select class="admin-content-product-code" onchange="updateAdminContentPreview(this.closest('.card'))" ${disabledAttribute}>
              ${buildAdminProductOptionsHtml(selectedCode, true, groupOrder)}
            </select>
            <input type="number" class="admin-content-product-qty" min="1" step="1" value="${escapeHtml(item?.qty || 1)}" oninput="updateAdminContentPreview(this.closest('.card'))" ${disabledAttribute}>
            <button type="button" class="admin-content-product-delete" aria-label="刪除品項" onclick="removeAdminContentProductRow(this)" ${disabledAttribute}>🗑️</button>
          </div>
        `;
      }

      function getAdminContentEditorItems(card) {
        return [...card.querySelectorAll(".admin-content-product-row")].map(
          (row) => ({
            code: row.querySelector(".admin-content-product-code")?.value || "",
            qty: Number(
              row.querySelector(".admin-content-product-qty")?.value || 0,
            ),
          }),
        );
      }

      function adminContentItemsEqual(currentItems, nextItems) {
        if (
          !Array.isArray(currentItems) ||
          !Array.isArray(nextItems) ||
          currentItems.length !== nextItems.length
        ) {
          return false;
        }
        const sku = item => String(item?.code || "").trim().toUpperCase();
        const quantities = new Map(currentItems.map(item => [sku(item), Number(item.qty)]));
        if (quantities.size !== currentItems.length) return false;
        return nextItems.every(item => quantities.get(sku(item)) === Number(item.qty) && quantities.delete(sku(item)));
      }

      function buildAdminContentPreviewHtml(order, shippedOnly) {
        if (shippedOnly) {
          const finalAmount = Number(order.finalAmount || 0);
          const discountAmount = Number(order.discountAmount || 0);
          const storedOriginalAmount = Number(order.originalAmount);
          const originalAmount =
            Number.isFinite(storedOriginalAmount) &&
            storedOriginalAmount > finalAmount
              ? storedOriginalAmount
              : finalAmount + discountAmount;
          return `
            <div class="admin-content-preview" data-shipped-original-amount="${escapeHtml(originalAmount)}">
            <div class="admin-content-preview-row"><span>原始應收金額</span><strong data-preview-original>$${formatAdminMoney(originalAmount)}</strong></div>
              <div class="admin-content-preview-row"><span>優惠金額</span><strong data-preview-discount>-$${formatAdminMoney(discountAmount)}</strong></div>
              <div class="admin-content-preview-row total"><span>更新後應收金額</span><strong data-preview-final>$${formatAdminMoney(Math.max(originalAmount - discountAmount, 0))}</strong></div>
            </div>
          `;
        }

        const finalAmount = Number(order.finalAmount || 0);
        const discountAmount = Number(order.discountAmount || 0);
        const storedOriginalAmount = Number(order.originalAmount);
        const currentOriginal =
          Number.isFinite(storedOriginalAmount) &&
          storedOriginalAmount > finalAmount
            ? storedOriginalAmount
            : finalAmount + discountAmount;
        const currentShipping = Number(order.shippingFee || 0);
        const currentCod =
          order.paymentMethod === "貨到付款" ||
          order.paymentMethod === "銀行轉帳＋追加款貨到付款"
            ? 30
            : 0;
        const currentSubtotal = Math.max(
          currentOriginal - currentShipping - currentCod,
          0,
        );
        return `
          <div class="admin-content-preview" data-current-original-amount="${escapeHtml(currentOriginal)}" data-stored-fees="$${formatAdminMoney(currentShipping + currentCod)}">
            <div class="admin-content-preview-row"><span>商品金額</span><strong data-preview-subtotal>$${formatAdminMoney(currentSubtotal)}</strong></div>
            <div class="admin-content-preview-row"><span>運費與手續費</span><strong data-preview-fees>$${formatAdminMoney(currentShipping + currentCod)}</strong></div>
            <div class="admin-content-preview-row"><span>優惠金額</span><strong data-preview-discount>-$${formatAdminMoney(order.discountAmount || 0)}</strong></div>
            <div class="admin-content-preview-row total"><span>應收金額</span><strong data-preview-final>$${formatAdminMoney(order.finalAmount || 0)}</strong></div>
          </div>
        `;
      }

      let lastEditCatalogRead = 0, adminEditCatalogFlight = null;
      function getOpenAdminContentCards() {
        return [...document.querySelectorAll('.card[data-content-editing="true"]')]
          .filter(card => card.querySelector('.admin-content-editor')?.dataset.shippedOnly !== "true");
      }

      function setAdminContentCatalogFeedback(card, message) {
        const editor = card.querySelector('.admin-content-editor');
        const status = editor?.querySelector('.admin-content-catalog-status');
        if (status) status.textContent = message;
      }

      function refreshAdminContentProductOptions() {
        for (const card of getOpenAdminContentCards()) {
          const editor = card.querySelector('.admin-content-editor');
          const groupChild = Boolean(editor.orderEditBase?.groupOrderId || card.dataset.groupOrderId);
          // Hydrate only the initially unavailable product fields; never replace
          // recipient, notes, quantities or an already edited product list.
          if (editor.dataset.catalogPending === "true") {
            const order = editor.orderEditBase;
            const items = parseAdminEditableItemsSummary(order?.itemsSummary);
            if (Array.isArray(items)) {
              editor.querySelector('.admin-content-product-fields').innerHTML =
                '<div class="admin-content-product-list">' + items.map(item => buildAdminContentProductRow(item, false, groupChild)).join('') + '</div>' +
                `<button type="button" class="admin-content-add-item" onclick="addAdminContentProductRow(this.closest('.card'))">＋新增品項</button>`;
              editor.dataset.productsEditable = "true";
            }
            if (!Array.isArray(items)) {
              editor.querySelector('.admin-content-product-fields').innerHTML = '<div class="admin-content-lock-message">此筆歷史商品格式無法安全轉換，商品內容已鎖定；仍可修改其他允許欄位。</div>';
            }
            editor.dataset.catalogPending = "false";
          }
          for (const select of editor.querySelectorAll('.admin-content-product-code:not(:disabled)')) {
            const code = select.value;
            const html = buildAdminProductOptionsHtml(code, true, groupChild);
            if (select.dataset.catalogOptions === html) continue;
            select.innerHTML = html;
            select.dataset.catalogOptions = html;
            if ([...select.options].some(option => option.value === code)) select.value = code;
            else {
              const option = document.createElement('option');
              option.value = ''; option.textContent = '原商品已不存在，請重新選擇';
              option.disabled = true; option.selected = true;
              select.prepend(option);
            }
          }
          setAdminContentCatalogFeedback(card, '');
          updateAdminContentPreview(card);
        }
      }

      async function startAdminContentCatalogSync() {
        const cards = getOpenAdminContentCards();
        if (!cards.length) return false;
        if (adminEditCatalogFlight) return adminEditCatalogFlight;
        const read = async () => {
          const products = !document.hidden && !adminBrowserIsOffline() &&
            await fetchAdminProductCatalogFromGas({preserveDraft:true});
          const ok = Array.isArray(products) && !adminProductCatalogReadFailed;
          if (ok) lastEditCatalogRead = Date.now();
          for (const card of getOpenAdminContentCards()) {
            setAdminContentCatalogFeedback(card, ok ? "" : "商品更新失敗，輸入內容已保留。");
            const status = card.querySelector(".admin-content-catalog-status");
            if (status && !ok) {
              const retry = document.createElement("button");
              retry.type = "button";
              retry.className = "product-action-btn";
              retry.textContent = "重新讀取商品";
              retry.onclick = () => { retry.disabled = true; void startAdminContentCatalogSync(); };
              status.append(retry);
            }
          }
          return ok;
        };
        adminEditCatalogFlight = read();
        try { return await adminEditCatalogFlight; }
        finally { adminEditCatalogFlight = null; }
      }

      function enterAdminContentEdit(card, freshOrder = null) {
        if (awaitingAdminOrders()) return;
        if (!card || card.dataset.contentEditing === "true") return;

        const orderNo = card.dataset.orderNo || "";
        const order = freshOrder || getLatestAdminOrder(orderNo);
        const status = String(order?.orderStatus || "");
        const shippedOnly = status === "已寄出";
        const host = card.querySelector(".admin-content-editor-host");

        if (!order || !host || status === "已取消") return;
        ensureAdminCardExpandedForEditing(card);

        const parsedItems = adminProductCatalog.length
          ? parseAdminEditableItemsSummary(order.itemsSummary)
          : null;
        const lockedDisplayItems = parseAdminDisplayItemsSummary(
          order.itemsSummary,
        );
        const isGroupChildOrder = Boolean(
          String(order?.groupOrderId || "").trim(),
        );
        const productsEditable = !shippedOnly && Array.isArray(parsedItems);
        const lockedAttribute = shippedOnly ? "disabled" : "";

        host.innerHTML = `
          <div class="admin-content-editor" data-catalog-pending="${!shippedOnly && !adminProductCatalog.length}" data-products-editable="${productsEditable ? "true" : "false"}" data-shipped-only="${shippedOnly ? "true" : "false"}">
            <div class="admin-content-section">
              <div class="admin-content-section-title">1. 收件資料</div>
              <div class="admin-content-grid">
                <div class="admin-content-field"><label>收件人姓名</label><input class="admin-content-recipient-name" value="${escapeHtml(order.recipientName || "")}" ${lockedAttribute}></div>
                <div class="admin-content-field"><label>收件人電話</label><input class="admin-content-recipient-phone" value="${escapeHtml(order.recipientPhone || "")}" ${lockedAttribute}></div>
                <div class="admin-content-field full"><label>收件地址</label><input class="admin-content-recipient-address" value="${escapeHtml(order.recipientAddress || "")}" oninput="updateAdminContentPreview(this.closest('.card'))" ${lockedAttribute}></div>
                <div class="admin-content-field full"><label>客戶備註</label><textarea class="admin-content-customer-note" ${lockedAttribute}>${escapeHtml(order.customerNote || "")}</textarea></div>
              </div>
            </div>
            <div class="admin-content-section">
              <div class="admin-content-section-title">2. 訂購人資料</div>
              <div class="admin-content-grid">
                <div class="admin-content-field"><label>訂購人姓名</label><input class="admin-content-buyer-name" value="${escapeHtml(order.buyerName || "")}" ${lockedAttribute}></div>
                <div class="admin-content-field"><label>訂購人電話</label><input class="admin-content-buyer-phone" value="${escapeHtml(order.buyerPhone || "")}" ${lockedAttribute}></div>
              </div>
            </div>
            <div class="admin-content-section">
              <div class="admin-content-section-title">3. 訂單內容</div>
              <div class="admin-content-grid">
                <div class="admin-content-field"><label>優惠金額</label><input type="number" min="0" step="1" class="admin-content-discount-amount" value="${escapeHtml(order.discountAmount || 0)}" oninput="updateAdminContentPreview(this.closest('.card'))"></div>
                <div class="admin-content-field"><label>優惠原因</label><input class="admin-content-discount-reason" value="${escapeHtml(order.discountReason || "")}"></div>
                <div class="admin-content-field full"><label>管理員備註</label><textarea class="admin-content-admin-note">${escapeHtml(order.adminNote || "")}</textarea></div>
                ${
                  String(order.orderSource || "").trim() === "管理端"
                    ? `<div class="admin-content-field full">
                        <label class="customer-sync-checkbox admin-content-marker-label">
                          <input type="checkbox" class="admin-content-oa-marker" ${order.showOaTextOrderMarker === true ? "checked" : ""}>
                          OA 文字下單（出貨總表顯示「◎」）
                        </label>
                        <small class="admin-content-marker-help">可替舊訂單補勾或取消；儲存後不會重送 LINE 新單通知。</small>
                      </div>`
                    : ""
                }
              </div>
            </div>
            <div class="admin-content-section">
              <div class="admin-content-section-title">4. 商品內容</div>
              <div class="admin-content-catalog-status" aria-live="polite"></div>
              <div class="admin-content-product-fields">
              ${
                isGroupChildOrder && !shippedOnly
                  ? `<div class="admin-content-lock-message">修改團體子單商品或數量時，系統會同步更新母單的已分配與尚餘數量，不會再次扣除一般庫存。</div>`
                  : ""
              }
              ${
                Array.isArray(parsedItems)
                  ? `
                    <div class="admin-content-product-list">
                      ${parsedItems.map((item) => buildAdminContentProductRow(item, shippedOnly, isGroupChildOrder)).join("")}
                    </div>
                    <button type="button" class="admin-content-add-item" onclick="addAdminContentProductRow(this.closest('.card'))" ${lockedAttribute}>＋新增品項</button>
                  `
                  : shippedOnly
                    ? `
                      <div class="admin-content-product-list">
                        ${lockedDisplayItems.map(buildLockedHistoricalProductRow).join("")}
                      </div>
                      <button type="button" class="admin-content-add-item" disabled>＋新增品項</button>
                    `
                    : `<div class="admin-content-lock-message">${!adminProductCatalog.length ? "商品載入前，可先修改收件資料與備註。" : "此筆歷史商品格式無法安全轉換，商品內容已鎖定；仍可修改其他允許欄位。"}</div>`
              }
            </div>
            </div>
            <div class="admin-content-section">
              <div class="admin-content-section-title">5. 金額預覽</div>
              ${buildAdminContentPreviewHtml(order, shippedOnly)}
            </div>
            <div class="admin-content-feedback" aria-live="polite"></div>
            <div class="admin-content-actions">
              <button type="button" class="admin-content-cancel" onclick="cancelAdminContentEdit(this.closest('.card'))">取消</button>
              <button type="button" class="admin-content-save" onclick="saveAdminContentEdit(this.closest('.card'))">儲存內容</button>
            </div>
          </div>
        `;

        host.querySelector(".admin-content-editor").orderEditBase = { ...order };
        card.dataset.contentEditing = "true";
        card
          .querySelector(".admin-content-edit-trigger")
          ?.setAttribute("disabled", "disabled");
        if (!card.isConnected) return;
        updateAdminContentPreview(card);
        scrollAdminOrderCardIntoView(orderNo);
        if (!shippedOnly) {
          setAdminContentCatalogFeedback(card, "商品更新中…");
          void startAdminContentCatalogSync();
        }
      }

      function addAdminContentProductRow(card) {
        const list = card?.querySelector(".admin-content-product-list");
        if (!list || !adminProductCatalog.length) return;
        list.insertAdjacentHTML("beforeend", buildAdminContentProductRow(null, false, Boolean(card.dataset.groupOrderId)));
        updateAdminContentPreview(card);
      }

      function removeAdminContentProductRow(button) {
        const card = button?.closest(".card");
        button?.closest(".admin-content-product-row")?.remove();
        updateAdminContentPreview(card);
      }

      function updateAdminContentPreview(card) {
        const editor = card?.querySelector(".admin-content-editor");
        if (!editor) return;

        const discount = normalizeMoney(
          editor.querySelector(".admin-content-discount-amount")?.value || 0,
        );
        if (editor.dataset.shippedOnly === "true") {
          const preview = editor.querySelector(".admin-content-preview");
          const originalAmount = Number(
            preview?.dataset.shippedOriginalAmount || 0,
          );
          preview.querySelector("[data-preview-discount]").innerText =
            `-$${formatAdminMoney(discount)}`;
          preview.querySelector("[data-preview-final]").innerText =
            `$${formatAdminMoney(Math.max(originalAmount - discount, 0))}`;
          return;
        }

        const order = editor.orderEditBase || getLatestAdminOrder(card.dataset.orderNo);
        const recipientAddress =
          card.querySelector(".admin-content-recipient-address")?.value.trim() ||
          order?.recipientAddress ||
          "";
        const zoneChanged = isOffshoreShippingAddress(order?.recipientAddress) !== isOffshoreShippingAddress(recipientAddress);
        if (editor.dataset.productsEditable !== "true") {
          const preview = editor.querySelector(".admin-content-preview");
          const originalAmount = Number(
            preview?.dataset.currentOriginalAmount || 0,
          );
          preview.querySelector("[data-preview-discount]").innerText =
            `-$${formatAdminMoney(discount)}`;
          preview.querySelector("[data-preview-final]").innerText =
            zoneChanged ? "跨區運費待核對" : `$${formatAdminMoney(Math.max(originalAmount - discount, 0))}`;
          preview.querySelector("[data-preview-fees]").innerText = zoneChanged ? "待核對" : preview.dataset.storedFees;
          return;
        }
        const selectedItems = getAdminContentEditorItems(card);
        const amount = calculateOrderAmount(
          selectedItems.map((item) => ({
            productCode: item.code,
            qty: item.qty,
          })),
          order?.paymentMethod || "",
          discount,
          recipientAddress,
        );
        if (!amount.valid) {
          editor.querySelector('[data-preview-fees]').innerText='待確認';
          editor.querySelector('[data-preview-final]').innerText=amount.shippingError?groupShippingMessage(amount.shippingError):'待確認';
          return;
        }

        // An address-only edit preserves the original sale amount and payment surcharge.
        if (adminContentItemsEqual(parseAdminEditableItemsSummary(order?.itemsSummary), selectedItems)) {
          const original = Number(order.originalAmount ?? (Number(order.finalAmount) + Number(order.discountAmount || 0)));
          const storedShipping = Number(order.shippingFee);
          const storedSubtotal = original - storedShipping - amount.codFee;
          if (!Number.isSafeInteger(storedSubtotal) || storedSubtotal < 0) {
            editor.querySelector("[data-preview-fees]").innerText = "待核對";
            editor.querySelector("[data-preview-final]").innerText = "請核對原訂單金額";
            return;
          }
          amount.subtotal = storedSubtotal;
          if (!zoneChanged) amount.shippingFee = storedShipping;
          amount.finalTotal = Math.max(0, storedSubtotal + amount.shippingFee + amount.codFee - discount);
        }
        editor.querySelector("[data-preview-subtotal]").innerText =
          `$${formatAdminMoney(amount.subtotal)}`;
        editor.querySelector("[data-preview-fees]").innerText =
          `$${formatAdminMoney(amount.shippingFee + amount.codFee)}`;
        editor.querySelector("[data-preview-discount]").innerText =
          `-$${formatAdminMoney(amount.discount)}`;
        editor.querySelector("[data-preview-final]").innerText =
          `$${formatAdminMoney(amount.finalTotal)}`;
      }

      function scrollAdminOrderCardIntoView(orderNo) {
        requestAnimationFrame(() => {
          const card = [
            ...document.querySelectorAll(".card[data-order-no]"),
          ].find(
            (element) => element.dataset.orderNo === String(orderNo || ""),
          );
          card?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }

      function getAdminOrderCardDetailsKey(details) {
        return String(details?.querySelector("summary")?.innerText || "")
          .replace(/\s+/g, " ")
          .trim();
      }

      function captureAdminOrderCardRestoreState(card) {
        const orderNo = String(card?.dataset.orderNo || "").trim();
        if (!orderNo) return null;

        return {
          orderNo,
          openDetails: [
            ...card.querySelectorAll(
              ":scope > .admin-content-readonly details",
            ),
          ]
            .filter((details) => details.open)
            .map(getAdminOrderCardDetailsKey)
            .filter(Boolean),
        };
      }

      function isElementMostlyInViewport(element) {
        const rect = element?.getBoundingClientRect();
        if (!rect) return false;
        const viewportHeight =
          window.innerHeight || document.documentElement.clientHeight || 0;
        return rect.top >= 0 && rect.top <= viewportHeight * 0.62;
      }

      function restoreAdminOrderCardAfterRender(restoreState) {
        requestAnimationFrame(() => {
          const targetOrderNo = String(restoreState?.orderNo || "");
          if (!targetOrderNo) return;

          const nextCard = [
            ...document.querySelectorAll(".card[data-order-no]"),
          ].find((element) => element.dataset.orderNo === targetOrderNo);
          if (!nextCard || nextCard.style.display === "none") return;

          const openDetails = new Set(restoreState.openDetails || []);
          nextCard
            .querySelectorAll(":scope > .admin-content-readonly details")
            .forEach((details) => {
              if (openDetails.has(getAdminOrderCardDetailsKey(details))) {
                details.open = true;
              }
            });

          if (!isElementMostlyInViewport(nextCard)) {
            nextCard.scrollIntoView({ behavior: "smooth", block: "start" });
          }

          nextCard.classList.remove("admin-card-focus-highlight");
          void nextCard.offsetWidth;
          nextCard.classList.add("admin-card-focus-highlight");
          window.setTimeout(() => {
            nextCard.classList.remove("admin-card-focus-highlight");
          }, 1900);

          nextCard.querySelector(".admin-card-save-toast")?.remove();
          const toast = document.createElement("div");
          toast.className = "admin-card-save-toast";
          toast.innerText = "已儲存";
          const statusRow = nextCard.querySelector(".customer-status-row");
          if (statusRow) {
            statusRow.appendChild(toast);
          } else {
            nextCard.appendChild(toast);
          }
          window.setTimeout(() => {
            toast.remove();
          }, 20000);
        });
      }

      function cancelAdminContentEdit(card) {
        const orderNo = card?.dataset.orderNo || "";
        renderAdminOrders(latestAdminOrders);
        applyCurrentFilter();
        applyReadOnlyModeToRealOrders();
        scrollAdminOrderCardIntoView(orderNo);
      }

      function adminContentErrorMessage(errorCode, shortages = []) {
        if (adminMutationErrorMessage(errorCode)) return adminMutationErrorMessage(errorCode);
        if (
          [
            "PRODUCT_STOCK_INSUFFICIENT",
            "GROUP_RESERVED_QUANTITY_INSUFFICIENT",
          ].includes(errorCode) &&
          Array.isArray(shortages) &&
          shortages.length
        ) {
          const lines = shortages.map((item) => {
            const name = String(item?.grade || item?.code || "商品");
            return errorCode === "GROUP_RESERVED_QUANTITY_INSUFFICIENT"
              ? `${name} 此子單目前最多可調整為 ${Number(item?.available) || 0} 盒，本次輸入 ${Number(item?.requested) || 0} 盒。`
              : `${name} 目前可追加 ${Number(item?.available) || 0} 盒，本次欲追加 ${Number(item?.requested) || 0} 盒。`;
          });
          const title =
            errorCode === "GROUP_RESERVED_QUANTITY_INSUFFICIENT"
              ? "超過母單尚餘數量，子單尚未修改。"
              : "庫存不足，訂單尚未修改。";
          return `${title}\n${lines.join("\n")}`;
        }
        const messages = {
          ADMIN_SESSION_REQUIRED: "登入已過期，請重新登入 LINE。",
          MIXED_COD_BALANCE_NOT_AVAILABLE: "無法確認仍有追加款可代收，訂單尚未修改。請先核對已收款及付款方式，再重新儲存。",
          ORDER_CONTENT_LOCKED: "此訂單目前不可修改內容。",
          ITEMS_SUMMARY_NOT_EDITABLE:
            "此筆歷史商品格式無法安全轉換，商品內容已鎖定。",
          ITEMS_INVALID: "商品或數量不正確，請重新確認。",
          COD_COLLECTION_AMOUNT_INVALID: "代收金額須為 0 或正整數，且僅適用貨到付款。",
          FINAL_AMOUNT_INVALID: "優惠金額不可大於原始應收金額。",
          ORDER_CONTENT_UPDATE_BUSY: "系統忙碌，請稍後再試。",
          GROUP_CHILD_ITEMS_LOCKED:
            "團體子單商品與數量已鎖定；若數量錯誤，請取消後回團體訂單重新新增。",
          GROUP_CHILD_UPDATE_FAILED:
            "團體子單與母單分配同步失敗，本次修改已取消，請稍後再試。",
          GROUP_ORDER_CLOSED:
            "母單已結束，不能再修改子單商品或數量。",
          PRODUCT_STOCK_INSUFFICIENT:
            "庫存不足，訂單尚未修改，請重新讀取商品庫存。",
          ORDER_INVENTORY_UPDATE_FAILED:
            "庫存同步失敗，訂單尚未修改，請稍後再試。",
          ORDER_INVENTORY_UPDATE_VERIFY_FAILED:
            "庫存同步結果無法確認，請重新讀取後再試。",
          CHANGE_NOTICE_TASK_CREATE_FAILED:
            "通知任務建立失敗，本次修改已取消，請稍後再試。",
          ORDER_NOT_FOUND: "訂單已不存在，請重新讀取。",
          ORDER_NO_NOT_UNIQUE: "訂單資料異常，請停止操作。",
          ORDER_CONTENT_REFRESH_FAILED:
            "內容可能已儲存，但重新讀取失敗，請重新讀取訂單確認。",
        };
        return messages[errorCode] || "內容儲存失敗，請稍後再試。";
      }

      // A conflict never advances the open form's version. Build a separate
      // card from the server row and copy only edits the operator reviewed.
      function reviewAdminOrderConflict(card, editor, latest) {
        const content = editor.matches(".admin-content-editor");
        const note = editor.matches(".admin-note-editor");
        const base = editor.orderEditBase || getLatestAdminOrder(card.dataset.orderNo);
        const message = "訂單已更新，這次沒有儲存。你的輸入仍留在此頁。";
        const feedback = editor.querySelector(".admin-content-feedback, .admin-note-feedback, .admin-workflow-feedback");
        if (feedback) feedback.textContent = message;
        if (!card.isConnected || !latest?.editVersion || latest.orderNo !== card.dataset.orderNo) return;

        const fields = [
          ["recipientName", "收件人", ".admin-content-recipient-name"],
          ["recipientPhone", "收件電話", ".admin-content-recipient-phone"],
          ["recipientAddress", "收件地址", ".admin-content-recipient-address"],
          ["customerNote", "客戶備註", ".admin-content-customer-note"],
          ["buyerName", "訂購人", ".admin-content-buyer-name"],
          ["buyerPhone", "訂購電話", ".admin-content-buyer-phone"],
          ["discountAmount", "優惠金額", ".admin-content-discount-amount"],
          ["discountReason", "優惠原因", ".admin-content-discount-reason"],
          ["adminNote", "管理員備註", note ? ".admin-note-textarea" : ".admin-content-admin-note"],
          ["showOaTextOrderMarker", "文字訂單標記", ".admin-content-oa-marker"],
          ["expectedShippingDate", "確定出貨日期", ".admin-workflow-date"],
          ["deliveryTimeSlot", "配達時段", ".admin-workflow-delivery-time-slot"],
          ["paymentState", "付款狀態", ".admin-workflow-payment"],
          ["itemsSummary", "訂購商品"], ["orderStatus", "訂單狀態"],
          ["finalAmount", "訂單金額"], ["codCollectionAmount", "代收金額"],
        ];
        const baseline = content ? base : note ? { ...base, adminNote: editor.dataset.baselineNote } : {
          ...base, expectedShippingDate: editor.dataset.baselineDate,
          deliveryTimeSlot: editor.dataset.baselineDeliveryTimeSlot, paymentState: editor.dataset.baselinePayment,
        };
        const dialog = document.createElement("dialog");
        dialog.className = "order-review";
        dialog.setAttribute("aria-label", "訂單已更新");
        dialog.innerHTML = `<form><h2>訂單已更新</h2>
          <p>這次沒有儲存，輸入已保留。請核對最新資料和你的修改，載入後還要再按一次儲存。</p>
          <div class="changes"></div><p role="alert" hidden></p>
          <footer><button type="button" autofocus>回到草稿</button><button type="submit">載入核對結果</button></footer></form>`;
        const changes = dialog.querySelector(".changes");
        const pending = [];
        const text = value => String(value ?? "").replace(/\r\n?/g, "\n");
        const display = (key, value) => {
          if (key === "paymentState") return getPaymentLabelFromState(value) || value;
          if (key === "deliveryTimeSlot") return formatAdminDeliveryTimeSlotLabel(value);
          if (key === "showOaTextOrderMarker") return value ? "顯示" : "不顯示";
          return text(value) || "（空白）";
        };
        for (const [key, label, selector] of fields) {
          const control = selector && editor.querySelector(selector);
          const property = control?.type === "checkbox" ? "checked" : "value";
          const original = baseline?.[key];
          const value = control ? control[property] : original;
          const items = key === "itemsSummary" && editor.dataset.productsEditable === "true"
            ? getAdminContentEditorItems(card) : null;
          const edited = items ? !adminContentItemsEqual(parseAdminEditableItemsSummary(original), items)
            : control && !control.disabled && text(value) !== text(original);
          const changed = text(latest[key]) !== text(original);
          if (!edited && !changed) continue;
          const row = document.createElement("section");
          const add = (tag, str) => {
            const el = document.createElement(tag);
            el.textContent = str;
            row.append(el);
            return el;
          };
          add("strong", label);
          add("div", "最新　" + display(key, latest[key]));
          if (edited) {
            const summary = items
              ? items.map(i => (getAdminProductOrderDisplayName(getProductByCode(i.code)) || i.code) + " × " + i.qty).join("、")
              : display(key, value);
            add("div", "我的　" + summary).className = "draft";
            let choice;
            if (changed && (items || text(value) !== text(latest[key]))) {
              choice = add("select", "");
              choice.setAttribute("aria-label", label + "要使用的內容");
              choice.required = true;
              choice.add(new Option("雙方都有修改，請選擇", ""));
              choice.add(new Option("使用最新資料", "latest"));
              choice.add(new Option("使用我的輸入", "mine"));
            }
            pending.push({ selector, property, value, items, choice });
          }
          changes.append(row);
        }
        if (!changes.childElementCount) changes.textContent = "版本已變更，請重新核對訂單。";
        const warn = str => {
          const alert = dialog.querySelector('[role="alert"]');
          alert.hidden = false;
          alert.textContent = str;
          dialog.querySelector("button[type=submit]").hidden = true;
        };
        if (latest.orderStatus !== card.dataset.status || latest.orderSource !== card.dataset.orderSource ||
            latest.groupOrderId !== card.dataset.groupOrderId) {
          warn("訂單狀態或類別已變更，請先複製要保留的輸入，再重新讀取訂單。");
        }
        dialog.querySelector("button").onclick = () => dialog.close();
        dialog.addEventListener("close", () => dialog.remove(), { once: true });
        dialog.querySelector("form").onsubmit = event => {
          event.preventDefault();
          const index = latestAdminOrders.findIndex(o => o.orderNo === latest.orderNo);
          const fail = () => warn("目前無法安全帶入修改。請回到草稿，複製要保留的輸入後重新讀取。");
          if (index < 0 || !card.isConnected) return fail();
          // Replacing this card must not discard a second open editor.
          const workflow = card.querySelector(".admin-workflow-editor");
          if ((!content && card.dataset.contentEditing === "true") ||
              (!note && adminNoteIsOpen(card)) ||
              (workflow && workflow !== editor && adminWorkflowIsDirty(workflow))) return fail();
          const template = document.createElement("template");
          template.innerHTML = buildAdminOrderCardHtml(latest).trim();
          const next = template.content.firstElementChild;
          if (content || note) enterAdminContentEdit(next, latest);
          const target = next.querySelector(content || note ? ".admin-content-editor" : ".admin-workflow-editor");
          if (!target) return fail();
          target.closest("details")?.setAttribute("open", "");
          for (const { selector, property, value, items, choice } of pending) {
            if (choice?.value === "latest") continue;
            if (items) {
              if (target.dataset.productsEditable !== "true") return fail();
              target.querySelector(".admin-content-product-list").innerHTML =
                items.map(item => buildAdminContentProductRow(item, false, Boolean(latest.groupOrderId))).join("");
              if (!adminContentItemsEqual(items, getAdminContentEditorItems(next))) return fail();
            } else {
              const control = target.querySelector(note ? ".admin-content-admin-note" : selector);
              if (!control || control.disabled) return fail();
              control[property] = value;
              if (control[property] !== value) return fail();
            }
          }
          latestAdminOrders[index] = latest;
          pendingAdminSnapshotOrderOverlays.delete(latest.orderNo);
          adminOrderMutationRevision++;
          card.replaceWith(next);
          ensureAdminCardExpandedForEditing(next);
          if (content || note) {
            updateAdminContentPreview(next);
            if (target.dataset.shippedOnly !== "true") void startAdminContentCatalogSync();
          } else adminWorkflowRefreshDirtyState(target);
          target.querySelector(".admin-content-feedback, .admin-note-feedback, .admin-workflow-feedback").textContent =
            "已載入核對結果，尚未儲存。請再次確認。";
          dialog.close();
          target.scrollIntoView({ block: "nearest" });
        };
        document.body.append(dialog);
        dialog.showModal();
      }

      async function saveAdminContentEdit(card) {
        if (awaitingAdminOrders()) return;
        const editor = card?.querySelector(".admin-content-editor");
        const saveButton = editor?.querySelector(".admin-content-save");
        const feedback = editor?.querySelector(".admin-content-feedback");
        const order = editor?.orderEditBase;
        if (!editor || !saveButton || !feedback || !order) return;
        if (saveButton.disabled) return;
        if (editor.dataset.shippedOnly !== "true" && (editor.dataset.catalogPending === "true" ||
            adminEditCatalogFlight || adminProductCatalogReadFailed)) {
          if (!adminEditCatalogFlight) void startAdminContentCatalogSync();
          feedback.innerText = "請先確認最新商品資料，再儲存。";
          return;
        }

        const shippedOnly = editor.dataset.shippedOnly === "true";
        const discountAmount = Number(
          editor.querySelector(".admin-content-discount-amount")?.value || 0,
        );
        if (!Number.isInteger(discountAmount) || discountAmount < 0) {
          feedback.className = "admin-content-feedback is-error";
          feedback.innerText = "優惠金額必須是非負整數。";
          return;
        }

        const payload = {
          action: "adminUpdateOrderContent",
          editVersion: order.editVersion || "",
          adminSessionToken: String(
            (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
          ).trim(),
          orderNo: String(order.orderNo || ""),
          discountAmount,
          discountReason:
            editor
              .querySelector(".admin-content-discount-reason")
              ?.value.trim() || "",
          adminNote:
            editor.querySelector(".admin-content-admin-note")?.value.trim() ||
            "",
        };

        if (String(order.orderSource || "").trim() === "管理端") {
          payload.showOaTextOrderMarker =
            editor.querySelector(".admin-content-oa-marker")?.checked === true;
        }

        if (!shippedOnly) {
          payload.recipientName =
            editor
              .querySelector(".admin-content-recipient-name")
              ?.value.trim() || "";
          payload.recipientPhone =
            editor
              .querySelector(".admin-content-recipient-phone")
              ?.value.trim() || "";
          payload.recipientAddress =
            editor
              .querySelector(".admin-content-recipient-address")
              ?.value.trim() || "";
          payload.buyerName =
            editor.querySelector(".admin-content-buyer-name")?.value.trim() ||
            "";
          payload.buyerPhone =
            editor.querySelector(".admin-content-buyer-phone")?.value.trim() ||
            "";
          payload.customerNote =
            editor
              .querySelector(".admin-content-customer-note")
              ?.value.trim() || "";

          if (
            !payload.recipientName ||
            !payload.recipientPhone ||
            !payload.recipientAddress
          ) {
            feedback.className = "admin-content-feedback is-error";
            feedback.innerText = "請完整填寫收件人姓名、電話與地址。";
            return;
          }

          if (editor.dataset.productsEditable === "true") {
            const items = getAdminContentEditorItems(card);
            const codes = items.map((item) => item.code);
            if (
              !items.length ||
              items.some(
                (item) =>
                  !item.code || !Number.isInteger(item.qty) || item.qty <= 0,
              ) ||
              new Set(codes).size !== codes.length
            ) {
              feedback.className = "admin-content-feedback is-error";
              feedback.innerText =
                "商品至少一列，SKU 不可重複，數量須為正整數。";
              return;
            }
            if (
              String(order.orderSource || "").trim() !== "管理端" &&
              hasIncompleteAdminTwoPieceSelection(items)
            ) {
              feedback.className = "admin-content-feedback is-error";
              feedback.innerText =
                "LINE 客戶訂單的兩粒裝合計必須為偶數；只有管理端建立的訂單可使用奇數盒。";
              return;
            }
            if (items.every(item => getProductByCode(item.code)?.shippingRule === 'with_main')) {
              feedback.className = "admin-content-feedback is-error";
              feedback.innerText = groupShippingMessage('MAIN_PRODUCT_REQUIRED');
              return;
            }
            const currentItems = parseAdminEditableItemsSummary(
              order.itemsSummary,
            );
            if (!adminContentItemsEqual(currentItems, items)) {
              if (order.groupOrderId && items.some(item => getProductByCode(item.code)?.shippingRule === "with_main")) {
                feedback.className = "admin-content-feedback is-error";
                feedback.innerText = "團單不能加入隨寄商品，請移除後再儲存。";
                return;
              }
              payload.items = items;
            }
          }
        }

        // The preview may have been open while another device changed the catalog.
        // Do not submit a stale amount or discard a draft during revalidation.
        if (!shippedOnly && (payload.items || isOffshoreShippingAddress(payload.recipientAddress) !==
            isOffshoreShippingAddress(order.recipientAddress))) {
          const snapshot = () => JSON.stringify(Array.from(editor.querySelectorAll("input,select,textarea"),
            el => [el.value,el.checked]));
          const inputs = snapshot(), previous = adminProductCatalogVersion;
          saveButton.disabled = true;
          feedback.innerText = "正在核對商品與金額…";
          let ok;
          try { ok = await startAdminContentCatalogSync(); }
          finally { saveButton.disabled = false; }
          if (!editor.isConnected || !ok || snapshot() !== inputs || previous !== adminProductCatalogVersion ||
              awaitingAdminOrders() || seasonRefreshNeeded) {
            feedback.innerText = !ok ? "尚未確認商品，請重新讀取後再儲存。" :
              "資料已更新，請核對商品與金額後再儲存。";
            return;
          }
        }
        const savedOrderNo = order.orderNo;
        const restoreState = captureAdminOrderCardRestoreState(card);
        const diagnosticFlow = window.AdminDiagnostics?.beginFlow?.("save");
        let diagnosticRequestId = "", diagnosticCode = "UNCONFIRMED", uiUpdated = false;

        saveButton.disabled = true;
        saveButton.innerText = "儲存中…";
        feedback.className = "admin-content-feedback";
        feedback.innerText = "";

        try {
          const response = await fetchAdminMutationResponse(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: {
              "Content-Type": "text/plain;charset=utf-8",
            },
            body: JSON.stringify(payload),
            diagnosticFlow,
          });
          diagnosticRequestId = response.diagnosticRequestId || "";
          const result = await response.json();
          if (result?.errorCode === "ORDER_EDIT_CONFLICT") {
            diagnosticCode = "ORDER_EDIT_CONFLICT";
            reviewAdminOrderConflict(card, editor, result.latestOrder);
            return;
          }
          if (
            !result ||
            result.ok !== true ||
            result.action !== "adminUpdateOrderContent"
          ) {
            if (result?.errorCode === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
            }
            const saveError = new Error(
              result?.errorCode || "ORDER_CONTENT_UPDATE_FAILED",
            );
            saveError.shortages = Array.isArray(result?.shortages)
              ? result.shortages
              : [];
            throw saveError;
          }
          window.AdminDiagnostics?.markFlow?.(diagnosticFlow, "save_confirmed", { requestId: diagnosticRequestId });
          diagnosticCode = "SAVE_UI_UPDATE_FAILED";

          if (result.order) {
            if (
              !applySingleOrderResponse(
                result.order,
                restoreState || { orderNo: savedOrderNo },
              )
            ) {
              throw new Error("ORDER_CONTENT_REFRESH_FAILED");
            }
            uiUpdated = true;
            return;
          }

          const adminOrders = await fetchAdminOrdersFromGas();
          if (!Array.isArray(adminOrders) || !renderAdminOrders(adminOrders)) {
            throw new Error("ORDER_CONTENT_REFRESH_FAILED");
          }
          updateStatsCounters();
          applyCurrentFilter();
          handleBatchCheckChange();
          updateNotifyButton();
          applyReadOnlyModeToRealOrders();
          restoreAdminOrderCardAfterRender(
            restoreState || { orderNo: savedOrderNo },
          );
          uiUpdated = true;
        } catch (error) {
          if (diagnosticCode !== "SAVE_UI_UPDATE_FAILED") diagnosticCode = error.message || "UNCONFIRMED";
          saveButton.disabled = false;
          saveButton.innerText = "儲存內容";
          feedback.className = "admin-content-feedback is-error";
          feedback.innerText = adminContentErrorMessage(
            error.message,
            error.shortages,
          );
          if (error.message === "ORDER_CONTENT_REFRESH_FAILED") {
            showAdminAuthOverlay(
              "內容可能已儲存，但重新讀取失敗，請按下方重新讀取訂單確認。",
              false,
              true,
            );
          }
        } finally {
          try {
            saveButton.disabled = false;
            saveButton.innerText = "儲存內容";
            if (uiUpdated) window.AdminDiagnostics?.markFlow?.(diagnosticFlow, "ui_updated", { requestId: diagnosticRequestId });
          } catch (error) {
            uiUpdated = false;
            diagnosticCode = "SAVE_UI_UPDATE_FAILED";
            throw error;
          } finally {
            window.AdminDiagnostics?.finishFlow?.(diagnosticFlow, { outcome: uiUpdated ? "success" : "failure", code: uiUpdated ? "OK" : diagnosticCode, requestId: diagnosticRequestId });
          }
        }
      }

      function buildAdminNoteEditorHtml(adminNote) {
        const note = String(adminNote ?? "");
        return `
          <div
            class="extra-item admin-note-editor"
            data-admin-note-editor="true"
            data-baseline-note="${escapeHtml(note)}"
            data-open="false"
            data-saving="false"
          >
            <div class="admin-note-view-row">
              <div class="admin-note-view-content">
                <div class="label">管理員備註</div>
                <div class="admin-note-display">${formatMultilineHtml(note || "無")}</div>
              </div>
              <button type="button" class="admin-note-edit-button">
                編輯備註
              </button>
            </div>
            <div class="admin-note-edit-panel hidden">
              <textarea
                class="admin-note-textarea"
                aria-label="管理員備註"
              >${escapeHtml(note)}</textarea>
              <div class="admin-note-edit-footer">
                <div>
                  <div class="admin-note-count">0／500</div>
                  <div class="admin-note-feedback" aria-live="polite"></div>
                </div>
                <div class="admin-note-actions">
                  <button type="button" class="admin-note-cancel">取消</button>
                  <button type="button" class="admin-note-save" disabled>儲存</button>
                </div>
              </div>
            </div>
          </div>
        `;
      }

      function adminNoteCharacterCount(value) {
        return Array.from(String(value ?? "")).length;
      }

      function adminNoteNormalize(value) {
        return String(value ?? "").trim();
      }

      function adminNoteSetFeedback(editor, message, isError = false) {
        const feedback = editor?.querySelector(".admin-note-feedback");
        if (!feedback) return;
        feedback.innerText = message;
        feedback.classList.toggle("is-error", isError);
      }

      function adminNoteIsOpen(card) {
        const editor = card?.querySelector(
          '[data-admin-note-editor="true"].admin-note-editor',
        );
        return (
          editor?.dataset.open === "true" || editor?.dataset.saving === "true"
        );
      }

      function adminNoteRefreshEditor(editor) {
        if (!editor) return;
        const textarea = editor.querySelector(".admin-note-textarea");
        const saveButton = editor.querySelector(".admin-note-save");
        const countEl = editor.querySelector(".admin-note-count");
        const value = textarea?.value || "";
        const count = adminNoteCharacterCount(value);
        const isSaving = editor.dataset.saving === "true";
        const isDirty = value !== (editor.dataset.baselineNote || "");
        const isTooLong = count > 500;

        if (countEl) {
          countEl.innerText = `${count}／500`;
          countEl.classList.toggle("is-error", isTooLong);
        }
        if (saveButton) {
          saveButton.disabled = isSaving || !isDirty || isTooLong;
        }
        if (!isSaving) {
          adminNoteSetFeedback(
            editor,
            isTooLong ? "管理員備註不可超過 500 個字元。" : "",
            isTooLong,
          );
        }
      }

      function adminNoteRefreshCardLocks(card) {
        if (!card) return;
        const noteEditor = card.querySelector(
          '[data-admin-note-editor="true"].admin-note-editor',
        );
        const workflowEditor = card.querySelector(
          '[data-admin-workflow-editor="true"].admin-workflow-editor',
        );
        const shippedPanel = card.querySelector(
          '[data-mark-shipped="true"].admin-mark-shipped-panel',
        );
        const noteLocked =
          noteEditor?.dataset.open === "true" ||
          noteEditor?.dataset.saving === "true";
        const workflowSaving = workflowEditor?.dataset.saving === "true";
        const shippedSaving = shippedPanel?.dataset.saving === "true";

        if (workflowEditor) {
          workflowEditor
            .querySelectorAll(
              ".admin-workflow-date, .admin-workflow-delivery-time-slot, .admin-workflow-payment",
            )
            .forEach((control) => {
              control.disabled = noteLocked || workflowSaving || shippedSaving || (workflowEditor.dataset.paymentOnly === "true" && !control.matches(".admin-workflow-payment"));
            });
          const saveButton = workflowEditor.querySelector(
            ".admin-workflow-save",
          );
          if (saveButton) {
            saveButton.disabled =
              noteLocked ||
              workflowSaving ||
              shippedSaving ||
              !adminWorkflowIsDirty(workflowEditor);
          }
        }

        if (shippedPanel) {
          shippedPanel
            .querySelectorAll(
              ".admin-mark-shipped-date, .admin-mark-shipped-mode, .admin-mark-shipped-skip-reason, .admin-mark-shipped-bundle-change, .admin-mark-shipped-submit",
            )
            .forEach((control) => {
              control.disabled = noteLocked || shippedSaving;
            });
          const submitButton = shippedPanel.querySelector(
            ".admin-mark-shipped-submit",
          );
          if (submitButton) {
            submitButton.disabled =
              noteLocked ||
              shippedSaving ||
              workflowSaving ||
              (!!workflowEditor && adminWorkflowIsDirty(workflowEditor));
          }
        }
      }

      function adminNoteOpen(card, editor) {
        if (
          !card?.matches('.card[data-readonly="true"][data-order-no]') ||
          !editor ||
          editor.dataset.open === "true"
        ) {
          return;
        }
        const workflowEditor = card.querySelector(
          '[data-admin-workflow-editor="true"].admin-workflow-editor',
        );
        const shippedPanel = card.querySelector(
          '[data-mark-shipped="true"].admin-mark-shipped-panel',
        );
        if (
          (workflowEditor && adminWorkflowIsDirty(workflowEditor)) ||
          workflowEditor?.dataset.saving === "true" ||
          shippedPanel?.dataset.saving === "true"
        ) {
          window.alert("請先完成或取消此筆既有訂單流程操作。");
          return;
        }

        ensureAdminCardExpandedForEditing(card);

        const textarea = editor.querySelector(".admin-note-textarea");
        if (textarea) textarea.value = editor.dataset.baselineNote || "";
        editor.dataset.open = "true";
        editor.querySelector(".admin-note-view-row")?.classList.add("hidden");
        editor
          .querySelector(".admin-note-edit-panel")
          ?.classList.remove("hidden");
        adminNoteSetFeedback(editor, "");
        adminNoteRefreshEditor(editor);
        adminNoteRefreshCardLocks(card);
        textarea?.focus();
      }

      function adminNoteCancel(card, editor) {
        if (!editor || editor.dataset.saving === "true") return;
        const textarea = editor.querySelector(".admin-note-textarea");
        if (textarea) textarea.value = editor.dataset.baselineNote || "";
        editor.dataset.open = "false";
        editor
          .querySelector(".admin-note-view-row")
          ?.classList.remove("hidden");
        editor.querySelector(".admin-note-edit-panel")?.classList.add("hidden");
        adminNoteSetFeedback(editor, "");
        adminNoteRefreshCardLocks(card);
      }

      function adminNoteSetSaving(card, editor, isSaving) {
        editor.dataset.saving = isSaving ? "true" : "false";
        editor
          .querySelectorAll(
            ".admin-note-textarea, .admin-note-save, .admin-note-cancel",
          )
          .forEach((control) => {
            control.disabled = isSaving;
          });
        if (!isSaving) adminNoteRefreshEditor(editor);
        adminNoteRefreshCardLocks(card);
      }

      function adminNoteGetErrorMessage(errorCode) {
        if (adminMutationErrorMessage(errorCode)) return adminMutationErrorMessage(errorCode);
        const messages = {
          ADMIN_SESSION_REQUIRED: "登入已過期，請重新登入 LINE。",
          REQUEST_KEYS_INVALID: "送出資料格式不正確。",
          ORDER_NO_REQUIRED: "訂單編號不存在，無法送出。",
          ADMIN_NOTE_INVALID: "管理員備註格式不正確。",
          ADMIN_NOTE_TOO_LONG: "管理員備註不可超過 500 個字元。",
          ORDER_NOT_FOUND: "訂單已不存在，請重新讀取。",
          ORDER_NO_DUPLICATE: "訂單資料異常，請停止操作。",
          ADMIN_NOTE_UPDATE_BUSY: "系統忙碌，請稍後再試。",
          ADMIN_NOTE_WRITE_VERIFY_FAILED: "備註未能安全寫入，已嘗試還原。",
          ADMIN_NOTE_ROLLBACK_FAILED:
            "備註寫入結果無法確認，請停止操作並重新整理。",
          ADMIN_NOTE_UPDATE_INDETERMINATE:
            "備註寫入結果無法確認，請重新讀取此筆訂單。",
          ADMIN_NOTE_UPDATE_FAILED: "儲存失敗，請重新讀取後再試。",
        };
        return messages[errorCode] || "儲存失敗，請重新讀取後再試。";
      }

      function adminNoteDisableForExpiredSession(card, editor) {
        editor.dataset.open = "false";
        editor.dataset.saving = "false";
        editor
          .querySelector(".admin-note-view-row")
          ?.classList.remove("hidden");
        editor.querySelector(".admin-note-edit-panel")?.classList.add("hidden");
        editor
          .querySelector(".admin-note-edit-button")
          ?.setAttribute("disabled", "");
        editor
          .querySelectorAll(
            ".admin-note-textarea, .admin-note-save, .admin-note-cancel",
          )
          .forEach((control) => {
            control.disabled = true;
          });
        adminNoteRefreshCardLocks(card);
      }

      async function adminNoteSave(card, editor) {
        if (
          !card?.matches('.card[data-readonly="true"][data-order-no]') ||
          !editor ||
          editor.dataset.saving === "true"
        ) {
          return;
        }
        const textarea = editor.querySelector(".admin-note-textarea");
        const orderNo = String(card.dataset.orderNo || "").trim();
        const rawAdminNote = textarea?.value || "";
        const adminNote = adminNoteNormalize(rawAdminNote);
        if (rawAdminNote === (editor.dataset.baselineNote || "")) return;
        if (!orderNo) {
          adminNoteSetFeedback(editor, "訂單編號不存在，無法送出。", true);
          return;
        }
        if (adminNoteCharacterCount(adminNote) > 500) {
          adminNoteSetFeedback(editor, "管理員備註不可超過 500 個字元。", true);
          return;
        }

        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          adminNoteDisableForExpiredSession(card, editor);
          return;
        }

        const restoreState = captureAdminOrderCardRestoreState(card);
        const diagnosticFlow = window.AdminDiagnostics?.beginFlow?.("save");
        let diagnosticRequestId = "", diagnosticCode = "UNCONFIRMED", uiUpdated = false;
        adminNoteSetSaving(card, editor, true);
        adminNoteSetFeedback(editor, "儲存中…");
        let actionSucceeded = false;

        try {
          const response = await fetchAdminMutationResponse(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: {
              "Content-Type": "text/plain;charset=utf-8",
            },
            body: JSON.stringify({
              action: "adminUpdateOrderAdminNote",
              editVersion: card.dataset.editVersion || "",
              adminSessionToken,
              orderNo,
              adminNote,
            }),
            diagnosticFlow,
          });
          diagnosticRequestId = response.diagnosticRequestId || "";
          const payload = await response.json();
          if (payload?.errorCode === "ORDER_EDIT_CONFLICT") {
            diagnosticCode = "ORDER_EDIT_CONFLICT";
            adminNoteSetSaving(card, editor, false);
            reviewAdminOrderConflict(card, editor, payload.latestOrder);
            return;
          }
          if (
            !payload ||
            payload.ok !== true ||
            payload.action !== "adminUpdateOrderAdminNote" ||
            !payload.order ||
            payload.order.orderNo !== orderNo ||
            payload.order.adminNote !== adminNote
          ) {
            const errorCode = String(payload?.errorCode || "");
            diagnosticCode = errorCode || "UNCONFIRMED";
            if (errorCode === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
              adminNoteDisableForExpiredSession(card, editor);
              return;
            }
            adminNoteSetSaving(card, editor, false);
            adminNoteSetFeedback(
              editor,
              adminNoteGetErrorMessage(errorCode),
              true,
            );
            return;
          }

          actionSucceeded = true;
          window.AdminDiagnostics?.markFlow?.(diagnosticFlow, "save_confirmed", { requestId: diagnosticRequestId });
          diagnosticCode = "SAVE_UI_UPDATE_FAILED";
          if (payload.order) {
            adminNoteSetFeedback(editor, "已寫入，正在背景同步…");
            if (!applySingleOrderResponse(payload.order, restoreState)) {
              throw new Error("ADMIN_NOTE_REFRESH_FAILED");
            }
            uiUpdated = true;
            return;
          }

          adminNoteSetFeedback(editor, "已寫入，正在重新讀取訂單…");
          const adminOrders = await fetchAdminOrdersFromGas();
          if (!Array.isArray(adminOrders) || !renderAdminOrders(adminOrders)) {
            if (!(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)) {
              adminNoteDisableForExpiredSession(card, editor);
              return;
            }
            adminNoteSetSaving(card, editor, false);
            adminNoteSetFeedback(
              editor,
              "管理員備註可能已寫入，但重新讀取失敗。請重新整理後確認。",
              true,
            );
            return;
          }

          updateStatsCounters();
          applyCurrentFilter();
          handleBatchCheckChange();
          updateNotifyButton();
          applyReadOnlyModeToRealOrders();
          restoreAdminOrderCardAfterRender(restoreState);
          uiUpdated = true;
        } catch (error) {
          if (!actionSucceeded) diagnosticCode = error.message || "UNCONFIRMED";
          adminNoteSetSaving(card, editor, false);
          adminNoteSetFeedback(
            editor,
            adminMutationErrorMessage(error.message) || (actionSucceeded
              ? "管理員備註可能已寫入，但重新讀取失敗。請重新整理後確認。"
              : "儲存結果尚未確認，請重新讀取確認。"),
            true,
          );
        } finally {
          try {
            // An expired session deliberately keeps controls disabled.
            if (editor.dataset.saving === "true") adminNoteSetSaving(card, editor, false);
            if (uiUpdated) window.AdminDiagnostics?.markFlow?.(diagnosticFlow, "ui_updated", { requestId: diagnosticRequestId });
          } catch (error) {
            uiUpdated = false;
            diagnosticCode = "SAVE_UI_UPDATE_FAILED";
            throw error;
          } finally {
            window.AdminDiagnostics?.finishFlow?.(diagnosticFlow, { outcome: uiUpdated ? "success" : "failure", code: uiUpdated ? "OK" : diagnosticCode, requestId: diagnosticRequestId });
          }
        }
      }

      function buildAdminWorkflowEditorHtml({
        paymentOnly = false,
        requestedShippingBatchLabel,
        expectedShippingDate,
        deliveryTimeSlot,
        paymentMethod,
        paymentStatus,
        orderStatus,
        canLineNotify,
      }) {
        const paymentState = resolvePaymentStateFromStoredPair(
          paymentMethod,
          paymentStatus,
        );
        // 第一次確定出貨日期可選擇只儲存，或在同一次操作中發送
        // 原本的正式出貨日期小卡；後續改期仍交由可編輯文字流程處理。
        const canOfferScheduleNotice =
          canLineNotify === true &&
          orderStatus === "待確認" &&
          String(expectedShippingDate || "").trim() === "";
        const paymentWarning = paymentState
          ? ""
          : `<div class="admin-workflow-feedback is-error">付款資料待確認</div>`;

        return `
          <div
            class="admin-workflow-editor"
            data-admin-workflow-editor="true"
            data-payment-only="${paymentOnly ? 'true' : 'false'}"
            data-baseline-date="${escapeHtml(expectedShippingDate)}"
            data-baseline-delivery-time-slot="${escapeHtml(normalizeAdminDeliveryTimeSlot(deliveryTimeSlot))}"
            data-baseline-payment="${escapeHtml(paymentState || "")}"
            data-can-line-notify="${canLineNotify === true ? "true" : "false"}"
          >
            <div class="admin-workflow-grid">
              <div class="admin-workflow-field">
                <label>客人希望寄出批次</label>
                <div class="admin-workflow-readonly">
                  <div>${escapeHtml(requestedShippingBatchLabel || "未指定")}</div>
                </div>
              </div>
              <div class="admin-workflow-field">
                <label>確定出貨日期</label>
                <input
                  type="date"
                  class="admin-workflow-date" ${paymentOnly ? 'disabled' : ''}
                  value="${escapeHtml(expectedShippingDate)}"
                />
              </div>
              <div class="admin-workflow-field">
                <label>黑貓配達時段</label>
                <select class="admin-workflow-delivery-time-slot" ${paymentOnly ? 'disabled' : ''}>
                  ${buildAdminDeliveryTimeSlotOptionsHtml(deliveryTimeSlot)}
                </select>
              </div>
              <div class="admin-workflow-field">
                <label>付款狀態</label>
                <select class="admin-workflow-payment">
                  ${buildAdminPaymentOptionsHtml(paymentState)}
                </select>
                ${paymentWarning}
              </div>
            </div>
            <div class="admin-workflow-actions">
              <div class="admin-workflow-feedback" aria-live="polite"></div>
              <div class="admin-workflow-buttons">
                <button type="button" class="admin-workflow-save" data-send-notification="false" disabled>
                  儲存
                </button>
                ${
                  canOfferScheduleNotice
                    ? `<button type="button" class="admin-workflow-save" data-send-notification="true" disabled>
                         儲存並發送通知
                       </button>`
                    : ""
                }
              </div>
            </div>
          </div>
        `;
      }

      function normalizeAdminDateValue(value) {
        const text = String(value ?? "").trim();
        if (!text) return "";

        const match =
          /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text) ||
          /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(text);
        if (!match) return text;

        return `${match[1]}-${String(Number(match[2])).padStart(2, "0")}-${String(Number(match[3])).padStart(2, "0")}`;
      }

      function adminWorkflowIsValidDate(value) {
        const normalizedValue = normalizeAdminDateValue(value);
        if (normalizedValue === "") return true;

        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalizedValue);
        if (!match) return false;

        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const isLeapYear =
          year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);
        const daysInMonth = [
          31,
          isLeapYear ? 29 : 28,
          31,
          30,
          31,
          30,
          31,
          31,
          30,
          31,
          30,
          31,
        ];

        return (
          year >= 1 &&
          month >= 1 &&
          month <= 12 &&
          day >= 1 &&
          day <= daysInMonth[month - 1]
        );
      }

      function adminWorkflowGetValues(editor) {
        return {
          expectedShippingDate:
            editor.querySelector(".admin-workflow-date")?.value || "",
          deliveryTimeSlot:
            editor.querySelector(".admin-workflow-delivery-time-slot")
              ?.value || "4",
          paymentState:
            editor.querySelector(".admin-workflow-payment")?.value || "",
        };
      }

      function adminWorkflowSetFeedback(editor, message, isError = false) {
        const feedback = editor.querySelector(".admin-workflow-feedback");
        if (!feedback) return;

        feedback.innerText = message;
        feedback.classList.toggle("is-error", isError);
      }

      function adminWorkflowIsDirty(editor) {
        const values = adminWorkflowGetValues(editor);
        return (
          values.expectedShippingDate !== (editor.dataset.baselineDate || "") ||
          values.deliveryTimeSlot !==
            (editor.dataset.baselineDeliveryTimeSlot || "4") ||
          values.paymentState !== (editor.dataset.baselinePayment || "")
        );
      }

      function adminWorkflowShouldSendLineNotice(editor) {
        const values = adminWorkflowGetValues(editor);
        return (
          editor?.dataset.canLineNotify === "true" &&
          String(editor.dataset.baselineDate || "").trim() === "" &&
          String(values.expectedShippingDate || "").trim() !== ""
        );
      }

      function adminWorkflowRefreshDirtyState(editor) {
        if (!editor || editor.dataset.saving === "true") return;

        const isDirty = adminWorkflowIsDirty(editor);
        editor.querySelectorAll(".admin-workflow-save").forEach((button) => {
          const wantsNotification =
            button.dataset.sendNotification === "true";
          button.disabled =
            !isDirty ||
            (wantsNotification && !adminWorkflowShouldSendLineNotice(editor));
        });
        adminWorkflowSetFeedback(editor, isDirty ? "尚未儲存" : "");
        adminNoteRefreshCardLocks(editor.closest(".card"));
      }

      function adminWorkflowSetSaving(editor, isSaving) {
        editor.dataset.saving = isSaving ? "true" : "false";
        editor
          .querySelectorAll(
            ".admin-workflow-date, .admin-workflow-delivery-time-slot, .admin-workflow-payment",
          )
          .forEach((control) => {
            control.disabled = isSaving || (editor.dataset.paymentOnly === "true" && !control.matches(".admin-workflow-payment"));
          });

        editor.querySelectorAll(".admin-workflow-save").forEach((button) => {
          const wantsNotification =
            button.dataset.sendNotification === "true";
          button.innerText = isSaving
            ? "儲存中…"
            : wantsNotification
              ? "儲存並發送通知"
              : "儲存";
          button.disabled =
            isSaving ||
            !adminWorkflowIsDirty(editor) ||
            (wantsNotification && !adminWorkflowShouldSendLineNotice(editor));
        });
        adminNoteRefreshCardLocks(editor.closest(".card"));
      }

      function getTaipeiToday() {
        const parts = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Taipei",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(new Date());
        const values = {};
        parts.forEach((part) => {
          if (part.type !== "literal") values[part.type] = part.value;
        });
        return `${values.year}-${values.month}-${values.day}`;
      }

      function updateCurrentWeekFilterButtonLabel() {
        const currentWeekButton = document.getElementById(
          "currentWeekFilterButton",
        );
        const nextWeekButton = document.getElementById("nextWeekFilterButton");
        if (!currentWeekButton && !nextWeekButton) return;

        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Taipei",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(new Date());
        const values = {};
        parts.forEach((part) => {
          if (part.type !== "literal") values[part.type] = part.value;
        });

        const year = Number(values.year);
        const month = Number(values.month);
        const day = Number(values.day);
        if (!year || !month || !day) return;

        const currentMonday = new Date(Date.UTC(year, month - 1, day));
        const weekday = currentMonday.getUTCDay() || 7;
        currentMonday.setUTCDate(currentMonday.getUTCDate() - weekday + 1);

        const currentSunday = new Date(currentMonday);
        currentSunday.setUTCDate(currentSunday.getUTCDate() + 6);
        const nextMonday = new Date(currentMonday);
        nextMonday.setUTCDate(nextMonday.getUTCDate() + 7);
        const nextSunday = new Date(nextMonday);
        nextSunday.setUTCDate(nextSunday.getUTCDate() + 6);

        const formatMonthDay = (date) =>
          `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
        if (currentWeekButton) {
          currentWeekButton.textContent = `本週（${formatMonthDay(currentMonday)}～${formatMonthDay(currentSunday)}）`;
        }
        if (nextWeekButton) {
          nextWeekButton.textContent = `下週（${formatMonthDay(nextMonday)}～${formatMonthDay(nextSunday)}）`;
        }
      }

      function buildAdminMarkOrderShippedHtml(options = {}) {
        const taipeiToday = getTaipeiToday();
        const canBundleChangeNotice = options.canBundleChangeNotice === true;
        const isDirectPendingShipment = options.directPendingShipment === true;
        const expectedShippingDate = String(
          options.expectedShippingDate || "",
        ).trim();
        const canLineNotify = options.canLineNotify === true;
        const isBankUnpaid = options.paymentState === "bank_unpaid";
        const canSkipShipmentNotice =
          !isDirectPendingShipment && expectedShippingDate < taipeiToday;
        const pendingNoticeLabels = Array.isArray(options.pendingNoticeLabels)
          ? options.pendingNoticeLabels.filter(Boolean)
          : [];
        const changedLabelText = pendingNoticeLabels.length
          ? pendingNoticeLabels.join("、")
          : "本次資料異動";
        const submitLabel = canLineNotify ? "發送已寄出通知" : "標記已寄出";
        const submitButtonLabel = isBankUnpaid ? "未收款寄出" : submitLabel;
        const directNoteText = canLineNotify
          ? "發送已寄出通知，並標記為已寄出。"
          : "標記為已寄出，稍後請電話通知客人。";

        return `
          <div
            class="admin-mark-shipped-panel"
            data-mark-shipped="true"
            data-direct-shipment="${isDirectPendingShipment ? "true" : "false"}"
            data-bank-unpaid="${isBankUnpaid ? "true" : "false"}"
            data-send-label="${escapeHtml(submitButtonLabel)}"
          >
            <div class="admin-mark-shipped-grid">
              ${
                isDirectPendingShipment
                  ? `
                    <div class="admin-mark-shipped-direct-note">
                      ${escapeHtml(directNoteText)}
                    </div>
                  `
                  : ""
              }
              ${
                isBankUnpaid
                  ? `
                    <div class="admin-mark-shipped-payment-warning">
                      ⚠ 此訂單尚未收款。仍可使用下方「未收款寄出」，付款狀態會保留未付款。
                    </div>
                  `
                  : ""
              }
              <div class="admin-mark-shipped-field">
                <label>實際寄出日期</label>
                <input
                  type="date"
                  class="admin-mark-shipped-date"
                  value="${escapeHtml(taipeiToday)}"
                  max="${escapeHtml(taipeiToday)}"
                />
              </div>
              ${
                canSkipShipmentNotice
                  ? `
                    <div class="admin-mark-shipped-field">
                      <label>寄出處理</label>
                      <select class="admin-mark-shipped-mode">
                        <option value="send" selected>${escapeHtml(submitLabel)}</option>
                        <option value="skip">標記已寄出但不通知</option>
                      </select>
                    </div>
                    <div class="admin-mark-shipped-skip-fields hidden">
                      <label>不通知原因</label>
                      <select class="admin-mark-shipped-skip-reason">
                        <option value="">請選擇原因</option>
                        <option value="客戶已透過其他方式得知">客戶已透過其他方式得知</option>
                        <option value="客戶要求不通知">客戶要求不通知</option>
                        <option value="內部補登出貨紀錄">內部補登出貨紀錄</option>
                        <option value="其他特殊情況">其他特殊情況</option>
                      </select>
                      <small>選擇後不會發送 LINE，也不會建立待發送的寄出通知；系統會記錄操作者、時間與原因。</small>
                    </div>
                  `
                  : isDirectPendingShipment
                    ? ""
                    : `
                    <div class="admin-mark-shipped-direct-note">
                      確定出貨日期尚未超過，寄出時仍會依正常流程通知客人。
                    </div>
                  `
              }
              <button type="button" class="admin-mark-shipped-submit${isBankUnpaid ? " is-unpaid-exception" : ""}">
                ${escapeHtml(submitButtonLabel)}
              </button>
              ${
                canBundleChangeNotice
                  ? `
                    <div class="admin-mark-shipped-change-option">
                      <label>
                        <input
                          type="checkbox"
                          class="admin-mark-shipped-bundle-change"
                          checked
                        />
                        <span>一併通知本次資料異動</span>
                      </label>
                      <small>
                        已勾選：客戶會收到一張含「本次同步更新」的已寄出通知；
                        LINE 發送成功後，${escapeHtml(changedLabelText)} 的待通知事件會結案。
                        取消勾選：只發送一般已寄出通知，資料異動待辦會保留。
                      </small>
                    </div>
                  `
                  : ""
              }
            </div>
            <div class="admin-mark-shipped-feedback" aria-live="polite"></div>
          </div>
        `;
      }

      function adminMarkOrderShippedSetFeedback(
        panel,
        message,
        isError = false,
      ) {
        const feedback = panel?.querySelector(".admin-mark-shipped-feedback");
        if (!feedback) return;
        feedback.innerText = message;
        feedback.classList.toggle("is-error", isError);
      }

      function adminMarkOrderShippedRefreshMode(panel) {
        if (!panel) return;
        const mode =
          panel.querySelector(".admin-mark-shipped-mode")?.value || "send";
        const isSkip = mode === "skip";
        const skipFields = panel.querySelector(
          ".admin-mark-shipped-skip-fields",
        );
        const bundleOption = panel.querySelector(
          ".admin-mark-shipped-change-option",
        );
        const bundleCheckbox = panel.querySelector(
          ".admin-mark-shipped-bundle-change",
        );
        const submitButton = panel.querySelector(
          ".admin-mark-shipped-submit",
        );

        skipFields?.classList.toggle("hidden", !isSkip);
        bundleOption?.classList.toggle("hidden", isSkip);
        if (bundleCheckbox && isSkip) bundleCheckbox.checked = false;
        if (submitButton) {
          submitButton.innerText =
            panel.dataset.bankUnpaid === "true"
              ? "未收款寄出"
              : isSkip
                ? "標記已寄出但不通知"
                : panel.dataset.sendLabel || "標記已寄出";
        }
      }

      function adminMarkOrderShippedRefreshState(card) {
        const panel = card?.querySelector(
          '[data-mark-shipped="true"].admin-mark-shipped-panel',
        );
        if (!panel) return;

        const editor = card.querySelector(
          '[data-admin-workflow-editor="true"].admin-workflow-editor',
        );
        const isDirty = !!editor && adminWorkflowIsDirty(editor);
        const workflowSaving = editor?.dataset.saving === "true";
        const shippedSaving = panel.dataset.saving === "true";
        const noteLocked = adminNoteIsOpen(card);
        adminMarkOrderShippedRefreshMode(panel);
        const submitButton = panel.querySelector(".admin-mark-shipped-submit");
        if (submitButton) {
          submitButton.disabled =
            noteLocked ||
            isDirty ||
            workflowSaving ||
            shippedSaving;
        }
      }

      function adminMarkOrderShippedSetSaving(card, panel, isSaving) {
        panel.dataset.saving = isSaving ? "true" : "false";
        const editor = card.querySelector(
          '[data-admin-workflow-editor="true"].admin-workflow-editor',
        );
        if (editor) {
          editor
            .querySelectorAll(
              ".admin-workflow-date, .admin-workflow-delivery-time-slot, .admin-workflow-payment, .admin-workflow-save",
            )
            .forEach((control) => {
              control.disabled = isSaving;
            });
        }
        panel
          .querySelectorAll(
            ".admin-mark-shipped-date, .admin-mark-shipped-mode, .admin-mark-shipped-skip-reason, .admin-mark-shipped-bundle-change, .admin-mark-shipped-submit",
          )
          .forEach((control) => {
            control.disabled = isSaving;
          });

        if (!isSaving) {
          if (editor) adminWorkflowSetSaving(editor, false);
          adminMarkOrderShippedRefreshState(card);
        }
        adminNoteRefreshCardLocks(card);
      }

      function adminMarkOrderShippedGetErrorMessage(errorCode) {
        const messages = {
          ADMIN_SESSION_REQUIRED: "登入已過期，請重新登入 LINE。",
          REQUEST_KEYS_INVALID: "送出資料格式不正確。",
          ORDER_NO_REQUIRED: "訂單編號不存在，無法送出。",
          ORDER_NOT_FOUND: "訂單已不存在，請重新讀取。",
          ORDER_NO_DUPLICATE: "訂單資料異常，請停止操作。",
          ACTUAL_SHIPPING_DATE_REQUIRED: "請選擇實際寄出日期。",
          ACTUAL_SHIPPING_DATE_INVALID: "實際寄出日期格式不正確。",
          ACTUAL_SHIPPING_DATE_FUTURE_NOT_ALLOWED:
            "實際寄出日期不可晚於台灣今天。",
          EXPECTED_SHIPPING_DATE_REQUIRED: "此訂單尚未設定確定出貨日期。",
          EXPECTED_SHIPPING_DATE_INVALID: "此訂單的確定出貨日期無效。",
          ORDER_STATUS_TRANSITION_NOT_ALLOWED:
            "此訂單目前無法確認已寄出，請重新讀取後再試。",
          ACTUAL_SHIPPING_DATE_ALREADY_EXISTS:
            "此訂單已存在實際寄出日期，不可覆寫。",
          ORDER_SHIPPED_SKIP_REASON_INVALID: "請選擇不通知的原因。",
          ORDER_SHIPPED_SKIP_NOT_ELIGIBLE:
            "只有已安排確定出貨日期、尚未寄出的訂單可以使用不通知。",
          ORDER_SHIPPED_SKIP_NOT_OVERDUE:
            "確定出貨日期尚未超過，請使用正常寄出通知流程。",
          ORDER_SHIPPED_BANK_UNPAID:
            "此訂單尚未收款，請重新讀取後使用「未收款寄出」。",
          ORDER_SHIPPED_WRITE_VERIFY_FAILED:
            "確認已寄出失敗，資料未能安全寫入。",
          ORDER_SHIPPED_ROLLBACK_FAILED: "結果無法確認，請停止操作並重新整理。",
        };
        return messages[errorCode] || "確認已寄出失敗，請重新讀取後再試。";
      }

      async function adminMarkOrderShippedSubmit(card, panel) {
        if (awaitingAdminOrders()) return;
        if (
          !card?.matches('.card[data-readonly="true"][data-order-no]') ||
          !panel ||
          panel.dataset.saving === "true"
        ) {
          return;
        }

        const editor = card.querySelector(
          '[data-admin-workflow-editor="true"].admin-workflow-editor',
        );
        if (
          (editor && adminWorkflowIsDirty(editor)) ||
          editor?.dataset.saving === "true" ||
          adminNoteIsOpen(card)
        ) {
          adminMarkOrderShippedSetFeedback(
            panel,
            "請先儲存此筆的訂單流程修改。",
            true,
          );
          adminMarkOrderShippedRefreshState(card);
          return;
        }

        const orderNo = String(card.dataset.orderNo || "").trim();
        const actualShippingDate =
          panel.querySelector(".admin-mark-shipped-date")?.value || "";
        const bundleChangeNotice =
          panel.querySelector(".admin-mark-shipped-bundle-change")?.checked ===
          true;
        const notificationMode =
          panel.querySelector(".admin-mark-shipped-mode")?.value || "send";
        const skipReason =
          panel.querySelector(".admin-mark-shipped-skip-reason")?.value || "";
        const taipeiToday = getTaipeiToday();

        if (!orderNo) {
          adminMarkOrderShippedSetFeedback(
            panel,
            "訂單編號不存在，無法送出。",
            true,
          );
          return;
        }
        if (
          !adminWorkflowIsValidDate(actualShippingDate) ||
          actualShippingDate === ""
        ) {
          adminMarkOrderShippedSetFeedback(
            panel,
            "請選擇有效的實際寄出日期。",
            true,
          );
          return;
        }
        if (actualShippingDate > taipeiToday) {
          adminMarkOrderShippedSetFeedback(
            panel,
            "實際寄出日期不可晚於台灣今天。",
            true,
          );
          return;
        }

        const isDirectPendingShipment = panel.dataset.directShipment === "true";
        const canLineNotify = card.dataset.canLineNotify === "true";
        const isBankUnpaid =
          String(card.dataset.paymentState || "").trim() === "bank_unpaid";
        if (notificationMode === "skip" && isDirectPendingShipment) {
          adminMarkOrderShippedSetFeedback(
            panel,
            "只有已有確定出貨日期的訂單可以使用不通知。",
            true,
          );
          return;
        }
        if (notificationMode === "skip" && !skipReason) {
          adminMarkOrderShippedSetFeedback(
            panel,
            "請選擇不通知的原因。",
            true,
          );
          return;
        }
        const directShipmentMessage = isDirectPendingShipment
          ? canLineNotify
            ? "將發送已寄出通知，並標記為已寄出。\n\n"
            : "將標記為已寄出，稍後請電話通知客人。\n\n"
          : "";
        const bundleMessage = panel.querySelector(
          ".admin-mark-shipped-bundle-change",
        )
          ? bundleChangeNotice
            ? "已選擇：LINE 已寄出通知會一併列出本次資料異動；發送成功後才會結案。\n"
            : "未選擇合併：只發送一般已寄出通知，原本的資料異動待辦會保留。\n"
          : "";
        const skipMessage =
          notificationMode === "skip"
            ? `已選擇「標記已寄出但不通知」。\n不通知原因：${skipReason}\n不會發送 LINE，也不會建立待發送的寄出通知。\n系統會留下操作者、時間與原因紀錄。\n\n`
            : "";
        const unpaidShipmentMessage = isBankUnpaid
          ? "⚠ 此訂單尚未收款。\n付款狀態會保留「未付款」。\n\n"
          : "";
        const confirmQuestion = isBankUnpaid
          ? notificationMode === "send" && canLineNotify
            ? "確定仍要標記已寄出並發送通知嗎？"
            : "確定仍要標記已寄出嗎？"
          : "確定繼續嗎？";
        const confirmed = window.confirm(
          `訂單編號：${orderNo}\n` +
            `實際寄出日期：${actualShippingDate}\n\n` +
            unpaidShipmentMessage +
            directShipmentMessage +
            bundleMessage +
            skipMessage +
            "將把訂單狀態改為「已寄出」。\n" +
            "此包不提供前端直接回復功能。\n" +
            confirmQuestion,
        );
        if (!confirmed) return;

        const restoreState = captureAdminOrderCardRestoreState(card);
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          adminMarkOrderShippedSetFeedback(
            panel,
            "登入已過期，請重新登入 LINE。",
            true,
          );
          return;
        }

        adminMarkOrderShippedSetSaving(card, panel, true);
        adminMarkOrderShippedSetFeedback(panel, "確認中…");
        let actionSucceeded = false;

        try {
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: {
              "Content-Type": "text/plain;charset=utf-8",
            },
            body: JSON.stringify({
              action: "adminMarkOrderShipped",
              adminSessionToken,
              orderNo,
              actualShippingDate,
              bundleChangeNotice: String(
                notificationMode === "send" && bundleChangeNotice,
              ),
              confirmUnpaidShipment: String(isBankUnpaid),
              notificationMode,
              skipReason: notificationMode === "skip" ? skipReason : "",
              requestKey: createAdminRequestKey("adminMarkOrderShipped", [
                orderNo,
                actualShippingDate,
                notificationMode,
                isBankUnpaid ? "unpaid-confirmed" : "payment-settled",
                notificationMode === "skip"
                  ? skipReason
                  : String(bundleChangeNotice),
              ]),
            }),
          });
          const payload = await response.json();
          if (
            !payload ||
            payload.ok !== true ||
            payload.action !== "adminMarkOrderShipped" ||
            payload.orderNo !== orderNo ||
            payload.orderStatus !== "已寄出" ||
            payload.actualShippingDate !== actualShippingDate ||
            payload.notificationMode !== notificationMode
          ) {
            const errorCode = String(payload?.errorCode || "");
            if (errorCode === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
            }
            adminMarkOrderShippedSetSaving(card, panel, false);
            adminMarkOrderShippedSetFeedback(
              panel,
              adminMarkOrderShippedGetErrorMessage(errorCode),
              true,
            );
            return;
          }

          actionSucceeded = true;
          adminMarkOrderShippedSetFeedback(
            panel,
            notificationMode === "skip"
              ? payload.notificationAuditWarning
                ? "已標記已寄出，寄出通知已略過；稽核紀錄使用備援格式寫入。"
                : "已標記已寄出，寄出通知已略過。"
              : payload.deduped
              ? "寄出通知已送出且未重複發送，正在背景同步…"
              : "已寫入，正在背景同步…",
          );
          if (payload.order) {
            if (!applySingleOrderResponse(payload.order, restoreState)) {
              throw new Error("MARK_SHIPPED_LOCAL_UPDATE_FAILED");
            }
            return;
          }

          const adminOrders = await fetchAdminOrdersFromGas();
          if (!Array.isArray(adminOrders) || !renderAdminOrders(adminOrders)) {
            adminMarkOrderShippedSetSaving(card, panel, false);
            adminMarkOrderShippedSetFeedback(
              panel,
              "出貨狀態可能已寫入，但重新讀取失敗。請重新整理後確認。",
              true,
            );
            return;
          }

          updateStatsCounters();
          applyCurrentFilter();
          handleBatchCheckChange();
          updateNotifyButton();
          applyReadOnlyModeToRealOrders();
          restoreAdminOrderCardAfterRender(restoreState);
        } catch (error) {
          adminMarkOrderShippedSetSaving(card, panel, false);
          adminMarkOrderShippedSetFeedback(
            panel,
            actionSucceeded
              ? error.message === "MARK_SHIPPED_LOCAL_UPDATE_FAILED"
                ? "出貨狀態已寫入，但畫面更新失敗。請重新整理後確認。"
                : "出貨狀態可能已寫入，但重新讀取失敗。請重新整理後確認。"
              : "確認已寄出失敗，請重新讀取後再試。",
            true,
          );
        }
      }

      function adminWorkflowValidate(orderNo, values) {
        if (!orderNo) return "訂單編號不存在，無法儲存。";

        if (
          ![
            "cod",
            "bank_unpaid",
            "bank_paid",
            "bank_paid_cod_balance",
            "other_seasonal",
          ].includes(values.paymentState)
        ) {
          return "付款狀態不允許。";
        }

        if (!adminWorkflowIsValidDate(values.expectedShippingDate)) {
          return "日期格式不正確。";
        }

        if (!["1", "2", "4"].includes(values.deliveryTimeSlot)) {
          return "黑貓配達時段不正確。";
        }

        if (
          !values.expectedShippingDate &&
          values.deliveryTimeSlot !== "4"
        ) {
          return "請先選擇確定出貨日期，再指定黑貓配達時段。";
        }

        return "";
      }

      function adminWorkflowFormatDateForConfirm(value) {
        return value ? value.replace(/-/g, "/") : "未安排";
      }

      function adminWorkflowGetErrorMessage(errorCode) {
        if (adminMutationErrorMessage(errorCode)) return adminMutationErrorMessage(errorCode);
        const messages = {
          INVALID_EXPECTED_SHIPPING_DATE: "日期格式不正確。",
          DELIVERY_TIME_SLOT_INVALID: "黑貓配達時段不正確。",
          DELIVERY_TIME_SLOT_REQUIRES_SHIPPING_DATE:
            "請先選擇確定出貨日期，再指定黑貓配達時段。",
          INVALID_ORDER_WORKFLOW_STATE: "已安排出貨必須選確定出貨日期。",
          PAYMENT_STATUS_NOT_ALLOWED: "付款狀態不允許。",
          ORDER_STATUS_NOT_ALLOWED: "此操作不允許的訂單狀態。",
          ORDER_STATUS_NOT_CLIENT_WRITABLE:
            "訂單流程狀態改由系統判定，請重新整理後再試。",
          ORDER_CANCELLED_LOCKED: "此訂單已取消，無法再修改流程資料。",
          ORDER_NOT_FOUND: "訂單已不存在，請重新讀取。",
          ORDER_NO_NOT_UNIQUE: "訂單資料異常，請停止操作。",
          ADMIN_ORDER_UPDATE_BUSY: "系統忙碌，請稍後再試。",
          ADMIN_ORDER_UPDATE_FAILED: "儲存失敗，未套用前端變更。",
          SCHEDULE_NOTICE_TASK_CREATE_FAILED:
            "出貨日期通知任務建立失敗，已取消本次儲存，請稍後再試。",
          SCHEDULE_NOTICE_NOT_FIRST_CONFIRMATION:
            "正式出貨日期小卡只能在第一次確定日期時發送。後續改期請先儲存，再使用可編輯文字通知。",
          SCHEDULE_NOTICE_LINE_UID_REQUIRED:
            "此訂單沒有可用的 LINE 對象，請改用「儲存」並人工聯絡客戶。",
          PAYMENT_STATUS_WRITE_VERIFY_FAILED:
            "付款狀態未成功儲存，請重新整理後再試。",
          MIXED_COD_BALANCE_NOT_AVAILABLE:
            "只有原訂單已收到匯款，且追加後仍有差額時，才能選擇「追加款貨到付款」。",
          CHANGE_NOTICE_TASK_CREATE_FAILED:
            "通知任務建立失敗，本次修改已取消，請稍後再試。",
          ADMIN_ORDER_UPDATE_INDETERMINATE:
            "無法確認儲存結果，請重新讀取此筆訂單。",
        };

        return messages[errorCode] || "儲存失敗，請重新讀取後再試。";
      }

      async function adminWorkflowRefreshOrdersAfterSave(editor, restoreState) {
        const adminOrders = await fetchAdminOrdersFromGas();
        if (!Array.isArray(adminOrders)) {
          adminWorkflowSetSaving(editor, false);
          adminWorkflowSetFeedback(
            editor,
            "訂單已儲存，但重新讀取失敗，請重新整理確認最新資料。",
            true,
          );
          showAdminAuthOverlay(
            "訂單已儲存，但重新讀取失敗，請按下方重新讀取訂單確認。",
            false,
            true,
          );
          return false;
        }

        const rendered = renderAdminOrders(adminOrders);
        if (!rendered) {
          adminWorkflowSetSaving(editor, false);
          adminWorkflowSetFeedback(
            editor,
            "訂單已儲存，但重新讀取失敗，請重新整理確認最新資料。",
            true,
          );
          showAdminAuthOverlay(
            "訂單已儲存，但重新讀取失敗，請按下方重新讀取訂單確認。",
            false,
            true,
          );
          return false;
        }

        updateStatsCounters();
        applyCurrentFilter();
        handleBatchCheckChange();
        updateNotifyButton();
        applyReadOnlyModeToRealOrders();
        restoreAdminOrderCardAfterRender(restoreState);
        return true;
      }

      async function adminWorkflowSaveCard(
        card,
        editor,
        sendNotification = false,
      ) {
        if (
          !card ||
          !editor ||
          editor.dataset.saving === "true" ||
          !adminWorkflowIsDirty(editor)
        ) {
          return;
        }

        const orderNo = String(card.getAttribute("data-order-no") || "").trim();
        const restoreState = captureAdminOrderCardRestoreState(card);
        const values = adminWorkflowGetValues(editor);
        const validationMessage = adminWorkflowValidate(orderNo, values);

        if (validationMessage) {
          adminWorkflowSetFeedback(editor, validationMessage, true);
          return;
        }

        if (sendNotification && !adminWorkflowShouldSendLineNotice(editor)) {
          adminWorkflowSetFeedback(
            editor,
            "目前無法發送通知，請改用「儲存」。",
            true,
          );
          return;
        }

        const baselineDate = editor.dataset.baselineDate || "";
        const dateChangedToNonBlank =
          values.expectedShippingDate !== baselineDate &&
          values.expectedShippingDate !== "";
        if (dateChangedToNonBlank) {
          const confirmed = window.confirm(
            `以下重要資料將被修改：\n\n- 確定出貨日期：${adminWorkflowFormatDateForConfirm(baselineDate)} → ${adminWorkflowFormatDateForConfirm(values.expectedShippingDate)}\n\n${sendNotification ? "儲存後會發送 LINE 通知給客人。" : "本次只儲存，不會發送通知。"}\n\n確認繼續？`,
          );
          if (!confirmed) return;
        }

        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();

        if (!adminSessionToken) {
          (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          adminWorkflowSetFeedback(
            editor,
            "登入已過期，請重新登入 LINE。",
            true,
          );
          return;
        }

        const diagnosticFlow = window.AdminDiagnostics?.beginFlow?.("save");
        let diagnosticRequestId = "", diagnosticCode = "UNCONFIRMED", uiUpdated = false;
        adminWorkflowSetSaving(editor, true);
        adminWorkflowSetFeedback(editor, "儲存中…");

        try {
          const response = await fetchAdminMutationResponse(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: {
              "Content-Type": "text/plain;charset=utf-8",
            },
            body: JSON.stringify({
              action: "adminUpdateOrderWorkflow",
              editVersion: card.dataset.editVersion || "",
              adminSessionToken,
              orderNo,
              expectedShippingDate: values.expectedShippingDate,
              deliveryTimeSlot: values.deliveryTimeSlot,
              paymentState: values.paymentState,
              sendNotification: sendNotification ? "true" : "false",
            }),
            diagnosticFlow,
          });
          diagnosticRequestId = response.diagnosticRequestId || "";
          const payload = await response.json();
          if (payload?.errorCode === "ORDER_EDIT_CONFLICT") {
            diagnosticCode = "ORDER_EDIT_CONFLICT";
            adminWorkflowSetSaving(editor, false);
            reviewAdminOrderConflict(card, editor, payload.latestOrder);
            return;
          }

          if (
            !response.ok ||
            !payload ||
            payload.ok !== true ||
            payload.action !== "adminUpdateOrderWorkflow" ||
            !payload.saved ||
            payload.saved.orderNo !== orderNo ||
            payload.saved.paymentState !== values.paymentState ||
            !payload.order ||
            payload.order.orderNo !== orderNo ||
            payload.order.expectedShippingDate !==
              values.expectedShippingDate ||
            payload.order.deliveryTimeSlot !== values.deliveryTimeSlot ||
            payload.order.paymentState !== values.paymentState
          ) {
            const errorCode = String(payload?.errorCode || "");
            diagnosticCode = errorCode || "UNCONFIRMED";

            if (errorCode === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
            }

            adminWorkflowSetSaving(editor, false);
            adminWorkflowSetFeedback(
              editor,
              errorCode === "ADMIN_SESSION_REQUIRED"
                ? "登入已過期，請重新登入 LINE。"
                : adminWorkflowGetErrorMessage(errorCode),
              true,
            );
            return;
          }
          window.AdminDiagnostics?.markFlow?.(diagnosticFlow, "save_confirmed", { requestId: diagnosticRequestId });
          diagnosticCode = "SAVE_UI_UPDATE_FAILED";

          if (sendNotification && payload.quick) {
            beginNoticeGroup(payload.requestKey,payload.quick,[orderNo],adminSessionToken,values.expectedShippingDate);
          }
          if (payload.order) {
            adminWorkflowSetFeedback(editor, "已儲存，正在背景同步…");
            if (!applySingleOrderResponse(payload.order, restoreState, { preserveUntilSnapshot: true })) {
              throw new Error("ADMIN_WORKFLOW_LOCAL_UPDATE_FAILED");
            }
            uiUpdated = true;
            return;
          }

          adminWorkflowSetFeedback(editor, "已儲存，正在重新讀取訂單…");
          uiUpdated = await adminWorkflowRefreshOrdersAfterSave(editor, restoreState);
        } catch (error) {
          if (diagnosticCode !== "SAVE_UI_UPDATE_FAILED") diagnosticCode = error.message || "UNCONFIRMED";
          adminWorkflowSetSaving(editor, false);
          adminWorkflowSetFeedback(
            editor,
            adminMutationErrorMessage(error.message) || (error.message === "ADMIN_WORKFLOW_LOCAL_UPDATE_FAILED"
              ? "訂單已儲存，但畫面更新失敗，請重新整理確認最新資料。"
              : "儲存結果尚未確認，請重新讀取確認。"),
            true,
          );
        } finally {
          try {
            if (editor.dataset.saving === "true") adminWorkflowSetSaving(editor, false);
            if (uiUpdated) window.AdminDiagnostics?.markFlow?.(diagnosticFlow, "ui_updated", { requestId: diagnosticRequestId });
          } catch (error) {
            uiUpdated = false;
            diagnosticCode = "SAVE_UI_UPDATE_FAILED";
            throw error;
          } finally {
            window.AdminDiagnostics?.finishFlow?.(diagnosticFlow, { outcome: uiUpdated ? "success" : "failure", code: uiUpdated ? "OK" : diagnosticCode, requestId: diagnosticRequestId });
          }
        }
      }

      function adminShippingDateNoticeGetErrorMessage(errorCode) {
        const messages = {
          ADMIN_SESSION_REQUIRED: "登入已過期，請重新登入 LINE。",
          SHIPPING_DATE_NOTICE_NOT_ELIGIBLE:
            "此訂單目前不符合出貨日期通知資格，請重新讀取確認。",
          SHIPPING_DATE_NOTICE_LINE_UID_REQUIRED:
            "此訂單無法透過 LINE 通知，請人工聯絡客戶。",
          SHIPPING_DATE_NOTICE_SUPERSEDED:
            "出貨日期已再次變更，本次通知未送出，請重新讀取。",
          SHIPPING_DATE_NOTICE_BUSY: "系統忙碌，請稍後再試。",
          REQUEST_KEYS_INVALID: "通知請求格式不正確，請重新整理後再試。",
          ORDER_NOT_FOUND: "訂單已不存在，請重新讀取。",
          ORDER_NO_NOT_UNIQUE: "訂單資料異常，請停止操作。",
          ADMIN_NOTIFICATION_MESSAGE_INVALID:
            "LINE 訊息不可空白，且需少於 1,000 字。",
          PENDING_CHANGE_SNAPSHOT_STALE:
            "訂單資料已再次變更，請重新讀取後確認最新內容。",
        };
        return messages[errorCode] || "通知送出失敗，請重新讀取後再試。";
      }

      function adminShippingDateNoticeSetSaving(card, isSaving) {
        const button = card?.querySelector(
          ".admin-shipping-date-notice-action",
        );
        const skipButton = card?.querySelector(
          ".admin-notification-skip-action",
        );
        const messageInput = card?.querySelector(
          ".admin-notification-message-preview",
        );
        const reasonInput = card?.querySelector(
          ".admin-notification-skip-reason",
        );
        const noticeMode = String(
          card?.dataset.shippingDateNoticeMode || "",
        ).trim();
        if (button) {
          button.disabled = !!isSaving;
          button.innerText = isSaving
            ? "通知發送中…"
            : noticeMode === "reschedule"
              ? "發送異動通知"
              : "發送出貨日期通知";
        }
        if (skipButton) skipButton.disabled = !!isSaving;
        if (messageInput) messageInput.disabled = !!isSaving;
        if (reasonInput) reasonInput.disabled = !!isSaving;
      }

      async function adminSendShippingDateNotice(card) {
        const button = card?.querySelector(
          ".admin-shipping-date-notice-action",
        );
        const feedback = card?.querySelector(".admin-notification-feedback");
        if (!card || !button || button.disabled) return;

        const orderNo = String(card.dataset.orderNo || "").trim();
        const latestOrder = getLatestAdminOrder(orderNo);
        const expectedShippingDate = String(
          latestOrder?.expectedShippingDate ||
            card.dataset.expectedShippingDate ||
            "",
        ).trim();
        const noticeMode = String(
          latestOrder?.shippingDateNoticeMode ||
            card.dataset.shippingDateNoticeMode ||
            "",
        ).trim();
        const messageInput = card.querySelector(
          ".admin-notification-message-preview",
        );
        const customMessage = String(messageInput?.value || "").trim();
        const previewLabel =
          noticeMode === "reschedule" ? "出貨日期異動" : "出貨日期已確認";
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();

        if (!orderNo) {
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText = "找不到訂單編號，請重新讀取後再試。";
          }
          return;
        }
        if (
          messageInput &&
          (!customMessage || Array.from(customMessage).length > 1000)
        ) {
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText =
              "LINE 訊息不可空白，且需少於 1,000 字。";
          }
          return;
        }

        if (!adminSessionToken) {
          (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText = "登入已過期，請重新登入 LINE。";
          }
          return;
        }

        const confirmed = window.confirm(
          `確定要發送「${previewLabel}」正式小卡嗎？${customMessage ? `\n\n${customMessage}` : ""}`,
        );
        if (!confirmed) return;

        const restoreState = captureAdminOrderCardRestoreState(card);
        adminShippingDateNoticeSetSaving(card, true);
        if (feedback) {
          feedback.classList.remove("is-error");
          feedback.innerText = "通知發送中…";
        }

        let dedupedSucceeded = false;
        try {
          const action = "adminSendShippingDateNotice";
          const response = await fetchWithTimeout(
            GAS_ORDERS_API_URL,
            {
              method: "POST",
              headers: {
                "Content-Type": "text/plain;charset=utf-8",
              },
              body: JSON.stringify({
                action,
                adminSessionToken,
                orderNo,
                requestKey: createAdminRequestKey(action, [
                  orderNo,
                  noticeMode,
                  expectedShippingDate,
                ]),
                customMessage,
                changedFieldsSnapshot:
                  card.dataset.pendingNoticeFields || "",
                orderVersion: card.dataset.lastUpdatedAt || "",
              }),
            },
            ADMIN_SHIPPING_NOTICE_TIMEOUT_MS,
          );
          const payload = await response.json();
          if (
            !response.ok ||
            !payload ||
            payload.ok !== true ||
            payload.action !== action ||
            payload.orderNo !== orderNo
          ) {
            const errorCode = String(payload?.errorCode || "");
            if (errorCode === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
            }
            throw new Error(errorCode || "SHIPPING_DATE_NOTICE_FAILED");
          }

          dedupedSucceeded = payload.deduped === true;
          if (feedback) {
            feedback.classList.remove("is-error");
            feedback.innerText = dedupedSucceeded
              ? "此通知已送出，未重複發送。"
              : "通知已送出。";
          }
          if (payload.order) {
            if (
              !applySingleOrderResponse(payload.order, restoreState, {
                refreshInBackground: false,
              })
            ) {
              throw new Error("SHIPPING_DATE_NOTICE_REFRESH_FAILED");
            }
            return;
          }
          const adminOrders = await fetchAdminOrdersFromGas();
          if (!Array.isArray(adminOrders) || !renderAdminOrders(adminOrders)) {
            adminShippingDateNoticeSetSaving(card, false);
            if (feedback) {
              feedback.classList.add("is-error");
              feedback.innerText = dedupedSucceeded
                ? "此通知已送出且未重複發送，但重新讀取失敗，請重新整理確認。"
                : "通知結果已回傳，但重新讀取失敗，請重新整理確認。";
            }
            showAdminAuthOverlay(
              "通知結果已回傳，但重新讀取失敗，請按下方重新讀取訂單確認。",
              false,
              true,
            );
            return;
          }
          updateStatsCounters();
          applyCurrentFilter();
          handleBatchCheckChange();
          updateNotifyButton();
          applyReadOnlyModeToRealOrders();
          restoreAdminOrderCardAfterRender(restoreState);
        } catch (error) {
          adminShippingDateNoticeSetSaving(card, false);
          if (error?.name === "AbortError") {
            button.disabled = true;
            button.innerText = "通知結果待查核";
            if (feedback) {
              feedback.classList.add("is-error");
              feedback.innerText =
                "通知請求逾時，結果可能已送達。請先重新讀取或查核紀錄，勿重複發送。";
            }
            return;
          }
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText =
              error?.message === "SHIPPING_DATE_NOTICE_REFRESH_FAILED" &&
              dedupedSucceeded
                ? "此通知已送出且未重複發送，但重新讀取失敗，請重新整理確認。"
                : adminShippingDateNoticeGetErrorMessage(error?.message || "");
          }
        }
      }

      function toggleAdminNotificationSkipOtherReason() {
        const selectedReason = document.querySelector(
          'input[name="adminNotificationSkipReason"]:checked',
        );
        const otherInput = document.getElementById(
          "adminNotificationSkipOtherReason",
        );
        if (!otherInput) return;
        const showOther = selectedReason?.value === "其他";
        otherInput.classList.toggle("is-visible", showOther);
        if (!showOther) otherInput.value = "";
        if (showOther) otherInput.focus();
      }

      function openAdminNotificationSkipModal(card) {
        if (
          !card?.matches('.card[data-readonly="true"][data-order-no]') ||
          card.dataset.notificationSaving === "true" ||
          adminNotificationSkipSubmitting
        ) {
          return;
        }

        const modal = document.getElementById("adminNotificationSkipModal");
        const feedback = document.getElementById(
          "adminNotificationSkipFeedback",
        );
        const otherInput = document.getElementById(
          "adminNotificationSkipOtherReason",
        );
        if (!modal || !feedback || !otherInput) return;

        adminNotificationSkipCard = card;
        document
          .querySelectorAll('input[name="adminNotificationSkipReason"]')
          .forEach((input) => {
            input.checked = false;
            input.disabled = false;
          });
        otherInput.value = "";
        otherInput.disabled = false;
        otherInput.classList.remove("is-visible");
        feedback.classList.remove("is-error");
        feedback.innerText = "";
        modal.classList.add("open");
      }

      function closeAdminNotificationSkipModal() {
        if (adminNotificationSkipSubmitting) return;
        document
          .getElementById("adminNotificationSkipModal")
          ?.classList.remove("open");
        adminNotificationSkipCard = null;
      }

      function setAdminNotificationSkipSaving(isSaving) {
        adminNotificationSkipSubmitting = !!isSaving;
        const submitButton = document.getElementById(
          "adminNotificationSkipSubmitButton",
        );
        const backButton = document.getElementById(
          "adminNotificationSkipBackButton",
        );
        const closeButton = document.querySelector(
          "#adminNotificationSkipModal .modal-close-btn",
        );
        if (submitButton) {
          submitButton.disabled = !!isSaving;
          submitButton.innerText = isSaving
            ? "正在記錄…"
            : "確認這次不發送";
        }
        if (backButton) backButton.disabled = !!isSaving;
        if (closeButton) closeButton.disabled = !!isSaving;
        document
          .querySelectorAll(
            'input[name="adminNotificationSkipReason"], #adminNotificationSkipOtherReason',
          )
          .forEach((input) => {
            input.disabled = !!isSaving;
          });
      }

      async function submitAdminNotificationSkipDecision() {
        if (adminNotificationSkipSubmitting || !adminNotificationSkipCard) {
          return;
        }
        const selectedReason = document.querySelector(
          'input[name="adminNotificationSkipReason"]:checked',
        );
        const otherReason = String(
          document.getElementById("adminNotificationSkipOtherReason")?.value ||
            "",
        ).trim();
        const feedback = document.getElementById(
          "adminNotificationSkipFeedback",
        );
        if (!selectedReason) {
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText = "請先選擇這次不發送的原因。";
          }
          return;
        }
        if (
          selectedReason.value === "其他" &&
          (Array.from(otherReason).length < 2 ||
            Array.from(otherReason).length > 180)
        ) {
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText = "請填寫 2～180 字的簡短說明。";
          }
          document.getElementById("adminNotificationSkipOtherReason")?.focus();
          return;
        }

        const reason =
          selectedReason.value === "其他"
            ? `其他：${otherReason}`
            : selectedReason.value;
        setAdminNotificationSkipSaving(true);
        if (feedback) {
          feedback.classList.remove("is-error");
          feedback.innerText = "正在記錄不發送決定…";
        }
        const succeeded = await adminSkipPendingOrderNotification(
          adminNotificationSkipCard,
          reason,
        );
        setAdminNotificationSkipSaving(false);
        if (succeeded) {
          closeAdminNotificationSkipModal();
          return;
        }
        if (feedback) {
          feedback.classList.add("is-error");
          feedback.innerText = "不發送決定未完成，請重新讀取確認。";
        }
      }

      async function adminSkipPendingOrderNotification(card, selectedReason) {
        if (
          !card?.matches('.card[data-readonly="true"][data-order-no]') ||
          card.dataset.notificationSaving === "true"
        ) {
          return false;
        }

        const orderNo = String(card.dataset.orderNo || "").trim();
        const changedFieldsSnapshot = String(
          card.dataset.pendingNoticeFields || "",
        ).trim();
        const orderVersion = String(card.dataset.lastUpdatedAt || "").trim();
        const reason = String(selectedReason || "").trim();
        const feedback = card.querySelector(".admin-notification-feedback");
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();

        if (!orderNo || !changedFieldsSnapshot || !orderVersion) {
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText =
              "待處理資料不完整，請重新讀取訂單後再操作。";
          }
          return false;
        }
        if (Array.from(reason).length < 2 || Array.from(reason).length > 200) {
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText =
              "選擇不通知時，請填寫 2～200 字的簡短原因。";
          }
          return false;
        }
        if (!adminSessionToken) {
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          return false;
        }

        const restoreState = captureAdminOrderCardRestoreState(card);
        card.dataset.notificationSaving = "true";
        card
          .querySelectorAll(
            ".admin-notification-skip-action, .admin-shipping-date-notice-action, .btn-resend-notice, .admin-notification-message-preview, .admin-notification-skip-reason",
          )
          .forEach((control) => {
            control.disabled = true;
          });
        if (feedback) {
          feedback.classList.remove("is-error");
          feedback.innerText = "正在記錄不通知決定…";
        }

        try {
          const action = "adminSkipPendingOrderNotification";
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action,
              adminSessionToken,
              orderNo,
              changedFieldsSnapshot,
              orderVersion,
              reason,
            }),
          });
          const payload = await response.json();
          if (
            !response.ok ||
            payload?.ok !== true ||
            payload?.action !== action ||
            payload?.orderNo !== orderNo ||
            payload?.result !== "skipped" ||
            !payload?.order
          ) {
            throw new Error(payload?.errorCode || "CHANGE_NOTICE_FAILED");
          }
          if (!applySingleOrderResponse(payload.order, restoreState)) {
            throw new Error("NOTIFICATION_REFRESH_FAILED");
          }
          return true;
        } catch (error) {
          card.dataset.notificationSaving = "false";
          card
            .querySelectorAll(
              ".admin-notification-skip-action, .admin-shipping-date-notice-action, .btn-resend-notice, .admin-notification-message-preview, .admin-notification-skip-reason",
            )
            .forEach((control) => {
              control.disabled = false;
            });
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText =
              error?.message === "PENDING_CHANGE_SNAPSHOT_STALE"
                ? "訂單資料已再次變更，請重新讀取後再決定。"
                : error?.message ===
                    "ADMIN_NOTIFICATION_SKIP_REASON_INVALID"
                  ? "不通知原因格式不正確，請重新填寫。"
                  : "不通知決定未完成，請重新讀取確認。";
          }
          return false;
        }
      }

      async function adminOrderNotificationSubmit(card) {
        if (
          !card?.matches('.card[data-readonly="true"][data-order-no]') ||
          card.dataset.notificationSaving === "true"
        ) {
          return;
        }

        const orderNo = String(card.dataset.orderNo || "").trim();
        const canLineNotify = card.dataset.canLineNotify === "true";
        const notificationType = String(
          card.dataset.lastNotificationType || "",
        ).trim();
        const button = card.querySelector(".btn-resend-notice");
        const feedback = card.querySelector(".admin-notification-feedback");
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        const customMessage = String(
          card.querySelector(".admin-notification-message-preview")?.value ||
            "",
        ).trim();

        if (!adminSessionToken) {
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          if (feedback) feedback.innerText = "登入已過期，請重新登入 LINE。";
          return;
        }
        const restoreState = captureAdminOrderCardRestoreState(card);
        card.dataset.notificationSaving = "true";
        card
          .querySelectorAll(
            ".admin-notification-skip-action, .admin-notification-message-preview, .admin-notification-skip-reason",
          )
          .forEach((control) => {
            control.disabled = true;
          });
        if (button) {
          button.disabled = true;
          button.innerText = canLineNotify ? "通知發送中…" : "儲存中…";
        }
        if (feedback) {
          feedback.classList.remove("is-error");
          feedback.innerText = "";
        }

        let dedupedSucceeded = false;
        try {
          const action = canLineNotify
            ? "adminResendOrderNotification"
            : "adminMarkOrderPhoneNotified";
          const body = {
            action,
            adminSessionToken,
            orderNo,
          };
          if (canLineNotify) {
            body.requestKey = createAdminRequestKey(action, [
              orderNo,
              notificationType,
              card.dataset.notificationStatus || "",
              card.dataset.pendingNoticeFields || "",
              card.dataset.lastUpdatedAt || "",
            ]);
            if (notificationType === "change_notice") {
              body.customMessage = customMessage;
              body.changedFieldsSnapshot =
                card.dataset.pendingNoticeFields || "";
              body.orderVersion = card.dataset.lastUpdatedAt || "";
            }
          }
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: {
              "Content-Type": "text/plain;charset=utf-8",
            },
            body: JSON.stringify(body),
          });
          const payload = await response.json();

          if (
            !response.ok ||
            !payload ||
            payload.ok !== true ||
            payload.action !== action
          ) {
            if (payload?.errorCode === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
            }
            throw new Error(payload?.errorCode || "NOTIFICATION_FAILED");
          }

          if (payload.result !== "success") {
            card.dataset.notificationSaving = "false";
            card
              .querySelectorAll(
                ".admin-notification-skip-action, .admin-notification-message-preview, .admin-notification-skip-reason",
              )
              .forEach((control) => {
                control.disabled = false;
              });
            if (button) {
              button.disabled = payload.result === "unconfirmed";
              button.innerText =
                payload.result === "unconfirmed"
                  ? "通知結果待查核"
                  : getOrderNotificationActionLabel(card);
            }
            if (feedback) {
              feedback.classList.add("is-error");
              const pendingText =
                notificationType === "shipment_notice"
                  ? "寄出通知仍待處理。"
                  : "異動仍待處理。";
              feedback.innerText =
                payload.result === "unconfirmed"
                  ? "通知結果無法完整確認，請先至 NotificationLogs 查核。"
                  : payload.result === "skipped"
                    ? "通知已略過，" + pendingText
                    : "通知失敗，" + pendingText;
            }
            return;
          }

          dedupedSucceeded = payload.deduped === true;
          if (dedupedSucceeded && feedback) {
            feedback.classList.remove("is-error");
            feedback.innerText = "此通知已送出，未重複發送，正在背景同步…";
          } else if (feedback) {
            feedback.classList.remove("is-error");
            feedback.innerText = "已處理，正在背景同步…";
          }

          if (payload.order) {
            if (!applySingleOrderResponse(payload.order, restoreState)) {
              throw new Error("NOTIFICATION_REFRESH_FAILED");
            }
            return;
          }

          const adminOrders = await fetchAdminOrdersFromGas();
          if (!Array.isArray(adminOrders) || !renderAdminOrders(adminOrders)) {
            throw new Error("NOTIFICATION_REFRESH_FAILED");
          }
          updateStatsCounters();
          applyCurrentFilter();
          handleBatchCheckChange();
          updateNotifyButton();
          applyReadOnlyModeToRealOrders();
          restoreAdminOrderCardAfterRender(restoreState);
        } catch (error) {
          card.dataset.notificationSaving = "false";
          card
            .querySelectorAll(
              ".admin-notification-skip-action, .admin-notification-message-preview, .admin-notification-skip-reason",
            )
            .forEach((control) => {
              control.disabled = false;
            });
          if (button) {
            button.disabled = false;
            button.innerText = getOrderNotificationActionLabel(card);
          }
          if (feedback) {
            feedback.classList.add("is-error");
            const pendingText =
              notificationType === "shipment_notice"
                ? "寄出通知仍待處理。"
                : "異動仍待通知。";
            feedback.innerText =
              error.message === "PENDING_CHANGE_SNAPSHOT_STALE"
                ? "訂單資料已再次變更，請重新讀取後確認最新內容。"
                : error.message === "ADMIN_NOTIFICATION_MESSAGE_INVALID"
                  ? "LINE 訊息不可空白，且需少於 1,000 字。"
                  : error.message === "NOTIFICATION_REFRESH_FAILED"
                ? dedupedSucceeded
                  ? "此通知已送出且未重複發送，但重新讀取失敗，請重新整理確認。"
                  : "通知可能已完成，但重新讀取失敗，請重新整理確認。"
                : "處理失敗，" + pendingText;
          }
        }
      }

      function bindAdminWorkflowEvents() {
        const cardsContainer = document.getElementById("cards-container");
        if (!cardsContainer || cardsContainer.dataset.adminWorkflowBound) {
          return;
        }

        cardsContainer.dataset.adminWorkflowBound = "true";

        const handleValueChange = (event) => {
          if (
            event.target.matches(
              ".admin-mark-shipped-mode, .admin-mark-shipped-skip-reason",
            )
          ) {
            const panel = event.target.closest(
              '[data-mark-shipped="true"].admin-mark-shipped-panel',
            );
            const card = event.target.closest(
              '.card[data-readonly="true"][data-order-no]',
            );
            if (panel && card && card.contains(panel)) {
              adminMarkOrderShippedRefreshState(card);
              adminMarkOrderShippedSetFeedback(panel, "");
            }
            return;
          }
          if (
            !event.target.matches(
              ".admin-workflow-date, .admin-workflow-delivery-time-slot, .admin-workflow-payment",
            )
          ) {
            return;
          }

          const editor = event.target.closest(
            '[data-admin-workflow-editor="true"].admin-workflow-editor',
          );
          const card = event.target.closest(
            '.card[data-readonly="true"][data-order-no][data-admin-workflow-editor="true"]',
          );

          if (!editor || !card || !card.contains(editor)) return;
          adminWorkflowRefreshDirtyState(editor);
        };

        cardsContainer.addEventListener("input", handleValueChange);
        cardsContainer.addEventListener("change", handleValueChange);
        cardsContainer.addEventListener("click", (event) => {
          const skipNotificationButton = event.target.closest(
            ".admin-notification-skip-action",
          );
          if (
            skipNotificationButton &&
            cardsContainer.contains(skipNotificationButton)
          ) {
            const skipNotificationCard = skipNotificationButton.closest(
              '.card[data-readonly="true"][data-order-no]',
            );
            if (skipNotificationCard) {
              openAdminNotificationSkipModal(skipNotificationCard);
            }
            return;
          }

          const shippingDateNoticeButton = event.target.closest(
            ".admin-shipping-date-notice-action",
          );
          if (
            shippingDateNoticeButton &&
            cardsContainer.contains(shippingDateNoticeButton)
          ) {
            const shippingDateNoticeCard = shippingDateNoticeButton.closest(
              '.card[data-readonly="true"][data-order-no]',
            );
            if (shippingDateNoticeCard) {
              adminSendShippingDateNotice(shippingDateNoticeCard);
            }
            return;
          }

          const changeNoticeButton = event.target.closest(".btn-resend-notice");
          if (
            changeNoticeButton &&
            cardsContainer.contains(changeNoticeButton)
          ) {
            const changeNoticeCard = changeNoticeButton.closest(
              '.card[data-readonly="true"][data-order-no]',
            );
            if (
              changeNoticeCard &&
              (changeNoticeCard.dataset.lastNotificationType ===
                "change_notice" ||
                changeNoticeCard.dataset.lastNotificationType ===
                  "shipment_notice" ||
                (changeNoticeCard.dataset.lastNotificationType ===
                  "schedule_notice" &&
                  changeNoticeCard.dataset.canLineNotify !== "true"))
            ) {
              adminOrderNotificationSubmit(changeNoticeCard);
            }
            return;
          }

          const markShippedButton = event.target.closest(
            ".admin-mark-shipped-submit",
          );
          if (markShippedButton && cardsContainer.contains(markShippedButton)) {
            const panel = markShippedButton.closest(
              '[data-mark-shipped="true"].admin-mark-shipped-panel',
            );
            const card = markShippedButton.closest(
              '.card[data-readonly="true"][data-order-no]',
            );
            if (panel && card && card.contains(panel)) {
              adminMarkOrderShippedSubmit(card, panel);
            }
            return;
          }

          const cancelOrderButton = event.target.closest(
            ".admin-cancel-order-trigger",
          );
          if (cancelOrderButton && cardsContainer.contains(cancelOrderButton)) {
            const cancelCard = cancelOrderButton.closest(
              '.card[data-readonly="true"][data-order-no]',
            );
            if (cancelCard) {
              openAdminCancelOrderModal(cancelCard);
            }
            return;
          }

          const saveButton = event.target.closest(".admin-workflow-save");
          const adminNoteEditor = event.target.closest(
            '[data-admin-note-editor="true"].admin-note-editor',
          );
          const adminNoteCard = event.target.closest(
            '.card[data-readonly="true"][data-order-no]',
          );
          if (adminNoteEditor && adminNoteCard) {
            if (event.target.closest(".admin-note-edit-button")) {
              adminNoteOpen(adminNoteCard, adminNoteEditor);
              return;
            }
            if (event.target.closest(".admin-note-cancel")) {
              adminNoteCancel(adminNoteCard, adminNoteEditor);
              return;
            }
            if (event.target.closest(".admin-note-save")) {
              adminNoteSave(adminNoteCard, adminNoteEditor);
              return;
            }
          }

          if (!saveButton || !cardsContainer.contains(saveButton)) return;

          const editor = saveButton.closest(
            '[data-admin-workflow-editor="true"].admin-workflow-editor',
          );
          const card = saveButton.closest(
            '.card[data-readonly="true"][data-order-no][data-admin-workflow-editor="true"]',
          );

          if (!editor || !card || !card.contains(editor)) return;
          if (adminNoteIsOpen(card)) return;
          adminWorkflowSaveCard(
            card,
            editor,
            saveButton.dataset.sendNotification === "true",
          );
        });
        cardsContainer.addEventListener("input", (event) => {
          if (!event.target.matches(".admin-note-textarea")) return;
          const editor = event.target.closest(
            '[data-admin-note-editor="true"].admin-note-editor',
          );
          if (editor) adminNoteRefreshEditor(editor);
        });
      }

      function applyReadOnlyModeToRealOrders() {
        syncBatchSelectionUi();
      }

      function getAdminOrderStatusMeta(orderStatus) {
        const status = String(orderStatus ?? "").trim();

        if (status === "待確認") {
          return {
            cardClass: "status-pending",
            badgeClass: "state-badge-pending",
            badgeText: "新訂單",
          };
        }
        if (status === "已安排出貨") {
          return {
            cardClass: "status-confirmed",
            badgeClass: "state-badge-confirmed",
            badgeText: "已排程",
          };
        }
        if (status === "已寄出") {
          return {
            cardClass: "status-shipped",
            badgeClass: "state-badge-shipped",
            badgeText: "已寄出",
          };
        }
        if (status === "已取消") {
          return {
            cardClass: "status-cancelled",
            badgeClass: "state-badge-cancelled",
            badgeText: "已取消",
          };
        }

        return {
          cardClass: "status-cancelled",
          badgeClass: "state-badge-cancelled",
          badgeText: "未設定",
        };
      }

      function formatAdminMoney(value) {
        const number = Number(String(value ?? "0").replace(/,/g, ""));

        if (!Number.isFinite(number)) {
          return "0";
        }

        return Math.round(number).toLocaleString("zh-TW");
      }

      function formatReadOnlyPaymentLabel(paymentMethod, paymentStatus) {
        const method = String(paymentMethod ?? "").trim();
        const status = String(paymentStatus ?? "").trim();
        const paymentState = resolvePaymentStateFromStoredPair(method, status);

        if (paymentState) return getPaymentLabelFromState(paymentState);
        if (method || status) return "付款資料待確認";
        return "付款資訊未填";
      }

      function formatMultilineHtml(value) {
        return escapeHtml(String(value ?? "").trim()).replace(/\r?\n/g, "<br>");
      }

      function getShippingManifestCustomCalendarMonthSeed() {
        const start =
          document.getElementById("shippingManifestCustomDateStart")?.value ||
          "";
        const startParts = getDateParts(start);
        if (startParts) return startParts;
        return (
          getDateParts(getTaipeiToday()) || {
            year: new Date().getFullYear(),
            month: new Date().getMonth() + 1,
            day: 1,
          }
        );
      }

      function setShippingManifestCustomCalendarMonth(year, month) {
        const date = new Date(Date.UTC(year, month - 1, 1));
        shippingManifestCustomDateCalendarYear = date.getUTCFullYear();
        shippingManifestCustomDateCalendarMonth = date.getUTCMonth() + 1;
      }

      function renderShippingManifestCustomDateCalendar() {
        const title = document.getElementById(
          "shippingManifestCustomDateCalendarTitle",
        );
        const grid = document.getElementById(
          "shippingManifestCustomDateCalendarGrid",
        );
        if (!title || !grid) return;

        if (
          !shippingManifestCustomDateCalendarYear ||
          !shippingManifestCustomDateCalendarMonth
        ) {
          const seed = getShippingManifestCustomCalendarMonthSeed();
          setShippingManifestCustomCalendarMonth(seed.year, seed.month);
        }

        title.innerText = `${shippingManifestCustomDateCalendarYear}年${shippingManifestCustomDateCalendarMonth}月`;
        const firstDay = new Date(
          Date.UTC(
            shippingManifestCustomDateCalendarYear,
            shippingManifestCustomDateCalendarMonth - 1,
            1,
          ),
        ).getUTCDay();
        const dayCount = getMonthDayCount(
          shippingManifestCustomDateCalendarYear,
          shippingManifestCustomDateCalendarMonth,
        );
        const startValue =
          document.getElementById("shippingManifestCustomDateStart")?.value ||
          "";
        const endValue =
          document.getElementById("shippingManifestCustomDateEnd")?.value ||
          "";
        const today = getTaipeiToday();
        const cells = [];

        for (let index = 0; index < firstDay; index++) {
          cells.push(
            '<button type="button" class="range-calendar-day is-empty" tabindex="-1" aria-hidden="true"></button>',
          );
        }

        for (let day = 1; day <= dayCount; day++) {
          const dateValue = formatAdminDateFromParts(
            shippingManifestCustomDateCalendarYear,
            shippingManifestCustomDateCalendarMonth,
            day,
          );
          const inRange =
            startValue &&
            endValue &&
            dateValue >= startValue &&
            dateValue <= endValue;
          const classes = ["range-calendar-day"];
          if (dateValue === today) classes.push("is-today");
          if (inRange) classes.push("in-range");
          if (dateValue === startValue) classes.push("range-start");
          if (dateValue === endValue) classes.push("range-end");
          cells.push(
            `<button type="button" class="${classes.join(" ")}" data-date="${dateValue}" onclick="selectShippingManifestCustomDateRangeDay('${dateValue}')" aria-label="${dateValue}"><span>${day}</span></button>`,
          );
        }

        grid.innerHTML = cells.join("");
      }

      function setShippingManifestCustomDateRange(start, end) {
        const startInput = document.getElementById(
          "shippingManifestCustomDateStart",
        );
        const endInput = document.getElementById(
          "shippingManifestCustomDateEnd",
        );
        if (!startInput || !endInput) return;
        startInput.value = start || "";
        endInput.value = end || "";
        renderShippingManifestCustomDateCalendar();
      }

      function selectShippingManifestCustomDateRangeDay(dateValue) {
        shippingManifestDateMode = "custom";
        document
          .querySelectorAll(".shipping-print-date-row button")
          .forEach((button) => {
            button.classList.toggle(
              "active",
              button.dataset.shippingManifestMode === "custom",
            );
          });
        document
          .getElementById("shippingManifestCustomDateRange")
          ?.classList.add("active");

        const startInput = document.getElementById(
          "shippingManifestCustomDateStart",
        );
        const start = startInput?.value || "";

        if (!start || !shippingManifestCustomDateRangeSelectingEnd) {
          shippingManifestCustomDateRangeSelectingEnd = true;
          setShippingManifestCustomDateRange(dateValue, dateValue);
        } else if (dateValue < start) {
          shippingManifestCustomDateRangeSelectingEnd = false;
          setShippingManifestCustomDateRange(dateValue, start);
        } else {
          shippingManifestCustomDateRangeSelectingEnd = false;
          setShippingManifestCustomDateRange(start, dateValue);
        }

        renderShippingManifest();
        loadCompleteShippingManifestOrders("date_selection");
      }

      function moveShippingManifestCustomDateCalendarMonth(offset) {
        setShippingManifestCustomCalendarMonth(
          shippingManifestCustomDateCalendarYear,
          shippingManifestCustomDateCalendarMonth + offset,
        );
        renderShippingManifestCustomDateCalendar();
      }

      function getShippingManifestDateRange() {
        if (shippingManifestDateMode === "single") {
          return { startDate: shippingManifestSingleDate, endDate: shippingManifestSingleDate };
        }
        if (shippingManifestDateMode === "pending" || shippingManifestDateMode === "all") {
          return { startDate: "", endDate: "" };
        }
        if (shippingManifestDateMode === "today") {
          const today = getTaipeiToday();
          return { startDate: today, endDate: today };
        }
        if (shippingManifestDateMode === "tomorrow") {
          const tomorrow = addDaysToDateString(getTaipeiToday(), 1);
          return { startDate: tomorrow, endDate: tomorrow };
        }
        if (shippingManifestDateMode === "custom") {
          return {
            startDate: normalizeAdminDateValue(
              document.getElementById("shippingManifestCustomDateStart")
                ?.value || "",
            ),
            endDate: normalizeAdminDateValue(
              document.getElementById("shippingManifestCustomDateEnd")
                ?.value || "",
            ),
          };
        }
        return { startDate: "", endDate: "" };
      }

      // 列印和黑貓均取預計出貨日。已寄出的實際日期只用於訂單作業。
      function shippingManifestExpectedDate(order) {
        const date = normalizeAdminDateValue(order?.expectedShippingDate || "");
        return date && adminWorkflowIsValidDate(date) ? date : "";
      }

      function shippingManifestWorkspace() {
        if (!adminOrderWorkspaceComplete || adminOrderReadMeta.serverFiltered) return null;
        const dates = new Map();
        for (const order of latestAdminOrders) {
          const id = String(order?.orderNo || "").trim();
          if (id && String(order.orderStatus || "").trim() !== "已取消")
            dates.set(id, shippingManifestExpectedDate(order));
        }
        return dates;
      }

      // 共用兩個選單的排序與標籤，保留各頁原有的日期歸屬和篩選值。
      function syncShippingDateOptions(select, counts, selected, { all, pending, custom, undated, emptyLabel }) {
        const today = getTaipeiToday();
        const dateLabel = date => {
          const [year, month, day] = date.split("-").map(Number);
          const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
          const label = date.slice(0, 4) === today.slice(0, 4)
            ? month + "/" + day : date.replaceAll("-", "/");
          return label + " 週" + "日一二三四五六"[weekday];
        };
        const dates = [...counts.keys()].filter(date => date !== undated && counts.get(date) > 0).sort();
        const options = [new Option("全部日期", all)];
        const addDate = date => options.push(new Option(
          dateLabel(date) + "（" + counts.get(date) + "）" + (date < today ? " 已過" : ""), date
        ));
        dates.filter(date => date >= today).forEach(addDate);
        if (counts.get(undated) > 0) {
          options.push(new Option("未安排日期（" + counts.get(undated) + "）", pending));
        }
        const pastStart = options.length;
        dates.filter(date => date < today).reverse().forEach(addDate);
        const pastEnd = options.length;
        options.push(new Option("自定區間…", custom));

        // 快捷鍵選到空日或同步後最後一張移走時，保留原篩選，避免誤顯示成全部日期。
        const available = options.some(option => option.value === selected);
        if (!available) {
          const label = emptyLabel || (selected === pending ? "未安排日期"
            : /^\d{4}-\d{2}-\d{2}$/.test(selected) ? dateLabel(selected) : "選擇出貨日期");
          const hint = new Option(label, "");
          hint.hidden = true;
          hint.disabled = true;
          options.push(hint);
        }
        if (options.length !== select.options.length || options.some((opt, i) =>
            opt.value !== select.options[i].value || opt.text !== select.options[i].text)) {
          if (pastEnd > pastStart) {
            options.splice(pastEnd, 0, document.createElement("hr"));
            options.splice(pastStart, 0, document.createElement("hr"));
          }
          select.replaceChildren(...options);
        }
        select.value = available ? selected : "";
        // 快捷鍵、重設與背景同步都可能直接設定 value，不會觸發 change。
        select.dispatchEvent?.(new Event("farm-date-sync"));
      }

      function syncShippingManifestDateSelect() {
        const select = document.getElementById("shippingManifestDateSelect");
        if (!select || document.getElementById("shipping-print-page-section")?.style.display === "none") return;
        const dates = shippingManifestWorkspace();
        select.disabled = !dates;
        if (!dates) {
          select.innerHTML = '<option value="">正在載入日期…</option>';
          return;
        }
        const counts = new Map();
        for (const date of dates.values()) counts.set(date, (counts.get(date) || 0) + 1);
        const selected = ["custom", "all", "pending"].includes(shippingManifestDateMode)
          ? shippingManifestDateMode : getShippingManifestDateRange().startDate;
        syncShippingDateOptions(select, counts, selected, {
          all: "all", pending: "pending", custom: "custom", undated: "",
          emptyLabel: shippingManifestDateMode === "today" ? "今天"
            : shippingManifestDateMode === "tomorrow" ? "明天" : "",
        });
      }

      function selectShippingManifestDate(value) {
        const today = getTaipeiToday();
        if (value === today) return setShippingManifestDateMode("today");
        if (value === addDaysToDateString(today, 1)) return setShippingManifestDateMode("tomorrow");
        if (["all", "custom", "pending"].includes(value)) return setShippingManifestDateMode(value);
        shippingManifestSingleDate = /^\d{4}-\d{2}-\d{2}$/.test(value) && adminWorkflowIsValidDate(value) ? value : "";
        setShippingManifestDateMode("single");
      }

      function syncShippingManifestDateMode(mode) {
        shippingManifestDateMode = mode;
        document.querySelectorAll(".shipping-print-date-row button").forEach(button => {
          button.classList.toggle("active", button.dataset.shippingManifestMode === mode);
        });

        const customPanel = document.getElementById(
          "shippingManifestCustomDateRange",
        );
        customPanel?.classList.toggle(
          "active",
          shippingManifestDateMode === "custom",
        );
        if (shippingManifestDateMode === "custom") {
          const seed = getShippingManifestCustomCalendarMonthSeed();
          setShippingManifestCustomCalendarMonth(seed.year, seed.month);
          renderShippingManifestCustomDateCalendar();
        } else {
          shippingManifestCustomDateRangeSelectingEnd = false;
        }
      }

      function setShippingManifestDateMode(mode) {
        syncShippingManifestDateMode(mode);
        renderShippingManifest();
        loadCompleteShippingManifestOrders("date_mode");
      }

      function formatShippingManifestDate(dateString) {
        const normalizedDate = normalizeAdminDateValue(dateString);
        const parts = getDateParts(normalizedDate);
        if (!parts) return normalizedDate || "未指定";
        return `${parts.year}/${parts.month}/${parts.day}`;
      }

      function formatShippingManifestRowDate(dateString) {
        const parts = getDateParts(normalizeAdminDateValue(dateString));
        if (!parts) return "—";
        return `${parts.month}/${parts.day}`;
      }

      function formatShippingManifestPrintTime(date = new Date()) {
        return new Intl.DateTimeFormat("zh-TW", {
          timeZone: "Asia/Taipei",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(date);
      }

      function normalizeShippingManifestSenderKey(value) {
        return String(value || "")
          .replace(/[\u200B-\u200D\u2060\uFE00-\uFE0F\uFEFF]/g, "")
          .replace(/\uDB40[\uDD00-\uDDEF]/g, "")
          .replace(/[\s\u00A0\u3000]+/g, "")
          .replace(/[-\u2010-\u2015\uFE58\uFE63\uFF0D]+/g, "")
          .trim();
      }

      function normalizeShippingManifestSearchText(value) {
        return String(value ?? "")
          .normalize("NFKC")
          .toLocaleLowerCase("zh-TW")
          .trim();
      }

      function compactShippingManifestSearchText(value) {
        return normalizeShippingManifestSearchText(value).replace(
          /[\s\-()（）－—–.．\/／*＊]+/g,
          "",
        );
      }

      function shippingManifestOrderMatchesSearch(order, query) {
        const normalizedQuery = normalizeShippingManifestSearchText(query);
        if (!normalizedQuery) return true;
        const values = [
          order?.orderNo,
          order?.recipientName,
          order?.recipientPhone,
          order?.recipientAddress,
          order?.buyerName,
          order?.buyerPhone,
          order?.groupOrderId,
          order?.groupName,
          order?.groupBuyerName,
          order?.groupBuyerPhone,
          order?.trackingNo,
        ];
        const searchableText = normalizeShippingManifestSearchText(
          values.filter(Boolean).join("\n"),
        );
        const compactSearchableText = compactShippingManifestSearchText(
          searchableText,
        );
        return normalizedQuery
          .split(/\s+/)
          .filter(Boolean)
          .every((token) => {
            return (
              searchableText.includes(token) ||
              compactSearchableText.includes(
                compactShippingManifestSearchText(token),
              )
            );
          });
      }

      function setShippingManifestSearchQuery(query) {
        shippingManifestSearchQuery = String(query || "");
        renderShippingManifest();
      }

      function clearShippingManifestSearch() {
        shippingManifestSearchQuery = "";
        const input = document.getElementById("shippingManifestSearchInput");
        if (input) {
          input.value = "";
          input.focus();
        }
        renderShippingManifest();
      }

      function getShippingManifestSenderName(order) {
        return String(order?.buyerName || "").trim() || "未填寄件人";
      }

      function getShippingManifestSenderPhone(order) {
        return String(order?.buyerPhone || "").trim();
      }

      function getShippingManifestSenderKey(order) {
        const senderName = getShippingManifestSenderName(order);
        const senderPhone = compactShippingManifestSearchText(
          getShippingManifestSenderPhone(order),
        );
        return `${normalizeShippingManifestSenderKey(senderName) || senderName}\u001f${senderPhone}`;
      }

      function getShippingManifestSenderMeta(orders) {
        const senderMeta = new Map();
        orders.forEach((order, index) => {
          const senderName = getShippingManifestSenderName(order);
          const senderPhone = getShippingManifestSenderPhone(order);
          const senderKey = getShippingManifestSenderKey(order);
          const current = senderMeta.get(senderKey) || {
            key: senderKey,
            name: senderName,
            phone: senderPhone,
            orderCount: 0,
            boxCount: 0,
            firstIndex: index,
          };
          current.orderCount += 1;
          current.boxCount += getShippingManifestOrderBoxCount(order);
          senderMeta.set(senderKey, current);
        });
        return senderMeta;
      }

      function applyShippingManifestOrdering(orders) {
        const baseOrders = orders.slice();
        if (shippingManifestSortMode === "original") return baseOrders;
        const senderMeta = getShippingManifestSenderMeta(baseOrders);
        return baseOrders
          .map((order, index) => ({
            order,
            index,
            senderKey: getShippingManifestSenderKey(order),
          }))
          .sort((a, b) => {
            if (shippingManifestSortMode === "priority_sender") {
              const aPriority =
                !!shippingManifestPrioritySenderKey &&
                a.senderKey === shippingManifestPrioritySenderKey;
              const bPriority =
                !!shippingManifestPrioritySenderKey &&
                b.senderKey === shippingManifestPrioritySenderKey;
              if (aPriority !== bPriority) return aPriority ? -1 : 1;
              return a.index - b.index;
            }
            const firstIndexDifference =
              Number(senderMeta.get(a.senderKey)?.firstIndex ?? a.index) -
              Number(senderMeta.get(b.senderKey)?.firstIndex ?? b.index);
            return firstIndexDifference || a.index - b.index;
          })
          .map((item) => item.order);
      }

      function syncShippingManifestOrderingControls(orders) {
        const modeSelect = document.getElementById(
          "shippingManifestSortMode",
        );
        const senderWrap = document.getElementById(
          "shippingManifestPrioritySenderWrap",
        );
        const senderSelect = document.getElementById(
          "shippingManifestPrioritySender",
        );
        if (modeSelect) modeSelect.value = shippingManifestSortMode;
        if (senderWrap) {
          senderWrap.hidden = shippingManifestSortMode !== "priority_sender";
        }
        if (!senderSelect) return;
        const senderMeta = getShippingManifestSenderMeta(orders);
        if (
          shippingManifestPrioritySenderKey &&
          !senderMeta.has(shippingManifestPrioritySenderKey)
        ) {
          shippingManifestPrioritySenderKey = "";
        }
        senderSelect.innerHTML = `
          <option value="">請選擇寄件人</option>
          ${[...senderMeta.values()]
            .sort((a, b) => a.firstIndex - b.firstIndex)
            .map(
              (sender) => `
                <option value="${escapeHtml(sender.key)}">
                  ${escapeHtml(sender.name)}${sender.phone ? `｜${escapeHtml(sender.phone)}` : ""}（${escapeHtml(sender.orderCount)}筆／${escapeHtml(sender.boxCount)}盒）
                </option>
              `,
            )
            .join("")}
        `;
        senderSelect.value = shippingManifestPrioritySenderKey;
        senderSelect.disabled = senderMeta.size === 0;
      }

      function setShippingManifestSortMode(mode) {
        shippingManifestSortMode = [
          "original",
          "sender_grouped",
          "priority_sender",
        ].includes(mode)
          ? mode
          : "original";
        renderShippingManifest();
      }

      function setShippingManifestPrioritySender(senderKey) {
        shippingManifestPrioritySenderKey = String(senderKey || "");
        renderShippingManifest();
      }

      function applyShippingManifestSenderFilter(orders) {
        if (
          shippingManifestSenderFilterMode === "all" ||
          !shippingManifestSenderFilterKey
        ) {
          return orders.slice();
        }
        const shouldInclude = shippingManifestSenderFilterMode === "include";
        return orders.filter((order) => {
          const matches =
            getShippingManifestSenderKey(order) ===
            shippingManifestSenderFilterKey;
          return shouldInclude ? matches : !matches;
        });
      }

      function syncShippingManifestSenderFilterControls(orders) {
        const modeSelect = document.getElementById(
          "shippingManifestSenderFilterMode",
        );
        const senderWrap = document.getElementById(
          "shippingManifestSenderFilterWrap",
        );
        const senderSelect = document.getElementById(
          "shippingManifestSenderFilter",
        );
        if (modeSelect) modeSelect.value = shippingManifestSenderFilterMode;
        if (senderWrap) {
          senderWrap.hidden = shippingManifestSenderFilterMode === "all";
        }
        if (!senderSelect) return;
        const senderMeta = getShippingManifestSenderMeta(orders);
        if (
          shippingManifestSenderFilterKey &&
          !senderMeta.has(shippingManifestSenderFilterKey)
        ) {
          shippingManifestSenderFilterKey = "";
        }
        senderSelect.innerHTML = `
          <option value="">請選擇寄件人</option>
          ${[...senderMeta.values()]
            .sort((a, b) => a.firstIndex - b.firstIndex)
            .map(
              (sender) => `
                <option value="${escapeHtml(sender.key)}">
                  ${escapeHtml(sender.name)}${sender.phone ? `｜${escapeHtml(sender.phone)}` : ""}（${escapeHtml(sender.orderCount)}筆／${escapeHtml(sender.boxCount)}盒）
                </option>
              `,
            )
            .join("")}
        `;
        senderSelect.value = shippingManifestSenderFilterKey;
        senderSelect.disabled = senderMeta.size === 0;
      }

      function setShippingManifestSenderFilterMode(mode) {
        shippingManifestSenderFilterMode = ["all", "include", "exclude"].includes(
          mode,
        )
          ? mode
          : "all";
        if (shippingManifestSenderFilterMode === "all") {
          shippingManifestSenderFilterKey = "";
        }
        renderShippingManifest();
      }

      function setShippingManifestSenderFilterKey(senderKey) {
        shippingManifestSenderFilterKey = String(senderKey || "");
        renderShippingManifest();
      }

      function getShippingManifestSenderFilterSummary(orders) {
        if (
          shippingManifestSenderFilterMode === "all" ||
          !shippingManifestSenderFilterKey
        ) {
          return "";
        }
        const sender = getShippingManifestSenderMeta(orders).get(
          shippingManifestSenderFilterKey,
        );
        if (!sender) return "";
        const action =
          shippingManifestSenderFilterMode === "include" ? "只顯示" : "已排除";
        return `${action}寄件人：${sender.name}（${sender.orderCount}筆／${sender.boxCount}盒）`;
      }

      function getShippingManifestOrderingSummary(orders) {
        if (shippingManifestSortMode === "sender_grouped") {
          return "排列：寄件人集中";
        }
        if (
          shippingManifestSortMode !== "priority_sender" ||
          !shippingManifestPrioritySenderKey
        ) {
          return "";
        }
        const sender = getShippingManifestSenderMeta(orders).get(
          shippingManifestPrioritySenderKey,
        );
        return sender
          ? `優先寄件人：${sender.name}（${sender.orderCount}筆／${sender.boxCount}盒）`
          : "";
      }

      function getShippingManifestBaseOrdersForRange(startDateString, endDateString) {
        const startDate = normalizeAdminDateValue(startDateString);
        const endDate = normalizeAdminDateValue(endDateString);
        const isPendingDateMode = shippingManifestDateMode === "pending";
        if (shippingManifestDateMode === "all") {
          return shippingManifestRemoteRangeKey === "all"
            ? shippingManifestRemoteOrders.filter(order => shippingManifestOrderMatchesSearch(order, shippingManifestSearchQuery))
            : [];
        }
        if (isPendingDateMode) {
          const sourceOrders =
            shippingManifestRemoteRangeKey === "pending"
              ? shippingManifestRemoteOrders
              : !seasonViewEnabled && adminOrderWorkspaceComplete ? latestAdminOrders : [];
          return sourceOrders
              .filter((order) => String(order?.orderStatus || "").trim() !== "已取消")
              .filter((order) => !shippingManifestExpectedDate(order))
              .filter((order) =>
                shippingManifestOrderMatchesSearch(
                  order,
                  shippingManifestSearchQuery,
                ),
              );
        }
        if (!startDate || !endDate || startDate > endDate) return [];
        const rangeKey = `${startDate}|${endDate}`;
        const sourceOrders =
          shippingManifestRemoteRangeKey === rangeKey
            ? shippingManifestRemoteOrders
            : !seasonViewEnabled && adminOrderWorkspaceComplete ? latestAdminOrders : [];
        const baseOrders = sourceOrders
          .filter((order) => {
            const status = String(order?.orderStatus || "").trim();
            const expectedShippingDate = normalizeAdminDateValue(
              order?.expectedShippingDate || "",
            );
            return (
              status !== "已取消" &&
              expectedShippingDate >= startDate &&
              expectedShippingDate <= endDate
            );
          })
          .filter((order) =>
            shippingManifestOrderMatchesSearch(
              order,
              shippingManifestSearchQuery,
            ),
          )
          .sort((a, b) => {
            const aTime = Date.parse(String(a?.createdAt || ""));
            const bTime = Date.parse(String(b?.createdAt || ""));
            if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) {
              return aTime - bTime;
            }
            if (Number.isFinite(aTime) !== Number.isFinite(bTime)) {
              return Number.isFinite(aTime) ? -1 : 1;
            }
            const sourceIndexDifference =
              Number(a?._manifestSourceIndex || 0) -
              Number(b?._manifestSourceIndex || 0);
            if (sourceIndexDifference !== 0) return sourceIndexDifference;
            return String(a?.orderNo || "").localeCompare(
              String(b?.orderNo || ""),
              "zh-Hant",
            );
          });
        return baseOrders;
      }

      function getShippingManifestOrdersForRange(startDateString, endDateString) {
        return applyShippingManifestOrdering(
          applyShippingManifestSenderFilter(
            getShippingManifestBaseOrdersForRange(startDateString, endDateString),
          ),
        );
      }

      function mapShippingManifestRemoteOrder(candidate, candidateIndex) {
        const manifest = candidate?.fields || candidate || {};
        return {
          orderNo: candidate?.orderNo,
          createdAt: manifest.createdAt,
          orderSource: manifest.orderSource,
          groupOrderId: manifest.groupOrderId,
          groupName: manifest.groupName,
          groupBuyerName: manifest.groupBuyerName,
          groupBuyerPhone: manifest.groupBuyerPhone,
          showOaTextOrderMarker:
            manifest.showOaTextOrderMarker === true,
          _manifestSourceIndex: candidateIndex,
          recipientName: candidate?.recipientName,
          recipientPhone: candidate?.recipientPhone,
          recipientAddress: candidate?.recipientAddress,
          buyerName: manifest.buyerName,
          buyerPhone: manifest.buyerPhone || candidate?.senderPhone,
          prepBatch: manifest.prepBatch, prepUnpaid: manifest.prepUnpaid, itemsSummary: manifest.itemsSummary, itemsDisplaySummary: manifest.itemsDisplaySummary, catalogLineSnapshot: manifest.catalogLineSnapshot,
          totalBoxes: manifest.totalBoxes,
          finalAmount: manifest.finalAmount,
          expectedShippingDate: manifest.expectedShippingDate,
          customerNote: manifest.customerNote,
          orderStatus: manifest.orderStatus,
          adminNote: manifest.adminNote,
          trackingNo: manifest.trackingNo,
          blackcatLabel: candidate?.blackcatLabel || manifest.blackcatLabel || null,
          packageSpecs: Array.isArray(candidate?.packageSpecs)
            ? candidate.packageSpecs.slice()
            : Array.isArray(manifest.packageSpecs)
              ? manifest.packageSpecs.slice()
              : [],
        };
      }

      // Carrier selection must come from the complete, currently filtered manifest.
      async function getBlackCatManifestScope(date) {
        const range = getShippingManifestDateRange();
        if (shippingManifestDateMode === "pending" || range.startDate !== date || range.endDate !== date) {
          throw new Error("BLACKCAT_MANIFEST_SCOPE_CHANGED");
        }
        if (await loadCompleteShippingManifestOrders("manifest_retry") === false) {
          if (/^HTTP_[45]\d{2}$/.test(shippingManifestRemoteError) &&
              !["HTTP_401", "HTTP_403"].includes(shippingManifestRemoteError)) {
            throw new Error("BLACKCAT_MANIFEST_" + shippingManifestRemoteError);
          }
          if (["不支援的 action", "GAS_NON_JSON_RESPONSE"].includes(shippingManifestRemoteError)) {
            throw new Error("BLACKCAT_MANIFEST_RESPONSE_INVALID");
          }
          if (/^SHIPPING_READ_[A-Z_]+$/.test(shippingManifestRemoteError)) throw new Error(shippingManifestRemoteError);
          const accessCode = ({ HTTP_401: "ADMIN_SESSION_REQUIRED", HTTP_403: "ADMIN_ACCESS_DENIED", GAS_NON_JSON_RESPONSE: "ADMIN_SERVICE_UNAVAILABLE", GAS_TIMEOUT: "ADMIN_SERVICE_UNAVAILABLE" })[shippingManifestRemoteError] || shippingManifestRemoteError;
          throw new Error(["ADMIN_SESSION_REQUIRED", "ADMIN_SESSION_VALIDATION_FAILED", "ADMIN_ACCESS_DENIED", "ADMIN_SERVICE_UNAVAILABLE"].includes(accessCode)
            ? accessCode : "BLACKCAT_MANIFEST_SCOPE_UNAVAILABLE");
        }
        const current = getShippingManifestDateRange();
        if (shippingManifestDateMode === "pending" || current.startDate !== date || current.endDate !== date ||
            shippingManifestRemoteRangeKey !== `${date}|${date}`) throw new Error("BLACKCAT_MANIFEST_SCOPE_CHANGED");
        const orders = getShippingManifestOrdersForRange(date, date);
        return { orderNos: orders.map(order => order.orderNo),
          summary: [shippingManifestSearchQuery.trim() ? `搜尋：${shippingManifestSearchQuery.trim()}` : "未設定搜尋條件",
            getShippingManifestSenderFilterSummary(getShippingManifestBaseOrdersForRange(date, date)),
            getShippingManifestOrderingSummary(orders)].filter(Boolean).join("｜") };
      }

      // One bounded attempt per range/session. Never retry exports or mutations.
      function fetchAdminEzcatCandidates(startDate, endDate, adminSessionToken, requestSource) {
        const sources = ["manifest_tab", "date_mode", "date_selection", "tracking_import", "manifest_retry", "export_modal"];
        const source = sources.includes(requestSource) ? requestSource : "manifest_retry";
        const key = JSON.stringify([adminSessionToken, startDate, endDate]);
        if (adminEzcatCandidateRequests.has(key)) return adminEzcatCandidateRequests.get(key);
        const requestId = createAdminDiagnosticRequestId("adminReadEzcatExportCandidates");
        const work = (async () => {
          const response = await fetchWithTimeout(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ action: "adminReadEzcatExportCandidates", adminSessionToken,
              startDate, endDate, requestId, requestSource: source + "_attempt1" }),
          }, ADMIN_EZCAT_READ_TIMEOUT_MS, true);
          if (!response.ok) throw new Error(`HTTP_${response.status}`);
          let payload;
          try { payload = await response.json(); }
          catch { throw new Error("GAS_NON_JSON_RESPONSE"); }
          if (payload?.ok !== true || payload.action !== "adminReadEzcatExportCandidates" || !Array.isArray(payload.candidates)) {
            throw new Error(String(payload?.errorCode || payload?.error || "EZCAT_EXPORT_READ_FAILED"));
          }
          markAdminSessionVerified(adminSessionToken);
          return payload;
        })();
        adminEzcatCandidateRequests.set(key, work);
        // Handle both outcomes without creating an unhandled rejected promise.
        const cleanup = () => { if (adminEzcatCandidateRequests.get(key) === work) adminEzcatCandidateRequests.delete(key); };
        work.then(cleanup, cleanup);
        return work;
      }

      function getEzcatReadErrorMessage(error) {
        const code = error?.name === "AbortError" ? "GAS_TIMEOUT" : String(error?.message || error || "");
        if (["ADMIN_SESSION_REQUIRED", "ADMIN_SESSION_VALIDATION_FAILED"].includes(code)) return "登入已過期，請重新登入後再讀取。";
        if (["ADMIN_ACCESS_DENIED", "HTTP_403"].includes(code)) return "這個帳號沒有讀取權限，請用平常管理訂單的 LINE 帳號登入。";
        if (code === "SHIPPING_READ_SERVICE_NOT_READY") return "出貨清單服務需要檢查，請找協助設定系統的人處理後，再按「重新載入」。";
        if (code === "MANIFEST_CHANGED") return "訂單與出貨清單不一致，請重新整理後再列印。";
        if (code === "SHIPPING_READ_BUSY") return "系統正在忙，請稍後按「重新載入」。訂單與單號不會改變。";
        if (["SHIPPING_READ_TIMEOUT", "GAS_TIMEOUT"].includes(code)) return "讀取出貨清單等太久了，請按「重新載入」。訂單與單號不會改變。";
        if (/^SHIPPING_READ_/.test(code)) return "出貨清單暫時讀取失敗，請確認網路後按「重新載入」。訂單與單號不會改變。";
        if (code === "GAS_TIMEOUT") return "讀取超過 30 秒，已停止等待；請重新載入。";
        if (/^HTTP_[45]\d{2}$/.test(code)) return `讀取服務暫時無法回應（${code.slice(5)}），請重新載入。`;
        if (code === "GAS_NON_JSON_RESPONSE") return "收到非預期的回應，請重新載入。";
        return "無法讀取出貨清單，請重新載入。";
      }

      // Share the read AND its application to the UI. Sharing only fetch() lets
      // simultaneous callers invalidate each other and report a false failure.
      async function loadCompleteShippingManifestOrders(requestSource = "manifest_retry") {
        const range = getShippingManifestDateRange();
        const key = JSON.stringify([
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
          ["pending", "all"].includes(shippingManifestDateMode) ? shippingManifestDateMode : "date",
          range.startDate, range.endDate,
        ]);
        if (shippingManifestReadFlight?.key === key &&
            shippingManifestReadFlight.requestId === shippingManifestLoadRequestId) {
          return shippingManifestReadFlight.promise;
        }
        const promise = readAndApplyShippingManifestOrders(requestSource);
        const flight = { key, requestId: shippingManifestLoadRequestId, promise };
        shippingManifestReadFlight = flight;
        const cleanup = () => {
          if (shippingManifestReadFlight === flight) shippingManifestReadFlight = null;
        };
        promise.then(cleanup, cleanup);
        return promise;
      }

      async function fetchPendingShippingManifest(adminSessionToken) {
        const response = await fetchWithTimeout(GAS_ORDERS_API_URL, {
          method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "adminReadShippingManifest", adminSessionToken,
            startDate: "", endDate: "", mode: "pending", requestId: `pending-${Date.now()}` }),
        }, ADMIN_EZCAT_READ_TIMEOUT_MS, true);
        if (!response.ok) throw new Error(`HTTP_${response.status}`);
        return response.json();
      }

      // 全部日期只列印未封存清單。原表可能也有歷史單，不能直接拼接或部分列印。
      async function fetchAllShippingManifest(adminSessionToken, requestSource) {
        const workspace = shippingManifestWorkspace();
        if (!workspace) throw new Error("MANIFEST_CHANGED");
        const dates = [...workspace.values()].filter(Boolean).sort();
        const [scheduled, pending] = await Promise.all([
          dates.length ? fetchAdminEzcatCandidates(dates[0], dates.at(-1), adminSessionToken, requestSource)
            : { candidates: [] },
          fetchPendingShippingManifest(adminSessionToken),
        ]);
        if (!pending?.ok || pending.action !== "adminReadShippingManifest" || !Array.isArray(pending.orders))
          throw new Error(pending?.errorCode || pending?.error || "SHIPPING_MANIFEST_READ_FAILED");
        const orders = scheduled.candidates.map(mapShippingManifestRemoteOrder).concat(pending.orders)
          .filter(order => workspace.has(String(order.orderNo || "").trim()));
        if (!shippingManifestMatchesWorkspace(orders)) throw new Error("MANIFEST_CHANGED");
        orders.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
        return { ok: true, action: pending.action, orders };
      }

      function shippingManifestMatchesWorkspace(orders) {
        const remaining = shippingManifestWorkspace();
        if (!remaining || orders.length !== remaining.size) return false;
        for (const order of orders) {
          const id = String(order.orderNo || "").trim();
          if (remaining.get(id) !== shippingManifestExpectedDate(order) ||
              String(order.orderStatus || "").trim() === "已取消") return false;
          remaining.delete(id);
        }
        return !remaining.size;
      }

      async function readAndApplyShippingManifestOrders(requestSource) {
        const requestId = ++shippingManifestLoadRequestId;
        const { startDate, endDate } = getShippingManifestDateRange();
        const isUndatedQuery = ["pending", "all"].includes(shippingManifestDateMode);
        if (
          (!isUndatedQuery &&
            (!startDate ||
              !endDate ||
              startDate > endDate ||
              !adminWorkflowIsValidDate(startDate) ||
              !adminWorkflowIsValidDate(endDate)))
        ) {
          shippingManifestRemoteRangeKey = "";
          shippingManifestRemoteOrders = [];
          shippingManifestRemoteCandidates = [];
          shippingManifestRemoteBatches = [];
          shippingManifestRemoteLoading = false;
          shippingManifestRemoteError = "";
          renderShippingManifest();
          return false;
        }
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          shippingManifestRemoteLoading = false;
          shippingManifestRemoteError = "ADMIN_SESSION_REQUIRED";
          renderShippingManifest();
          return false;
        }
        const rangeKey = isUndatedQuery ? shippingManifestDateMode : `${startDate}|${endDate}`;
        shippingManifestRemoteLoading = true;
        shippingManifestRemoteError = "";
        renderShippingManifest();
        try {
          const manifestAction = isUndatedQuery ? "adminReadShippingManifest" : "adminReadEzcatExportCandidates";
          const payload = rangeKey === "all"
            ? await fetchAllShippingManifest(adminSessionToken, requestSource)
            : rangeKey === "pending"
              ? await fetchPendingShippingManifest(adminSessionToken)
              : await fetchAdminEzcatCandidates(startDate, endDate, adminSessionToken, requestSource);
          if (
            requestId !== shippingManifestLoadRequestId ||
            (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== adminSessionToken
          ) {
            return false;
          }
          if (
            !payload ||
            payload.ok !== true ||
            payload.action !== manifestAction ||
            (isUndatedQuery
              ? !Array.isArray(payload.orders)
              : !Array.isArray(payload.candidates))
          ) {
            throw new Error(
              String(payload?.errorCode || payload?.error || "SHIPPING_MANIFEST_READ_FAILED"),
            );
          }
          shippingManifestRemoteRangeKey = rangeKey;
          shippingManifestRemoteCandidates = isUndatedQuery
            ? []
            : payload.candidates.slice();
          shippingManifestRemoteBatches = Array.isArray(payload.recentBatches)
            ? payload.recentBatches.slice()
            : [];
          shippingManifestRemoteOrders = isUndatedQuery
            ? payload.orders.map((order) => order)
            : payload.candidates.map(mapShippingManifestRemoteOrder);
          shippingManifestRemoteLoading = false;
          shippingManifestRemoteError = "";
          renderShippingManifest();
          return true;
        } catch (error) {
          console.error("讀取完整出貨總表失敗", error);
          if (requestId === shippingManifestLoadRequestId && (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) === adminSessionToken) {
            shippingManifestRemoteLoading = false;
            shippingManifestRemoteError = String(
              error?.name === "AbortError" ? "GAS_TIMEOUT" : error?.message || "SHIPPING_MANIFEST_READ_FAILED",
            );
            renderShippingManifest();
          }
          return false;
        }
      }

      function parseShippingManifestItems(itemsSummary) {
        const lines = String(itemsSummary || "")
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);

        if (!lines.length) return { lines: [], reliable: false };

        const parsed = [];
        for (const line of lines) {
          const qtyMatch = line.match(/[×xX*]\s*(\d+)\s*(盒|瓶|組|袋|箱|包|罐|個|件|入|顆|塊|支|份)(?=\s*(?:[）)]|$|[，,]))/) || line.match(/[（(]\s*(\d+)\s*(盒)\s*[）)]$/);
          if (!qtyMatch) return { lines, reliable: false };
          const label =
            line
              .replace(/[（(].*$/, "")
              .replace(/[×xX*]\s*\d+\s*(?:盒|瓶|組|袋|箱|包|罐|個|件|入|顆|塊|支|份).*$/, "")
              .trim() || line;
          const qty = Number(qtyMatch[1]);
          if (!Number.isInteger(qty) || qty <= 0) {
            return { lines, reliable: false };
          }
          const priceMatch = line.match(/[（(]\s*\$\s*([\d,]+)/);
          const unitPrice = priceMatch
            ? Number(String(priceMatch[1] || "").replace(/,/g, ""))
            : null;
          let unit=qtyMatch[2]
          if(unit==='盒' && label.includes('香茅')){
            const id=getShippingManifestProductId(label,unitPrice)
            const product=id && adminProductCatalog.find(p=>p.id===id)
            if(product)unit=catalogProjection_(Object.assign({},product,{catalogDisplay:undefined,catalogGroupOptions:undefined})).unit
          }
          parsed.push({label,qty,unitPrice,unit});
        }

        return { lines, reliable: true, items: parsed };
      }

      function getManifestDisplayItems_(order) {
        const snapshot = order && order.catalogLineSnapshot;
        if (snapshot && snapshot.state === 'review') return {reliable:false,items:[]};
        if (snapshot && snapshot.state === 'ready') {
          const lines = snapshot.lines;
          if (!Array.isArray(lines) || !lines.length ||
              lines.reduce((sum,line)=>sum+line.qty,0)!==Number(order.totalBoxes)) return {reliable:false,items:[]};
          return {reliable:true,items:lines.map(line=>({
            id:line.id, label:line.label, qty:line.qty, unit:line.unit,
            unitPrice:line.price, components:line.components, group:line.group
          }))};
        }
        return parseShippingManifestItems(order && order.itemsSummary);
      }

      function getShippingManifestOrderPackageSpecs(order) {
        const parsedItems = parseShippingManifestItems(order?.itemsSummary);
        if (!parsedItems.reliable) return null;

        let generalBoxes = 0;
        let twoPieceBoxes = 0;
        let shippingUnits = 0;
        for (const item of parsedItems.items) {
          const productId = getShippingManifestProductId(
            item.label,
            item.unitPrice,
          );
          const product = adminProductCatalog.find(
            (entry) => String(entry?.id || "").trim() === productId,
          );
          if (!product || parseGroupShippingRule(getAdminProductShippingRule(product))) return null;
          shippingUnits += item.qty * shippingRuleUnits(getAdminProductShippingRule(product));
          if (normalizeAdminProductCategory(product.category) === "兩粒禮盒") {
            twoPieceBoxes += item.qty;
          } else {
            generalBoxes += item.qty;
          }
        }

        const parsedPhysicalBoxes = generalBoxes + twoPieceBoxes;
        const storedPhysicalBoxes = Number(
          String(order?.totalBoxes || "").trim(),
        );
        const isAdminCreatedOrder =
          String(order?.orderSource || "").trim() === "管理端";
        if (
          (!isAdminCreatedOrder && twoPieceBoxes % 2 !== 0) ||
          (Number.isFinite(storedPhysicalBoxes) &&
            storedPhysicalBoxes > 0 &&
            storedPhysicalBoxes !== parsedPhysicalBoxes)
        ) {
          return null;
        }

        const packageSpecs = [];
        let remainingShippingUnits = Math.ceil(
          shippingUnits,
        );
        while (remainingShippingUnits > 0) {
          const unitsInPackage = Math.min(3, remainingShippingUnits);
          packageSpecs.push(unitsInPackage === 1 ? "2" : "3");
          remainingShippingUnits -= unitsInPackage;
        }
        return packageSpecs.length ? packageSpecs : null;
      }

      function buildShippingManifestStats(orders) {
        const productTotals = new Map();
        let allItemsReliable = orders.length > 0;
        let parsedBoxTotal = 0;
        let storedBoxTotal = 0;
        let storedBoxTotalReliable = orders.length > 0;
        let package120cmTotal = 0;
        let package90cmTotal = 0;
        let packageCountsReliable = orders.length > 0;
        let totalAmount = 0;

        orders.forEach((order) => {
          totalAmount += Number(order?.finalAmount || 0);

          const parsedItems = getManifestDisplayItems_(order);
          if (!parsedItems.reliable) {
            allItemsReliable = false;
          } else {
            parsedItems.items.forEach((item) => {
              parsedBoxTotal += item.qty;
              const productId = item.id || getShippingManifestProductId(
                item.label,
                item.unitPrice,
              );
              const productLabel = item.id ? item.label : productId
                ? getShippingManifestProductDisplayLabel(productId)
                : `${item.label}｜規格待確認`;
              const productKey = (productId || `unresolved:${productLabel}`) + (item.unit==="盒"?"":":"+item.unit);
              productTotals.set(
                productKey,
                {
                  label: productLabel, unit:item.unit,
                  qty: (productTotals.get(productKey)?.qty || 0) + item.qty,
                  productId: productId || "",
                },
              );
            });
          }

          const storedBoxes = Number(String(order?.totalBoxes || "").trim());
          if (Number.isFinite(storedBoxes) && storedBoxes >= 0) {
            storedBoxTotal += storedBoxes;
          } else {
            storedBoxTotalReliable = false;
          }

          const packageSpecs = getShippingManifestOrderPackageSpecs(order);
          if (!packageSpecs) {
            packageCountsReliable = false;
          } else {
            package120cmTotal += packageSpecs.filter(
              (spec) => String(spec) === "3",
            ).length;
            package90cmTotal += packageSpecs.filter(
              (spec) => String(spec) === "2",
            ).length;
          }
        });

        return {
          orderCount: orders.length,
          totalAmount,
          productTotals,
          allItemsReliable,
          boxTotal: allItemsReliable
            ? parsedBoxTotal
            : storedBoxTotalReliable
              ? storedBoxTotal
              : null,
          package120cmTotal: packageCountsReliable ? package120cmTotal : null,
          package90cmTotal: packageCountsReliable ? package90cmTotal : null,
        };
      }

      function getShippingManifestProductId(label, unitPrice = null) {
        const normalizedLabel = normalizeAdminProductCode(label);
        if (!normalizedLabel) return "";
        const exactProducts = adminProductCatalog.filter((product) =>
          [product?.id, product?.code].some((value) =>
            value && normalizeAdminProductCode(value) === normalizedLabel,
          ),
        );
        if (exactProducts.length === 1) return String(exactProducts[0].id || "").trim();

        const byName = adminProductCatalog.filter(product =>
          normalizeAdminProductCode(getAdminProductOrderDisplayName(product)) === normalizedLabel || (function aliases(p){
 const table={
  'JP-GIFT-5-5JIN':['pf6c74b16d04447d5ba86c02d868255d8','日本蜜柑 禮盒版 5斤','日本蜜柑 五斤 5斤','日本蜜柑 5斤｜禮盒版'],
  'JP-Q-5-5JIN':['p837cd5767e2c4449bcc32926e30857f0','日本蜜柑 Ｑ版 5斤','日本蜜柑 Ｑ版五斤 5斤','日本蜜柑 5斤｜Q版'],
  'PR-SPEC-0C-2':['pf79e1306e857494d877669f06373c019','香茅系列 優惠加購兩盒共12塊贈香茅純露噴霧一瓶 香茅艾草波比皂','香茅系列 香茅皂12塊贈露噴霧一瓶 香茅艾草波比皂','香茅艾草波比皂｜12塊贈純露噴霧一瓶']
 }
 const row=table[p.code]
 return row&&row[0]===p.id?row.slice(1):[]
})(product).some(x=>normalizeAdminProductCode(x)===normalizedLabel));
        if (byName.length === 1) return String(byName[0].id || "");
        const gradeMatch = normalizedLabel.match(/(\d+)A/);
        const labelVariety = String(label || "").includes("牛奶梨") ? "牛奶梨"
          : /(蔗香梨|薦香梨)/.test(String(label || "")) ? "蔗香梨"
          : String(label || "").includes("日本蜜柑") ? "日本蜜柑" : "";
        const countMatch = normalizedLabel.match(/(\d+)(?:顆|粒)/);
        const labelCount = countMatch ? Number(countMatch[1])
          : /(?:兩|二)粒/.test(normalizedLabel) ? 2 : null;
        const labelSeries = normalizedLabel.includes("精裝版") ? "精裝版"
          : normalizedLabel.includes("禮盒版") ? "禮盒版" : "";
        const seriesOf = (product) => String(product?.productSeries || "").trim() || "禮盒版";
        // Explicit grade, variety, count and packaging are constraints. Price is
        // only a fallback for historical rows lacking complete variant identity.
        let candidates = adminProductCatalog.filter((product) => {
          const grade = normalizeAdminProductCode(product?.grade);
          if (gradeMatch) {
            if (grade !== gradeMatch[0]) return false;
          } else {
            const fullName = normalizeAdminProductCode(
              [product?.variety, product?.productSeries, product?.grade].filter(Boolean).join(" "),
            );
            if (!grade || (normalizedLabel !== grade && normalizedLabel !== fullName)) return false;
          }
          if (labelVariety && String(product?.variety || "").trim() !== labelVariety) return false;
          const productCount = normalizeAdminProductCode(product?.count).match(/(\d+)(?:顆|粒)/);
          if (labelCount !== null && (!productCount || Number(productCount[1]) !== labelCount)) return false;
          return !labelSeries || seriesOf(product) === labelSeries;
        });
        if (candidates.length > 1 && Number.isInteger(unitPrice) && unitPrice > 0) {
          const priced = candidates.filter((product) => Number(product?.price) === unitPrice);
          if (priced.length) candidates = priced;
        }
        if (candidates.length === 1) return String(candidates[0].id || "").trim();
        const signatures = new Set(candidates.map((product) => [
          String(product?.variety || "").trim(), normalizeAdminProductCode(product?.grade),
          normalizeAdminProductCode(product?.count), String(product?.category || "").trim(),
          seriesOf(product), Number(product?.price) || 0,
        ].join("|")));
        if (candidates.length > 1 && signatures.size === 1) {
          const statusRank = { 上架: 1, 僅後台販售: 2, "後台販售，允許超賣": 3, 停售: 4 };
          candidates.sort((a, b) => (statusRank[String(a?.status || "").trim()] || 9)
            - (statusRank[String(b?.status || "").trim()] || 9));
          return String(candidates[0].id || "").trim();
        }
        return "";
      }

      function getShippingManifestProductDisplayLabel(productId) {
        const product = adminProductCatalog.find(
          (item) => String(item?.id || "").trim() === String(productId || "").trim(),
        );
        if (!product) return String(productId || "").trim();
        const grade = String(product.grade || "").replace(/\s+/g, "").trim();
        const count = String(product.count || "").trim();
        const series = String(product.productSeries || "").trim() ||
          (["牛奶梨", "蔗香梨"].includes(String(product.variety || "").trim()) ? "禮盒版" : "");
        const projected=catalogProjection_(Object.assign({},product,{catalogDisplay:undefined,catalogGroupOptions:undefined}))
        if(projected.label)return projected.label
        if (product.shippingRule === 'with_main') return getAdminProductDisplayName(product);
        return [grade, series, count].filter(Boolean).join("｜");
      }

      function buildShippingManifestProductSummary(stats) {
        if (!stats.orderCount) {
          return "";
        }
        if (!stats.allItemsReliable || !stats.productTotals.size) {
          const totalText =
            stats.boxTotal !== null ? `總箱數：${stats.boxTotal} 盒<br>` : "";
          return `${totalText}各商品規格數量：商品明細格式不足，請以表格逐筆核對。`;
        }

        const groups = { milk: [], sugar: [], other: [] };
        [...stats.productTotals.values()].forEach((entry) => {
          const label = String(entry?.label || "").trim();
          const qty = Number(entry?.qty || 0);
          if (!qty) return;
          const product = adminProductCatalog.find(
            (item) => String(item?.id || "").trim() === String(entry?.productId || "").trim(),
          );
          const normalizedLabel = String(label || "").trim();
          const sizeMatch = normalizedLabel.match(/(\d+)\s*A/i);
          const size = sizeMatch ? Number(sizeMatch[1]) : null;
          if (
            product?.variety === "牛奶梨" ||
            (!product && normalizedLabel.includes("牛奶梨"))
          ) {
            groups.milk.push([normalizedLabel, qty,entry.unit||"盒"]);
          } else if (
            product?.variety === "蔗香梨" ||
            (!product && /(蔗香梨|薦香梨)/.test(normalizedLabel))
          ) {
            groups.sugar.push([normalizedLabel, qty,entry.unit||"盒"]);
          } else {
            groups.other.push([normalizedLabel, qty,entry.unit||"盒"]);
          }
        });

        const getSize = ([label]) => {
          const match = String(label).match(/(\d+)\s*A/i);
          return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
        };
        const sortEntries = (entries) =>
          entries.sort((a, b) => {
            const sizeDifference = getSize(a) - getSize(b);
            if (sizeDifference !== 0) return sizeDifference;
            return a[0].localeCompare(b[0], "zh-Hant", { numeric: true });
          });
        const buildLines = (entries, groupPattern = null) => {
          const displayEntries = entries.map(([label, qty,unit]) => [
            groupPattern
              ? label.replace(groupPattern, "").replace(/^[\s：:｜|-]+/, "").trim() || label
              : label,
            qty,unit,
          ]);
          return sortEntries(displayEntries)
            .map(([label, qty,unit]) => {
              return `${escapeHtml(label)}：${escapeHtml(qty)} ${escapeHtml(unit)}`;
            })
            .join("<br>");
        };

        const otherHtml = groups.other.length
          ? `<div class="shipping-manifest-product-other"><span class="shipping-manifest-product-heading">其他品項</span><div class="shipping-manifest-product-lines">${buildLines(groups.other)}</div></div>`
          : "";
        return `
          <div class="shipping-manifest-product-columns">
            ${groups.milk.length ? `<div class="shipping-manifest-product-column">
              <span class="shipping-manifest-product-heading">牛奶梨</span>
              <div class="shipping-manifest-product-lines">${buildLines(groups.milk, /牛奶梨/g)}</div>
            </div>` : ""}
            ${groups.sugar.length ? `<div class="shipping-manifest-product-column">
              <span class="shipping-manifest-product-heading">蔗香梨</span>
              <div class="shipping-manifest-product-lines">${buildLines(groups.sugar, /(蔗香梨|薦香梨)/g)}</div>
            </div>` : ""}
            ${otherHtml}
            <div class="shipping-manifest-product-total">合計：${escapeHtml(stats.boxTotal)} ${[...stats.productTotals.values()].every(x=>x.unit==="盒")?"盒":"份"}</div>
          </div>
        `;
      }

      function getShippingManifestMeasuredBlankRowCount(
        rowHeights,
        firstPageAvailableHeight,
        continuationPageAvailableHeight,
        blankRowHeight,
      ) {
        const normalizedRowHeights = Array.isArray(rowHeights)
          ? rowHeights
              .map((height) => Number(height))
              .filter((height) => Number.isFinite(height) && height > 0)
          : [];
        const firstPageHeight = Number(firstPageAvailableHeight);
        const continuationPageHeight = Number(
          continuationPageAvailableHeight,
        );
        const normalizedBlankRowHeight = Number(blankRowHeight);
        if (
          !Number.isFinite(firstPageHeight) ||
          firstPageHeight <= 0 ||
          !Number.isFinite(continuationPageHeight) ||
          continuationPageHeight <= 0 ||
          !Number.isFinite(normalizedBlankRowHeight) ||
          normalizedBlankRowHeight <= 0
        ) {
          return 0;
        }

        const tolerance = 0.5;
        let availableHeight = firstPageHeight;
        for (const rowHeight of normalizedRowHeights) {
          if (rowHeight > availableHeight + tolerance) {
            availableHeight = continuationPageHeight;
          }
          if (rowHeight > availableHeight + tolerance) {
            return 0;
          }
          availableHeight = Math.max(0, availableHeight - rowHeight);
        }
        return Math.max(
          0,
          Math.floor((availableHeight + tolerance) / normalizedBlankRowHeight),
        );
      }

      function buildShippingManifestBlankRowsHtml(orders, blankRowCount) {
        const normalizedBlankRowCount = Math.max(
          0,
          Math.floor(Number(blankRowCount) || 0),
        );
        return Array.from({ length: normalizedBlankRowCount }, (_, index) => {
          return `
            <tr class="shipping-manifest-blank-row" aria-hidden="true">
              <td class="cell-center">${escapeHtml(orders.length + index + 1)}</td>
              <td></td>
              <td></td>
              <td class="cell-money"></td>
              <td></td>
              <td></td>
              <td></td>
            </tr>
          `;
        }).join("");
      }

      function prepareShippingManifestBlankRowsForPrint(orders) {
        const panel = document.getElementById("shippingManifestPanel");
        const tbody = document.getElementById("shippingManifestTableBody");
        const table = tbody?.closest("table");
        const thead = table?.querySelector("thead");
        if (!panel || !tbody || !table || !thead) return 0;

        tbody
          .querySelectorAll(".shipping-manifest-blank-row")
          .forEach((row) => row.remove());
        const dataRows = [...tbody.querySelectorAll(".shipping-manifest-data-row")];
        if (!dataRows.length) return 0;

        const measurement = document.createElement("div");
        measurement.setAttribute("aria-hidden", "true");
        measurement.style.cssText =
          "position:absolute;visibility:hidden;pointer-events:none;width:100mm;height:1px;";
        document.body.appendChild(measurement);
        const pixelsPerMillimeter = measurement.getBoundingClientRect().width / 100;
        measurement.remove();
        if (!Number.isFinite(pixelsPerMillimeter) || pixelsPerMillimeter <= 0) {
          return 0;
        }

        tbody.insertAdjacentHTML(
          "beforeend",
          buildShippingManifestBlankRowsHtml(orders, 1),
        );
        const sampleBlankRow = tbody.querySelector(
          ".shipping-manifest-blank-row:last-child",
        );
        const blankRowHeight = sampleBlankRow?.getBoundingClientRect().height || 0;
        sampleBlankRow?.remove();

        const pageContentHeight = 277 * pixelsPerMillimeter;
        const printSafetyHeight = 0.5 * pixelsPerMillimeter;
        const panelRect = panel.getBoundingClientRect();
        const theadRect = thead.getBoundingClientRect();
        const firstPageAvailableHeight = Math.max(
          0,
          pageContentHeight -
            (theadRect.bottom - panelRect.top) -
            printSafetyHeight,
        );
        const continuationPageAvailableHeight = Math.max(
          0,
          pageContentHeight - theadRect.height - printSafetyHeight,
        );
        const blankRowCount = getShippingManifestMeasuredBlankRowCount(
          dataRows.map((row) => row.getBoundingClientRect().height),
          firstPageAvailableHeight,
          continuationPageAvailableHeight,
          blankRowHeight,
        );
        tbody.insertAdjacentHTML(
          "beforeend",
          buildShippingManifestBlankRowsHtml(orders, blankRowCount),
        );
        return blankRowCount;
      }

      function activateShippingManifestPrintMeasurementStyles() {
        document
          .getElementById("shippingManifestPrintMeasurementStyles")
          ?.remove();
        const printRules = [];
        [...document.styleSheets].forEach((styleSheet) => {
          let rules = [];
          try {
            rules = [...(styleSheet.cssRules || [])];
          } catch (error) {
            return;
          }
          rules.forEach((rule) => {
            if (
              rule instanceof CSSMediaRule &&
              String(rule.conditionText || "").trim() === "print"
            ) {
              printRules.push(
                [...rule.cssRules]
                  .filter((printRule) => printRule.type !== CSSRule.PAGE_RULE)
                  .map((printRule) => printRule.cssText)
                  .join("\n"),
              );
            }
          });
        });
        if (!printRules.length) return null;
        const style = document.createElement("style");
        style.id = "shippingManifestPrintMeasurementStyles";
        style.setAttribute("data-purpose", "temporary-print-measurement");
        style.media = "screen";
        // Measure at the same A4 width on narrow screens. Actual printing uses
        // the original print stylesheet, never a second copy of @page rules.
        style.textContent =
          printRules.join("\n") +
          "\nhtml:has(body.shipping-manifest-printing) { width: 210mm !important; }";
        document.head.appendChild(style);
        return style;
      }

      function getShippingManifestOrderBoxCount(order) {
        const parsedItems = parseShippingManifestItems(order?.itemsSummary);
        if (parsedItems.reliable) {
          return parsedItems.items.reduce((sum, item) => sum + item.qty, 0);
        }
        const storedBoxes = Number(String(order?.totalBoxes || "").trim());
        return Number.isFinite(storedBoxes) && storedBoxes > 0
          ? storedBoxes
          : 1;
      }

      function buildShippingTrackingNumberSlotsHtml(order) {
        const label = typeof window !== "undefined" && window.ORDER_SYSTEM_CONFIG?.features?.blackcatDirectShipping === true ? order?.blackcatLabel : null;
        if (label && !label.currentNumbers?.length) return `<strong class="shipping-label-warning">${escapeHtml(label.message)}</strong>`;
        const trackingNumbers = getActiveShippingTrackingNumbersFromStoredValue(
          order?.trackingNo,
        );
        const packageSpecs = getShippingManifestOrderPackageSpecs(order) || [];
        const packageSizes = packageSpecs.map((spec) =>
          String(spec) === "2" ? "90cm" : "120cm",
        );
        const slotCount = Math.max(
          1,
          packageSizes.length,
          trackingNumbers.length,
        );
        return `
          <div class="shipping-tracking-list">
            ${label && trackingNumbers.length ? "<strong>目前應貼單號</strong>" : ""}
            ${Array.from({ length: slotCount }, (_, index) => {
              const trackingNumber = trackingNumbers[index] || "";
              const packageSize =
                packageSizes[index] ||
                (adminProductCatalogLoading ? "尺寸讀取中" : "尺寸待確認");
              return `
                <div class="shipping-tracking-line">
                  <span>${escapeHtml(packageSize)}｜</span>
                  ${
                    trackingNumber
                      ? `<span class="shipping-tracking-number">${escapeHtml(formatShippingTrackingNumberForDisplay(trackingNumber))}</span>`
                      : `
                        <span class="shipping-tracking-segment"></span>
                        <span>-</span>
                        <span class="shipping-tracking-segment"></span>
                        <span>-</span>
                        <span class="shipping-tracking-segment"></span>
                      `
                  }
                </div>
              `;
            }).join("")}
          </div>
        `;
      }

      function getShippingManifestNote(order) {
        const notes = [];
        const customerNote = String(order?.customerNote || "").trim();
        const adminNote = String(order?.adminNote || "").trim();
        if (customerNote) notes.push(customerNote);
        if (adminNote) notes.push(adminNote);
        return notes.join("／");
      }

      function getShippingManifestSequenceLabel(order, index) {
        if (order?.showOaTextOrderMarker === true) return "◎";
        if (String(order?.orderSource || "").trim() === "LINE表單") return "＠";
        return String(index + 1);
      }

      function renderShippingManifest() {
        const panel = document.getElementById("shippingManifestPanel");
        const subtitle = document.getElementById("shippingManifestSubtitle");
        const loadStatus = document.getElementById(
          "shippingManifestLoadStatus",
        );
        const summary = document.getElementById("shippingManifestSummary");
        const productSummary = document.getElementById(
          "shippingManifestProductSummary",
        );
        const empty = document.getElementById("shippingManifestEmpty");
        const tbody = document.getElementById("shippingManifestTableBody");
        const printButton = document.getElementById(
          "shippingManifestPrintButton",
        );
        if (
          !panel ||
          !subtitle ||
          !loadStatus ||
          !summary ||
          !productSummary ||
          !empty ||
          !tbody
        ) {
          return;
        }

        const { startDate, endDate } = getShippingManifestDateRange();
        const isPendingDateMode = shippingManifestDateMode === "pending";
        const isAllDates = shippingManifestDateMode === "all";
        syncShippingManifestDateSelect();
        if (isAllDates && shippingManifestRemoteRangeKey === "all" &&
            !shippingManifestMatchesWorkspace(shippingManifestRemoteOrders)) {
          shippingManifestRemoteRangeKey = "";
          shippingManifestRemoteError = "MANIFEST_CHANGED";
        }
        const hasValidDateRange =
          isPendingDateMode || isAllDates ||
          (!!startDate &&
            !!endDate &&
            adminWorkflowIsValidDate(startDate) &&
            adminWorkflowIsValidDate(endDate) &&
            startDate <= endDate);
        const rangeKey = hasValidDateRange
          ? isPendingDateMode || isAllDates
            ? shippingManifestDateMode
            : `${startDate}|${endDate}`
          : "";
        const remoteDataReady =
          !!rangeKey && shippingManifestRemoteRangeKey === rangeKey;
        const remoteDataFailed =
          hasValidDateRange && !!shippingManifestRemoteError;
        syncEzcatPrepareButton();
        const isRangeMode =
          !isPendingDateMode &&
          hasValidDateRange &&
          startDate !== endDate;
        const baseOrders = hasValidDateRange
          ? getShippingManifestBaseOrdersForRange(startDate, endDate)
          : [];
        // 切換日期時的空白等待畫面不能清除寄件人條件。
        if (remoteDataReady) syncShippingManifestSenderFilterControls(baseOrders);
        const orders = applyShippingManifestOrdering(
          applyShippingManifestSenderFilter(baseOrders),
        );
        if (remoteDataReady) syncShippingManifestOrderingControls(orders);
        const stats = buildShippingManifestStats(orders);
        const productSummaryText = buildShippingManifestProductSummary(stats);
        renderCatalogPreparation(productSummary,orders,isPendingDateMode,remoteDataReady && !shippingManifestRemoteLoading && !remoteDataFailed);
        const dateLabel = isAllDates ? "全部日期" : isPendingDateMode
          ? "待排出貨日期"
          : hasValidDateRange
          ? startDate === endDate
            ? formatShippingManifestDate(startDate)
            : `${formatShippingManifestDate(startDate)}～${formatShippingManifestDate(endDate)}`
          : "—";

        const orderingSummary = getShippingManifestOrderingSummary(orders);
        const senderFilterSummary =
          getShippingManifestSenderFilterSummary(baseOrders);
        const normalizedSearchQuery = normalizeShippingManifestSearchText(
          shippingManifestSearchQuery,
        );
        const searchSummary = normalizedSearchQuery
          ? `搜尋：${shippingManifestSearchQuery.trim()}`
          : "";
        const subtitleDetails = [
          senderFilterSummary,
          orderingSummary,
          searchSummary,
        ].filter(Boolean);
        subtitle.innerText = hasValidDateRange
          ? `${isPendingDateMode ? "待排出貨日期" : isRangeMode ? "出貨區間" : "出貨日期"}：${dateLabel}｜列印時間：${formatShippingManifestPrintTime()}${subtitleDetails.length ? `｜${subtitleDetails.join("｜")}` : ""}`
          : isRangeMode && startDate && endDate && startDate > endDate
            ? "開始日期不可晚於結束日期"
            : "請選擇出貨日期或日期區間";
        const canPrint = hasValidDateRange && remoteDataReady && !shippingManifestRemoteLoading && !remoteDataFailed && orders.length > 0;
        loadStatus.classList.toggle("is-ready", canPrint);
        loadStatus.classList.toggle("is-error", remoteDataFailed);
        loadStatus.innerHTML = !hasValidDateRange
          ? ""
          : shippingManifestRemoteLoading
            ? "宅配單號載入中，完成前暫停列印…"
            : remoteDataFailed
              ? `⚠️ ${escapeHtml(getEzcatReadErrorMessage(shippingManifestRemoteError))}<button type="button" class="shipping-manifest-load-retry" onclick="loadCompleteShippingManifestOrders()">重新載入</button>`
              : remoteDataReady
                ? orders.length
                  ? "✓ 宅配單號已同步，可以列印。"
                  : normalizedSearchQuery || (shippingManifestSenderFilterMode !== "all" && shippingManifestSenderFilterKey)
                    ? "目前條件沒有可列印的訂單，請清除搜尋或調整寄件人篩選。"
                    : isPendingDateMode
                      ? "目前沒有待排出貨日期的訂單。"
                      : shippingManifestDateMode === "today" ? "今日無出貨訂單。"
                      : shippingManifestDateMode === "tomorrow" ? "明日無出貨訂單。"
                      : "此日期沒有出貨訂單，請改選日期。"
                : "宅配單號等待同步，完成前暫停列印…";
        summary.innerHTML = `
          <div class="shipping-manifest-stat"><span>${isPendingDateMode ? "待排出貨日期" : isRangeMode ? "出貨區間" : "出貨日期"}</span><strong>${escapeHtml(dateLabel)}</strong></div>
          <div class="shipping-manifest-stat"><span>120cm 件數</span><strong>${escapeHtml(stats.package120cmTotal !== null ? `${stats.package120cmTotal} 件` : "逐筆核對")}</strong></div>
          <div class="shipping-manifest-stat"><span>90cm 件數</span><strong>${escapeHtml(stats.package90cmTotal !== null ? `${stats.package90cmTotal} 件` : "逐筆核對")}</strong></div>
          <div class="shipping-manifest-stat"><span>訂單總金額</span><strong>$${escapeHtml(formatAdminMoney(stats.totalAmount))}</strong></div>
        `;
        productSummary.innerHTML = productSummaryText;

        if (!hasValidDateRange) {
          panel.classList.add("is-empty");
          empty.innerText =
            isRangeMode && startDate && endDate && startDate > endDate
              ? "開始日期不可晚於結束日期，請重新選擇。"
              : "請在「自定區間」選取單日或日期區間。";
          tbody.innerHTML = "";
          if (printButton) printButton.disabled = true;
          return;
        }

        if (!orders.length) {
          panel.classList.add("is-empty");
          empty.innerText =
            remoteDataFailed && !shippingManifestRemoteLoading
              ? "出貨資料讀取失敗，請按上方「重新載入」。"
              : shippingManifestRemoteLoading || !remoteDataReady
              ? "正在確認完整出貨資料…"
              : normalizedSearchQuery
              ? `找不到符合「${shippingManifestSearchQuery.trim()}」的出貨訂單`
              : shippingManifestSenderFilterMode !== "all" &&
                  shippingManifestSenderFilterKey
                ? "寄件人篩選後沒有可列印的出貨訂單"
              : isPendingDateMode
                  ? "目前沒有待排出貨日期的訂單"
                  : isRangeMode
                  ? "此日期區間沒有出貨訂單"
                  : shippingManifestDateMode === "today" ? "今日無出貨訂單"
                  : shippingManifestDateMode === "tomorrow" ? "明日無出貨訂單"
                  : "此日期沒有出貨訂單";
          tbody.innerHTML = "";
          if (printButton) printButton.disabled = true;
          return;
        }

        panel.classList.remove("is-empty");
        empty.innerText = "";
        if (printButton) {
          printButton.disabled = !canPrint;
        }
        const orderRowsHtml = orders
          .map((order, index) => {
            const note = getShippingManifestNote(order);
            const senderName = String(order?.buyerName || "").trim();
            return `
              <tr class="shipping-manifest-data-row">
                <td class="cell-center">${escapeHtml(getShippingManifestSequenceLabel(order, index))}${
                  isRangeMode || isAllDates
                    ? `<span class="shipping-manifest-row-date">${escapeHtml(isAllDates && !shippingManifestExpectedDate(order) ? "待排" : formatShippingManifestRowDate(order?.expectedShippingDate || ""))}</span>`
                    : ""
                }</td>
                <td class="cell-recipient">${escapeHtml(order?.recipientName || "—")}</td>
                <td class="cell-items">${formatMultilineHtml(order?.itemsDisplaySummary || order?.itemsSummary || "—")}</td>
                <td class="cell-money">$${escapeHtml(formatAdminMoney(order?.finalAmount || 0))}</td>
                <td class="cell-sender">${escapeHtml(senderName || "—")}</td>
                <td class="cell-note">${formatMultilineHtml(note || "—")}</td>
                <td>${buildShippingTrackingNumberSlotsHtml(order)}</td>
              </tr>
            `;
          })
          .join("");
        tbody.innerHTML = orderRowsHtml;
      }

      function filterBySingleShippingDate(btnElement) {
        if (adminOrderViewHasDraft()) return;
        const input = document.getElementById("singleShippingDateInput");
        if (!input) return;
        if (!input.value) input.value = getTaipeiToday();
        currentDateFilter = "指定單日";
        adminCurrentPage = 1;
        setActiveFilterButton("dateFilterRow", btnElement);
        document.getElementById("customDateRange")?.classList.remove("active");
        void loadAdminOrdersForCurrentView({ page: 1 });
      }

      function printShippingManifest() {
        if (document.body.classList.contains("shipping-manifest-printing")) return;
        const { startDate, endDate } = getShippingManifestDateRange();
        const isUndatedQuery = ["pending", "all"].includes(shippingManifestDateMode);
        const rangeKey = isUndatedQuery ? shippingManifestDateMode : `${startDate}|${endDate}`;
        if (
          (!isUndatedQuery && (!startDate || !endDate || startDate > endDate)) ||
          (rangeKey === "all" && !shippingManifestMatchesWorkspace(shippingManifestRemoteOrders)) ||
          shippingManifestRemoteLoading ||
          !!shippingManifestRemoteError ||
          shippingManifestRemoteRangeKey !== rangeKey ||
          !getShippingManifestOrdersForRange(startDate, endDate).length
        ) {
          return;
        }
        renderShippingManifest();
        const orders = getShippingManifestOrdersForRange(startDate, endDate);
        document.body.classList.add("shipping-manifest-printing");
        const measurementStyles =
          activateShippingManifestPrintMeasurementStyles();
        let printStarted = false;
        const preparePrintLayout = () => {
          printStarted = true;
          prepareShippingManifestBlankRowsForPrint(orders);
        };
        const cleanupPrintState = () => {
          document.body.classList.remove("shipping-manifest-printing");
          document
            .querySelectorAll(".shipping-manifest-blank-row")
            .forEach((row) => row.remove());
          measurementStyles?.remove();
          window.removeEventListener("beforeprint", preparePrintLayout);
          window.removeEventListener("afterprint", cleanupPrintState);
        };
        window.addEventListener("beforeprint", preparePrintLayout);
        window.addEventListener("afterprint", cleanupPrintState);
        window.setTimeout(() => {
          prepareShippingManifestBlankRowsForPrint(orders);
          try {
            window.print();
          } finally {
            // A throttled or blocked print can return without either print event.
            if (!printStarted) window.setTimeout(() => {
              if (!printStarted && measurementStyles?.isConnected) cleanupPrintState();
            }, 1000);
          }
        }, 50);
      }

      function setEzcatExportFeedback(message, isError = false) {
        const feedback = document.getElementById(
          "shippingEzcatExportFeedback",
        );
        if (!feedback) return;
        feedback.classList.toggle("is-idle", !isError && String(message || "").startsWith("目前準備日期："));
        feedback.classList.toggle("is-error", isError);
        feedback.innerText = String(message || "");
      }

      function syncEzcatPrepareButton() {
        const button = document.getElementById("shippingEzcatPrepareButton");
        if (!button) return;
        const { startDate, endDate } = getShippingManifestDateRange();
        const validSingleDate =
          !!startDate &&
          startDate === endDate &&
          adminWorkflowIsValidDate(startDate);
        const blackcatEnabled = typeof window !== "undefined" && window.ORDER_SYSTEM_CONFIG?.features?.blackcatDirectShipping === true;
        const directPanel = document.getElementById("shippingBlackCatDirectPanel");
        const directButton = document.getElementById("shippingBlackCatPrepareButton");
        if (directPanel) { directPanel.hidden = !blackcatEnabled; directPanel.style.display = blackcatEnabled ? "" : "none"; }
        if (directButton) directButton.disabled = !blackcatEnabled || !validSingleDate;
        button.disabled = !validSingleDate || ezcatExportSubmitting;
        setEzcatExportFeedback(
          validSingleDate
            ? `目前準備日期：${formatShippingManifestDate(startDate)}`
            : "黑貓匯出請先選擇單一出貨日期；日期區間只供列印總表使用。",
          false,
        );
      }

      function getEzcatInvalidCharacterDetails(candidate, fieldName) {
        const characters = Array.isArray(
          candidate?.big5InvalidCharacters?.[fieldName],
        )
          ? candidate.big5InvalidCharacters[fieldName]
          : [];
        return characters
          .map((character) => {
            const token = Array.from(String(character || ""))[0] || "";
            if (!token) return "";
            const codePoint = token.codePointAt(0);
            const visible = /\s/.test(token) ? "空白" : `「${token}」`;
            return `${visible}（U+${codePoint
              .toString(16)
              .toUpperCase()
              .padStart(4, "0")}）`;
          })
          .filter(Boolean)
          .join("、");
      }

      function getEzcatExportErrorLabel(code, candidate) {
        const labels = {
          ORDER_CANCELLED: "訂單已取消",
          RECIPIENT_NAME_REQUIRED: "收件人姓名未填",
          RECIPIENT_PHONE_INVALID: "收件人電話格式不正確",
          RECIPIENT_ADDRESS_REQUIRED: "收件地址未填",
          SHIPPING_DATE_INVALID: "確定出貨日期不正確",
          SENDER_PHONE_INVALID: "另填寄件人時，寄件電話格式不正確",
          PRODUCT_NOTE_UNAVAILABLE: "無法產生宅配單商品備註，請先檢查商品資料",
          PACKAGE_SIZE_UNDETERMINED: "商品總盒數異常，無法判斷包裹尺寸",
          EXISTING_TRACKING_VALUE_INVALID: "既有宅配單號格式異常",
          ORDER_NO_TOO_LONG: "訂單編號超過100字",
          RECIPIENT_NAME_TOO_LONG: "收件人姓名超過100字",
          RECIPIENT_ADDRESS_TOO_LONG: "收件地址超過100字",
          SENDER_NAME_TOO_LONG: "寄件人姓名超過100字",
          ORDER_NO_BIG5_INVALID: "訂單編號含Big5無法匯出的字元",
          RECIPIENT_NAME_BIG5_INVALID: "收件人姓名含Big5無法匯出的字元",
          RECIPIENT_ADDRESS_BIG5_INVALID: "收件地址含Big5無法匯出的字元",
          SENDER_NAME_BIG5_INVALID: "寄件人姓名含Big5無法匯出的字元",
          CUSTOMER_NOTE_BIG5_INVALID: "宅配單備註含Big5無法匯出的字元",
        };
        const normalizedCode = String(code || "");
        const fieldByCode = {
          ORDER_NO_BIG5_INVALID: "orderNo",
          RECIPIENT_NAME_BIG5_INVALID: "recipientName",
          RECIPIENT_ADDRESS_BIG5_INVALID: "recipientAddress",
          SENDER_NAME_BIG5_INVALID: "senderName",
          CUSTOMER_NOTE_BIG5_INVALID: "customerNote",
        };
        const label = labels[normalizedCode] || normalizedCode || "資料異常";
        const fieldName = fieldByCode[normalizedCode];
        const details = fieldName
          ? getEzcatInvalidCharacterDetails(candidate, fieldName)
          : "";
        return details ? `${label}：${details}` : label;
      }

      function getEzcatAutoCleanedFieldLabel(fieldName) {
        const labels = {
          recipientName: "收件人姓名",
          recipientAddress: "收件地址",
          senderName: "寄件人姓名",
          customerNote: "客戶備註",
        };
        return labels[String(fieldName || "")] || String(fieldName || "");
      }

      function getEzcatReexportReasonLabel(reason) {
        const labels = {
          phone_or_address_changed: "電話或地址異動",
          damaged_label: "宅配單列印破損",
          rebuild_tracking: "作廢後重新建立託運資料",
          other: "其他人工確認原因",
        };
        return labels[String(reason || "")] || "";
      }

      function getEzcatReviewProductLines(candidate) {
        const itemsSummary = String(
          candidate?.fields?.itemsSummary || "",
        ).trim();
        const parsed = getManifestDisplayItems_(candidate?.fields);
        if (parsed.reliable) {
          return parsed.items.map(
            (item) => `${item.label} × ${item.qty}${item.unit||"盒"}`,
          );
        }
        return itemsSummary
          .split(/\r?\n/)
          .map((line) =>
            line
              .trim()
              .replace(
                /[（(]\s*\$[\d,]+\s*[×xX*]\s*(\d+)\s*(盒|瓶|組|袋|箱|包|罐|個|件|入|顆|塊|支|份)(?=\s*(?:[）)]|$|[，,]))\s*[）)]/g,
                " × $1$2",
              ),
          )
          .filter(Boolean);
      }

      function getEzcatReviewPackageLines(candidate) {
        const specs = Array.isArray(candidate?.packageSpecs)
          ? candidate.packageSpecs
          : [];
        return specs.map((spec, index) => {
          const packageText = `包裹${index + 1}：${
            String(spec) === "2" ? "90cm" : "120cm"
          }`;
          const codText =
            index === 0 && candidate.codAmount !== ""
              ? `代收 $${formatAdminMoney(candidate.codAmount)}`
              : "";
          return { packageText, codText };
        });
      }

      function buildEzcatReviewLinesHtml(candidate, selection) {
        const lines = [
          {
            text: `${candidate.recipientPhone || "電話異常"}｜${
              candidate.recipientAddress || "地址未填"
            }`,
            className: "",
          },
        ];
        const productLines = getEzcatReviewProductLines(candidate);
        productLines.forEach((line, index) => {
          lines.push({
            text: `${index === 0 ? "商品：" : "　　　"}${line}`,
            className: "is-product",
          });
        });
        getEzcatReviewPackageLines(candidate).forEach((line) => {
          lines.push({
            text: line.packageText,
            html: `${escapeHtml(line.packageText)}${
              line.codText
                ? `｜<span class="ezcat-export-cod-amount">${escapeHtml(line.codText)}</span>`
                : ""
            }`,
            className: "is-package",
          });
        });
        if (["1", "2"].includes(String(candidate.deliveryTimeSlot || ""))) {
          lines.push({
            text: `配達時段：${formatAdminDeliveryTimeSlotLabel(
              candidate.deliveryTimeSlot,
            )}`,
            className: "is-exception",
          });
        }
        if (candidate.senderName) {
          lines.push({
            text: `寄件人：${candidate.senderName}${
              candidate.senderPhone ? `｜${candidate.senderPhone}` : ""
            }`,
            className: "is-exception",
          });
        }
        if (candidate.ezcatNote) {
          lines.push({
            text: `黑貓備註：${candidate.ezcatNote}`,
            className: "is-exception",
          });
        }
        if (Array.isArray(candidate.simplifiedToTraditionalFields) && candidate.simplifiedToTraditionalFields.length) {
          lines.push({
            text: `已自動轉繁：${candidate.simplifiedToTraditionalFields.join("、")}`,
            className: "is-exception",
          });
        }
        if (selection?.mode === "reexport") {
          lines.push({
            text: `重新匯出：${getEzcatReexportReasonLabel(
              selection.reason,
            )}`,
            className: "is-exception",
          });
        }
        return lines
          .map(
            (line) =>
              `<div class="ezcat-export-review-line ${line.className}">${
                line.html || escapeHtml(line.text)
              }</div>`,
          )
          .join("");
      }

      function getSelectedEzcatCandidates() {
        const byOrderNo = new Map(
          ezcatExportCandidates.map((candidate) => [
            String(candidate?.orderNo || ""),
            candidate,
          ]),
        );
        return [...ezcatExportSelections.entries()]
          .map(([orderNo, selection]) => ({
            candidate: byOrderNo.get(orderNo),
            selection,
          }))
          .filter((item) => item.candidate);
      }

      function updateEzcatExportSummary() {
        const summary = document.getElementById("ezcatExportSummary");
        const previewButton = document.getElementById(
          "ezcatExportPreviewButton",
        );
        const selectAll = document.getElementById("ezcatExportSelectAll");
        if (!summary) return;
        const eligible = ezcatExportCandidates.filter(
          (candidate) => candidate.eligibleDefault,
        );
        const invalid = ezcatExportCandidates.filter(
          (candidate) => Array.isArray(candidate.errors) && candidate.errors.length,
        );
        const previous = ezcatExportCandidates.filter(
          (candidate) => candidate.requiresReexportApproval,
        );
        const selected = getSelectedEzcatCandidates();
        const packages = selected.reduce(
          (sum, item) => sum + Number(item.candidate.packageCount || 1),
          0,
        );
        summary.innerHTML = [
          ["可首次匯出", `${eligible.length} 筆`],
          ["需人工處理", `${invalid.length + previous.length} 筆`],
          ["目前已選", `${selected.length} 筆`],
          ["宅配總件數", `${packages} 件`],
        ]
          .map(
            ([label, value]) => `
              <div class="ezcat-export-summary-item">
                <span>${escapeHtml(label)}</span>
                <strong>${escapeHtml(value)}</strong>
              </div>
            `,
          )
          .join("");
        if (previewButton) {
          previewButton.disabled = ezcatExportSubmitting || selected.length === 0;
        }
        if (selectAll) {
          const selectedEligibleCount = eligible.filter((candidate) =>
            ezcatExportSelections.has(candidate.orderNo),
          ).length;
          selectAll.checked =
            eligible.length > 0 && selectedEligibleCount === eligible.length;
          selectAll.indeterminate =
            selectedEligibleCount > 0 &&
            selectedEligibleCount < eligible.length;
        }
      }

      function renderEzcatRecentBatches() {
        const container = document.getElementById("ezcatRecentBatchList");
        if (!container) return;
        if (!ezcatExportRecentBatches.length) {
          container.innerHTML = "";
          return;
        }
        const { startDate, endDate } = getShippingManifestDateRange();
        const selectedDate =
          startDate && startDate === endDate ? startDate : "";
        const selectedDateBatches = ezcatExportRecentBatches.filter(
          (batch) =>
            normalizeAdminDateValue(batch?.startDate || "") === selectedDate &&
            normalizeAdminDateValue(batch?.endDate || "") === selectedDate,
        );
        const otherDateBatches = ezcatExportRecentBatches.filter(
          (batch) => !selectedDateBatches.includes(batch),
        );
        const buildBatchHtml = (batch) => `
          <div class="ezcat-export-row ezcat-export-batch-row">
            <div>📄</div>
            <div class="ezcat-export-row-main">
              <div class="ezcat-export-row-title">${escapeHtml(batch.fileName || batch.batchId)}</div>
              <div class="ezcat-export-row-detail">
                ${escapeHtml(batch.createdAt || "")}｜${escapeHtml(batch.orderCount || 0)} 筆｜${escapeHtml(batch.packageCount || 0)} 件｜${escapeHtml(batch.createdBy || "")}
              </div>
              <div class="ezcat-reexport-controls">
                <button
                  type="button"
                  class="ezcat-batch-download-button"
                  onclick="redownloadEzcatBatch('${escapeHtml(batch.batchId || "")}')"
                >
                  重新下載原檔
                </button>
              </div>
            </div>
          </div>
        `;
        container.innerHTML = `
          <div class="shipping-print-note"><strong>${escapeHtml(
            selectedDate
              ? `${formatShippingManifestDate(selectedDate)} 的匯出紀錄`
              : "最近匯出批次",
          )}（重新下載不建立新批次）</strong></div>
          ${
            selectedDateBatches.length
              ? selectedDateBatches.map(buildBatchHtml).join("")
              : '<div class="ezcat-export-row-detail">此日期尚無匯出紀錄。</div>'
          }
          ${
            otherDateBatches.length
              ? `
                <details class="ezcat-other-batches">
                  <summary>查看其他日期的匯出紀錄（${escapeHtml(otherDateBatches.length)}）</summary>
                  <div class="ezcat-other-batches-list">
                    ${otherDateBatches.map(buildBatchHtml).join("")}
                  </div>
                </details>
              `
              : ""
          }
        `;
      }

      function renderEzcatExportCandidates() {
        const list = document.getElementById("ezcatExportCandidateList");
        if (!list) return;
        if (!ezcatExportCandidates.length) {
          list.innerHTML = `
            <div class="shipping-manifest-empty">此日期沒有可供黑貓匯出的訂單。</div>
          `;
          renderEzcatRecentBatches();
          updateEzcatExportSummary();
          return;
        }
        const previousSectionWasOpen = !!list.querySelector(
          ".ezcat-export-previous-orders[open]",
        );
        const buildCandidateRowHtml = (candidate) => {
            const errors = Array.isArray(candidate.errors)
              ? candidate.errors
              : [];
            const orderNo = String(candidate.orderNo || "");
            const selected = ezcatExportSelections.has(orderNo);
            const selection = ezcatExportSelections.get(orderNo);
            const previous = candidate.requiresReexportApproval;
            const rowClass = errors.length
              ? "is-error"
              : previous
                ? "is-previous"
                : "";
            const stateLines = [];
            if (errors.length) {
              stateLines.push(
                errors
                  .map((code) => getEzcatExportErrorLabel(code, candidate))
                  .join("、"),
              );
            }
            const autoCleanedFields = Array.isArray(candidate.autoCleanedFields)
              ? candidate.autoCleanedFields
              : [];
            if (autoCleanedFields.length) {
              stateLines.push(
                `匯出時已自動清理：${autoCleanedFields
                  .map(getEzcatAutoCleanedFieldLabel)
                  .join("、")}`,
              );
            }
            if (candidate.hasExportHistory) {
              stateLines.push(
                `已匯出：${candidate.lastExportBatchId || "有匯出紀錄"}${
                  candidate.dataChangedAfterExport
                    ? "（黑貓相關資料已異動）"
                    : "（資料未異動；若只改寄出日期不需重印）"
                }`,
              );
            }
            if (candidate.hasTracking) {
              stateLines.push(
                `已有宅配單號：${(candidate.trackingNumbers || [])
                  .map((number) =>
                    (candidate.voidedTrackingNumbers || []).includes(number)
                      ? `${number}（作廢）`
                      : number,
                  )
                  .join("、")}`,
              );
            }
            return `
              <div class="ezcat-export-row ${rowClass}">
                <div>
                  <input
                    type="checkbox"
                    aria-label="選取 ${escapeHtml(orderNo)}"
                    data-ezcat-order-checkbox="${escapeHtml(orderNo)}"
                    ${selected ? "checked" : ""}
                    ${errors.length || previous ? "disabled" : ""}
                    onchange="toggleEzcatExportOrder('${escapeHtml(orderNo)}', this.checked)"
                  />
                </div>
                <div class="ezcat-export-row-main">
                  <div class="ezcat-export-row-title">
                    ${escapeHtml(candidate.recipientName || "未填姓名")}｜${escapeHtml(orderNo)}
                  </div>
                  <div class="ezcat-export-row-detail ezcat-export-review-lines">
                    ${buildEzcatReviewLinesHtml(candidate, selection)}
                  </div>
                  ${
                    stateLines.length
                      ? `<div class="ezcat-export-row-state">${escapeHtml(stateLines.join("\n")).replace(/\n/g, "<br>")}</div>`
                      : ""
                  }
                  ${
                    previous && !errors.length
                      ? `
                        <div class="ezcat-reexport-controls">
                          <select data-ezcat-reexport-reason="${escapeHtml(orderNo)}" aria-label="${escapeHtml(orderNo)} 重新匯出原因">
                            <option value="">選擇重新匯出原因</option>
                            <option value="phone_or_address_changed">電話或地址異動</option>
                            <option value="damaged_label">宅配單列印破損</option>
                            <option value="rebuild_tracking">作廢後重新建立託運資料</option>
                            <option value="other">其他人工確認原因</option>
                          </select>
                          <button
                            type="button"
                            class="ezcat-reexport-button"
                            onclick="toggleEzcatReexportOrder('${escapeHtml(orderNo)}')"
                          >
                            ${selection?.mode === "reexport" ? "取消重新匯出" : "加入重新匯出"}
                          </button>
                        </div>
                      `
                      : ""
                  }
                </div>
              </div>
            `;
        };
        const regularCandidates = ezcatExportCandidates.filter(
          (candidate) => !candidate.requiresReexportApproval,
        );
        const previousCandidates = ezcatExportCandidates.filter(
          (candidate) => candidate.requiresReexportApproval,
        );
        const hasSelectedReexport = previousCandidates.some(
          (candidate) =>
            ezcatExportSelections.get(String(candidate.orderNo || ""))?.mode ===
            "reexport",
        );
        list.innerHTML = `
          ${regularCandidates.map(buildCandidateRowHtml).join("")}
          ${
            previousCandidates.length
              ? `
                <details
                  class="ezcat-export-previous-orders"
                  ${previousSectionWasOpen || hasSelectedReexport ? "open" : ""}
                >
                  <summary>
                    已匯出／已有宅配單號（${escapeHtml(previousCandidates.length)}筆${
                      hasSelectedReexport
                        ? `，本次重印 ${escapeHtml(
                            previousCandidates.filter(
                              (candidate) =>
                                ezcatExportSelections.get(
                                  String(candidate.orderNo || ""),
                                )?.mode === "reexport",
                            ).length,
                          )} 筆`
                        : ""
                    }）
                  </summary>
                  <div class="ezcat-export-previous-list">
                    ${previousCandidates.map(buildCandidateRowHtml).join("")}
                  </div>
                </details>
              `
              : ""
          }
        `;
        renderEzcatRecentBatches();
        updateEzcatExportSummary();
      }

      function toggleEzcatExportOrder(orderNo, checked) {
        const candidate = ezcatExportCandidates.find(
          (item) => String(item.orderNo || "") === String(orderNo || ""),
        );
        if (!candidate || !candidate.eligibleDefault) return;
        if (checked) {
          ezcatExportSelections.set(candidate.orderNo, {
            mode: "initial",
            reason: "",
          });
        } else {
          ezcatExportSelections.delete(candidate.orderNo);
        }
        updateEzcatExportSummary();
      }

      function toggleEzcatExportSelectAll(checked) {
        ezcatExportCandidates.forEach((candidate) => {
          if (!candidate.eligibleDefault) return;
          if (checked) {
            ezcatExportSelections.set(candidate.orderNo, {
              mode: "initial",
              reason: "",
            });
          } else {
            ezcatExportSelections.delete(candidate.orderNo);
          }
        });
        renderEzcatExportCandidates();
      }

      function toggleEzcatReexportOrder(orderNo) {
        const existing = ezcatExportSelections.get(orderNo);
        if (existing?.mode === "reexport") {
          ezcatExportSelections.delete(orderNo);
          renderEzcatExportCandidates();
          return;
        }
        const select = [
          ...document.querySelectorAll("[data-ezcat-reexport-reason]"),
        ].find(
          (element) =>
            String(element.dataset.ezcatReexportReason || "") ===
            String(orderNo || ""),
        );
        const reason = String(select?.value || "").trim();
        if (!reason) {
          const feedback = document.getElementById("ezcatExportModalFeedback");
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText = "請先選擇重新匯出原因。";
          }
          return;
        }
        ezcatExportSelections.set(orderNo, {
          mode: "reexport",
          reason,
        });
        renderEzcatExportCandidates();
      }

      function applyEzcatExportCandidateData(candidates, recentBatches) {
        ezcatExportCandidates = Array.isArray(candidates)
          ? candidates.filter(
              (candidate) =>
                !(
                  Array.isArray(candidate?.errors) &&
                  candidate.errors.includes("ORDER_CANCELLED")
                ),
            )
          : [];
        ezcatExportRecentBatches = Array.isArray(recentBatches)
          ? recentBatches.slice()
          : [];
        ezcatExportSelections.clear();
        ezcatExportCandidates.forEach((candidate) => {
          if (candidate.eligibleDefault) {
            ezcatExportSelections.set(candidate.orderNo, {
              mode: "initial",
              reason: "",
            });
          }
        });
        renderEzcatExportCandidates();
      }

      async function openEzcatExportModal() {
        const requestId = ++ezcatExportLoadRequestId;
        const { startDate, endDate } = getShippingManifestDateRange();
        if (!startDate || startDate !== endDate) {
          setEzcatExportFeedback(
            "黑貓匯出請選擇單一出貨日期；日期區間只供列印總表使用。",
            true,
          );
          return;
        }
        const modal = document.getElementById("ezcatExportModal");
        const body = document.getElementById("ezcatExportModalBody");
        const dateLabel = document.getElementById("ezcatExportModalDate");
        const feedback = document.getElementById("ezcatExportModalFeedback");
        if (!modal || !body) return;
        modal.classList.add("open");
        document.body.style.overflow = "hidden";
        body.scrollTop = 0;
        if (dateLabel) {
          dateLabel.innerText = `確定出貨日期：${formatShippingManifestDate(startDate)}`;
        }
        if (feedback) {
          feedback.classList.remove("is-error");
          feedback.innerText = "正在讀取完整訂單與歷史匯出紀錄...";
        }
        ezcatExportCandidates = [];
        ezcatExportRecentBatches = [];
        ezcatExportSelections.clear();
        ezcatExportPreviewMode = false;
        setEzcatExportView(false);
        updateEzcatExportSummary();

        const rangeKey = `${startDate}|${endDate}`;
        if (
          shippingManifestRemoteRangeKey === rangeKey &&
          !shippingManifestRemoteLoading && !shippingManifestRemoteError &&
          shippingManifestRemoteCandidates.length
        ) {
          applyEzcatExportCandidateData(
            shippingManifestRemoteCandidates,
            shippingManifestRemoteBatches,
          );
          if (feedback) feedback.innerText = "";
          return;
        }

        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          closeEzcatExportModal();
          return;
        }
        try {
          const payload = await fetchAdminEzcatCandidates(startDate, endDate, adminSessionToken, "export_modal");
          if (requestId !== ezcatExportLoadRequestId || (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== adminSessionToken) return;
          applyEzcatExportCandidateData(
            payload.candidates,
            payload.recentBatches,
          );
          if (feedback) feedback.innerText = "";
        } catch (error) {
          if (requestId !== ezcatExportLoadRequestId || (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) !== adminSessionToken) return;
          console.error("讀取黑貓匯出清單失敗", error);
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText =
              getEzcatReadErrorMessage(error) + " 可關閉後重新開啟匯出清單。";
          }
        }
      }

      function closeEzcatExportModal() {
        if (ezcatExportSubmitting) return;
        ++ezcatExportLoadRequestId;
        document.getElementById("ezcatExportModal")?.classList.remove("open");
        document.body.style.overflow = "";
        ezcatExportPreviewMode = false;
      }

      function setEzcatExportView(previewMode) {
        ezcatExportPreviewMode = !!previewMode;
        const selectionView = document.getElementById(
          "ezcatExportSelectionView",
        );
        const previewView = document.getElementById("ezcatExportPreviewView");
        const previewButton = document.getElementById(
          "ezcatExportPreviewButton",
        );
        const downloadButton = document.getElementById(
          "ezcatExportDownloadButton",
        );
        const backButton = document.getElementById("ezcatExportBackButton");
        if (selectionView) selectionView.hidden = ezcatExportPreviewMode;
        if (previewView) previewView.hidden = !ezcatExportPreviewMode;
        if (previewButton) previewButton.hidden = ezcatExportPreviewMode;
        if (downloadButton) downloadButton.hidden = !ezcatExportPreviewMode;
        if (backButton) backButton.hidden = !ezcatExportPreviewMode;
      }

      function previewEzcatExportSelection() {
        const selected = getSelectedEzcatCandidates();
        if (!selected.length) return;
        const list = document.getElementById("ezcatExportPreviewList");
        const feedback = document.getElementById("ezcatExportModalFeedback");
        if (!list) return;
        list.innerHTML = selected
          .map(
            ({ candidate, selection }) => `
              <div class="ezcat-export-preview-row">
                <div class="ezcat-export-preview-title">
                  ${escapeHtml(candidate.recipientName || "")}｜${escapeHtml(candidate.orderNo || "")}
                </div>
                <div class="ezcat-export-review-lines">
                  ${buildEzcatReviewLinesHtml(candidate, selection)}
                </div>
              </div>
            `,
          )
          .join("");
        if (feedback) {
          const codOrders = selected.filter(
            (item) => item.candidate.codAmount !== "",
          );
          const codTotal = codOrders.reduce(
            (sum, item) => sum + Number(item.candidate.codAmount || 0),
            0,
          );
          const packageCount = selected.reduce(
            (sum, item) =>
              sum + Number(item.candidate.packageCount || 1),
            0,
          );
          feedback.classList.remove("is-error");
          feedback.innerText =
            `即將匯出 ${selected.length} 筆訂單，共 ${packageCount} 件包裹。\n` +
            (codOrders.length
              ? `貨到付款 ${codOrders.length} 筆，代收總額 $${formatAdminMoney(codTotal)}。\n每筆訂單的代收金額只會填在第一件包裹。`
              : "本批次沒有貨到付款訂單。");
        }
        setEzcatExportView(true);
        document.getElementById("ezcatExportModalBody")?.scrollTo?.(0, 0);
      }

      function backToEzcatExportSelection() {
        setEzcatExportView(false);
        const feedback = document.getElementById("ezcatExportModalFeedback");
        if (feedback) feedback.innerText = "";
      }

      function downloadEzcatBase64File(base64, fileName, mimeType) {
        const binary = atob(String(base64 || ""));
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
        const url = URL.createObjectURL(
          new Blob([bytes], { type: mimeType || "text/csv" }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = String(fileName || "EZCAT.csv");
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }

      async function createAndDownloadEzcatExport() {
        if (ezcatExportSubmitting) return;
        const selected = getSelectedEzcatCandidates();
        const { startDate, endDate } = getShippingManifestDateRange();
        if (!selected.length || !startDate || startDate !== endDate) return;
        const downloadButton = document.getElementById(
          "ezcatExportDownloadButton",
        );
        const feedback = document.getElementById("ezcatExportModalFeedback");
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          return;
        }
        ezcatExportSubmitting = true;
        if (downloadButton) downloadButton.disabled = true;
        if (feedback) feedback.innerText = "正在重新驗證並建立匯出批次...";
        try {
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "adminCreateEzcatExportBatch",
              adminSessionToken,
              startDate,
              endDate,
              selections: selected.map(({ candidate, selection }) => ({
                orderNo: candidate.orderNo,
                mode: selection.mode,
                reason: selection.reason,
              })),
            }),
          });
          const payload = await response.json();
          if (
            !payload ||
            payload.ok !== true ||
            payload.action !== "adminCreateEzcatExportBatch" ||
            !payload.csvBase64 ||
            !payload.batch?.fileName
          ) {
            throw new Error(
              String(payload?.errorCode || "EZCAT_EXPORT_CREATE_FAILED"),
            );
          }
          downloadEzcatBase64File(
            payload.csvBase64,
            payload.batch.fileName,
            payload.mimeType,
          );
          setEzcatExportFeedback(
            `已建立 ${payload.batch.fileName}：${payload.batch.orderCount} 筆、${payload.batch.packageCount} 件。若屬電話／地址異動、破損重印或作廢重建，原宅配單號已標記作廢。若手機沒有找到檔案，可從最近批次重新下載。`,
          );
          await refreshAdminOrdersAfterBatch();
          ezcatExportSubmitting = false;
          closeEzcatExportModal();
        } catch (error) {
          console.error("建立黑貓匯出批次失敗", error);
          if (feedback) {
            feedback.classList.add("is-error");
            const errorCode = String(error?.message || "");
            feedback.innerText =
              errorCode === "ORDER_NOT_EXPORTABLE"
                ? "部分訂單資料已變更或不再符合匯出條件，請返回重新讀取清單。"
                : errorCode === "BLACKCAT_EZCAT_HANDOFF_REQUIRED"
                  ? "這些訂單由黑貓直串建立，請先到列印結果選「改用 ezcat 處理」，再匯出 CSV。"
                : errorCode === "BLACKCAT_ORDER_BUSY"
                  ? "黑貓背景處理尚未完成，請先查看列印結果；結果不明時須先向黑貓核對。"
                : errorCode === "REEXPORT_APPROVAL_REQUIRED"
                  ? "部分訂單已匯出或已有宅配單號，必須逐筆選擇重新匯出原因。"
                  : "CSV建立失敗，尚未確認產生完整批次；請重新整理後再試。";
          }
        } finally {
          ezcatExportSubmitting = false;
          if (downloadButton) downloadButton.disabled = false;
        }
      }

      async function redownloadEzcatBatch(batchId) {
        if (ezcatExportSubmitting || !batchId) return;
        const feedback = document.getElementById("ezcatExportModalFeedback");
        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          return;
        }
        ezcatExportSubmitting = true;
        if (feedback) feedback.innerText = "正在重新取得原始批次檔案...";
        try {
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "adminDownloadEzcatExportBatch",
              adminSessionToken,
              batchId,
            }),
          });
          const payload = await response.json();
          if (
            !payload ||
            payload.ok !== true ||
            payload.action !== "adminDownloadEzcatExportBatch" ||
            !payload.csvBase64 ||
            !payload.batch?.fileName
          ) {
            throw new Error(
              String(payload?.errorCode || "EZCAT_BATCH_DOWNLOAD_FAILED"),
            );
          }
          downloadEzcatBase64File(
            payload.csvBase64,
            payload.batch.fileName,
            payload.mimeType,
          );
          if (feedback) {
            feedback.classList.remove("is-error");
            feedback.innerText = `已重新下載 ${payload.batch.fileName}，未建立新批次。`;
          }
        } catch (error) {
          console.error("重新下載黑貓批次失敗", error);
          if (feedback) {
            feedback.classList.add("is-error");
            feedback.innerText = "無法重新下載此批次，請重新整理後再試。";
          }
        } finally {
          ezcatExportSubmitting = false;
        }
      }

      function setShippingTrackingImportFeedback(message, isError = false, isPreview = false) {
        const feedback = document.getElementById(
          "shippingTrackingImportFeedback",
        );
        if (!feedback) return;
        feedback.classList.toggle("is-idle", !isError && (!message || message === "尚未選擇檔案"));
        feedback.classList.toggle("is-preview", isPreview);
        feedback.classList.toggle("is-error", isError);
        feedback.innerText = String(message || "");
      }

      function parseShippingTrackingCsv(text) {
        const rows = [];
        let row = [];
        let cell = "";
        let quoted = false;
        const source = String(text || "").replace(/^\uFEFF/, "");

        for (let index = 0; index < source.length; index += 1) {
          const character = source[index];
          if (character === '"') {
            if (quoted && source[index + 1] === '"') {
              cell += '"';
              index += 1;
            } else {
              quoted = !quoted;
            }
            continue;
          }
          if (character === "," && !quoted) {
            row.push(cell);
            cell = "";
            continue;
          }
          if ((character === "\n" || character === "\r") && !quoted) {
            if (character === "\r" && source[index + 1] === "\n") index += 1;
            row.push(cell);
            if (row.some((value) => String(value || "").trim())) rows.push(row);
            row = [];
            cell = "";
            continue;
          }
          cell += character;
        }

        row.push(cell);
        if (row.some((value) => String(value || "").trim())) rows.push(row);
        return rows;
      }

      function decodeShippingTrackingCsv(arrayBuffer) {
        const bytes = new Uint8Array(arrayBuffer);
        const candidates = [];
        if (
          bytes.length >= 3 &&
          bytes[0] === 0xef &&
          bytes[1] === 0xbb &&
          bytes[2] === 0xbf
        ) {
          candidates.push("utf-8");
        } else {
          candidates.push("big5", "utf-8");
        }

        for (const encoding of candidates) {
          try {
            const decoded = new TextDecoder(encoding, { fatal: true }).decode(
              bytes,
            );
            if (decoded.includes("託運單號") && decoded.includes("訂單編號")) {
              return { text: decoded, encoding };
            }
          } catch (error) {
            // Try the next supported encoding.
          }
        }
        throw new Error("TRACKING_FILE_ENCODING_OR_HEADER_INVALID");
      }

      function normalizeShippingTrackingNumber(value) {
        const normalized = String(value || "")
          .trim()
          .replace(/^'+/, "")
          .replace(/[\s-]+/g, "");
        return /^\d{10,12}$/.test(normalized) ? normalized : "";
      }

      function formatShippingTrackingNumberForDisplay(value) {
        const normalized = normalizeShippingTrackingNumber(value);
        if (!normalized) return String(value || "").trim();
        if (normalized.length === 12) {
          return normalized.replace(/(\d{4})(\d{4})(\d{4})/, "$1-$2-$3");
        }
        return normalized;
      }

      function formatStoredShippingTrackingNumbersForDisplay(value) {
        const entries = getShippingTrackingEntriesFromStoredValue(value);
        if (!entries.length) return String(value || "").trim();
        return entries
          .map(
            (entry) =>
              `${formatShippingTrackingNumberForDisplay(entry.trackingNo)}${
                entry.voided ? "（作廢）" : ""
              }`,
          )
          .join("\n");
      }

      function getShippingTrackingNumbersFromStoredValue(value) {
        return getShippingTrackingEntriesFromStoredValue(value).map(
          (entry) => entry.trackingNo,
        );
      }

      function getActiveShippingTrackingNumbersFromStoredValue(value) {
        return getShippingTrackingEntriesFromStoredValue(value)
          .filter((entry) => !entry.voided)
          .map((entry) => entry.trackingNo);
      }

      function getShippingTrackingEntriesFromStoredValue(value) {
        const entries = [];
        const pattern =
          /'?(\d{10,12})(?:(?:\(作廢\))|(?:（作廢）))?/g;
        const raw = String(value || "");
        let match;
        while ((match = pattern.exec(raw))) {
          const trackingNo = normalizeShippingTrackingNumber(match[1]);
          if (!trackingNo) continue;
          const matchedText = String(match[0] || "");
          const voided = /(?:\(作廢\))|(?:（作廢）)$/.test(matchedText);
          const existing = entries.find(
            (entry) => entry.trackingNo === trackingNo,
          );
          if (existing) {
            existing.voided = existing.voided || voided;
          } else {
            entries.push({ trackingNo, voided });
          }
        }
        return entries;
      }

      function renderShippingTrackingImportPreview(preview) {
        const summary = document.getElementById(
          "shippingTrackingImportSummary",
        );
        const list = document.getElementById("shippingTrackingImportList");
        const importButton = document.getElementById(
          "shippingTrackingImportButton",
        );
        if (!summary || !list || !importButton) return;

        const filename = document.getElementById("shippingTrackingPreviewFilename");
        if (filename) filename.textContent = String(preview.fileName || "");

        const stats = [
          ["檔案資料列", `${preview.dataRowCount} 列`],
          ["有效訂單編號", `${preview.entries.length} 筆`],
          ["有效託運單號", `${preview.trackingNumberCount} 號`],
          ["目前畫面可配對", `${preview.locallyMatchedCount} 筆`],
        ];
        summary.innerHTML = stats
          .map(
            ([label, value]) => `
              <div class="shipping-tracking-import-stat">
                <span>${escapeHtml(label)}</span>
                <strong>${escapeHtml(value)}</strong>
              </div>
            `,
          )
          .join("");
        summary.hidden = false;

        const detailLines = preview.entries.slice(0, 100).map((entry) => {
          const localOrder = latestAdminOrders.find(
            (order) => String(order?.orderNo || "").trim() === entry.orderNo,
          );
          const currentNumbers = getShippingTrackingNumbersFromStoredValue(
            localOrder?.trackingNo,
          );
          const newNumbers = entry.trackingNos.filter(
            (number) => !currentNumbers.includes(number),
          );
          const state = localOrder
            ? newNumbers.length
              ? `將新增 ${newNumbers.length} 號`
              : "目前已存在"
            : "待後端完整訂單確認";
          return `${entry.orderNo} → ${entry.trackingNos.join("、")}（${state}）`;
        });
        if (preview.entries.length > 100) {
          detailLines.push(`另有 ${preview.entries.length - 100} 筆未在此展開`);
        }
        if (preview.missingOrderNoCount) {
          detailLines.push(
            `略過 ${preview.missingOrderNoCount} 列：黑貓檔案沒有訂單編號`,
          );
        }
        if (preview.invalidTrackingCount) {
          detailLines.push(
            `略過 ${preview.invalidTrackingCount} 列：託運單號格式不正確`,
          );
        }
        list.innerText = detailLines.join("\n");
        list.hidden = detailLines.length === 0;
        importButton.disabled =
          shippingTrackingImportSubmitting || preview.entries.length === 0;
      }

      async function handleShippingTrackingFileSelected(event) {
        const file = event?.target?.files?.[0] || null;
        const importButton = document.getElementById(
          "shippingTrackingImportButton",
        );
        for (const id of ["shippingTrackingImportSummary", "shippingTrackingImportList"]) {
          const element = document.getElementById(id);
          if (element) element.hidden = true;
        }
        shippingTrackingImportPreview = null;
        if (importButton) importButton.disabled = true;
        if (!file) {
          setShippingTrackingImportFeedback("尚未選擇檔案");
          return;
        }
        if (!/\.csv$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
          setShippingTrackingImportFeedback(
            "請選擇 5MB 以下的黑貓 waybillstatus.csv。",
            true,
          );
          return;
        }

        setShippingTrackingImportFeedback("正在解析黑貓貨態檔...");
        try {
          const decoded = decodeShippingTrackingCsv(await file.arrayBuffer());
          const rows = parseShippingTrackingCsv(decoded.text);
          if (rows.length < 2) throw new Error("TRACKING_FILE_EMPTY");

          const headers = rows[0].map((value) =>
            String(value || "")
              .replace(/^\uFEFF/, "")
              .trim(),
          );
          const trackingIndex = headers.indexOf("託運單號");
          const orderIndex = headers.indexOf("訂單編號");
          if (trackingIndex < 0 || orderIndex < 0) {
            throw new Error("TRACKING_FILE_HEADERS_INVALID");
          }

          const grouped = new Map();
          let missingOrderNoCount = 0;
          let invalidTrackingCount = 0;
          rows.slice(1).forEach((row) => {
            const orderNo = String(row[orderIndex] || "").trim();
            const trackingNo = normalizeShippingTrackingNumber(
              row[trackingIndex],
            );
            if (!orderNo) {
              missingOrderNoCount += 1;
              return;
            }
            if (!trackingNo) {
              invalidTrackingCount += 1;
              return;
            }
            if (!grouped.has(orderNo)) grouped.set(orderNo, new Set());
            grouped.get(orderNo).add(trackingNo);
          });

          const entries = [...grouped.entries()].map(
            ([orderNo, trackingNos]) => ({
              orderNo,
              trackingNos: [...trackingNos],
            }),
          );
          const locallyLoadedOrderNos = new Set(
            latestAdminOrders.map((order) =>
              String(order?.orderNo || "").trim(),
            ),
          );
          shippingTrackingImportPreview = {
            fileName: file.name,
            encoding: decoded.encoding,
            dataRowCount: rows.length - 1,
            entries,
            trackingNumberCount: entries.reduce(
              (sum, entry) => sum + entry.trackingNos.length,
              0,
            ),
            locallyMatchedCount: entries.filter((entry) =>
              locallyLoadedOrderNos.has(entry.orderNo),
            ).length,
            missingOrderNoCount,
            invalidTrackingCount,
          };
          renderShippingTrackingImportPreview(shippingTrackingImportPreview);
          setShippingTrackingImportFeedback(
            `已讀取 ${file.name}（${decoded.encoding.toUpperCase()}）。請確認預覽後再寫入。`,
            false,
            true,
          );
        } catch (error) {
          console.error("黑貓貨態檔解析失敗", error);
          setShippingTrackingImportFeedback(
            "無法解析檔案。請確認這是黑貓匯出的 waybillstatus.csv，且包含「託運單號、訂單編號」欄位。",
            true,
          );
        }
      }

      function formatShippingTrackingConflictReason(reason) {
        const labels = {
          ORDER_NO_NOT_UNIQUE: "後台訂單編號重複",
          ORDER_CANCELLED: "訂單已取消",
          EXISTING_TRACKING_VALUE_INVALID: "既有宅配單號含非標準內容",
          BLACKCAT_ORDER_BUSY: "黑貓背景處理尚未完成，請先查看列印結果",
          BLACKCAT_EZCAT_HANDOFF_REQUIRED: "請先在黑貓列印結果選「改用 ezcat 處理」",
          BLACKCAT_EZCAT_EXPORT_REQUIRED: "請先匯出改用 ezcat 後的新 CSV，再匯回貨態檔",
          BLACKCAT_EZCAT_DATA_CHANGED: "匯出後訂單資料已變更，請重新匯出 CSV",
          BLACKCAT_EZCAT_PARCELS_REQUIRED: "新單號數量須等於包裹件數，請匯入完整貨態檔",
          BLACKCAT_EZCAT_OLD_NUMBER: "包含舊單號或其他訂單使用的號碼，請核對新的貨態檔",
          BLACKCAT_EZCAT_IMPORT_CONFLICT: "已存有不同的新單號，請先核對，不會直接覆蓋",
        };
        return labels[String(reason || "")] || String(reason || "資料衝突");
      }

      async function commitShippingTrackingImport() {
        const preview = shippingTrackingImportPreview;
        const importButton = document.getElementById(
          "shippingTrackingImportButton",
        );
        if (
          shippingTrackingImportSubmitting ||
          !preview ||
          !preview.entries.length ||
          !importButton
        ) {
          return;
        }
        if (
          !window.confirm(
            `確定依訂單編號寫入 ${preview.entries.length} 筆訂單、共 ${preview.trackingNumberCount} 個託運單號？\n\n一般訂單保留並合併既有號碼；已改用 ezcat 的訂單，完整新號匯回後會將舊號標記作廢。這是系統內紀錄，不會通知黑貓取消、不會標記已寄出或發送通知。`,
          )
        ) {
          return;
        }

        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          return;
        }

        shippingTrackingImportSubmitting = true;
        importButton.disabled = true;
        setShippingTrackingImportFeedback("正在安全寫入託運單號...");
        try {
          const response = await fetchAdminMutationResponse(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "adminImportTrackingNumbers",
              adminSessionToken,
              entries: preview.entries,
            }),
          });
          const payload = await response.json();
          if (
            !payload ||
            payload.ok !== true ||
            payload.action !== "adminImportTrackingNumbers"
          ) {
            throw new Error(
              String(payload?.errorCode || "TRACKING_IMPORT_FAILED"),
            );
          }

          markAdminSessionVerified(adminSessionToken);
          const updatedOrders = Number(payload?.updated?.orders || 0);
          const addedNumbers = Number(payload?.updated?.trackingNumbers || 0);
          const unchanged = Number(payload?.unchanged || 0);
          const unmatched = Array.isArray(payload?.unmatched)
            ? payload.unmatched
            : [];
          const conflicts = Array.isArray(payload?.conflicts)
            ? payload.conflicts
            : [];
          const resultLines = [
            `完成：更新 ${updatedOrders} 筆訂單，新增 ${addedNumbers} 個託運單號。`,
            unchanged ? `已有相同號碼、未異動：${unchanged} 筆。` : "",
            unmatched.length
              ? `找不到訂單：${unmatched.slice(0, 20).join("、")}`
              : "",
            conflicts.length
              ? `需人工確認：${conflicts
                  .slice(0, 20)
                  .map(
                    (item) =>
                      `${item.orderNo}（${formatShippingTrackingConflictReason(item.reason)}）`,
                  )
                  .join("、")}`
              : "",
          ].filter(Boolean);
          const resultMessage = resultLines.join("\n");
          setShippingTrackingImportFeedback(
            resultMessage,
            conflicts.length > 0,
          );
          shippingTrackingImportPreview = null;
          const fileInput = document.getElementById(
            "shippingTrackingFileInput",
          );
          if (fileInput) fileInput.value = "";
          shippingManifestRemoteRangeKey = "";
          shippingManifestRemoteLoading = true;
          shippingManifestRemoteError = "";
          renderShippingManifest();
          adminEzcatCandidateRequests.clear();
          ++shippingManifestLoadRequestId;
          ++ezcatExportLoadRequestId;
          await refreshAdminOrdersManually();
          const manifestSynced = await loadCompleteShippingManifestOrders("tracking_import");
          if (!manifestSynced) {
            setShippingTrackingImportFeedback(
              `${resultMessage}\n⚠️ 宅配單號已寫入，但出貨總表同步失敗；請按「重新載入」後再列印。`,
              true,
            );
          }
          if (manifestSynced && payload.fallbackUpdatedOrders?.length) {
            try {
              if (typeof window.showBlackCatImportedLabels !== "function") throw new Error("LABEL_REMINDER_UNAVAILABLE");
              window.showBlackCatImportedLabels(payload.fallbackUpdatedOrders);
            } catch (reminderError) {
              console.error("宅配單號提醒未開啟", reminderError);
              setShippingTrackingImportFeedback(`${resultMessage}\n新單號已更新，提醒視窗未能開啟；請核對出貨總表的目前應貼單號，舊單請作廢。`, true);
            }
          }
        } catch (error) {
          console.error("託運單號批次寫入失敗", error);
          const message =
            String(error?.message || "") === "ADMIN_SESSION_REQUIRED"
              ? "登入已過期，請重新登入 LINE。"
              : "託運單號寫入失敗，後台資料未確認更新；請重新整理後再試。";
          setShippingTrackingImportFeedback(adminMutationErrorMessage(error.message) || message, true);
        } finally {
          shippingTrackingImportSubmitting = false;
          importButton.disabled = !shippingTrackingImportPreview?.entries?.length;
        }
      }

      function buildReadOnlyExtraRow(label, value, extraClass = "") {
        const normalizedValue = String(value ?? "").trim();

        if (!normalizedValue) {
          return "";
        }

        const className = String(extraClass ?? "").trim();

        return `
          <div class="extra-item">
            <div class="label">${escapeHtml(label)}</div>
            <div${className ? ` class="${escapeHtml(className)}"` : ""}>${formatMultilineHtml(normalizedValue)}</div>
          </div>
        `;
      }

      function setGroupOrderFeedback(message, isError = false, modalId = "groupOrderFeedback") {
        const feedback = document.getElementById(modalId);
        if (!feedback) return;
        feedback.className = `admin-content-feedback${isError ? " is-error" : ""}`;
        feedback.innerText = message || "";
      }

      async function postGroupOrderAction(payload) {
        const response = await fetchWithTimeout(
          GAS_ORDERS_API_URL,
          {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              ...payload,
              adminSessionToken: String(
                (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
              ).trim(),
            }),
          },
          ADMIN_CREATE_ORDER_TIMEOUT_MS,
        );
        const result = await response.json();
        if (!response.ok || result?.ok !== true) {
          if (result?.errorCode === "ADMIN_SESSION_REQUIRED") {
            (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
            showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          }
          const error = new Error(result?.errorCode || "GROUP_ORDER_REQUEST_FAILED");
          error.details = result;
          error.serverConfirmed = true;
          throw error;
        }
        return result;
      }

      function getGroupOrderById(groupOrderId) {
        return adminGroupOrders.find(
          (group) => String(group?.groupOrderId || "") === String(groupOrderId || ""),
        ) || null;
      }

      function compareAdminGroupOrdersForDisplay(left, right) {
        const leftEnded = String(left?.status || "").trim() === "open" ? 0 : 1;
        const rightEnded = String(right?.status || "").trim() === "open" ? 0 : 1;
        return leftEnded - rightEnded;
      }

      function renderAdminGroupOrders() {
        const container = document.getElementById("groupOrderCards");
        if (!container) return;
        if (!adminGroupOrders.length) {
          container.innerHTML = '<div class="group-order-empty">目前沒有團體母單。</div>';
          return;
        }
        const displayGroups = adminGroupOrders
          .slice()
          .sort(compareAdminGroupOrdersForDisplay);
        container.innerHTML = displayGroups.map((group) => {
          const items = Array.isArray(group.items) ? group.items : [];
          const allocated = items.reduce((sum, item) => sum + Number(item.allocatedQty || 0), 0);
          const remaining = items.reduce((sum, item) => sum + Number(item.remainingQty || 0), 0);
          const unpaidCount = (group.children || []).filter(
            (child) => !child.cancelled && child.paymentMethod === "銀行轉帳" && child.paymentStatus !== "已付款",
          ).length;
          const childRows = (group.children || []).map((child) => {
            const codText = Number(child.groupCodAmount || 0) > 0
              ? `｜團體代收 $${escapeHtml(formatAdminMoney(child.groupCodAmount))}`
              : "";
            const codButton = !group.seasonReadOnly && !child.cancelled && ["貨到付款", "銀行轉帳＋追加款貨到付款"].includes(child.paymentMethod)
              ? `<button type="button" class="btn-modal-cancel" onclick="setGroupCodAmount('${escapeHtml(group.groupOrderId)}','${escapeHtml(child.orderNo)}',${Number(child.groupCodAmount || 0)})">團體代收</button>`
              : "";
            return `<div class="group-order-child-row">
              <div class="group-order-child-info">
                <div class="group-order-child-name">${escapeHtml(child.recipientName || child.orderNo)}</div>
                <div class="group-order-child-status">${escapeHtml(child.orderStatus)} · ${escapeHtml(child.paymentMethod)} ${escapeHtml(child.paymentStatus)}${codText}</div>
              </div>
              ${codButton}
            </div>`;
          }).join("");
          const childCount = (group.children || []).length;
          const paymentStatus = group.seasonReadOnly ? "跨季團單" : childCount
            ? (unpaidCount ? "銀行轉帳－未付款" : "銀行轉帳－已付款")
            : "尚無收件子單";
          const paymentClass = unpaidCount ? "pay-danger" : (childCount ? "pay-success" : "pay-neutral");
          const childSummary = childCount
            ? `<details><summary>收件子單 ${childCount} 筆</summary><div class="group-order-child-list">${childRows}</div></details>`
            : `<div class="group-order-meta">尚未建立收件子單</div>`;
          return `
            <article class="group-order-card">
              <div class="group-order-card-header">
                <div class="group-order-card-title">
                  <h3>${escapeHtml(group.groupName)}</h3>
                  <span class="state-badge ${group.status === "open" ? "state-badge-confirmed" : "state-badge-shipped"}">${group.status === "open" ? "進行中" : "已結束"}</span>
                  <span class="payment-badge ${paymentClass}">${paymentStatus}</span>
                </div>
                ${!group.seasonReadOnly && group.status === "open" ? `<button type="button" class="btn-modal-cancel group-order-edit-trigger" onclick="openGroupOrderEditModal('${escapeHtml(group.groupOrderId)}')">✏️ 修改訂單</button>` : ""}
              </div>
              <div class="group-order-meta group-order-meta-line"><span>訂單編號：${escapeHtml(group.groupOrderId)}</span><span>寄件人：${escapeHtml(group.buyerName)} ${escapeHtml(group.buyerPhone)}</span></div>
              ${group.seasonReadOnly ? `<p class="group-order-meta">已封存 ${group.archivedChildCount} 筆，原分配數量保留。整團付款、改單和結束母單暫停。</p>` : ""}
              <div class="group-order-progress">已分配 ${allocated}／${escapeHtml(group.totalBoxes)} 盒，尚餘 ${remaining} 盒</div>
              <div class="group-order-items">${items.map((item) => `<div class="group-order-item-line"><span>${escapeHtml(item.code)}</span><strong>${Number(item.allocatedQty || 0)}／${Number(item.qty || 0)} 盒</strong></div>`).join("")}</div>
              ${group.adminNote ? `<div class="group-order-meta">備註：${escapeHtml(group.adminNote)}</div>` : ""}
              <div class="group-order-children">${childSummary}</div>
              <div class="group-order-actions">
                ${!group.seasonReadOnly && group.status === "open" ? `<button type="button" class="btn-modal-submit" onclick="openGroupChildModal('${escapeHtml(group.groupOrderId)}')">＋ 新增收件人</button>` : ""}
                ${!group.seasonReadOnly && unpaidCount ? `<button type="button" class="btn-modal-submit" onclick="batchMarkGroupOrderPaid('${escapeHtml(group.groupOrderId)}', ${unpaidCount})">批次已付款（${unpaidCount}）</button>` : ""}
                ${!group.seasonReadOnly && group.status === "open" ? `<button type="button" class="btn-modal-cancel" onclick="closeGroupOrder('${escapeHtml(group.groupOrderId)}', ${remaining})">結束母單</button>` : ""}
              </div>
            </article>`;
        }).join("");
      }

      async function fetchAdminGroupOrders() {
        if (!GROUP_ORDERS_ENABLED) return;
        setGroupOrderFeedback("讀取中…");
        try {
          const epoch = seasonListEpoch;
          const result = await postGroupOrderAction({ action: "adminReadGroupOrders" });
          if (epoch !== seasonListEpoch) return [];
          if (!Array.isArray(result.groups)) throw new Error("GROUP_ORDER_RESPONSE_INVALID");
          adminGroupOrders = result.groups;
          adminGroupOrdersLoaded = true;
          renderAdminGroupOrders();
          setGroupOrderFeedback("");
          return adminGroupOrders;
        } catch (error) {
          setGroupOrderFeedback("團體訂單讀取失敗，請稍後再試。", true);
          return null;
        }
      }

      function addGroupProductRow(mode, code = "", qty = 1, allocatedQty = 0, quantityLocked = false) {
        if (!adminProductsReady) return;
        const listId = mode === "parent"
          ? "group-parent-product-list"
          : mode === "child"
            ? "group-child-product-list"
            : "group-edit-product-list";
        const list = document.getElementById(listId);
        if (!list) return;
        const selectedCode = code || getActiveAdminProducts().find(product => product.shippingRule !== "with_main")?.code || "";
        const quantityLockedAttribute = quantityLocked ? "disabled" : "";
        const selectedProduct = getProductByCode(selectedCode);
        const fixedSummary = selectedProduct
          ? catalogOptionText_(selectedProduct, true)
          : selectedCode;
        const editableQty = mode === "edit" ? Math.max(0, Number(qty) - allocatedQty) : qty;
        if (mode === "edit") {
          list.insertAdjacentHTML("beforeend", `
            <div class="group-edit-item" data-allocated-code="${escapeHtml(selectedCode)}" data-allocated-qty="${allocatedQty}">
              <div class="group-edit-fixed-row">
                <strong>已分配 ${allocatedQty} 盒</strong>
                <span>${escapeHtml(fixedSummary)}</span>
              </div>
              <div class="product-edit-row group-edit-input-row">
                <select aria-label="未分配商品" class="edit-select group-product-code" ${quantityLockedAttribute}>${buildAdminProductOptionsHtml(selectedCode, true, true)}</select>
                <span>×</span>
                <input type="number" class="edit-qty group-product-qty" min="0" value="${escapeHtml(editableQty)}" aria-label="未分配盒數" required ${quantityLockedAttribute}>
                <span class="group-order-meta">${quantityLocked ? "母單已付款，數量已鎖定" : "可修改未分配數量"}</span>
                <button type="button" class="btn-modal-cancel" ${allocatedQty > 0 || quantityLocked ? "disabled" : ""} onclick="this.closest('.group-edit-item').remove()">刪除</button>
              </div>
            </div>`);
          return;
        }
        list.insertAdjacentHTML("beforeend", `
          <div class="product-edit-row">
            <select class="edit-select group-product-code">${buildAdminProductOptionsHtml(selectedCode, false, true)}</select>
            <span>×</span>
            <input type="number" class="edit-qty group-product-qty" min="1" value="${escapeHtml(qty)}">
            <button type="button" class="btn-modal-cancel" onclick="this.parentElement.remove()">刪除</button>
          </div>`);
      }

      function readGroupProductRows(mode) {
        const selector = mode === "parent"
          ? "#group-parent-product-list"
          : mode === "child"
            ? "#group-child-product-list"
            : "#group-edit-product-list";
        if (mode === "edit") {
          const quantityByCode = Object.create(null);
          for (const item of document.querySelectorAll(`${selector} .group-edit-item`)) {
            const allocatedCode = item.dataset.allocatedCode || "";
            const allocatedQty = Number(item.dataset.allocatedQty || 0);
            const editableCode = item.querySelector(".group-product-code")?.value || "";
            const rawQty = item.querySelector(".group-product-qty")?.value;
            const editableQty = Number(rawQty);
            if (!rawQty || !Number.isSafeInteger(editableQty) || editableQty < 0) return null;
            if (editableQty > 0 && (!editableCode || !getProductByCode(editableCode))) return null;
            if (allocatedCode && allocatedQty > 0) {
              quantityByCode[allocatedCode] = (quantityByCode[allocatedCode] || 0) + allocatedQty;
            }
            if (editableCode && Number.isInteger(editableQty) && editableQty > 0) {
              quantityByCode[editableCode] = (quantityByCode[editableCode] || 0) + editableQty;
            }
          }
          const items = Object.entries(quantityByCode).map(([code, qty]) => ({ code, qty }));
          return items.length ? items : null;
        }
        const items = [...document.querySelectorAll(`${selector} .product-edit-row`)].map((row) => ({
          code: row.querySelector(".group-product-code")?.value || "",
          qty: Number(row.querySelector(".group-product-qty")?.value || 0),
        }));
        if (!items.length || items.some((item) => !item.code || !Number.isInteger(item.qty) || item.qty <= 0) || new Set(items.map((item) => item.code)).size !== items.length) return null;
        return items;
      }

      function openGroupOrderModal() {
        if (!adminProductsReady) return alert("商品目錄尚未完成讀取，請稍後再試。");
        document.getElementById("groupOrderForm")?.reset();
        const list = document.getElementById("group-parent-product-list");
        if (list) list.innerHTML = "";
        addGroupProductRow("parent");
        setGroupOrderFeedback("", false, "group-order-modal-feedback");
        document.getElementById("groupOrderModal")?.classList.add("open");
        document.body.style.overflow = "hidden";
      }

      function closeGroupOrderModal() {
        if (adminGroupOrderSubmitting) return;
        document.getElementById("groupOrderModal")?.classList.remove("open");
        document.body.style.overflow = "";
      }

      function openGroupOrderEditModal(groupOrderId) {
        const group = getGroupOrderById(groupOrderId);
        if (!group || group.status !== "open") return;
        if (!adminProductsReady) return alert("商品目錄尚未完成讀取，請稍後再試。");
        document.getElementById("group-edit-parent-id").value = group.groupOrderId;
        document.getElementById("group-edit-version").value = group.version || "";
        document.getElementById("group-edit-buyer-name").value = group.buyerName || "";
        document.getElementById("group-edit-buyer-phone").value = group.buyerPhone || "";
        const groupIsPaid = (group.children || []).some((child) => !child.cancelled) &&
          (group.children || []).filter((child) => !child.cancelled).every((child) => child.paymentStatus === "已付款");
        const quantityHelp = document.getElementById("group-edit-quantity-help");
        if (quantityHelp) quantityHelp.innerText = groupIsPaid
          ? "母單已付款，原訂商品與數量已鎖定；如需調整請先處理付款。"
          : "已分配給子單的品項與數量會鎖定，不能在母單直接更換。";
        const addProductButton = document.getElementById("group-edit-add-product");
        if (addProductButton) addProductButton.disabled = groupIsPaid;
        const list = document.getElementById("group-edit-product-list");
        if (list) {
          list.innerHTML = "";
          (group.items || []).forEach((item) => addGroupProductRow("edit", item.code, item.qty, item.allocatedQty, groupIsPaid));
        }
        setGroupOrderFeedback("", false, "group-edit-modal-feedback");
        document.getElementById("groupOrderEditModal")?.classList.add("open");
        document.body.style.overflow = "hidden";
      }

      function closeGroupOrderEditModal() {
        if (adminGroupOrderSubmitting) return;
        document.getElementById("groupOrderEditModal")?.classList.remove("open");
        document.body.style.overflow = "";
      }

      async function submitGroupOrderEdit(event) {
        event.preventDefault();
        if (adminGroupOrderSubmitting) return;
        const items = readGroupProductRows("edit");
        if (!items) return setGroupOrderFeedback("請確認原商品與未分配數量，母單須保留至少一盒。", true, "group-edit-modal-feedback");
        if (items.some(item => !getProductByCode(item.code) || getProductByCode(item.code).shippingRule === "with_main")) {
          return setGroupOrderFeedback("母單含無法辨識的商品或隨寄品，請先核對原品項。", true, "group-edit-modal-feedback");
        }
        const payload = {
          action: "adminUpdateGroupOrder",
          groupOrderId: document.getElementById("group-edit-parent-id")?.value || "",
          buyerName: document.getElementById("group-edit-buyer-name")?.value.trim() || "",
          buyerPhone: document.getElementById("group-edit-buyer-phone")?.value.trim() || "",
          items,
          version: document.getElementById("group-edit-version")?.value || "",
          requestKey: createAdminRequestKey("adminUpdateGroupOrder", [createAdminDiagnosticRequestId("group-edit")]),
        };
        adminGroupOrderSubmitting = true;
        try {
          const result = await postGroupOrderAction(payload);
          adminGroupOrders = result.groups || [];
          adminGroupOrdersLoaded = true;
          renderAdminGroupOrders();
          adminGroupOrderSubmitting = false;
          closeGroupOrderEditModal();
          setGroupOrderFeedback("母單已更新；已建立子單未變動。", false);
        } catch (error) {
          const errorMessages = {
            GROUP_ALLOCATED_QUANTITY_LOCKED: "修改數量不可低於已分配給子單的數量。",
            GROUP_PAID_QUANTITY_LOCKED: "母單已付款，不能變動原訂商品或數量；如需調整請先處理付款。",
            PRODUCT_STOCK_INSUFFICIENT: "增加數量時庫存不足，母單未修改。",
            GROUP_ORDER_VERSION_CONFLICT: "母單資料已更新，請重新整理後再修改。",
            GROUP_ORDER_CLOSED: "母單已結束，無法修改。",
          };
          setGroupOrderFeedback(adminMutationErrorMessage(error?.message) || errorMessages[error?.message] || "母單修改失敗，資料與庫存未確認變更。", true, "group-edit-modal-feedback");
        } finally {
          adminGroupOrderSubmitting = false;
        }
      }

      async function submitGroupOrder(event) {
        event.preventDefault();
        if (adminGroupOrderSubmitting) return;
        const items = readGroupProductRows("parent");
        if (!items) return setGroupOrderFeedback("商品不可重複，數量須為正整數。", true, "group-order-modal-feedback");
        const payload = {
          action: "adminCreateGroupOrder",
          groupName: document.getElementById("group-order-name")?.value.trim() || "",
          buyerName: document.getElementById("group-buyer-name")?.value.trim() || "",
          buyerPhone: document.getElementById("group-buyer-phone")?.value.trim() || "",
          adminNote: document.getElementById("group-admin-note")?.value.trim() || "",
          items,
        };
        try {
          const requestContext = ensureAdminGroupCreateRequestContext(payload);
          payload.requestKey = requestContext.requestKey;
          storePendingAdminGroupCreateRequest(payload);
          adminGroupOrderSubmitting = true;
          const result = await postGroupOrderAction(payload);
          adminGroupOrders = result.groups || [];
          adminGroupOrdersLoaded = true;
          renderAdminGroupOrders();
          adminGroupOrderSubmitting = false;
          closeGroupOrderModal();
          clearPendingAdminGroupCreateRequest();
          setGroupOrderFeedback("母單已建立，庫存已一次預留。", false);
        } catch (error) {
          const preservePending = shouldPreservePendingAdminGroupCreateRequest(error);
          if (!preservePending) clearPendingAdminGroupCreateRequest();
          const shortage = error?.message === "PRODUCT_STOCK_INSUFFICIENT"
            ? "庫存不足，母單未建立。"
            : preservePending
              ? "母單結果尚未確認。請保留原內容再次送出；系統會沿用同一識別碼，不會重複預留庫存。"
              : "母單建立失敗，後端已確認未建立；請修正後再試。";
          setGroupOrderFeedback(shortage, true, "group-order-modal-feedback");
        } finally { adminGroupOrderSubmitting = false; }
      }

      async function openGroupChildModal(groupOrderId) {
        const group = getGroupOrderById(groupOrderId);
        if (!group || group.status !== "open") return;
        await openAddOrderModal(groupOrderId);
      }

      function closeGroupChildModal() {
        closeAddOrderModal();
      }

      async function submitGroupChild(event) {
        event.preventDefault();
        if (adminGroupOrderSubmitting) return;
        const submitButton = document.getElementById("new-order-submit");
        const pending = loadPendingAdminGroupCreateRequest();
        const replay = pending?.action === "adminCreateGroupOrderChild" ? pending.payload : null;
        if (replay && replay.groupOrderId !== getNewOrderGroupId()) return setGroupOrderFeedback("請先確認上一筆團體子單結果，再切換團體。", true, "new-order-feedback");
        const items = replay?.items || [...document.querySelectorAll("#modal-product-list .product-edit-row")].map(row => ({code: row.querySelector(".modal-spec-select")?.value || "", qty: Number(row.querySelector(".modal-qty-input")?.value || 0)}));
        const group = getGroupOrderById(getNewOrderGroupId());
        if (!replay && (!adminCreateGroupsReady || adminCreateGroupsRefreshing || !group || group.status !== "open")) return setGroupOrderFeedback("請重新讀取團體，確認母單仍可分配後再送出。", true, "new-order-feedback");
        if (!replay && (!items.length || new Set(items.map(item => item.code)).size !== items.length || items.some(item => !item.code || !Number.isInteger(item.qty) || item.qty <= 0))) return setGroupOrderFeedback("請選擇母單商品，品項不可重複，數量須為正整數。", true, "new-order-feedback");
        if (!replay && items.some(item => item.qty > Number(group.items.find(reserved => normalizeAdminProductCode(reserved.code) === normalizeAdminProductCode(item.code))?.remainingQty || 0))) return setGroupOrderFeedback("超過母單尚餘數量，請重新確認分配盒數。", true, "new-order-feedback");
        const payload = replay || {
          action: "adminCreateGroupOrderChild",
          groupOrderId: document.getElementById("new-group-order")?.value || "",
          buyerName: document.getElementById("new-sender-name")?.value.trim() || "",
          buyerPhone: document.getElementById("new-sender-phone")?.value.trim() || "",
          recipientName: document.getElementById("new-name")?.value.trim() || "",
          recipientPhone: document.getElementById("new-phone")?.value.trim() || "",
          recipientAddress: document.getElementById("new-address")?.value.trim() || "",
          expectedShippingDate: document.getElementById("new-expected-shipping-date")?.value || "",
          deliveryTimeSlot: document.getElementById("new-delivery-time-slot")?.value || "4",
          discountAmount: Number(document.getElementById("new-discount-amount")?.value || 0),
          discountReason: document.getElementById("new-discount-reason")?.value.trim() || "",
          customerNote: document.getElementById("new-note")?.value.trim() || "",
          adminNote: document.getElementById("new-admin-note")?.value.trim() || "",
          items,
        };
        try {
          persistAdminCreateDraft();
          const requestContext = ensureAdminGroupCreateRequestContext(payload);
          payload.requestKey = requestContext.requestKey;
          storePendingAdminGroupCreateRequest(payload);
          adminGroupOrderSubmitting = true;
          document.getElementById("new-group-order").disabled = true;
          if (submitButton) {
            submitButton.disabled = true;
            submitButton.innerText = "建立中…";
          }
          setGroupOrderFeedback(
            "正在建立收件子單，完成前不需要重複按送出。",
            false,
            "new-order-feedback",
          );
          const result = await postGroupOrderAction(payload);
          if (Array.isArray(result.groups)) {
            adminGroupOrders = result.groups;
          } else if (result.group?.groupOrderId) {
            const groupIndex = adminGroupOrders.findIndex(
              (group) => group.groupOrderId === result.group.groupOrderId,
            );
            if (groupIndex >= 0) adminGroupOrders[groupIndex] = result.group;
            else adminGroupOrders.unshift(result.group);
          }
          renderAdminGroupOrders();
          if (result.order) {
            applySingleOrderResponse(result.order, null, {
              preserveUntilSnapshot: true,
            });
          }
          adminGroupOrderSubmitting = false;
          clearPendingAdminGroupCreateRequest();
          closeGroupChildModal();
          switchAdminTab("groupOrders");
          setGroupOrderFeedback(
            `收件子單 ${result.orderNo} 已建立並加入訂單作業；庫存沒有重複扣除。`,
          );
        } catch (error) {
          const preservePending = shouldPreservePendingAdminGroupCreateRequest(error);
          if (!preservePending) clearPendingAdminGroupCreateRequest();
          const message = error?.message === "GROUP_RESERVED_QUANTITY_INSUFFICIENT"
            ? "超過母單尚餘數量，子單未建立。"
            : preservePending
              ? "收件子單結果尚未確認。請保留原內容再次送出；系統會沿用同一識別碼，不會建立第二張子單。"
              : "收件子單建立失敗，後端已確認未建立；請修正後再試。";
          if (submitButton) submitButton.formNoValidate = preservePending;
          setGroupOrderFeedback(message, true, "new-order-feedback");
        } finally {
          adminGroupOrderSubmitting = false;
          renderNewOrderGroupChoices();
          if (submitButton) {
            submitButton.disabled = false;
            submitButton.innerText = getNewOrderGroupId() ? "建立收件子單" : "建立訂單";
          }
        }
      }

      async function batchMarkGroupOrderPaid(groupOrderId, count) {
        if (!window.confirm(`確定將這張母單中 ${count} 筆「銀行轉帳－未付款」改為已付款？`)) return;
        try {
          const result = await postGroupOrderAction({ action: "adminBatchMarkGroupOrderPaid", groupOrderId });
          adminGroupOrders = result.groups || [];
          renderAdminGroupOrders();
          setGroupOrderFeedback(`已更新 ${result.updatedCount} 筆付款狀態。`);
          refreshAdminOrdersInBackground();
        } catch (error) { setGroupOrderFeedback(adminMutationErrorMessage(error.message) || "批次付款更新失敗，原資料已保留。", true); }
      }

      async function setGroupCodAmount(groupOrderId, orderNo, currentAmount) {
        const input = window.prompt("輸入此收件子單在黑貓匯出時要代收的團體總額；輸入 0 可清除。", String(currentAmount || 0));
        if (input === null) return;
        const amount = Number(input);
        if (!Number.isInteger(amount) || amount < 0) return alert("代收總額須為 0 以上整數。");
        try {
          const result = await postGroupOrderAction({ action: "adminSetGroupCodAmount", groupOrderId, orderNo, groupCodAmount: amount });
          adminGroupOrders = result.groups || [];
          renderAdminGroupOrders();
          setGroupOrderFeedback(amount > 0 ? `黑貓匯出將由 ${orderNo} 代收 $${formatAdminMoney(amount)}。` : "已清除團體代收總額。");
        } catch (error) { setGroupOrderFeedback(adminMutationErrorMessage(error.message) || "團體代收設定失敗；僅能指定一筆有效的貨到付款子單。", true); }
      }

      async function closeGroupOrder(groupOrderId, remaining) {
        if (!window.confirm(`結束母單後不可再新增收件人，尚餘 ${remaining} 盒會釋放回庫存。確定繼續？`)) return;
        try {
          const result = await postGroupOrderAction({ action: "adminCloseGroupOrder", groupOrderId });
          adminGroupOrders = result.groups || [];
          renderAdminGroupOrders();
          setGroupOrderFeedback("母單已結束，未分配數量已釋放回庫存。");
        } catch (error) { setGroupOrderFeedback(adminMutationErrorMessage(error.message) || "母單結束失敗，庫存與狀態未確認變更。", true); }
      }

      // 頁面初始化
      async function initializeAdminPage() {
        if (adminPageInitializationStarted) return;
        adminPageInitializationStarted = true;
        window.adminStartupFlow = window.adminStartupFlow || window.AdminDiagnostics?.beginFlow?.("startup");
        const completeStartup = isAdminStartupWorkspaceEnabled();
        window.AdminDiagnostics?.startupMode?.(completeStartup ? "complete" : "page");
        try {
          const oldRecords = readAdminShipmentDiagnostics();
          document.getElementById("adminShipmentDiagnosticsText").textContent = oldRecords.length ? JSON.stringify(oldRecords, null, 2) : "目前沒有舊版寄出紀錄。";
          document.getElementById("adminShipmentDiagnostics").hidden = !oldRecords.length;
          if (!window.AdminDiagnostics) document.getElementById("adminDiagnosticsStatus").textContent = "診斷功能尚未載入，請確認網路後重新整理；不影響正常訂單操作。";
        } catch { /* Diagnostic display must not block login. */ }

        initializeAdminManualRefreshControl();
        const groupTabButton = document.getElementById("groupOrdersTabButton");
        if (GROUP_ORDERS_ENABLED && groupTabButton) {
          groupTabButton.hidden = false;
          document.getElementById("order-workspace-tabs").hidden = false;
          document.getElementById("new-group-selection").hidden = false;
          document.getElementById("groupOrdersFilterButton").hidden = false;
        }
        initializeAdminCardViewMode();
        window.addEventListener("pageshow", (event) => {
          if (!event.persisted) return;
          adminAuthNavigationPending = false;
          const retry = document.getElementById("adminAuthRetryBtn");
          if (retry) retry.disabled = false;
        });
        window.addEventListener("offline", handleAdminNetworkOffline);
        window.addEventListener("online", handleAdminNetworkRestored);
        void flushPendingAdminAuthDiagnostics();
        const retryBtn = document.getElementById("adminAuthRetryBtn");
        const refreshBtn = document.getElementById("adminAuthRefreshBtn");
        const closeBtn = document.getElementById("adminAuthCloseBtn");
        if (retryBtn) {
          retryBtn.addEventListener("click", () => {
            if (retryBtn.dataset.retrySession === "true") {
              void retryAdminSessionFromOverlay();
              return;
            }
            if (
              retryBtn.dataset.retryCallback === "true" &&
              hasRetryableAdminAuthCallback()
            ) {
              if (adminBrowserIsOffline()) {
                setAdminNetworkRecoveryPending("authCallback");
                showAdminAuthOverlay(
                  getAdminAuthErrorMessage("ADMIN_NETWORK_OFFLINE"),
                  true,
                  false,
                  true,
                  true,
                );
                return;
              }
              window.location.reload();
              return;
            }
            startAdminAuth(true);
          });
        }
        if (refreshBtn) {
          refreshBtn.addEventListener("click", () => {
            if (adminPersistentSessionChangePending) { window.location.reload(); return; }
            void refreshAdminOrdersFromOverlay();
          });
        }
        if (closeBtn) {
          closeBtn.addEventListener("click", hideAdminAuthOverlay);
        }
        document
          .getElementById("admin-customer-search")
          ?.addEventListener("input", handleAdminCustomerSearchInput);
        document
          .getElementById("admin-customer-search")
          ?.addEventListener("keydown", handleAdminCustomerSearchKeydown);
        document
          .getElementById("admin-customer-search-confirm")
          ?.addEventListener("click", handleAdminCustomerSearchConfirm);
        document
          .getElementById("new-sender-same-as-recipient")
          ?.addEventListener("change", handleNewOrderSameAsRecipientChange);
        document
          .getElementById("new-sender-name")
          ?.addEventListener("input", handleNewOrderSenderNameInput);
        document
          .getElementById("new-sender-name")
          ?.addEventListener("blur", autofillHistoricalBuyerPhone);
        document
          .getElementById("new-sender-phone")
          ?.addEventListener("input", handleNewOrderSenderPhoneInput);
        document
          .getElementById("new-name")
          ?.addEventListener("input", syncNewOrderSenderFromRecipient);
        document
          .getElementById("new-phone")
          ?.addEventListener("input", syncNewOrderSenderFromRecipient);
        document
          .getElementById("singleShippingDateInput")
          ?.addEventListener("change", () => {
            if (adminOrderViewHasDraft()) return;
            currentDateFilter = "指定單日";
            adminCurrentPage = 1;
            setActiveFilterButton(
              "dateFilterRow",
              document.querySelector(
                '#dateFilterRow button[onclick^="filterBySingleShippingDate"]',
              ),
            );
            document
              .getElementById("customDateRange")
              ?.classList.remove("active");
            void loadAdminOrdersForCurrentView({ page: 1 });
          });
        const shippingManifestCalendarSeed =
          getShippingManifestCustomCalendarMonthSeed();
        setShippingManifestCustomCalendarMonth(
          shippingManifestCalendarSeed.year,
          shippingManifestCalendarSeed.month,
        );
        renderShippingManifestCustomDateCalendar();

        bindAdminWorkflowEvents();
        updateCurrentWeekFilterButtonLabel();
        renderCustomDateCalendar();
        calculateCardAmount("orderCard1");
        updateStatsCounters();
        handleBatchCheckChange();
        // 記錄 orderCard1 出貨安排初始值
        initShipmentBaseline("orderCard1");
        updateNotifyButton();
        renderProductManagement();

        const isAdminAllowed = await initAdminAuth({ validateWithOrders: true });

        if (isAdminAllowed !== true) {
          window.AdminDiagnostics?.finishFlow?.(window.adminStartupFlow, { outcome: "failure", code: "UNCONFIRMED" });
          return;
        }
        initializeAdminSessionRecovery();

        let initialLoadFinished = false;
        const initialLoadTimer = window.setTimeout(() => {
          if (initialLoadFinished) return;
          showAdminAuthOverlay(
            "讀取訂單時間較久，系統會自動再次嘗試，請稍候。",
            false,
            false,
            false,
            true,
          );
        }, ADMIN_INITIAL_LOAD_SLOW_MS);


        try {
          // The production default is complete in one response. An explicit
          // compatibility override retains the page-first path for rollback.
          const adminOrders = await fetchInitialAdminOrdersWithRecovery({ page: 1 });
          await window.AdminReopen?.filtersReady;

          if (!Array.isArray(adminOrders)) {
            return;
          }

          const renderStartedAt = Date.now();
          const completeWorkspace = adminOrders.adminReadMeta?.serverFiltered !== true;
          if (completeWorkspace) window.AdminDiagnostics?.markFlow?.(window.adminStartupFlow, "full_data");
          adminOrderWorkspaceComplete = completeWorkspace;
          const rendered = renderAdminOrders(adminOrders);

          if (!rendered) {
            adminOrderWorkspaceComplete = false;
            showAdminAuthOverlay(
              "⚠️ 管理員訂單顯示失敗，請按下方重新讀取訂單。",
              false,
              true,
            );
            return;
          }

          updateStatsCounters();
          handleBatchCheckChange();
          updateNotifyButton();
          applyReadOnlyModeToRealOrders();
          adminInitialOrdersReady = true;
          adminOrderWorkspaceComplete = adminOrders.adminReadMeta?.serverFiltered !== true;
          const addTrigger = document.querySelector(".btn-add-order-trigger");
          if (addTrigger) { addTrigger.disabled = false; addTrigger.setAttribute("aria-disabled", "false"); }
          markAdminSessionVerified();
          recordAdminReadBreadcrumb("FETCH_SUCCESS", { requestId: "initial-render", orderCount: adminOrders.length, timing: { renderMs: Date.now() - renderStartedAt } });
          const initialReadStatus = document.getElementById("adminReadStatus");
          if (initialReadStatus) {
            initialReadStatus.className = "gas-test-status";
            initialReadStatus.innerText = "";
            setAdminStatusPanelVisible(false);
          }
          if (!adminAuthBlocksDataLoad) hideAdminAuthOverlay();
          initialLoadFinished = true;
          window.clearTimeout(initialLoadTimer);
          updateAdminRefreshMeta();
          await waitForAdminStartupPaint();
          window.AdminDiagnostics?.markFlow?.(window.adminStartupFlow, "first_usable");
          if (completeWorkspace) window.AdminDiagnostics?.markFlow?.(window.adminStartupFlow, "ui_updated");
          window.AdminDiagnostics?.finishFlow?.(window.adminStartupFlow, { outcome: "success", code: "OK" });
          queueAdminCompleteWorkspaceLoad();
          await reconcilePendingAdminShipment();
          await recoverPendingAdminCreateOrderOnLoad();
          if (!loadPendingAdminCreateRequest() && readAdminCreateDraft()) void openAddOrderModal();
        } catch (error) {
          if (!adminStartupGuardEnabled || adminInitialOrdersReady) throw error;
          if (!adminAuthBlocksDataLoad) {
            showAdminAuthOverlay("尚未取得最新訂單，請重新讀取。",false,true,false,true);
          }
        } finally {
          initialLoadFinished = true;
          window.clearTimeout(initialLoadTimer);
          adminInitialOrderLoadSettled = true;
          if (!adminInitialOrdersReady) {
            window.AdminReopen?.fail();
            window.AdminDiagnostics?.finishFlow?.(window.adminStartupFlow, { outcome: "failure", code: "UNCONFIRMED" });
          }
          if (!adminInitialOrdersReady && !adminAuthBlocksDataLoad) scheduleAdminLiveOrderSync(15000);
        }

      }
      function waitForAdminStartupPaint() {
        // The second frame is after the browser's opportunity to paint the
        // completed DOM. Hidden-tab delay stays part of the measured duration.
        return new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
      }
      // ==========================================
      // ✨ 系統一：訂單狀態 badge/class 同步（由系統自動推導）
      // ==========================================
      function applyCardStatusChange(cardId, newStatus) {
        const card = document.getElementById(cardId);
        if (!card) return;

        card.setAttribute("data-status", newStatus);
        card.classList.remove(
          "status-pending",
          "status-confirmed",
          "status-shipped",
          "status-cancelled",
        );
        let badgeText = "待確認";
        let badgeClass = "state-badge-pending";

        if (newStatus === "待確認") {
          card.classList.add("status-pending");
        } else if (newStatus === "已安排出貨") {
          card.classList.add("status-confirmed");
          badgeText = "已排程";
          badgeClass = "state-badge-confirmed";
        } else if (newStatus === "已寄出") {
          card.classList.add("status-shipped");
          const isBankUnpaid = card.dataset.paymentState === "bank_unpaid";
          badgeText = isBankUnpaid ? "已寄出・未收款" : "已寄出";
          badgeClass = isBankUnpaid
            ? "state-badge-shipped state-badge-unpaid-shipped"
            : "state-badge-shipped";
        } else if (newStatus === "已取消") {
          card.classList.add("status-cancelled");
          badgeText = "已取消";
          badgeClass = "state-badge-cancelled";
        }

        const stateBadge = card.querySelector(".state-badge");
        if (stateBadge) {
          stateBadge.innerText = badgeText;
          stateBadge.className = "state-badge " + badgeClass;
        }
        updateStatsCounters();
        applyCurrentFilter();
        handleBatchCheckChange();
      }

      function deriveOrderStatus(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return "待確認";
        const action = card.dataset.orderAction || "正常";
        const isShipped = card.dataset.shipped === "true";
        const dateSel = card.querySelector(".shipdate-select");
        const hasShipDate = !!(dateSel && dateSel.value);

        if (action === "取消訂單") return "已取消";
        if (isShipped) return "已寄出";
        if (card.dataset.needsReconfirm === "true") return "待確認";
        if (hasShipDate) return "已安排出貨";
        return "待確認";
      }

      function applyDerivedOrderStatus(cardId) {
        applyCardStatusChange(cardId, deriveOrderStatus(cardId));
      }

      // 批次「已寄出」與單筆已寄出可直接寫入已寄出
      function handleCardStatusChange(cardId, newStatus) {
        const card = document.getElementById(cardId);
        if (!card) return;
        if (newStatus === "已寄出") {
          card.dataset.shipped = "true";
          card.dataset.orderAction = "正常";
          card.dataset.needsReconfirm = "false";
        }
        applyCardStatusChange(cardId, newStatus);
        updateOperationMeta(cardId);
      }

      function updateStatusTabBadge(badgeId, count) {
        const badge = document.getElementById(badgeId);
        if (!badge) return;
        const safeCount = Number.isFinite(count) ? count : 0;
        badge.innerText = safeCount > 99 ? "99+" : String(safeCount);
        badge.classList.toggle("active", safeCount > 0);
      }

      function updateStatsCounters() {
        if (adminOrderReadMeta.serverFiltered === true) {
          const counts = adminOrderReadMeta.globalStatusCounts || {};
          ["pending", "confirmed", "shipped", "cancelled"].forEach(name => {
            const el = document.getElementById(`stat-${name}`);
            if (el) el.innerText = Math.max(0, Number(counts[name]) || 0);
          });
          updateStatusTabBadge(
            "statusBadgePending",
            Math.max(0, Number(counts.pending) || 0),
          );
          return;
        }
        const cards = latestAdminOrders.map(buildAdminOrderFilterCard);
        let pending = 0,
          confirmed = 0,
          shipped = 0,
          cancelled = 0;

        cards.forEach((card) => {
          const status = card.getAttribute("data-status") || "待確認";
          if (status === "待確認") pending++;
          else if (status === "已安排出貨") confirmed++;
          else if (status === "已寄出") shipped++;
          else if (status === "已取消") cancelled++;
        });

        const pendingEl = document.getElementById("stat-pending");
        const confirmedEl = document.getElementById("stat-confirmed");
        const shippedEl = document.getElementById("stat-shipped");
        const cancelledEl = document.getElementById("stat-cancelled");
        if (pendingEl) pendingEl.innerText = pending;
        if (confirmedEl) confirmedEl.innerText = confirmed;
        if (shippedEl) shippedEl.innerText = shipped;
        if (cancelledEl) cancelledEl.innerText = cancelled;
        updateStatusTabBadge("statusBadgePending", pending);
      }

      function setActiveFilterButton(rowId, activeButton) {
        const row = document.getElementById(rowId);
        if (!row) return;
        row
          .querySelectorAll("button")
          .forEach((button) => button.classList.remove("active"));
        if (activeButton) activeButton.classList.add("active");
      }

      function getDateParts(dateString) {
        const normalizedDate = normalizeAdminDateValue(dateString);
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalizedDate);
        if (!match) return null;
        return {
          year: Number(match[1]),
          month: Number(match[2]),
          day: Number(match[3]),
        };
      }

      function getCustomCalendarMonthSeed() {
        const start = document.getElementById("customDateStart")?.value || "";
        const startParts = getDateParts(start);
        if (startParts) return startParts;
        return (
          getDateParts(getTaipeiToday()) || {
            year: new Date().getFullYear(),
            month: new Date().getMonth() + 1,
            day: 1,
          }
        );
      }

      let customDateCalendarYear = getCustomCalendarMonthSeed().year;
      let customDateCalendarMonth = getCustomCalendarMonthSeed().month;
      let customDateRangeSelectingEnd = false;

      function setCustomCalendarMonth(year, month) {
        const date = new Date(Date.UTC(year, month - 1, 1));
        customDateCalendarYear = date.getUTCFullYear();
        customDateCalendarMonth = date.getUTCMonth() + 1;
      }

      function getMonthDayCount(year, month) {
        return new Date(Date.UTC(year, month, 0)).getUTCDate();
      }

      function formatAdminDateFromParts(year, month, day) {
        return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }

      function renderCustomDateCalendar() {
        const title = document.getElementById("customDateCalendarTitle");
        const grid = document.getElementById("customDateCalendarGrid");
        if (!title || !grid) return;

        title.innerText = `${customDateCalendarYear}年${customDateCalendarMonth}月`;
        const firstDay = new Date(
          Date.UTC(customDateCalendarYear, customDateCalendarMonth - 1, 1),
        ).getUTCDay();
        const dayCount = getMonthDayCount(
          customDateCalendarYear,
          customDateCalendarMonth,
        );
        const startValue =
          document.getElementById("customDateStart")?.value || "";
        const endValue = document.getElementById("customDateEnd")?.value || "";
        const today = getTaipeiToday();
        const cells = [];

        for (let i = 0; i < firstDay; i++) {
          cells.push(
            '<button type="button" class="range-calendar-day is-empty" tabindex="-1" aria-hidden="true"></button>',
          );
        }

        for (let day = 1; day <= dayCount; day++) {
          const dateValue = formatAdminDateFromParts(
            customDateCalendarYear,
            customDateCalendarMonth,
            day,
          );
          const inRange =
            startValue &&
            endValue &&
            dateValue >= startValue &&
            dateValue <= endValue;
          const classes = ["range-calendar-day"];
          if (dateValue === today) classes.push("is-today");
          if (inRange) classes.push("in-range");
          if (dateValue === startValue) classes.push("range-start");
          if (dateValue === endValue) classes.push("range-end");
          cells.push(
            `<button type="button" class="${classes.join(" ")}" data-date="${dateValue}" onclick="selectCustomDateRangeDay('${dateValue}')" aria-label="${dateValue}"><span>${day}</span></button>`,
          );
        }

        grid.innerHTML = cells.join("");
      }

      function setCustomDateRange(start, end) {
        const startInput = document.getElementById("customDateStart");
        const endInput = document.getElementById("customDateEnd");
        if (!startInput || !endInput) return;
        startInput.value = start || "";
        endInput.value = end || "";
        renderCustomDateCalendar();
      }

      function selectCustomDateRangeDay(dateValue) {
        if (adminOrderViewHasDraft()) return;
        currentDateFilter = "自訂";
        adminCurrentPage = 1;
        document.getElementById("customDateRange")?.classList.add("active");

        const startInput = document.getElementById("customDateStart");
        const endInput = document.getElementById("customDateEnd");
        const start = startInput?.value || "";
        const end = endInput?.value || "";

        if (!start || !customDateRangeSelectingEnd) {
          customDateRangeSelectingEnd = true;
          setCustomDateRange(dateValue, dateValue);
        } else if (dateValue < start) {
          customDateRangeSelectingEnd = false;
          setCustomDateRange(dateValue, start);
        } else {
          customDateRangeSelectingEnd = false;
          setCustomDateRange(start, dateValue);
        }

        void loadAdminOrdersForCurrentView({ page: 1 });
      }

      function moveCustomDateCalendarMonth(offset) {
        setCustomCalendarMonth(
          customDateCalendarYear,
          customDateCalendarMonth + offset,
        );
        renderCustomDateCalendar();
      }

      function syncOrderSearchClear() {
        const clear = document.getElementById('orderSearchClear');
        if (clear) clear.hidden = !document.getElementById('searchBar')?.value;
      }

      function getOrderDropdownDate(order) {
        const status = String(order.orderStatus || '').trim();
        const actual = String(order.actualShippingDate || '').trim();
        const value = status === '已寄出' && actual ? actual : order.expectedShippingDate;
        const date = normalizeAdminDateValue(value || '');
        return date && adminWorkflowIsValidDate(date) ? date : '';
      }

      function buildOrderDropdownDateCounts(orders) {
        const counts = new Map();
        for (const order of orders) {
          if (String(order.orderStatus || '').trim() === '已取消') continue;
          const key = getOrderDropdownDate(order) || '未安排';
          counts.set(key, (counts.get(key) || 0) + 1);
        }
        return counts;
      }

      function getSelectedOrderDropdownDate() {
        if (currentDateFilter === '指定單日') return document.getElementById('singleShippingDateInput')?.value || '全部';
        return currentDateFilter;
      }

      function syncOrderDropdowns(totalCount) {
        syncOrderSearchClear();
        const select = document.getElementById('orderDateSelect');
        if (!select) return;
        const complete = adminOrderWorkspaceComplete && adminOrderReadMeta.serverFiltered !== true;
        for (const id of ['orderDateSelect','orderStatusSelect','orderSourceSelect']) document.getElementById(id).disabled = !complete;
        document.getElementById('orderDropdownHelp').innerText = complete ? '' : '正在載入完整日期與張數，完成後即可篩選。';
        if (!complete) return;
        const selected = getSelectedOrderDropdownDate();
        const counts = buildOrderDropdownDateCounts(latestAdminOrders);
        syncShippingDateOptions(select, counts, selected, {
          all: "全部", pending: "未安排", custom: "自訂", undated: "未安排",
        });
        document.getElementById('orderStatusSelect').value = currentFilterStatus;
        document.getElementById('orderSourceSelect').value = currentNotificationFilter;
        document.getElementById('orderSourceSelect').querySelector('option[value="group"]').hidden = !GROUP_ORDERS_ENABLED;
        document.getElementById('orderFilterResult').innerText = `符合 ${totalCount} 張訂單`;
      }

      function changeOrderDropdown(kind, value) {
        if (adminOrderViewHasDraft() || selectedOrderNos.size > 0) {
          syncOrderDropdowns(getFilteredAdminCards().length);
          setAdminSearchStatus('已保留目前編輯或勾選，請先完成或取消後再切換條件。', true);
          return;
        }
        if (kind === 'status') currentFilterStatus = value;
        if (kind === 'source') currentNotificationFilter = value;
        if (kind === 'date') {
          if (value !== '自訂') customDateRangeSelectingEnd = false;
          currentDateFilter = /^\d{4}-\d{2}-\d{2}$/.test(value) ? '指定單日' : value;
          document.getElementById('singleShippingDateInput').value = currentDateFilter === '指定單日' ? value : '';
          document.getElementById('customDateRange').classList.toggle('active', value === '自訂');
          if (value === '自訂') {
            const seed = getCustomCalendarMonthSeed();
            setCustomCalendarMonth(seed.year, seed.month);
            renderCustomDateCalendar();
          }
        }
        window.clearTimeout(adminOrderSearchTimer);
        adminOrderSearchRequestId += 1;
        void loadAdminOrdersForCurrentView({page:1});
      }

      function isDropdownCardDateMatched(card) {
        if (currentDateFilter === '全部') return true;
        const rawDate = getAdminFilterCardDate(card);
        const date = rawDate && adminWorkflowIsValidDate(rawDate) ? rawDate : '';
        if (currentDateFilter === '未安排') return !date;
        if (!date) return false;
        if (currentDateFilter === '指定單日') return date === document.getElementById('singleShippingDateInput')?.value;
        if (currentDateFilter === '自訂') {
          const start = document.getElementById('customDateStart')?.value || '';
          const end = document.getElementById('customDateEnd')?.value || '';
          return !!(start || end) && (!start || date >= start) && (!end || date <= end);
        }
        return false;
      }

      function filterByStatus(status, btnElement) {
        if (adminOrderViewHasDraft()) return;
        currentFilterStatus = status;
        adminCurrentPage = 1;
        setActiveFilterButton("statusFilterRow", btnElement);
        void loadAdminOrdersForCurrentView({ page: 1 });
      }

      function filterByDateRange(range, btnElement) {
        if (adminOrderViewHasDraft()) return;
        currentDateFilter = range;
        adminCurrentPage = 1;
        setActiveFilterButton("dateFilterRow", btnElement);
        if (range !== "指定單日") {
          const singleInput = document.getElementById(
            "singleShippingDateInput",
          );
          if (singleInput && range !== "今日" && range !== "明天") {
            singleInput.value = "";
          }
        }
        document
          .getElementById("customDateRange")
          ?.classList.toggle("active", range === "自訂");
        if (range === "自訂") {
          const seed = getCustomCalendarMonthSeed();
          setCustomCalendarMonth(seed.year, seed.month);
          renderCustomDateCalendar();
        }
        void loadAdminOrdersForCurrentView({ page: 1 });
      }

      function handleCustomDateRangeChange() {
        if (adminOrderViewHasDraft()) return;
        currentDateFilter = "自訂";
        adminCurrentPage = 1;
        document.getElementById("customDateRange")?.classList.add("active");
        renderCustomDateCalendar();
        void loadAdminOrdersForCurrentView({ page: 1 });
      }

      function filterByNotificationMode(mode, btnElement) {
        if (adminOrderViewHasDraft()) return;
        currentNotificationFilter = mode;
        adminCurrentPage = 1;
        setActiveFilterButton("notificationFilterRow", btnElement);
        void loadAdminOrdersForCurrentView({ page: 1 });
      }

      function getAdminFilterCardDate(card) {
        const status = card.getAttribute("data-status") || "";
        const actualShippingDate = normalizeAdminDateValue(
          card.dataset.actualShippingDate || "",
        );
        const expectedShippingDate = normalizeAdminDateValue(
          card.dataset.expectedShippingDate || "",
        );
        return status === "已寄出" && actualShippingDate
          ? actualShippingDate
          : expectedShippingDate;
      }

      function getAdminFilterCardDateRange(card) {
        const cardDate = getAdminFilterCardDate(card);
        if (adminWorkflowIsValidDate(cardDate) && cardDate) {
          return { start: cardDate, end: cardDate };
        }

        const requestedStartDate = normalizeAdminDateValue(
          card.dataset.requestedShippingStartDate || "",
        );
        const requestedEndDate = normalizeAdminDateValue(
          card.dataset.requestedShippingEndDate || "",
        );
        if (
          requestedStartDate &&
          requestedEndDate &&
          adminWorkflowIsValidDate(requestedStartDate) &&
          adminWorkflowIsValidDate(requestedEndDate)
        ) {
          return { start: requestedStartDate, end: requestedEndDate };
        }

        return null;
      }

      function addDaysToDateString(dateString, days) {
        const normalizedDate = normalizeAdminDateValue(dateString);
        if (!adminWorkflowIsValidDate(normalizedDate) || !normalizedDate) {
          return "";
        }
        const [year, month, day] = normalizedDate.split("-").map(Number);
        const date = new Date(Date.UTC(year, month - 1, day));
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().slice(0, 10);
      }

      function getCurrentWeekRange() {
        const today = getTaipeiToday();
        const [year, month, dateOfMonth] = today.split("-").map(Number);
        const date = new Date(Date.UTC(year, month - 1, dateOfMonth));
        const day = date.getUTCDay() || 7;
        return {
          start: addDaysToDateString(today, 1 - day),
          end: addDaysToDateString(today, 7 - day),
        };
      }

      function getNextWeekRange() {
        const today = getTaipeiToday();
        const [year, month, dateOfMonth] = today.split("-").map(Number);
        const date = new Date(Date.UTC(year, month - 1, dateOfMonth));
        const day = date.getUTCDay() || 7;
        return {
          start: addDaysToDateString(today, 8 - day),
          end: addDaysToDateString(today, 14 - day),
        };
      }

      function isCardDateMatched(card) {
        if (document.getElementById("orderDateSelect")) return isDropdownCardDateMatched(card);
        if (currentDateFilter === "全部") return true;
        const cardRange = getAdminFilterCardDateRange(card);
        if (!cardRange) return false;
        if (currentDateFilter === "今日") {
          const today = getTaipeiToday();
          return cardRange.start <= today && cardRange.end >= today;
        }
        if (currentDateFilter === "明天") {
          const tomorrow = addDaysToDateString(getTaipeiToday(), 1);
          return cardRange.start <= tomorrow && cardRange.end >= tomorrow;
        }
        if (currentDateFilter === "指定單日") {
          const selectedDate = normalizeAdminDateValue(
            document.getElementById("singleShippingDateInput")?.value || "",
          );
          if (!selectedDate) return false;
          return (
            cardRange.start <= selectedDate && cardRange.end >= selectedDate
          );
        }
        if (currentDateFilter === "本週") {
          const range = getCurrentWeekRange();
          return cardRange.start <= range.end && cardRange.end >= range.start;
        }
        if (currentDateFilter === "下週") {
          const range = getNextWeekRange();
          return cardRange.start <= range.end && cardRange.end >= range.start;
        }
        if (currentDateFilter === "自訂") {
          const start = document.getElementById("customDateStart")?.value || "";
          const end = document.getElementById("customDateEnd")?.value || "";
          if (start && cardRange.end < start) return false;
          if (end && cardRange.start > end) return false;
          return !!(start || end);
        }
        return true;
      }

      function isNoticeWorkCard(card) {
        // 已取消訂單的取消通知會在取消當下處理；即使歷史資料殘留舊的
        // 異動欄位或失敗任務，也不應再被當成通知操作入口。
        if (String(card.dataset.status || "").trim() === "已取消") {
          return false;
        }

        const notificationStatus = String(
          card.dataset.notificationStatus || "",
        ).trim();
        const lastNotificationType = String(
          card.dataset.lastNotificationType || "",
        ).trim();
        const canLineNotify = card.dataset.canLineNotify === "true";
        const pendingFields = String(
          card.dataset.pendingNoticeFields || "",
        ).trim();

        // 管理員新增、沒有 LINE 的訂單不需要補發「下單通知」；卡片只保留
        // 通知事件提示，不提供電話確認按鈕。
        if (
          notificationStatus === "manual_required" &&
          lastNotificationType === "order_confirmation" &&
          !canLineNotify &&
          pendingFields === ""
        ) {
          return false;
        }
        return (
          isOpenNotificationStatus(notificationStatus) || pendingFields !== ""
        );
      }

      function isCardStatusMatched(card) {
        if (document.getElementById("orderStatusSelect") && currentFilterStatus === "全部" && card.dataset.status === "已取消") return false;
        if (currentFilterStatus === "全部") return true;
        if (currentFilterStatus === "待通知") return isNoticeWorkCard(card);
        return (
          (card.getAttribute("data-status") || "待確認") === currentFilterStatus
        );
      }

      function isNotificationModeMatched(card) {
        if (currentNotificationFilter === "全部") return true;
        if (currentNotificationFilter === "group") {
          return GROUP_ORDERS_ENABLED && !!String(card.dataset.groupOrderId || "").trim();
        }
        const canLineNotify = card.dataset.canLineNotify === "true";
        return currentNotificationFilter === "line"
          ? canLineNotify
          : !canLineNotify;
      }

      function compareText(a, b) {
        return String(a || "").localeCompare(String(b || ""), "zh-Hant");
      }

      function compareByDateAsc(a, b, getter) {
        const aDate = getter(a);
        const bDate = getter(b);
        if (aDate && bDate && aDate !== bDate) return aDate < bDate ? -1 : 1;
        if (aDate && !bDate) return -1;
        if (!aDate && bDate) return 1;
        return compareText(a.dataset.orderNo, b.dataset.orderNo);
      }

      function compareByDateDesc(a, b, getter) {
        return compareByDateAsc(b, a, getter);
      }

      function getNoticeSortPriority(card) {
        const notificationStatus = String(
          card.dataset.notificationStatus || "",
        ).trim();
        const canLineNotify = card.dataset.canLineNotify === "true";
        if (!canLineNotify) return 0;
        if (notificationStatus === "review_required") return 1;
        if (notificationStatus === "failed") return 2;
        return 3;
      }

      function getRequestedShippingSortOrder(card) {
        const sortOrder = Number(card.dataset.requestedShippingSortOrder);
        return Number.isFinite(sortOrder) && sortOrder > 0
          ? sortOrder
          : Number.POSITIVE_INFINITY;
      }

      function sortAdminCardsForCurrentStatus(cards) {
        return cards.slice().sort((a, b) => {
          if (currentFilterStatus === "已安排出貨") {
            return compareByDateAsc(
              a,
              b,
              (card) => card.dataset.expectedShippingDate || "",
            );
          }
          if (currentFilterStatus === "待確認") {
            const aSortOrder = getRequestedShippingSortOrder(a);
            const bSortOrder = getRequestedShippingSortOrder(b);
            if (aSortOrder !== bSortOrder) return aSortOrder - bSortOrder;
            const aTime = parseAdminSortTime(a.dataset.createdAt);
            const bTime = parseAdminSortTime(b.dataset.createdAt);
            if (aTime !== bTime) return bTime - aTime;
            return compareText(a.dataset.orderNo, b.dataset.orderNo);
          }
          if (currentFilterStatus === "待通知") {
            const aPriority = getNoticeSortPriority(a);
            const bPriority = getNoticeSortPriority(b);
            if (aPriority !== bPriority) return aPriority - bPriority;
            const aTime = parseAdminSortTime(
              a.dataset.lastUpdatedAt || a.dataset.createdAt,
            );
            const bTime = parseAdminSortTime(
              b.dataset.lastUpdatedAt || b.dataset.createdAt,
            );
            if (aTime !== bTime) return bTime - aTime;
            return compareText(a.dataset.orderNo, b.dataset.orderNo);
          }
          if (currentFilterStatus === "已寄出") {
            return compareByDateDesc(
              a,
              b,
              (card) => card.dataset.actualShippingDate || "",
            );
          }
          return 0;
        });
      }

      function getFilteredAdminCards() {
        if (adminOrderReadMeta.serverFiltered === true) {
          return latestAdminOrders.map(buildAdminOrderFilterCard);
        }
        const keyword = String(
          document.getElementById("searchBar")?.value ?? "",
        )
          .trim()
          .toLowerCase();
        const filteredCards = latestAdminOrders
          .map(buildAdminOrderFilterCard)
          .filter((card) => {
          const searchMatch =
            !keyword || String(card.dataset.searchText || "").includes(keyword);
          return (
            isCardStatusMatched(card) &&
            isCardDateMatched(card) &&
            isNotificationModeMatched(card) &&
            searchMatch
          );
        });
        return sortAdminCardsForCurrentStatus(filteredCards);
      }

      function moveAdminPageToOrder(orderNo) {
        const normalizedOrderNo = String(orderNo || "").trim();
        if (!normalizedOrderNo) return false;
        const index = getFilteredAdminCards().findIndex(
          (card) => card.dataset.orderNo === normalizedOrderNo,
        );
        if (index < 0) return false;
        if (adminOrderReadMeta.serverFiltered === true) return true;
        adminCurrentPage = Math.floor(index / ADMIN_ORDERS_PER_PAGE) + 1;
        return true;
      }

      function updateAdminPagination(totalCount) {
        const totalPages = Math.max(
          1,
          Math.ceil(totalCount / ADMIN_ORDERS_PER_PAGE),
        );
        if (adminOrderReadMeta.serverFiltered !== true) {
          adminOrderReadMeta.totalCount = totalCount;
          adminOrderReadMeta.totalPages = totalPages;
        }
        adminCurrentPage = Math.min(Math.max(adminCurrentPage, 1), totalPages);
        const startIndex = totalCount
          ? (adminCurrentPage - 1) * ADMIN_ORDERS_PER_PAGE + 1
          : 0;
        const endIndex = totalCount
          ? Math.min(adminCurrentPage * ADMIN_ORDERS_PER_PAGE, totalCount)
          : 0;

        [
          {
            paginationId: "adminPagination",
            infoId: "adminPaginationInfo",
            prevButtonId: "adminPrevPageBtn",
            nextButtonId: "adminNextPageBtn",
          },
          {
            paginationId: "adminPaginationBottom",
            infoId: "adminPaginationInfoBottom",
            prevButtonId: "adminPrevPageBtnBottom",
            nextButtonId: "adminNextPageBtnBottom",
          },
        ].forEach((controls) => {
          const pagination = document.getElementById(controls.paginationId);
          const info = document.getElementById(controls.infoId);
          const prevButton = document.getElementById(controls.prevButtonId);
          const nextButton = document.getElementById(controls.nextButtonId);
          if (!pagination || !info || !prevButton || !nextButton) return;
          pagination.hidden = totalCount <= ADMIN_ORDERS_PER_PAGE;
          info.innerText = `第 ${startIndex}-${endIndex} 張／共 ${totalCount} 張`;
          prevButton.disabled = adminBatchProcessing || adminCurrentPage <= 1;
          nextButton.disabled =
            adminBatchProcessing || adminCurrentPage >= totalPages;
        });
      }

      function getAdminPageSlice(items, page, pageSize) {
        const source = Array.isArray(items) ? items : [];
        const safePage = Math.max(Number(page) || 1, 1);
        const safePageSize = Math.max(Number(pageSize) || 1, 1);
        const start = (safePage - 1) * safePageSize;
        return source.slice(start, start + safePageSize);
      }

      function applyCurrentFilter() {
        const cardsContainer = document.getElementById("cards-container");
        if (!cardsContainer) return false;
        const matchedCards = getFilteredAdminCards();
        const serverFiltered = adminOrderReadMeta.serverFiltered === true;
        const totalCount = serverFiltered
          ? adminOrderReadMeta.totalCount
          : matchedCards.length;
        const totalPages = serverFiltered
          ? adminOrderReadMeta.totalPages
          : Math.max(
              1,
              Math.ceil(matchedCards.length / ADMIN_ORDERS_PER_PAGE),
            );
        adminCurrentPage = Math.min(Math.max(adminCurrentPage, 1), totalPages);
        const pageCards = serverFiltered
          ? matchedCards
          : getAdminPageSlice(
              matchedCards,
              adminCurrentPage,
              ADMIN_ORDERS_PER_PAGE,
            );
        cardsContainer.innerHTML = pageCards.length
          ? pageCards
              .map((card) => buildAdminOrderCardHtml(card.order))
              .join("")
          : `<div class="status-msg">目前沒有符合條件的訂單</div>`;
        syncAdminCardViewControls();
        if (typeof syncOrderDropdowns === "function") syncOrderDropdowns(totalCount);
        updateAdminPagination(totalCount);
        cleanupSelectedOrderNos(true);
        syncBatchSelectionUi();
        applyReadOnlyModeToRealOrders();
        renderShippingManifest();
        return true;
      }

      // ==========================================
      // 🔴 系統二：付款 badge 同步（確認後才寫入，此處只重算金額）
      // ==========================================
      function handleCardPaymentChange(cardId, paymentValue) {
        markShipmentDirty(cardId);
      }

      function applyCardPaymentChange(cardId, paymentValue) {
        const card = document.getElementById(cardId);
        if (!card) return;
        const badge = card.querySelector(".payment-badge");
        if (!badge) return;
        const paymentState = getPaymentStateDefinition(paymentValue)
          ? paymentValue
          : resolvePaymentStateFromStoredPair(paymentValue, paymentValue);
        badge.classList.remove("pay-success", "pay-danger", "pay-neutral");
        badge.innerText =
          getPaymentLabelFromState(paymentState) || "付款資料待確認";
        badge.classList.add(getPaymentClassFromState(paymentState));
        calculateCardAmount(cardId);
      }

      // ==========================================
      // 💰 系統三：全自動金額重新計算引擎（3的倍數免運 & 貨到付款手續費）
      // ==========================================
      function calculateCardAmount(cardId) {
        const card = document.getElementById(cardId);
        if (!card || !adminProductsReady) return;

        const isEditing =
          card.querySelector(".product-container-view").style.display ===
          "none";
        const items = [];

        if (!isEditing) {
          const productItems = card.querySelectorAll(
            ".product-container-view .product-item",
          );
          productItems.forEach((item) => {
            const specText = item.querySelector("span").innerText.trim();
            const qtyText = item.querySelector(".qty-val").innerText.trim();
            items.push({
              productCode: item.dataset.productCode || specText,
              qty: parseInt(qtyText || 0, 10),
            });
          });
        } else {
          const rows = card.querySelectorAll(
            ".product-edit-list .product-edit-row",
          );
          rows.forEach((row) => {
            const specSelect = row.querySelector(".edit-select").value;
            const qtyInput = row.querySelector(".edit-qty").value;
            items.push({
              productCode: specSelect,
              qty: parseInt(qtyInput || 0, 10),
            });
          });
        }

        const paymentSelect = card.querySelector(".payment-select");
        const paymentBadge = card.querySelector(".payment-badge");
        const paymentValue = paymentSelect
          ? paymentSelect.value
          : paymentBadge?.innerText.trim().includes("貨到付款")
            ? "貨到付款"
            : paymentBadge?.innerText.trim() || "";
        const paymentMethod =
          getPaymentStateDefinition(paymentValue)?.paymentMethod ||
          paymentValue;
        const discountAmount = normalizeMoney(card.dataset.discountAmount || 0);
        const recipientAddress =
          card.querySelector(".address")?.innerText.trim() || "";
        const amount = calculateOrderAmount(
          items,
          paymentMethod,
          discountAmount,
          recipientAddress,
        );
        if (!amount.valid) return;
        updateDiscountDisplay(card, amount.originalTotal, amount.finalTotal);
      }

      // ==========================================
      // 🛠️ 系統三：出貨安排異動偵測與確認儲存
      // ==========================================

      // 儲存各卡片的出貨安排基準值（初始或上次儲存後的值）
      const shipmentBaseline = {};
      // 暫存待確認的目標值
      let pendingShipmentCardId = null;
      let pendingShipmentMode = "update";

      function initShipmentBaseline(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        const dateSel = card.querySelector(".shipdate-select");
        const paymentSel = card.querySelector(".payment-select");
        const actionSel = card.querySelector(".order-action-select");
        card.dataset.orderAction = actionSel ? actionSel.value : "正常";
        if (!card.dataset.shipped) card.dataset.shipped = "false";
        shipmentBaseline[cardId] = {
          date: dateSel ? dateSel.value : "",
          payment: paymentSel ? paymentSel.value : "",
          action: actionSel ? actionSel.value : "正常",
        };
        applyDerivedOrderStatus(cardId);
        renderNoticePrompt(card);
        updateShipmentActionButtons(cardId);
      }

      function getShipmentValues(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return { date: "", payment: "", action: "正常" };
        const dateSel = card.querySelector(".shipdate-select");
        const paymentSel = card.querySelector(".payment-select");
        const actionSel = card.querySelector(".order-action-select");
        return {
          date: dateSel ? dateSel.value : "",
          payment: paymentSel ? paymentSel.value : "",
          action: actionSel ? actionSel.value : "正常",
        };
      }

      function refreshShipmentDirtyState(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return false;
        const baseline = shipmentBaseline[cardId] || {};
        const current = getShipmentValues(cardId);
        const isDirty =
          current.date !== (baseline.date || "") ||
          current.payment !== (baseline.payment || "") ||
          current.action !== (baseline.action || "正常");

        const hint = card.querySelector(".shipment-dirty-hint");
        const btn = card.querySelector(
          ".btn-save-shipment:not(.btn-mark-shipped)",
        );
        if (hint) hint.style.display = isDirty ? "block" : "none";
        if (btn) btn.style.display = isDirty ? "inline-block" : "none";
        updateShipmentActionButtons(cardId);
        return isDirty;
      }

      function updateShipmentActionButtons(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        const shippedBtn = card.querySelector(".btn-mark-shipped");
        if (!shippedBtn) return;
        const canMarkShipped =
          card.getAttribute("data-status") === "已安排出貨" &&
          card.dataset.orderAction !== "取消訂單";
        shippedBtn.style.display = canMarkShipped ? "inline-block" : "none";
      }

      function showAutosaveMessage(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        const msg = card.querySelector(".autosave-msg");
        if (!msg) return;
        msg.classList.add("show");
        window.clearTimeout(card._autosaveTimer);
        card._autosaveTimer = window.setTimeout(() => {
          msg.classList.remove("show");
        }, 2000);
      }

      function autoSaveShipment(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        if (!refreshShipmentDirtyState(cardId)) {
          showAutosaveMessage(cardId);
          return;
        }

        const baseline = shipmentBaseline[cardId] || {};
        const current = getShipmentValues(cardId);
        const wasArranged =
          card.getAttribute("data-status") === "已安排出貨" ||
          card.dataset.needsReconfirm === "true";
        const changedNoticeFields = [];
        const newPayment = current.payment || "";
        const newAction = current.action || "正常";

        card.dataset.orderAction = newAction;
        if (newAction === "取消訂單") {
          card.dataset.shipped = "false";
        }
        if (newPayment) applyCardPaymentChange(cardId, newPayment);
        applyDerivedOrderStatus(cardId);

        if (
          newAction !== "取消訂單" &&
          current.date !== (baseline.date || "")
        ) {
          changedNoticeFields.push("出貨日期");
        }

        initShipmentBaseline(cardId);
        registerOrderModification(cardId, changedNoticeFields, { wasArranged });
        refreshShipmentDirtyState(cardId);
        showAutosaveMessage(cardId);
      }

      function markShipmentDirty(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        refreshShipmentDirtyState(cardId);
        // 隱藏上次成功訊息
        const successMsg = card.querySelector(".shipment-success-msg");
        if (successMsg) successMsg.style.display = "none";
      }

      function confirmSaveShipment(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        if (!refreshShipmentDirtyState(cardId)) {
          alert("出貨安排沒有變更。");
          return;
        }

        const baseline = shipmentBaseline[cardId] || {};
        const nameEl = card.querySelector(".name");

        const current = getShipmentValues(cardId);
        const newDate = current.date || "尚未設定";
        const newPayment = current.payment || "—";
        const newAction = current.action || "正常";
        const customerName = nameEl ? nameEl.innerText.trim() : "客戶";

        const oldDate = baseline.date || "尚未設定";
        const oldPayment = getPaymentLabelFromState(baseline.payment) || "—";
        const oldAction = baseline.action || "正常";
        const newPaymentLabel = getPaymentLabelFromState(newPayment) || "—";

        const modalTitle = document.querySelector("#shipmentConfirmModal h3");
        const cancelBtn = document.querySelector(
          "#shipmentConfirmModal .btn-modal-cancel",
        );
        const submitBtn = document.querySelector(
          "#shipmentConfirmModal .btn-modal-submit",
        );

        if (newAction === "取消訂單") {
          pendingShipmentMode = "cancel";
          if (modalTitle) modalTitle.innerText = "確認取消訂單？";
          if (cancelBtn) cancelBtn.innerText = "返回";
          if (submitBtn) submitBtn.innerText = "確認取消";
          document.getElementById("shipmentConfirmBody").innerHTML = `
            <div style="margin-bottom:8px;"><b>客戶：</b>${customerName}</div>
            <div style="line-height:1.9;">
              取消後：<br>
              • 不列入出貨排程<br>
              • 不列入出貨統計<br>
              • 不可批次已寄出<br>
              • 狀態將改為已取消
            </div>
          `;
        } else {
          pendingShipmentMode = "update";
          if (modalTitle) modalTitle.innerText = "確認更新出貨安排？";
          if (cancelBtn) cancelBtn.innerText = "取消";
          if (submitBtn) submitBtn.innerText = "確認更新";
          document.getElementById("shipmentConfirmBody").innerHTML = `
            <div style="margin-bottom:8px;"><b>客戶：</b>${customerName}</div>
            <div style="margin-top:10px;"><b>出貨日期：</b><br>${oldDate}<br>↓<br><b style="color:#4f7f63">${newDate}</b></div>
            <div style="margin-top:10px;"><b>付款狀態：</b><br>${oldPayment}<br>↓<br><b style="color:#4f7f63">${newPaymentLabel}</b></div>
            <div style="margin-top:10px;"><b>訂單處理：</b><br>${oldAction}<br>↓<br><b style="color:#4f7f63">${newAction}</b></div>
            <div style="margin-top:12px; font-size:13px; color:#b45309; background:#fef9c3; padding:8px 10px; border-radius:8px;">
              ⚠️ 此操作可能影響出貨排程與通知內容。
            </div>
          `;
        }

        pendingShipmentCardId = cardId;
        document.getElementById("shipmentConfirmModal").classList.add("open");
        document.body.style.overflow = "hidden";
      }

      function closeShipmentConfirm() {
        document
          .getElementById("shipmentConfirmModal")
          .classList.remove("open");
        document.body.style.overflow = "";
        pendingShipmentCardId = null;
        pendingShipmentMode = "update";
      }

      function applyShipmentSave() {
        const cardId = pendingShipmentCardId;
        const saveMode = pendingShipmentMode;
        closeShipmentConfirm();
        if (!cardId) return;

        const card = document.getElementById(cardId);
        if (!card) return;

        const paymentSel = card.querySelector(".payment-select");
        const actionSel = card.querySelector(".order-action-select");
        const baseline = shipmentBaseline[cardId] || {};
        const current = getShipmentValues(cardId);
        const wasArranged =
          card.getAttribute("data-status") === "已安排出貨" ||
          card.dataset.needsReconfirm === "true";
        const changedNoticeFields = [];

        const newPayment = paymentSel ? paymentSel.value : "";
        const newAction = actionSel ? actionSel.value : "正常";

        card.dataset.orderAction = newAction;
        if (newAction === "取消訂單") {
          card.dataset.shipped = "false";
        }
        if (newPayment) applyCardPaymentChange(cardId, newPayment);
        applyDerivedOrderStatus(cardId);

        if (saveMode !== "cancel" && current.date !== (baseline.date || "")) {
          changedNoticeFields.push("出貨日期");
        }

        // 更新基準值
        initShipmentBaseline(cardId);
        registerOrderModification(cardId, changedNoticeFields, { wasArranged });

        // 隱藏提示與按鈕
        const hint = card.querySelector(".shipment-dirty-hint");
        const btn = card.querySelector(
          ".btn-save-shipment:not(.btn-mark-shipped)",
        );
        if (hint) hint.style.display = "none";
        if (btn) btn.style.display = "none";

        // 顯示成功訊息，3 秒後消失
        const successMsg = card.querySelector(".shipment-success-msg");
        if (successMsg) {
          successMsg.style.display = "block";
          setTimeout(() => {
            successMsg.style.display = "none";
          }, 3000);
        }
      }

      function markSingleOrderShipped(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        if (card.getAttribute("data-status") !== "已安排出貨") {
          alert("只有已安排出貨的訂單可以標記為已寄出。");
          return;
        }
        if (!confirm("確認將此訂單標記為已寄出？")) return;
        handleCardStatusChange(cardId, "已寄出");
        if (!shipmentBaseline[cardId]) initShipmentBaseline(cardId);
        refreshShipmentDirtyState(cardId);
      }

      // showActionArea / hideActionArea 保留為空函式，避免舊呼叫報錯
      function showActionArea(cardId) {}
      function hideActionArea(cardId) {}

      function escapeHtml(value) {
        return String(value ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#039;");
      }

      function buildProductEditRow(spec = "", qty = 1) {
        const selectedProduct =
          getProductByCode(spec) || getDefaultAdminProduct();
        if (!selectedProduct) return "";

        const selectedCode = selectedProduct?.code || "";
        const safeQty = Math.max(parseInt(qty || 1, 10), 1);
        const safeUnitPrice = selectedProduct.price;
        const selectHtml = `<select class="edit-select">${buildAdminProductOptionsHtml(selectedCode)}</select>`;
        return `
          <div class="product-edit-row" data-product-id="${escapeHtml(selectedProduct?.id || "")}" data-product-code="${escapeHtml(selectedCode)}" data-product-name="${escapeHtml(selectedProduct?.name || selectedCode)}" data-unit-price="${safeUnitPrice}">
            ${selectHtml}
            <span style="font-size:16px; font-weight:bold; color:#64748b;">×</span>
            <input type="number" class="edit-qty" value="${safeQty}" min="1">
            <span style="cursor:pointer; font-size:14px; padding:2px 6px; color:#ef4444;" onclick="this.parentElement.remove()">🗑️</span>
          </div>
        `;
      }

      function addNewProductRow(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        const list = card.querySelector(".product-edit-list");
        if (list) list.insertAdjacentHTML("beforeend", buildProductEditRow());
      }

      function getProductEditWrapper(card) {
        const list = card.querySelector(".product-edit-list");
        return list ? list.parentElement : null;
      }

      function readProductItemsFromView(card) {
        return [
          ...card.querySelectorAll(".product-container-view .product-item"),
        ].map((item) => ({
          productId: item.dataset.productId || "",
          productCode:
            item.dataset.productCode ||
            item.querySelector("span")?.innerText.trim() ||
            "",
          productName:
            item.dataset.productName ||
            item.querySelector("span")?.innerText.trim() ||
            "",
          spec: item.querySelector("span")?.innerText.trim() || "",
          qty: String(
            Math.max(
              parseInt(
                item.querySelector(".qty-val")?.innerText.trim() || 1,
                10,
              ),
              1,
            ),
          ),
        }));
      }

      function readProductItemsFromRows(rows) {
        return [...rows].map((row) => {
          const spec = row.querySelector(".edit-select")?.value || "";
          const item = normalizeOrderItem({
            productCode: spec,
            qty: row.querySelector(".edit-qty")?.value || 1,
          });

          return item
            ? {
                ...item,
                spec: item.productCode,
                qty: String(item.qty),
              }
            : null;
        });
      }

      function productSpecsSignature(items) {
        return items.map((item) => item.spec).join("|");
      }

      function productQtySignature(items) {
        return items.map((item) => item.qty).join("|");
      }

      function captureCustomerEditSnapshot(card) {
        const productItems = readProductItemsFromView(card);
        return {
          customerHtml:
            card.querySelector(".customer-info-group")?.innerHTML || "",
          noteHtml: card.querySelector(".order-note")?.innerHTML || "",
          noteDisplay: card.querySelector(".order-note")?.style.display || "",
          noteWidth: card.querySelector(".order-note")?.style.width || "",
          productViewHtml:
            card.querySelector(".product-container-view")?.innerHTML || "",
          name: card.querySelector(".name")?.innerText.trim() || "",
          phone: card.querySelector(".phone")?.innerText.trim() || "",
          address: card.querySelector(".address")?.innerText.trim() || "",
          productSpecs: productSpecsSignature(productItems),
          productQtys: productQtySignature(productItems),
          discountAmount: card.dataset.discountAmount || "0",
          discountReason: card.dataset.discountReason || "",
        };
      }

      function setCustomerEditButtons(card, isEditing) {
        const mainBtn = card.querySelector(".edit-main-btn");
        const backBtn = card.querySelector(".edit-back-btn");
        if (mainBtn) {
          mainBtn.innerText = "✏️ 修改資料";
          mainBtn.classList.toggle("is-saving", isEditing);
          mainBtn.style.display = isEditing ? "none" : "inline-flex";
        }
        if (backBtn) backBtn.style.display = "none";
      }

      function removeEditModeFooter(card) {
        const footer = card.querySelector(".edit-mode-actions");
        if (footer) footer.remove();
      }

      function enterCustomerEditMode(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        ensureAdminCardExpandedForEditing(card);
        card._customerEditSnapshot = captureCustomerEditSnapshot(card);

        const name = card.querySelector(".name")?.innerText.trim() || "";
        const phone = card.querySelector(".phone")?.innerText.trim() || "";
        const address = card.querySelector(".address")?.innerText.trim() || "";
        const note = card.querySelector(".order-note")?.innerText.trim() || "";
        const discountAmount = card.dataset.discountAmount || "0";
        const discountReason = card.dataset.discountReason || "";
        const adminNote =
          card.querySelector(".admin-note-display")?.innerText.trim() || "";
        const customerGroup = card.querySelector(".customer-info-group");
        const productView = card.querySelector(".product-container-view");
        const productEditWrapper = getProductEditWrapper(card);
        const productEditList = card.querySelector(".product-edit-list");

        if (customerGroup) {
          customerGroup.innerHTML = `
            <div class="edit-mode-panel">
              <div class="edit-field-row">
                <label>收件人</label>
                <input class="edit-input edit-customer-name" value="${escapeHtml(name)}" placeholder="收件人姓名">
              </div>
              <div class="edit-field-row">
                <label>電話</label>
                <input class="edit-input edit-customer-phone" value="${escapeHtml(phone)}" placeholder="聯絡電話">
              </div>
              <div class="edit-field-row">
                <label>地址</label>
                <input class="edit-input edit-customer-address" value="${escapeHtml(address)}" placeholder="收件地址">
              </div>
              <div class="edit-field-row">
                <label>優惠金額</label>
                <input type="number" class="edit-input edit-discount-amount" min="0" value="${escapeHtml(discountAmount)}" placeholder="0">
              </div>
              <div class="edit-field-row">
                <label>優惠原因</label>
                <input class="edit-input edit-discount-reason" value="${escapeHtml(discountReason)}" placeholder="例如：熟客免運">
              </div>
              <div class="edit-field-row">
  <label>管理備註</label>
  <textarea class="edit-textarea edit-admin-note">
${adminNote}
  </textarea>
</div>
            </div>
          `;
        }

        const noteEl = card.querySelector(".order-note");
        if (noteEl) {
          noteEl.innerHTML = `<textarea class="edit-textarea edit-customer-note" placeholder="備註欄位">${escapeHtml(note)}</textarea>`;
          noteEl.style.display = "block";
          noteEl.style.width = "100%";
        }

        if (productEditList) {
          productEditList.innerHTML = "";
          const productItems = productView
            ? productView.querySelectorAll(".product-item")
            : [];
          productItems.forEach((item) => {
            const spec = item.querySelector("span")?.innerText.trim() || "14A";
            const qty = item.querySelector(".qty-val")?.innerText.trim() || "1";
            productEditList.insertAdjacentHTML(
              "beforeend",
              buildProductEditRow(spec, qty),
            );
          });
          if (!productEditList.children.length) {
            productEditList.insertAdjacentHTML(
              "beforeend",
              buildProductEditRow(),
            );
          }
        }
        if (productView) productView.style.display = "none";
        if (productEditWrapper) productEditWrapper.style.display = "block";
        if (card.dataset.groupOrderId && productEditList) {
          const addProductButton = productEditWrapper?.querySelector(
            ".btn-add-product",
          );
          if (addProductButton) addProductButton.style.display = "none";
          productEditList
            .querySelectorAll("select, input")
            .forEach((control) => { control.disabled = true; });
          productEditList
            .querySelectorAll('[onclick*="remove"]')
            .forEach((control) => { control.style.display = "none"; });
          productEditList.insertAdjacentHTML(
            "beforeend",
            '<div class="group-order-meta">團體子單商品由母單控管；此處仍可修改收件資料、備註與優惠。</div>',
          );
        }
        removeEditModeFooter(card);
        const productSection = card.querySelector(".product-section");
        if (productSection) {
          productSection.insertAdjacentHTML(
            "beforeend",
            `<div class="edit-mode-actions">
              <button type="button" class="btn-edit-cancel" onclick="exitEditMode('${cardId}')">取消</button>
              <button type="button" class="btn-edit-save" onclick="saveCustomerData('${cardId}')">儲存</button>
            </div>`,
          );
        }

        card.dataset.customerEditing = "true";
        setCustomerEditButtons(card, true);
      }

      function saveCustomerData(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;

        const snapshot =
          card._customerEditSnapshot || captureCustomerEditSnapshot(card);
        const wasArranged =
          card.getAttribute("data-status") === "已安排出貨" ||
          card.dataset.needsReconfirm === "true";
        const name =
          card.querySelector(".edit-customer-name")?.value.trim() || "";
        const phone =
          card.querySelector(".edit-customer-phone")?.value.trim() || "";
        const address =
          card.querySelector(".edit-customer-address")?.value.trim() || "";
        const note =
          card.querySelector(".edit-customer-note")?.value.trim() || "";
        const discountAmount = normalizeMoney(
          card.querySelector(".edit-discount-amount")?.value || 0,
        );
        const discountReason =
          card.querySelector(".edit-discount-reason")?.value.trim() || "";
        const productRows = card.querySelectorAll(
          ".product-edit-list .product-edit-row",
        );
        const editedProducts = readProductItemsFromRows(productRows);
        const changedNoticeFields = [];
        const newAdminNote =
          card.querySelector(".edit-admin-note")?.value.trim() || "無";
        if (!name || !phone || !address) {
          alert("請完整填寫收件人姓名、聯絡電話與收件地址。");
          return;
        }
        if (!productRows.length) {
          alert("請至少保留一筆品項。");
          return;
        }
        if (editedProducts.some((item) => !item)) {
          alert("商品目錄中找不到所選 SKU，請重新整理後再試。");
          return;
        }

        if (name !== snapshot.name) changedNoticeFields.push("收件人");
        if (phone !== snapshot.phone) changedNoticeFields.push("收件電話");
        if (address !== snapshot.address) changedNoticeFields.push("收件地址");
        if (productSpecsSignature(editedProducts) !== snapshot.productSpecs) {
          changedNoticeFields.push("商品內容");
        }
        if (productQtySignature(editedProducts) !== snapshot.productQtys) {
          changedNoticeFields.push("商品數量");
        }

        if (changedNoticeFields.length && wasArranged) {
          const productSummary = editedProducts
            .map((item) => `${item.spec} x ${item.qty}`)
            .join("、");
          const diffLines = [];
          if (name !== snapshot.name)
            diffLines.push(`收件人：${snapshot.name || "空白"} → ${name}`);
          if (phone !== snapshot.phone)
            diffLines.push(`收件電話：${snapshot.phone || "空白"} → ${phone}`);
          if (address !== snapshot.address)
            diffLines.push(
              `收件地址：${snapshot.address || "空白"} → ${address}`,
            );
          if (
            productSpecsSignature(editedProducts) !== snapshot.productSpecs ||
            productQtySignature(editedProducts) !== snapshot.productQtys
          ) {
            diffLines.push(`商品：${productSummary || "空白"}`);
          }
          const summary = diffLines.map((line) => `- ${line}`).join("\n");
          const confirmed = confirm(
            `以下重要資料將被修改：\n${summary}\n\n確認儲存這次修改？`,
          );
          if (!confirmed) return;
        }

        const customerGroup = card.querySelector(".customer-info-group");
        if (customerGroup) {
          customerGroup.innerHTML = `
            <div class="name">${escapeHtml(name)}</div>
            <div class="phone">${escapeHtml(phone)}</div>
            <div class="address">${escapeHtml(address)}</div>
          `;
        }
        const adminNoteEl = card.querySelector(".admin-note-display");

        if (adminNoteEl) {
          adminNoteEl.innerText = newAdminNote;
        }
        const noteEl = card.querySelector(".order-note");
        if (noteEl) {
          noteEl.textContent = note || "無備註事項";
          noteEl.style.display = "inline-block";
          noteEl.style.width = "";
        }

        const productView = card.querySelector(".product-container-view");
        const productEditWrapper = getProductEditWrapper(card);
        if (productView) {
          let productHtml = "";
          editedProducts.forEach((item) => {
            const spec = item.spec;
            const qty = item.qty;
            const normalizedItem = normalizeOrderItem({
              productCode: item.productCode || spec,
              qty,
            });
            if (!normalizedItem) return;
            productHtml += `<div class="product-item" data-product-id="${escapeHtml(normalizedItem.productId)}" data-product-code="${escapeHtml(normalizedItem.productCode)}" data-product-name="${escapeHtml(normalizedItem.productName)}" data-unit-price="${normalizedItem.unitPrice}"><span>${escapeHtml(spec)}</span> × <strong class="qty-val">${qty}</strong></div>`;
          });
          productView.innerHTML = productHtml;
          productView.style.display = "flex";
        }
        if (productEditWrapper) productEditWrapper.style.display = "none";
        removeEditModeFooter(card);

        card.dataset.discountAmount = String(discountAmount);
        card.dataset.discountReason = discountReason;
        card.dataset.customerEditing = "false";
        card._customerEditSnapshot = null;
        setCustomerEditButtons(card, false);
        calculateCardAmount(cardId);
        registerOrderModification(cardId, changedNoticeFields, { wasArranged });
        triggerUpdateFeedback(cardId, "✅ 客戶資料已更新");
      }

      function toggleEditMode(cardId) {
        const card = document.getElementById(cardId);
        if (!card) return;
        if (card.dataset.customerEditing === "true") {
          saveCustomerData(cardId);
        } else {
          enterCustomerEditMode(cardId);
        }
      }

      function exitEditMode(cardId) {
        const card = document.getElementById(cardId);
        if (!card || card.dataset.customerEditing !== "true") return;
        const snapshot = card._customerEditSnapshot;
        const customerGroup = card.querySelector(".customer-info-group");
        const noteEl = card.querySelector(".order-note");
        const productView = card.querySelector(".product-container-view");
        const productEditWrapper = getProductEditWrapper(card);

        if (snapshot) {
          if (customerGroup) customerGroup.innerHTML = snapshot.customerHtml;
          if (noteEl) {
            noteEl.innerHTML = snapshot.noteHtml;
            noteEl.style.display = snapshot.noteDisplay;
            noteEl.style.width = snapshot.noteWidth;
          }
          if (productView) {
            productView.innerHTML = snapshot.productViewHtml;
            productView.style.display = "flex";
          }
        }
        if (productEditWrapper) productEditWrapper.style.display = "none";
        removeEditModeFooter(card);
        card.dataset.customerEditing = "false";
        card._customerEditSnapshot = null;
        setCustomerEditButtons(card, false);
        calculateCardAmount(cardId);
      }

      function triggerUpdateFeedback(cardId, message = "✅ 已更新") {
        const card = document.getElementById(cardId);
        if (!card) return;
        const msg = card.querySelector(".status-msg");
        if (!msg) return;
        msg.innerText = message;
        msg.style.display = "block";
        setTimeout(() => {
          msg.innerText = "";
          msg.style.display = "";
        }, 3000);
      }

      // ==========================================
      // 🔗 系統四：全選與批次連動按鈕核心控制區
      // ==========================================
      function getVisibleSelectableCheckboxes() {
        return [
          ...document.querySelectorAll(
            '#cards-container .card[data-readonly="true"][data-order-no] .batch-check[data-order-no]',
          ),
        ]
          .filter(
            (checkbox) => checkbox.closest(".card")?.style.display !== "none",
          )
          .filter((checkbox) => checkbox.dataset.batchEligible === "true");
      }

      function cleanupSelectedOrderNos(requireVisible = true) {
        const selectable = new Set(
          [
            ...document.querySelectorAll(
              '#cards-container .card[data-readonly="true"][data-order-no] .batch-check[data-order-no]',
            ),
          ]
            .filter(
              (checkbox) =>
                checkbox.dataset.batchEligible === "true" &&
                (!requireVisible ||
                  checkbox.closest(".card")?.style.display !== "none"),
            )
            .map((checkbox) => String(checkbox.dataset.orderNo || "").trim())
            .filter(Boolean),
        );
        [...selectedOrderNos].forEach((orderNo) => {
          if (!selectable.has(orderNo)) {
            selectedOrderNos.delete(orderNo);
            unconfirmedNotificationOrderNos.delete(orderNo);
          }
        });
      }

      function getSelectedAdminOrders() {
        return [...selectedOrderNos]
          .map((orderNo) => getLatestAdminOrder(orderNo))
          .filter(Boolean);
      }

      function getBatchOpenNotificationBlockReason(order) {
        // 待處理通知事件只保留為卡片提示，不再限制出貨狀態變更。
        return "";
      }

      function getBatchShippedDisabledReason(order) {
        const expectedShippingDate = String(
          order?.expectedShippingDate || "",
        ).trim();
        if (String(order?.paymentState || "").trim() === "bank_unpaid" &&
            String(order?.orderSource || "").trim() !== "管理端") {
          return "銀行轉帳尚未確認付款，請先改為已付款。";
        }
        if (order?.orderStatus !== "已安排出貨") {
          return "只有已安排出貨的訂單可以批量標記已寄出。";
        }
        if (
          !expectedShippingDate ||
          !adminWorkflowIsValidDate(expectedShippingDate)
        ) {
          return "此訂單尚未設定有效的確定出貨日期。";
        }
        if (String(order?.actualShippingDate || "").trim()) {
          return "此訂單已經有實際寄出日期。";
        }
        return getBatchOpenNotificationBlockReason(order);
      }

      function isBatchShippableOrder(order) {
        const expectedShippingDate = String(
          order?.expectedShippingDate || "",
        ).trim();
        return (
          (String(order?.paymentState || "").trim() !== "bank_unpaid" ||
            String(order?.orderSource || "").trim() === "管理端") &&
          order?.orderStatus === "已安排出貨" &&
          expectedShippingDate !== "" &&
          adminWorkflowIsValidDate(expectedShippingDate) &&
          !String(order?.actualShippingDate || "").trim()
        );
      }

      function setBatchFeedback(message, isError = false) {
        const feedback = document.getElementById("batchActionFeedback");
        if (!feedback) return;
        feedback.innerText = message;
        feedback.classList.toggle("is-error", isError);
      }

      function syncBatchSelectionUi(preserveFeedback = false) {
        const count = selectedOrderNos.size;
        const selectedOrders = getSelectedAdminOrders();
        const allSelectedFound = selectedOrders.length === count;
        const shippedEligible =
          count > 0 &&
          allSelectedFound &&
          selectedOrders.every(isBatchShippableOrder);
        const visibleCheckboxes = getVisibleSelectableCheckboxes();
        updateAdminPagination(
          adminOrderReadMeta.serverFiltered === true
            ? adminOrderReadMeta.totalCount
            : getFilteredAdminCards().length,
        );
        const visibleSelectedCount = visibleCheckboxes.filter((checkbox) =>
          selectedOrderNos.has(String(checkbox.dataset.orderNo || "").trim()),
        ).length;

        document
          .querySelectorAll(".batch-check[data-order-no]")
          .forEach((checkbox) => {
            checkbox.checked =
              checkbox.dataset.batchEligible === "true" &&
              selectedOrderNos.has(
                String(checkbox.dataset.orderNo || "").trim(),
              );
            checkbox.disabled =
              adminBatchProcessing || checkbox.dataset.batchEligible !== "true";
          });

        const selectAll = document.getElementById("global-selectAll");
        if (selectAll) {
          selectAll.disabled =
            adminBatchProcessing || visibleCheckboxes.length === 0;
          selectAll.checked =
            visibleCheckboxes.length > 0 &&
            visibleSelectedCount === visibleCheckboxes.length;
          selectAll.indeterminate =
            visibleSelectedCount > 0 &&
            visibleSelectedCount < visibleCheckboxes.length;
        }

        const countLabel = document.getElementById("selectedOrderCount");
        if (countLabel) countLabel.innerText = `已選 ${count} 張`;

        const batchShippedBtn = document.getElementById("batchShippedBtn");
        if (batchShippedBtn) {
          batchShippedBtn.innerText = adminBatchProcessing
            ? "處理中…"
            : `標記已寄出並通知（${count}）`;
          const pendingShipment = loadPendingAdminShipment();
          if (pendingShipment && !adminBatchProcessing) batchShippedBtn.innerText = "確認寄出結果";
          batchShippedBtn.disabled = adminBatchProcessing || (!pendingShipment && !shippedEligible);
          batchShippedBtn.classList.toggle(
            "enabled",
            !batchShippedBtn.disabled,
          );
        }

        if (adminLegacySendButton) {
          adminLegacySendButton.disabled = true;
        }

        if (!adminBatchProcessing && !preserveFeedback && !loadPendingAdminShipment()) {
          if (!count) {
            setBatchFeedback("");
          } else {
            const reasons = [];
            if (!shippedEligible) {
              reasons.push(
                "已選訂單中包含尚未安排完成或已寄出的訂單，無法批量已寄出。",
              );
            }
            setBatchFeedback(reasons.join("\n"), reasons.length > 0);
          }
        }
      }

      function handleBatchCheckChange() {
        cleanupSelectedOrderNos(true);
        syncBatchSelectionUi();
      }

      document
        .getElementById("global-selectAll")
        .addEventListener("change", function () {
          if (adminBatchProcessing) return;
          getVisibleSelectableCheckboxes().forEach((checkbox) => {
            const orderNo = String(checkbox.dataset.orderNo || "").trim();
            if (!orderNo) return;
            if (this.checked) selectedOrderNos.add(orderNo);
            else {
              selectedOrderNos.delete(orderNo);
              unconfirmedNotificationOrderNos.delete(orderNo);
            }
          });
          syncBatchSelectionUi();
        });

      document
        .getElementById("cards-container")
        .addEventListener("change", (event) => {
          if (
            adminBatchProcessing ||
            !event.target.matches(".batch-check[data-order-no]")
          ) {
            return;
          }
          const orderNo = String(event.target.dataset.orderNo || "").trim();
          if (!orderNo) return;
          if (event.target.checked) selectedOrderNos.add(orderNo);
          else {
            selectedOrderNos.delete(orderNo);
            unconfirmedNotificationOrderNos.delete(orderNo);
          }
          syncBatchSelectionUi();
        });

      async function showCentralAdminDiagnostics(button) {
        const output = document.getElementById("adminDiagnosticsCentral");
        button.disabled = true;
        output.textContent = "正在讀取集中紀錄…";
        try {
          if (!window.AdminDiagnostics) throw new Error("診斷功能尚未載入，請重新整理。");
          output.textContent = await window.AdminDiagnostics.query((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY));
        } catch { output.textContent = "集中紀錄暫時無法讀取；請確認管理員登入與網路。本機紀錄仍保留。"; }
        finally { button.disabled = false; }
      }

      const ADMIN_PENDING_SHIPMENT_KEY = `${ADMIN_STORAGE_NAMESPACE}:pending-shipment-v1`;
      let adminShipmentReconcilePromise = null;
      let adminPendingShipmentMemory = null;
      const ADMIN_SHIPMENT_DIAGNOSTICS_KEY = `${ADMIN_STORAGE_NAMESPACE}:shipment-diagnostics-v1`;
      let adminShipmentDiagnosticsMemory = [];

      function normalizeAdminShipmentDiagnostic(value) {
        const code = String(value?.code || "");
        const allowedCodes = ["OK", "NETWORK_ERROR", "GAS_TIMEOUT", "SHIPMENT_RESPONSE_TIMEOUT",
          "GAS_NON_JSON_RESPONSE", "GAS_AUTH_RESPONSE_INVALID", "ADMIN_SESSION_REQUIRED",
          "SHIPMENT_READBACK_FAILED", "SHIPMENT_READBACK_INVALID", "SHIPMENT_RESPONSE_INVALID",
          "SHIPMENT_RENDER_FAILED", "SHIPMENT_STATE_PENDING", "SHIPMENT_PAUSED",
          "SHIPMENT_BUDGET_EXHAUSTED", "SHIPMENT_STORAGE_FAILED", "SHIPMENT_NOT_COMMITTED", "UNKNOWN_ERROR"];
        allowedCodes.push("ADMIN_BATCH_SHIPPED_BUSY", "BATCH_ORDER_NOT_ELIGIBLE", "INVALID_ADMIN_BATCH_REQUEST",
          "INVALID_ADMIN_BATCH_SIZE", "INVALID_ADMIN_BATCH_ORDER_NO", "BATCH_SHIPPED_WRITE_VERIFY_FAILED",
          "ADMIN_SESSION_VALIDATION_FAILED");
        return {
          at: /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value?.at || "") ? value.at : new Date().toISOString(),
          // This is a frontend-only correlation ID, never a credential or order number.
          operationId: /^ship_\d{10,16}_[a-z0-9]{1,10}$/.test(value?.operationId || "") ? value.operationId : "legacy",
          stage: ["WRITE_REQUEST", "WRITE_RESPONSE", "READBACK_REQUEST", "READBACK_RESPONSE", "RENDER", "RECONCILE"].includes(value?.stage) ? value.stage : "RECONCILE",
          code: allowedCodes.includes(code) || /^HTTP_[45]\d{2}$/.test(code) ? code : "UNKNOWN_ERROR",
          attempt: Math.min(3, Math.max(0, Number(value?.attempt) || 0)),
          elapsedMs: Math.min(600000, Math.max(0, Number(value?.elapsedMs) || 0)),
          httpStatus: Number(value?.httpStatus) >= 100 && Number(value?.httpStatus) <= 599 ? Number(value.httpStatus) : null,
          responseFormat: ["json", "non-json"].includes(value?.responseFormat) ? value.responseFormat : "unknown",
        };
      }

      function readAdminShipmentDiagnostics() {
        try {
          const stored = JSON.parse(localStorage.getItem(ADMIN_SHIPMENT_DIAGNOSTICS_KEY) || "[]");
          if (!adminShipmentDiagnosticsMemory.length && Array.isArray(stored)) adminShipmentDiagnosticsMemory = stored.slice(-40).map(normalizeAdminShipmentDiagnostic);
        } catch {}
        return adminShipmentDiagnosticsMemory.slice();
      }

      function recordAdminShipmentDiagnostic(pending, stage, code, details = {}) {
        // Diagnostics must never break the business operation, even with storage disabled.
        try {
          const record = normalizeAdminShipmentDiagnostic({ ...details,
            operationId: pending?.operationId, stage, code, at: new Date().toISOString() });
          window.AdminDiagnostics?.shipment(record);
          adminShipmentDiagnosticsMemory = [...readAdminShipmentDiagnostics(), record].slice(-40);
          try { localStorage.setItem(ADMIN_SHIPMENT_DIAGNOSTICS_KEY, JSON.stringify(adminShipmentDiagnosticsMemory)); } catch {}
          const panel = document.getElementById("adminShipmentDiagnostics");
          const text = document.getElementById("adminShipmentDiagnosticsText");
          if (text) text.textContent = JSON.stringify(adminShipmentDiagnosticsMemory, null, 2);
          if (panel?.classList && code !== "OK") panel.classList.remove("hidden");
          if (panel?.classList && stage === "RECONCILE" && code === "OK") panel.classList.add("hidden");
          return record;
        } catch { return null; }
      }

      function isRetryableAdminShipmentReadError(code) {
        return ["NETWORK_ERROR", "GAS_TIMEOUT", "GAS_NON_JSON_RESPONSE", "HTTP_404", "HTTP_408", "HTTP_429"].includes(code) || /^HTTP_5\d{2}$/.test(code);
      }

      function loadPendingAdminShipment() {
        if (adminPendingShipmentMemory) return adminPendingShipmentMemory;
        try {
          const value = JSON.parse(sessionStorage.getItem(ADMIN_PENDING_SHIPMENT_KEY) || "null");
          if (Array.isArray(value?.orderNos) && value.orderNos.length > 0 && value.orderNos.length <= 100 &&
              value.orderNos.every(no => typeof no === "string" && no.trim())) return value;
        } catch {}
        return null;
      }

      function clearPendingAdminShipment() {
        adminPendingShipmentMemory = null;
        sessionStorage.removeItem(ADMIN_PENDING_SHIPMENT_KEY);
      }

      function summarizeAdminShipmentResult(orders) {
        const sent = orders.filter(o => o.lastNotificationType === "shipment_notice" && o.notificationStatus === "sent").length;
        const manual = orders.filter(o => o.lastNotificationType === "shipment_notice" && o.notificationStatus === "manual_required").length;
        const failed = orders.filter(o => o.lastNotificationType === "shipment_notice" && o.notificationStatus === "failed").length;
        const queued=orders.filter(o=>o.noticeQueued && o.notificationStatus==="pending_send").length;
        const other = orders.length - sent - manual - failed - queued;
        return `已確認 ${orders.length} 張已寄出；${sent} 張通知成功、${manual} 張需人工通知` +
          (queued ? `、${queued} 張通知已登記，等待背景處理` : "") +
          (failed ? `、${failed} 張通知失敗` : "") +
          (other ? `，${other} 張通知尚待確認。系統不會自動重送通知。` : "。");
      }

      function areAdminShipmentNoticesResolved(orders) {
        return orders.every(order => order.lastNotificationType === "shipment_notice" &&
          (["sent", "manual_required", "failed", "review_required", "skipped"].includes(order.notificationStatus) ||
            (order.notificationStatus==="pending_send" && order.noticeQueued===true)));
      }

      async function reconcilePendingAdminShipment() {
        if (adminShipmentReconcilePromise) return adminShipmentReconcilePromise;
        const pending = loadPendingAdminShipment();
        if (!pending) return true;
        const work = (async () => {
          const startedAt = Date.now(), deadline = startedAt + 45000;
          let lastCode = "SHIPMENT_STATE_PENDING";
          for (const [index, delay] of [0, 2000, 5000].entries()) {
            if (delay) await new Promise(resolve => window.setTimeout(resolve, delay));
            const current = loadPendingAdminShipment();
            if (!current || current.startedAt !== pending.startedAt) return false;
            if (document.visibilityState === "hidden") {
              lastCode = "SHIPMENT_PAUSED";
              recordAdminShipmentDiagnostic(pending, "RECONCILE", lastCode);
              break;
            }
            const remaining = deadline - Date.now();
            if (remaining <= 0) {
              lastCode = "SHIPMENT_BUDGET_EXHAUSTED";
              recordAdminShipmentDiagnostic(pending, "RECONCILE", lastCode, {elapsedMs: Date.now() - startedAt});
              break;
            }
            const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim();
            let stage = "READBACK_REQUEST", httpStatus = null, responseFormat = "unknown";
            const attemptStartedAt = Date.now();
            setBatchFeedback(`正在查證上次寄出結果（${index + 1}/3），不會重送…`);
            try {
              if (!token) throw new Error("ADMIN_SESSION_REQUIRED");
              const response = await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
                method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({ action: "adminReadShipmentResults", adminSessionToken: token, orderNos: pending.orderNos }),
              }, Math.min(15000, remaining));
              stage = "READBACK_RESPONSE";
              httpStatus = response.status || null;
              if (!response.ok) throw new Error(`HTTP_${response.status}`);
              let result;
              try { result = await response.json(); responseFormat = "json"; }
              catch { responseFormat = "non-json"; throw new Error("GAS_NON_JSON_RESPONSE"); }
              const currentPending = loadPendingAdminShipment();
              if (!currentPending || currentPending.startedAt !== pending.startedAt) return false;
              if (result?.error === "ADMIN_SESSION_REQUIRED") throw new Error("ADMIN_SESSION_REQUIRED");
              if (result?.ok !== true || result.action !== "adminReadShipmentResults" || !Array.isArray(result.orders)) {
                const backendCode = normalizeAdminShipmentDiagnostic({code: result?.error || result?.errorCode}).code;
                throw new Error(backendCode === "UNKNOWN_ERROR" || backendCode === "OK" ? "SHIPMENT_READBACK_FAILED" : backendCode);
              }
              const seen = new Set();
              const valid = result.orders.every(order => order && pending.orderNos.includes(order.orderNo) && !seen.has(order.orderNo) && seen.add(order.orderNo));
              if (!valid || token!==(window.AdminSessionStorage||sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) ||
                  (seasonViewEnabled && (!Array.isArray(result.unresolved) || !Number.isInteger(result.revision) ||
                    result.revision<seasonRevision || result.orders.some(o=>typeof o.archived!=="boolean"))))
                throw new Error("SHIPMENT_READBACK_INVALID");
              recordAdminShipmentDiagnostic(pending, stage, "OK", {attempt: index + 1, elapsedMs: Date.now() - attemptStartedAt, httpStatus, responseFormat});
              markAdminSessionVerified();
              const confirmed = result.orders.filter(order => order.orderStatus === "已寄出" && order.actualShippingDate);
              stage = "RENDER";
              const closed = seasonViewEnabled ? result.orders.filter(o=>o.archived) : [];
              // Absence alone never authorizes a resend. A known deadline
              // plus the locked read prevents a late original request.
              if (seasonViewEnabled && !closed.length && Number.isSafeInteger(pending.submitBefore) &&
                  Number.isSafeInteger(result.checkedAt) && result.checkedAt>=pending.submitBefore &&
                  seen.size===pending.orderNos.length && !result.unresolved.length &&
                  result.orders.every(o=>o.orderStatus==="已安排出貨" && !o.actualShippingDate)) {
                clearPendingAdminShipment();
                syncBatchSelectionUi(true);
                setBatchFeedback("上次寄出請求已逾時，原表仍全部未寄出。沒有重送，請核對實際交寄情形後再操作。",true);
                return true;
              }
              if (closed.length && seen.size===pending.orderNos.length && !result.unresolved.length) {
                const active=confirmed.filter(o=>!o.archived);
                const closedSent=confirmed.length-active.length;
                if (active.length+closed.length===pending.orderNos.length && areAdminShipmentNoticesResolved(active)) {
                  const updated=await reloadSeasonCards(true);
                  if (!updated || loadPendingAdminShipment()?.startedAt!==pending.startedAt ||
                      token!==(window.AdminSessionStorage||sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)) return false;
                  clearPendingAdminShipment();
                  syncBatchSelectionUi(true);
                  setBatchFeedback(`已封存 ${closed.length} 張，原表顯示已寄出 ${closedSent} 張、未確認寄出 ${closed.length-closedSent} 張。未重送出貨或通知。`+
                    (active.length?summarizeAdminShipmentResult(active):""),closedSent!==closed.length);
                  return true;
                }
              }
              if (confirmed.length) {
                const merged = confirmed.map(order => ({ ...latestAdminOrders.find(o => o.orderNo === order.orderNo), ...order }));
                if (!(await refreshAdminOrdersAfterBatch(merged))) throw new Error("SHIPMENT_RENDER_FAILED");
                confirmed.forEach(order => selectedOrderNos.delete(order.orderNo));
                setBatchFeedback(summarizeAdminShipmentResult(confirmed));
              }
              const allShipped = confirmed.length === pending.orderNos.length && !result.unresolved?.length;
              if (allShipped && areAdminShipmentNoticesResolved(confirmed) &&
                  token===(window.AdminSessionStorage||sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) &&
                  loadPendingAdminShipment()?.startedAt===pending.startedAt) {
                clearPendingAdminShipment();
                recordAdminShipmentDiagnostic(pending, "RECONCILE", "OK", {attempt: index + 1, elapsedMs: Date.now() - startedAt});
                syncBatchSelectionUi(true);
                return true;
              }
              lastCode = "SHIPMENT_STATE_PENDING";
              recordAdminShipmentDiagnostic(pending, "RECONCILE", lastCode, {attempt: index + 1, elapsedMs: Date.now() - startedAt});
            } catch (error) {
              const currentPending = loadPendingAdminShipment();
              if (!currentPending || currentPending.startedAt !== pending.startedAt) return false;
              lastCode = stage === "RENDER" ? "SHIPMENT_RENDER_FAILED" :
                normalizeAdminShipmentDiagnostic({code: error?.name === "AbortError" ? "GAS_TIMEOUT" : error?.message}).code;
              if (stage === "READBACK_REQUEST" && (error?.httpStatus || ["GAS_NON_JSON_RESPONSE", "GAS_AUTH_RESPONSE_INVALID"].includes(lastCode))) stage = "READBACK_RESPONSE";
              recordAdminShipmentDiagnostic(pending, stage, lastCode, {attempt: index + 1,
                elapsedMs: Date.now() - attemptStartedAt, httpStatus: error?.httpStatus || httpStatus,
                responseFormat: error?.responseFormat || responseFormat});
              if (lastCode === "ADMIN_SESSION_REQUIRED") {
                (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
                setAdminAuthRetryButtonMode(false);
                showAdminAuthOverlay("登入已過期，重新登入後會繼續查證；不會重新寄出或推送。", true);
              }
              if (!isRetryableAdminShipmentReadError(lastCode)) break;
            }
          }
          const reason = lastCode === "SHIPMENT_RENDER_FAILED" ? "已取得寄出資料，但畫面更新失敗。" :
            lastCode === "ADMIN_SESSION_REQUIRED" ? "登入已過期，重新登入後會繼續查證。" :
            ["HTTP_401", "HTTP_403"].includes(lastCode) ? "讀取權限被拒絕，已停止查詢。" :
            lastCode === "SHIPMENT_PAUSED" ? "返回後台後會繼續查證。" : "上次寄出結果尚未全部確認。";
          setBatchFeedback(`${reason}可按「確認寄出結果」查詢，不會重送；原因已保存在「查看處理紀錄」。`, true);
          syncBatchSelectionUi(true);
          return false;
        })();
        adminShipmentReconcilePromise = work;
        try { return await work; }
        finally { if (adminShipmentReconcilePromise === work) adminShipmentReconcilePromise = null; }
      }

      async function sendAdminShipmentOnce(body) {
        const controller = new AbortController();
        const pending = loadPendingAdminShipment(), startedAt = Date.now();
        let stage = "WRITE_REQUEST", httpStatus = null, responseFormat = "unknown";
        let timer;
        try {
          return await Promise.race([
            (async () => {
              const response = await seasonFetch(GAS_ORDERS_API_URL, { method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify(body), signal: controller.signal });
              stage = "WRITE_RESPONSE";
              httpStatus = response.status || null;
              if (!response.ok) throw new Error(`HTTP_${response.status}`);
              let payload;
              try { payload = await response.json(); responseFormat = "json"; }
              catch { responseFormat = "non-json"; throw new Error("GAS_NON_JSON_RESPONSE"); }
              return { response, payload };
            })(),
            new Promise((_, reject) => { timer = window.setTimeout(() => {
              controller.abort(); reject(new Error("SHIPMENT_RESPONSE_TIMEOUT"));
            }, 60000); }),
          ]);
        } catch (error) {
          const code = error?.name === "AbortError" ? "SHIPMENT_RESPONSE_TIMEOUT" :
            normalizeAdminShipmentDiagnostic({code: error?.message}).code;
          recordAdminShipmentDiagnostic(pending, stage, code === "UNKNOWN_ERROR" && stage === "WRITE_REQUEST" ? "NETWORK_ERROR" : code,
            {attempt: 1, elapsedMs: Date.now() - startedAt, httpStatus, responseFormat});
          throw error;
        } finally { window.clearTimeout(timer); }
      }

      async function refreshAdminOrdersAfterBatch(updatedOrders = null) {
        if (seasonViewEnabled) return !!(await reloadSeasonCards(true));
        let adminOrders;
        if (Array.isArray(updatedOrders) && updatedOrders.length) {
          // Keep confirmed mutations visible until the snapshot catches up.
          updatedOrders.forEach(preserveAdminOrderUntilSnapshot);
          adminOrders = latestAdminOrders.slice();
          adminOrders.adminReadMeta = adminOrderReadMeta;
        } else {
          adminOrders = await fetchAdminOrdersFromGas();
        }
        if (!Array.isArray(adminOrders) || !renderAdminOrders(adminOrders)) {
          return false;
        }
        updateStatsCounters();
        updateNotifyButton();
        applyReadOnlyModeToRealOrders();
        if (adminOrderReadMeta.serverFiltered === true && updatedOrders?.length) {
          adminOrderPageNeedsRefresh = true;
          refreshAdminOrdersInBackground();
        }
        return true;
      }

      async function batchUpdateStatusToShipped() {
        if (awaitingAdminOrders()) return;
        if (adminBatchProcessing) return;
        if (loadPendingAdminShipment()) { await reconcilePendingAdminShipment(); return; }
        if (!selectedOrderNos.size) return;
        if (!(await ensureAdminSessionReady())) return;
        // Another click may have resumed while the shared login check was pending.
        if (adminBatchProcessing || loadPendingAdminShipment()) return;
        const orderNos = [...selectedOrderNos];
        const selectedOrders = getSelectedAdminOrders();
        if (
          selectedOrders.length !== orderNos.length ||
          !selectedOrders.every(isBatchShippableOrder)
        ) {
          syncBatchSelectionUi();
          return;
        }
        if (
          !window.confirm(
            `將 ${orderNos.length} 張訂單標為已寄出，並建立寄出通知？${selectedOrders.some(order => String(order?.orderSource || "").trim() === "管理端" && String(order?.paymentState || "").trim() === "bank_unpaid") ? "\n\n⚠️ 包含管理員新增的未付款訂單，寄出後仍保留未付款，請記得追蹤收款。" : ""}\n\n有 LINE 的訂單會嘗試自動發送；無 LINE／管理員新增的訂單仍保留通知事件紀錄。\n待處理通知事件不會阻擋本次狀態變更。\n\n通知結果請以各訂單卡片的通知狀態為準。`,
          )
        ) {
          return;
        }

        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          return;
        }

        adminBatchProcessing = true;
        setBatchFeedback("");
        syncBatchSelectionUi();
        let batchStage = "WRITE_REQUEST", batchStartedAt = Date.now(), batchHttpStatus = null;
        try {
          const pending = { orderNos, ...(seasonViewEnabled ? {seasonRevision,submitBefore:pendingShipmentDeadline()} : {}), startedAt: new Date().toISOString(),
            requestId: createAdminDiagnosticRequestId("adminBatchMarkOrdersShipped"),
            operationId: `ship_${Date.now()}_${Math.random().toString(36).slice(2, 10)}` };
          sessionStorage.setItem(ADMIN_PENDING_SHIPMENT_KEY, JSON.stringify(pending));
          adminPendingShipmentMemory = pending;
          const { response, payload } = await sendAdminShipmentOnce({
            action: "adminBatchMarkOrdersShipped", adminSessionToken, orderNos, deferNotices:true, requestId: pending.requestId, ...(seasonViewEnabled?{submitBefore:pending.submitBefore}:{}),
          });
          batchStage = "WRITE_RESPONSE";
          batchHttpStatus = response.status || null;
          if (payload?.ok === false) {
            const code = payload.errorCode || payload.error || "";
            const preCommit = ["NOTICE_IN_FLIGHT","ADMIN_NOTIFICATION_WORKER_NOT_READY","SEASON_SHIPMENT_EXPIRED","SEASON_ORDER_ARCHIVED","SEASON_REVISION_CONFLICT","ADMIN_SESSION_REQUIRED", "ADMIN_BATCH_SHIPPED_BUSY", "BATCH_ORDER_NOT_ELIGIBLE", "INVALID_ADMIN_BATCH_REQUEST", "INVALID_ADMIN_BATCH_SIZE", "INVALID_ADMIN_BATCH_ORDER_NO"].includes(code);
            if (preCommit || (code === "BATCH_SHIPPED_WRITE_VERIFY_FAILED" && payload.restoreConfirmed === true)) {
              recordAdminShipmentDiagnostic(pending, batchStage, code,
                {elapsedMs: Date.now() - batchStartedAt, httpStatus: batchHttpStatus, responseFormat: "json"});
              clearPendingAdminShipment();
              if (code === "ADMIN_SESSION_REQUIRED") {
                (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
                setAdminAuthRetryButtonMode(false);
                showAdminAuthOverlay("登入已過期，本次尚未寄出，請重新登入。", true);
              }
              setBatchFeedback(code==="NOTICE_IN_FLIGHT" ? "日期通知傳送中，這批尚未寄出。請稍後再操作。" :
                code==="ADMIN_NOTIFICATION_WORKER_NOT_READY" ? "通知排程尚未就緒，這批尚未寄出。" :
                code === "ADMIN_SESSION_REQUIRED" ? "登入已過期，本次未執行寄出。" : "本次寄出未完成，請確認訂單資格後再操作。", true);
              return;
            }
          }
          const returnedOrderNos = payload?.updated?.orderNos;
          const sameOrderNos =
            Array.isArray(returnedOrderNos) &&
            returnedOrderNos.length === orderNos.length &&
            orderNos.every((orderNo) => returnedOrderNos.includes(orderNo));
          if (
            !response.ok ||
            payload?.ok !== true ||
            payload?.action !== "adminBatchMarkOrdersShipped" ||
            payload?.updated?.count !== orderNos.length ||
            !sameOrderNos
          ) {
            throw new Error(
              payload?.reason ||
                payload?.errorCode ||
                "BATCH_SHIPPED_WRITE_VERIFY_FAILED",
            );
          }

          const hasConfirmedShippedOrders = (orders) =>
            Array.isArray(orders) &&
            orders.length === orderNos.length &&
            orderNos.every((orderNo) =>
              orders.some(
                (order) =>
                  String(order?.orderNo || "").trim() === orderNo &&
                  order.orderStatus === "已寄出",
              ),
            );
          const updatedOrders = payload.orders;
          if (!hasConfirmedShippedOrders(updatedOrders)) {
            recordAdminShipmentDiagnostic(pending, batchStage, "SHIPMENT_RESPONSE_INVALID", {elapsedMs: Date.now() - batchStartedAt, httpStatus: batchHttpStatus, responseFormat: "json"});
            await reconcilePendingAdminShipment();
            return;
          }
          recordAdminShipmentDiagnostic(pending, batchStage, "OK", {elapsedMs: Date.now() - batchStartedAt, httpStatus: batchHttpStatus, responseFormat: "json"});
          if (payload.quick && payload.quick.count===orderNos.length && Number.isSafeInteger(payload.quick.first) &&
              payload.quick.first>=2 && updatedOrders.every(o=>o.actualShippingDate) &&
              adminSessionToken===noticeToken() && loadPendingAdminShipment()?.requestId===pending.requestId) {
            // Locked commit and durable intents confirmed. Do not block the next
            // shipment on provider delivery, or submit a mutation on refresh.
            clearPendingAdminShipment();
            selectedOrderNos.clear();
            unconfirmedNotificationOrderNos.clear();
            beginNoticeGroup(pending.requestId,payload.quick,orderNos,adminSessionToken);
            recordAdminShipmentDiagnostic(pending,"RECONCILE","OK",{elapsedMs:Date.now()-batchStartedAt});
            if (seasonViewEnabled) {
              const replacements=new Map(updatedOrders.map(o=>[o.orderNo,o]));
              adminOrderMutationRevision++;
              const merged=latestAdminOrders.map(o=>replacements.get(o.orderNo)||o);
              Object.defineProperty(merged,"adminReadMeta",{value:adminOrderReadMeta});
              if (!renderAdminOrders(merged)) setBatchFeedback("已寄出，請同步最新訂單。",true);
              updateStatsCounters();
              adminOrderPageNeedsRefresh=true;
            } else await refreshAdminOrdersAfterBatch(updatedOrders);
            return;
          }
          batchStage = "RENDER";
          if (!(await refreshAdminOrdersAfterBatch(updatedOrders))) {
            recordAdminShipmentDiagnostic(pending, batchStage, "SHIPMENT_RENDER_FAILED", {elapsedMs: Date.now() - batchStartedAt});
            await reconcilePendingAdminShipment();
            return;
          }
          selectedOrderNos.clear();
          unconfirmedNotificationOrderNos.clear();
          setBatchFeedback(summarizeAdminShipmentResult(updatedOrders));
          if (areAdminShipmentNoticesResolved(updatedOrders)) {
            clearPendingAdminShipment();
            recordAdminShipmentDiagnostic(pending, "RECONCILE", "OK", {elapsedMs: Date.now() - batchStartedAt});
          }
          else await reconcilePendingAdminShipment();
        } catch (error) {
          // Request/parse exceptions are already recorded by sendAdminShipmentOnce.
          if (batchStage !== "WRITE_REQUEST" || !loadPendingAdminShipment()) {
            recordAdminShipmentDiagnostic(loadPendingAdminShipment(), batchStage,
              batchStage === "RENDER" ? "SHIPMENT_RENDER_FAILED" : batchStage === "WRITE_REQUEST" ? "SHIPMENT_STORAGE_FAILED" : "SHIPMENT_RESPONSE_INVALID",
              {elapsedMs: Date.now() - batchStartedAt, httpStatus: batchHttpStatus});
          }
          if (loadPendingAdminShipment()) await reconcilePendingAdminShipment();
          else setBatchFeedback("無法保存本次操作確認資料，尚未送出寄出，請稍後再試。", true);
        } finally {
          adminBatchProcessing = false;
          syncBatchSelectionUi(true);
        }
      }

      document
        .getElementById("batchShippedBtn")
        .addEventListener("click", batchUpdateStatusToShipped);

      document
        .getElementById("adminPrevPageBtn")
        .addEventListener("click", () => {
          if (adminBatchProcessing || adminCurrentPage <= 1) return;
          void loadAdminOrdersForCurrentView({ page: adminCurrentPage - 1 });
        });

      document
        .getElementById("adminNextPageBtn")
        .addEventListener("click", () => {
          if (
            adminBatchProcessing ||
            adminCurrentPage >= adminOrderReadMeta.totalPages
          ) return;
          void loadAdminOrdersForCurrentView({ page: adminCurrentPage + 1 });
        });

      document
        .getElementById("adminPrevPageBtnBottom")
        .addEventListener("click", () => {
          if (adminBatchProcessing || adminCurrentPage <= 1) return;
          void loadAdminOrdersForCurrentView({ page: adminCurrentPage - 1 });
          document
            .getElementById("cards-container")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        });

      document
        .getElementById("adminNextPageBtnBottom")
        .addEventListener("click", () => {
          if (
            adminBatchProcessing ||
            adminCurrentPage >= adminOrderReadMeta.totalPages
          ) return;
          void loadAdminOrdersForCurrentView({ page: adminCurrentPage + 1 });
          document
            .getElementById("cards-container")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        });

      // 搜尋功能
      function syncAdminSearchMatches() {
        const keyword = String(
          document.getElementById("searchBar")?.value ?? "",
        )
          .trim()
          .toLowerCase();

        document.querySelectorAll(".cards-container .card").forEach((card) => {
          const searchableText = String(card.dataset.searchText || "");
          card.dataset.searchMatch =
            !keyword || searchableText.includes(keyword) ? "true" : "false";
        });
      }

      function setAdminSearchStatus(message, isError = false) {
        const status = document.getElementById("adminSearchStatus");
        if (!status) return;
        status.innerText = String(message || "");
        status.style.color = isError ? "#dc2626" : "";
      }

      function clearAdminOrderSearch() {
        if (adminOrderViewHasDraft()) return;
        window.clearTimeout(adminOrderSearchTimer);
        adminOrderSearchRequestId += 1;
        adminOrderQueryRequestId += 1;
        const input = document.getElementById("searchBar");
        if (input) { input.value = ""; input.focus(); }
        void loadAdminOrdersForCurrentView({ page: 1 });
      }

      function resetAdminOrderFilters() {
        if (adminOrderViewHasDraft()) return;
        window.clearTimeout(adminOrderSearchTimer);
        adminOrderSearchRequestId += 1;
        adminOrderQueryRequestId += 1;
        currentFilterStatus = "全部";
        currentDateFilter = "全部";
        currentNotificationFilter = "全部";
        customDateRangeSelectingEnd = false;
        ["searchBar", "customDateStart", "customDateEnd", "singleShippingDateInput"].forEach(id => {
          const input = document.getElementById(id);
          if (input) input.value = "";
        });
        document.getElementById("customDateRange")?.classList.remove("active");
        ["statusFilterRow", "dateFilterRow", "notificationFilterRow"].forEach(id => {
          setActiveFilterButton(id, document.getElementById(id)?.querySelector("button"));
        });
        void loadAdminOrdersForCurrentView({ page: 1 });
      }

      function handleSearch() {
        window.clearTimeout(adminOrderSearchTimer);
        adminOrderSearchRequestId += 1;
        adminOrderQueryRequestId += 1;
        adminOrderSearchTimer = window.setTimeout(() => {
          void loadAdminOrdersForCurrentView({ page: 1 });
        }, ADMIN_ORDER_SEARCH_DEBOUNCE_MS);
      }

      // 彈窗模組開啟關閉
      function resetAdminCustomerLookup() {
        adminSelectedCustomer = null;
        adminCustomerSearchRequestId += 1;
        adminSenderHistoryRequestId += 1;
        if (adminCustomerSearchTimer) {
          clearTimeout(adminCustomerSearchTimer);
          adminCustomerSearchTimer = null;
        }
        const searchInput = document.getElementById("admin-customer-search");
        const results = document.getElementById("admin-customer-results");
        const status = document.getElementById("admin-customer-search-status");
        const selectedPanel = document.getElementById(
          "admin-selected-customer",
        );
        const syncCheckbox = document.getElementById(
          "admin-sync-customer-profile",
        );
        if (searchInput) searchInput.value = "";
        if (results) results.innerHTML = "";
        if (status) status.innerText = "輸入姓名或電話後選取正確客戶。";
        if (selectedPanel) {
          selectedPanel.style.display = "none";
          selectedPanel.innerHTML = "";
        }
        if (syncCheckbox) syncCheckbox.checked = false;
        const senderPhone = document.getElementById("new-sender-phone");
        if (senderPhone) delete senderPhone.dataset.historyAutofilled;
        setNewOrderSenderHistoryStatus("");
        const sameRecipientCheckbox = document.getElementById(
          "new-sender-same-as-recipient",
        );
        if (sameRecipientCheckbox) sameRecipientCheckbox.checked = false;
      }

      function setAdminCustomerSearchStatus(message, isError = false) {
        const status = document.getElementById("admin-customer-search-status");
        if (!status) return;
        status.innerText = message || "";
        status.style.color = isError ? "#dc2626" : "#64748b";
      }

      function renderAdminCustomerResults(customers) {
        const results = document.getElementById("admin-customer-results");
        if (!results) return;
        if (!Array.isArray(customers) || customers.length === 0) {
          results.innerHTML = "";
          return;
        }
        results.innerHTML = customers
          .map((customer, customerIndex) => {
            const recipientName =
              customer.recipientName || customer.buyerName || "未命名收件人";
            const recipientPhone =
              customer.recipientPhone || customer.buyerPhone || "電話未填";
            const buyerName =
              customer.buyerName || customer.recipientName || "寄件人未填";
            const buyerPhone =
              customer.buyerPhone || customer.recipientPhone || "電話未填";
            const selected = adminSelectedCustomer === customer;
            const address = customer.recipientAddress || "地址未填";
            const lastOrder = customer.lastOrderDate || "尚無日期";
            const duplicateText =
              Number(customer.duplicateCount || 0) > 1
                ? `｜已合併 ${escapeHtml(String(customer.duplicateCount))} 筆重複客戶資料`
                : "";
            const historyOrderText = Number(customer.historyOrderCount || 0)
              ? `歷史訂單：${escapeHtml(String(customer.historyOrderCount))} 筆`
              : "尚無歷史訂單";
            const matchedRoles = [
              customer.matchedByRecipient ? "收件人" : "",
              customer.matchedBySender ? "寄件人" : "",
            ].filter(Boolean);
            const matchedText = matchedRoles.length
              ? `｜符合：${escapeHtml(matchedRoles.join("、"))}`
              : "";
            return `
              <button
                type="button"
                class="customer-result-button${selected ? " is-selected" : ""}"
                data-customer-index="${customerIndex}"
              >
                <span class="customer-result-name">收件人：${escapeHtml(recipientName)}</span>
                <span class="customer-result-phone">收件電話：${escapeHtml(recipientPhone)}</span>
                <span class="customer-result-meta customer-result-address">收件地址：${escapeHtml(address)}</span>
                <span class="customer-result-meta">寄件人：${escapeHtml(buyerName)}</span>
                <span class="customer-result-meta">寄件電話：${escapeHtml(buyerPhone)}</span>
                <span class="customer-result-meta">${historyOrderText}｜最近訂購：${escapeHtml(lastOrder)}${matchedText}${duplicateText}</span>
              </button>
            `;
          })
          .join("");
        results
          .querySelectorAll(".customer-result-button")
          .forEach((button) => {
            button.addEventListener("click", () => {
              const customerIndex = Number(button.dataset.customerIndex);
              const customer = customers[customerIndex];
              if (customer) selectAdminCustomer(customer);
            });
          });
      }

      async function searchAdminCustomersNow(query) {
        const requestId = ++adminCustomerSearchRequestId;
        const normalizedQuery = String(query || "").trim();
        const queryDigits = normalizedQuery.replace(/\D/g, "");
        const results = document.getElementById("admin-customer-results");

        if (normalizedQuery.length < 2 && queryDigits.length < 3) {
          if (results) results.innerHTML = "";
          setAdminCustomerSearchStatus("至少輸入 2 個字，或 3 碼以上電話。");
          return;
        }

        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) {
          showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          return;
        }

        setAdminCustomerSearchStatus("搜尋舊客戶中...");
        try {
          const response = await seasonFetch(GAS_ORDERS_API_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "adminSearchCustomers",
              requestId: createAdminDiagnosticRequestId("adminSearchCustomers"),
              adminSessionToken,
              query: normalizedQuery,
            }),
          });
          const payload = await response.json();
          if (requestId !== adminCustomerSearchRequestId) return;
          if (
            !response.ok ||
            payload?.ok !== true ||
            payload?.action !== "adminSearchCustomers" ||
            !Array.isArray(payload.customers)
          ) {
            if (payload?.errorCode === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
            }
            throw new Error(payload?.errorCode || "CUSTOMER_SEARCH_FAILED");
          }
          renderAdminCustomerResults(payload.customers);
          setAdminCustomerSearchStatus(
            payload.customers.length
              ? `找到 ${payload.uniqueRecipientCount ?? payload.customers.length} 位收件人${Number(payload.matchedOrderCount || 0) ? `（來自 ${payload.matchedOrderCount} 筆歷史訂單）` : ""}，以下全部顯示。`
              : "找不到符合客戶；建立訂單後會新增到客戶主檔。",
          );
        } catch (error) {
          if (requestId !== adminCustomerSearchRequestId) return;
          if (results) results.innerHTML = "";
          setAdminCustomerSearchStatus("客戶搜尋失敗，請稍後再試。", true);
        }
      }

      function handleAdminCustomerSearchInput(event) {
        adminSelectedCustomer = null;
        const selectedPanel = document.getElementById(
          "admin-selected-customer",
        );
        const syncCheckbox = document.getElementById(
          "admin-sync-customer-profile",
        );
        if (selectedPanel) {
          selectedPanel.style.display = "none";
          selectedPanel.innerHTML = "";
        }
        if (syncCheckbox) syncCheckbox.checked = false;
        if (adminCustomerSearchTimer) clearTimeout(adminCustomerSearchTimer);
        setAdminCustomerSearchStatus("輸入完成後按確認搜尋。");
      }

      function handleAdminCustomerSearchConfirm() {
        const query = document.getElementById("admin-customer-search")?.value || "";
        searchAdminCustomersNow(query);
      }

      function handleAdminCustomerSearchKeydown(event) {
        if (event.key !== "Enter") return;
        event.preventDefault();
        handleAdminCustomerSearchConfirm();
      }

      function normalizeAdminCustomerLookupName(value) {
        return String(value || "")
          .replace(/\s+/g, "")
          .toLowerCase();
      }

      function resolveHistoricalBuyerPhone(customers, buyerName) {
        const normalizedName = normalizeAdminCustomerLookupName(buyerName);
        if (!normalizedName || !Array.isArray(customers)) {
          return { phone: "", ambiguous: false };
        }

        const uniquePhones = [
          ...new Set(
            customers
              .filter(
                (customer) =>
                  normalizeAdminCustomerLookupName(customer?.buyerName) ===
                  normalizedName,
              )
              .map((customer) => String(customer?.buyerPhone || "").trim())
              .filter(Boolean),
          ),
        ];

        return {
          phone: uniquePhones.length === 1 ? uniquePhones[0] : "",
          ambiguous: uniquePhones.length > 1,
        };
      }

      function setNewOrderSenderHistoryStatus(message, isError = false) {
        const status = document.getElementById("new-sender-history-status");
        if (!status) return;
        status.innerText = String(message || "");
        status.style.color = isError ? "#dc2626" : "#64748b";
      }

      function handleNewOrderSenderNameInput() {
        adminSenderHistoryRequestId += 1;
        const senderPhone = document.getElementById("new-sender-phone");
        if (senderPhone?.dataset.historyAutofilled === "true") {
          senderPhone.value = "";
          delete senderPhone.dataset.historyAutofilled;
        }
        setNewOrderSenderHistoryStatus("");
      }

      function handleNewOrderSenderPhoneInput() {
        const senderPhone = document.getElementById("new-sender-phone");
        if (senderPhone) delete senderPhone.dataset.historyAutofilled;
        setNewOrderSenderHistoryStatus("");
      }

      async function autofillHistoricalBuyerPhone() {
        const sameCheckbox = document.getElementById(
          "new-sender-same-as-recipient",
        );
        const senderName = document.getElementById("new-sender-name");
        const senderPhone = document.getElementById("new-sender-phone");
        const buyerName = String(senderName?.value || "").trim();
        if (
          sameCheckbox?.checked ||
          buyerName.length < 2 ||
          String(senderPhone?.value || "").trim()
        ) {
          return;
        }

        const adminSessionToken = String(
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
        ).trim();
        if (!adminSessionToken) return;

        const requestId = ++adminSenderHistoryRequestId;
        setNewOrderSenderHistoryStatus("查詢歷史電話中...");
        try {
          const response = await fetchWithTimeout(
            GAS_ORDERS_API_URL,
            {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "adminSearchCustomers",
              requestId: createAdminDiagnosticRequestId("adminSearchCustomers"),
                adminSessionToken,
                query: buyerName,
              }),
            },
            ADMIN_READ_ORDERS_TIMEOUT_MS,
          );
          const payload = await response.json();
          if (
            requestId !== adminSenderHistoryRequestId ||
            normalizeAdminCustomerLookupName(senderName?.value) !==
              normalizeAdminCustomerLookupName(buyerName)
          ) {
            return;
          }
          if (
            !response.ok ||
            payload?.ok !== true ||
            payload?.action !== "adminSearchCustomers" ||
            !Array.isArray(payload.customers)
          ) {
            throw new Error(payload?.errorCode || "CUSTOMER_SEARCH_FAILED");
          }

          const resolved = resolveHistoricalBuyerPhone(
            payload.customers,
            buyerName,
          );
          if (resolved.phone && !String(senderPhone?.value || "").trim()) {
            senderPhone.value = resolved.phone;
            senderPhone.dataset.historyAutofilled = "true";
            setNewOrderSenderHistoryStatus("已帶入歷史訂購人電話。");
          } else if (resolved.ambiguous) {
            setNewOrderSenderHistoryStatus(
              "找到同名客戶，請使用上方客戶查詢確認電話。",
            );
          } else {
            setNewOrderSenderHistoryStatus("");
          }
        } catch (error) {
          if (requestId !== adminSenderHistoryRequestId) return;
          setNewOrderSenderHistoryStatus(
            "歷史電話查詢失敗，請手動輸入。",
            true,
          );
        }
      }

      function syncNewOrderSenderFromRecipient() {
        const sameCheckbox = document.getElementById(
          "new-sender-same-as-recipient",
        );
        if (!sameCheckbox?.checked) return;

        const recipientName =
          document.getElementById("new-name")?.value || "";
        const recipientPhone =
          document.getElementById("new-phone")?.value || "";
        const senderName = document.getElementById("new-sender-name");
        const senderPhone = document.getElementById("new-sender-phone");
        if (senderName) senderName.value = recipientName;
        if (senderPhone) {
          senderPhone.value = recipientPhone;
          delete senderPhone.dataset.historyAutofilled;
        }
        adminSenderHistoryRequestId += 1;
        setNewOrderSenderHistoryStatus("");
      }

      function handleNewOrderSameAsRecipientChange(event) {
        if (event?.target?.checked) {
          syncNewOrderSenderFromRecipient();
        }
      }

      function selectAdminCustomer(customer) {
        adminSelectedCustomer = customer;
        const buyerName = customer.buyerName || customer.recipientName || "";
        const buyerPhone = customer.buyerPhone || customer.recipientPhone || "";
        const recipientName =
          customer.recipientName || customer.buyerName || "";
        const recipientPhone =
          customer.recipientPhone || customer.buyerPhone || "";

        const setValue = (id, value) => {
          const element = document.getElementById(id);
          if (element) element.value = value || "";
        };
        setValue("new-sender-name", buyerName);
        setValue("new-sender-phone", buyerPhone);
        const senderPhone = document.getElementById("new-sender-phone");
        if (senderPhone) delete senderPhone.dataset.historyAutofilled;
        adminSenderHistoryRequestId += 1;
        setNewOrderSenderHistoryStatus("");
        setValue("new-name", recipientName);
        setValue("new-phone", recipientPhone);
        setValue("new-address", customer.recipientAddress || "");
        setValue("new-note", customer.customerNote || "");

        const selectedPanel = document.getElementById(
          "admin-selected-customer",
        );
        if (selectedPanel) {
          selectedPanel.style.display = "block";
          selectedPanel.innerHTML = `
            已選收件人：${escapeHtml(recipientName || "未命名收件人")}
            <br>收件電話：${escapeHtml(recipientPhone || "電話未填")}
            <br>收件地址：${escapeHtml(customer.recipientAddress || "地址未填")}
            <br>寄件人：${escapeHtml(buyerName || "寄件人未填")}
            <br>寄件電話：${escapeHtml(buyerPhone || "電話未填")}
            <br>歷史訂單：${escapeHtml(String(customer.historyOrderCount || 0))} 筆｜最近訂購：${escapeHtml(customer.lastOrderDate || "尚無日期")}
            ${
              Number(customer.duplicateCount || 0) > 1
                ? `<br>已合併 ${escapeHtml(String(customer.duplicateCount))} 筆重複客戶資料`
                : ""
            }
            <br>customerId：${escapeHtml(customer.customerId)}
          `;
        }
        renderAdminCustomerResults([customer]);
        setAdminCustomerSearchStatus(
          "已帶入客戶資料；若本次地址是臨時地址，請不要勾選同步更新。",
        );
      }

      const ADMIN_CREATE_DRAFT_KEY = `${ADMIN_STORAGE_NAMESPACE}:create-draft-v1`;
      function persistAdminCreateDraft() {
        const modal = document.getElementById("addOrderModal");
        if (!modal?.classList.contains("open")) return;
        try {
          const fields = {};
          document.querySelectorAll("#newOrderForm input[id], #newOrderForm select[id], #newOrderForm textarea[id]").forEach(input => {
            if (/^new-/.test(input.id) || input.id === "admin-sync-customer-profile") {
              fields[input.id] = input.type === "checkbox" ? input.checked : String(input.value || "").slice(0,5000);
            }
          });
          const items = [...document.querySelectorAll("#modal-product-list .product-edit-row")].map(row => ({
            code: row.querySelector(".modal-spec-select")?.value || "",
            qty: row.querySelector(".modal-qty-input")?.value || "1",
          })).slice(0,100);
          sessionStorage.setItem(ADMIN_CREATE_DRAFT_KEY, JSON.stringify({fields, items, customerId: adminSelectedCustomer?.customerId || ""}));
        } catch { /* A browser storage restriction must not interrupt editing. */ }
      }

      function readAdminCreateDraft() {
        try {
          const draft = JSON.parse(sessionStorage.getItem(ADMIN_CREATE_DRAFT_KEY) || "null");
          return draft && draft.fields && typeof draft.fields === "object" && Array.isArray(draft.items) ? draft : null;
        } catch { return null; }
      }

      function restoreAdminCreateDraftFields(draft) {
        if (!draft) return;
        for (const [id, value] of Object.entries(draft.fields)) {
          if (!/^new-/.test(id) && id !== "admin-sync-customer-profile") continue;
          const input = document.getElementById(id);
          if (!input) continue;
          if (input.type === "checkbox") input.checked = value === true;
          else input.value = String(value || "").slice(0,5000);
        }
        adminSelectedCustomer = draft.customerId ? {customerId: String(draft.customerId)} : null;
      }

      function restoreAdminCreateDraftItems(draft) {
        if (!draft?.items?.length) return;
        const list = document.getElementById("modal-product-list");
        if (!list) return;
        list.innerHTML = "";
        for (const item of draft.items.slice(0,100)) {
          addModalProductRow(true);
          const row = list.lastElementChild;
          const select = row?.querySelector(".modal-spec-select");
          if (!select) continue;
          const code = String(item.code || "");
          if (![...select.options].some(option => option.value === code)) {
            const option = document.createElement("option");
            option.value = code; option.textContent = "原商品已無法訂購，請重新選擇"; select.append(option);
          }
          select.value = code;
          row.querySelector(".modal-qty-input").value = String(item.qty || "1");
        }
        updateNewOrderAmountPreview();
      }

      function restorePendingAdminCreateForm() {
        const pending = loadPendingAdminCreateRequest();
        if (!pending) return false;
        const payload = pending.payload;
        if (payload) {
          document.getElementById("new-group-order").value = "";
          const fields = {
            "new-name": "recipientName", "new-phone": "recipientPhone",
            "new-address": "recipientAddress", "new-sender-name": "buyerName",
            "new-sender-phone": "buyerPhone", "new-note": "customerNote",
            "new-admin-note": "adminNote", "new-payment-method": "paymentState",
            "new-expected-shipping-date": "expectedShippingDate",
            "new-delivery-time-slot": "deliveryTimeSlot",
            "new-discount-amount": "discountAmount", "new-discount-reason": "discountReason",
          };
          for (const [id, key] of Object.entries(fields)) {
            document.getElementById(id).value = String(payload[key] ?? "");
          }
          document.getElementById("admin-sync-customer-profile").checked = payload.syncCustomerProfile === true;
          document.getElementById("new-oa-text-order-marker").checked = payload.showOaTextOrderMarker === true;
          const hasManualCod = Object.prototype.hasOwnProperty.call(payload, "codCollectionAmount");
          document.getElementById("new-cod-amount-mode").value = hasManualCod ? "manual" : "auto";
          if (hasManualCod) document.getElementById("new-cod-amount").value = String(payload.codCollectionAmount);
          restoreAdminCreateDraftItems(payload);
          syncNewOrderGroupContext();
        }
        adminCreateOrderChecking = true;
        const button = document.getElementById("new-order-submit");
        const hasSession = !!(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
        button.formNoValidate = true;
        button.disabled = !hasSession;
        button.innerText = hasSession ? "重新確認訂單結果" : "請先重新登入";
        const feedback = document.getElementById("new-order-feedback");
        feedback.className = "admin-content-feedback is-error";
        feedback.innerText = "上一筆訂單結果尚未確認，已保留原請求。請先重新確認；核對完成前請勿另建訂單或安排出貨。";
        return true;
      }

      let adminAddOrderOpening = false;
      async function openAddOrderModal(groupOrderId = "") {
        const modal = document.getElementById("addOrderModal");
        if (adminAddOrderOpening || modal.classList.contains("open")) return;
        adminAddOrderOpening = true;
        const pendingGroup = loadPendingAdminGroupCreateRequest();
        const draft = groupOrderId ? null : readAdminCreateDraft();
        const selectedGroupId = loadPendingAdminCreateRequest() ? "" : pendingGroup?.action === "adminCreateGroupOrderChild" ? pendingGroup.payload.groupOrderId : groupOrderId || draft?.fields?.["new-group-order"] || "";
        renderNewOrderGroupChoices(selectedGroupId);
        try {
          resetAdminCustomerLookup();
          if (!document.querySelector("#modal-product-list .product-edit-row")) resetModalProductRows();
          restoreAdminCreateDraftFields(draft);
          restoreAdminCreateDraftItems(draft);
          syncNewOrderGroupContext(!!groupOrderId && !pendingGroup);
          if (groupOrderId && !pendingGroup) resetModalProductRows();
          modal.classList.add("open");
          document.body.style.overflow = "hidden";
          const modalBody = modal.querySelector(".modal-body");
          if (modalBody) modalBody.scrollTop = 0;
          await Promise.all([refreshAdminCreateProducts(), refreshNewOrderGroups(selectedGroupId)]);
          restorePendingGroupChildForm();
          restorePendingAdminCreateForm();
          syncNewOrderGroupContext();
          updateNewOrderAmountPreview();
        } finally { adminAddOrderOpening = false; }
      }

      let adminCreateProductsRefreshing = false;
      async function refreshAdminCreateProducts() {
        if (adminCreateProductsRefreshing) return;
        adminCreateProductsRefreshing = true;
        const modal = document.getElementById("addOrderModal");
        const feedback = document.getElementById("new-order-feedback");
        const button = document.getElementById("new-order-submit");
        button.disabled = true;
        button.innerText = "更新商品中…";
        feedback.className = "admin-content-feedback";
        feedback.innerText = "可先填寫客戶資料，正在更新商品…";
        try {
          const products = await fetchAdminProductCatalogFromGas({ includeOperations: false, fresh: true, preserveDraft: true });
          if (!modal.classList.contains("open")) return;
          if (products && !document.querySelector("#modal-product-list .product-edit-row")) resetModalProductRows();
          feedback.className = products ? "admin-content-feedback" : "admin-content-feedback is-error";
          const hasSession = !!(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          feedback.innerText = products ? "" : hasSession
            ? "商品更新失敗，填寫內容已保留。請按「重新讀取商品」。"
            : "登入已過期，填寫內容已保留。請重新登入後繼續。";
          button.formNoValidate = !products;
          button.innerText = products ? (getNewOrderGroupId() ? "建立收件子單" : "建立訂單") : hasSession ? "重新讀取商品" : "重新登入並保留草稿";
          updateNewOrderAmountPreview();
        } finally {
          adminCreateProductsRefreshing = false;
          if (modal.classList.contains("open")) {
            button.disabled = false;
            restorePendingAdminCreateForm();
          }
        }
      }

      function closeAddOrderModal() {
        if (adminCreateOrderSubmitting || adminGroupOrderSubmitting) return;
        const pendingGroup = loadPendingAdminGroupCreateRequest();
        if (loadPendingAdminCreateRequest() || pendingGroup?.action === "adminCreateGroupOrderChild") persistAdminCreateDraft();
        else { try { sessionStorage.removeItem(ADMIN_CREATE_DRAFT_KEY); } catch {} }
        document.getElementById("addOrderModal").classList.remove("open");
        document.body.style.overflow = "";
        document.getElementById("newOrderForm").reset();
        syncNewOrderGroupContext();
        resetAdminCustomerLookup();
        resetModalProductRows();
        const feedback = document.getElementById("new-order-feedback");
        if (feedback) {
          feedback.className = "admin-content-feedback";
          feedback.innerText = "";
        }
        const submitButton = document.getElementById("new-order-submit");
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.formNoValidate = false;
          submitButton.innerText = "建立訂單";
        }
        updateNewOrderAmountPreview();
      }

      function calculateNewOrderPreviewTotals() {
        const modalRows = document.querySelectorAll(
          "#modal-product-list .product-edit-row",
        );
        const items = [];

        modalRows.forEach((row) => {
          const spec = row.querySelector(".modal-spec-select")?.value || "";
          const qty = Math.max(
            parseInt(row.querySelector(".modal-qty-input")?.value || 0, 10),
            0,
          );
          items.push({
            productCode: spec,
            qty,
          });
        });

        const paymentState =
          document.getElementById("new-payment-method")?.value || "";
        const paymentMethod =
          getPaymentStateDefinition(paymentState)?.paymentMethod || "";
        const discountAmount = normalizeMoney(
          document.getElementById("new-discount-amount")?.value || 0,
        );
        const recipientAddress =
          document.getElementById("new-address")?.value.trim() || "";
        const amount = calculateOrderAmount(
          items,
          paymentMethod,
          discountAmount,
          recipientAddress,
        );

        return {
          subtotal: amount.subtotal,
          shippingFee: amount.shippingFee,
          codFee: amount.codFee,
          discountAmount: amount.discount,
          originalTotal: amount.originalTotal,
          finalTotal: amount.finalTotal,
          shippingError: amount.shippingError,
          valid: amount.valid,
        };
      }

      function updateNewOrderCodAmount(totals) {
        const input = document.getElementById("new-cod-amount");
        const group = document.getElementById("new-cod-amount-group");
        const mode = document.getElementById("new-cod-amount-mode");
        const isCod = document.getElementById("new-payment-method")?.value === "cod";
        if (group) group.style.display = isCod ? "" : "none";
        if (!input) return;
        input.disabled = !isCod;
        input.required = isCod;
        if (isCod && mode?.value !== "manual" && totals?.valid) input.value = String(totals.finalTotal);
      }

      function updateNewOrderAmountPreview() {
        if (getNewOrderGroupId()) syncNewOrderGroupContext();
        updateNewOrderGroupQuantityLimits();
        updateNewOrderCodAmount(null);
        if (!adminProductsReady) return;
        const previewFeedback=document.getElementById('new-order-feedback');
        if(previewFeedback?.dataset.shippingError){
          if(previewFeedback.textContent===previewFeedback.dataset.shippingError) previewFeedback.textContent='';
          delete previewFeedback.dataset.shippingError;
        }
        const totals = calculateNewOrderPreviewTotals();
        updateNewOrderCodAmount(totals);
        if (!totals.valid) {
          for(const id of ['new-preview-shipping','new-preview-total']){const el=document.getElementById(id);if(el)el.innerText='待確認';}
          const feedback=document.getElementById('new-order-feedback');
          if(feedback && totals.shippingError){
            feedback.textContent=groupShippingMessage(totals.shippingError);
            feedback.dataset.shippingError=feedback.textContent;
          }
          return;
        }
        const setText = (id, value) => {
          const el = document.getElementById(id);
          if (el) el.innerText = formatMoney(value);
        };
        setText("new-preview-subtotal", totals.subtotal);
        setText("new-preview-shipping", totals.shippingFee);
        setText("new-preview-cod", totals.codFee);
        setText("new-preview-discount", totals.discountAmount);
        setText("new-preview-total", totals.finalTotal);
        const codRow = document.getElementById("new-preview-cod-row");
        if (codRow) codRow.style.display = totals.codFee > 0 ? "flex" : "none";
      }

      // 新增訂單彈窗專用的新增品項功能
      function addModalProductRow(restoreDraft = false) {
        if (!adminProductsReady && !restoreDraft) return;
        const container = document.getElementById("modal-product-list");
        const row = document.createElement("div");
        row.className = "product-edit-row";

        const selectHtml = `<select class="edit-select modal-spec-select" onchange="updateNewOrderAmountPreview()">${buildNewOrderProductOptionsHtml()}</select>`;

        row.innerHTML = `
          ${selectHtml}
          <span style="font-size:16px; font-weight:bold; color:#64748b;">×</span>
          <input type="number" class="edit-qty modal-qty-input" value="1" min="1" style="text-align:center;" oninput="updateNewOrderAmountPreview()">
          <span style="cursor:pointer; font-size:14px; padding:2px 6px; color:#ef4444;" onclick="this.parentElement.remove(); updateNewOrderAmountPreview();">🗑️</span>
        `;
        container.appendChild(row);
        updateNewOrderAmountPreview();
      }

      function formatAdminCreateDiagnostic(diagnostic) {
        if (!diagnostic || !Number.isFinite(Number(diagnostic.elapsedMs))) {
          return "";
        }
        const totalSeconds = (Number(diagnostic.elapsedMs) / 1000).toFixed(1);
        const stageLabels = [
          ["inventory", "庫存"],
          ["ordersWriteVerify", "Orders"],
          ["customerSyncAndIndex", "客戶／索引"],
          ["notificationLog", "通知紀錄"],
          ["adminGroupNotification", "群組通知"],
          ["responseRead", "回讀"],
          ["snapshotQueue", "快照"],
        ];
        const stages = stageLabels
          .map(([key, label]) => {
            const milliseconds = Number(diagnostic.stages?.[key]);
            return Number.isFinite(milliseconds) && milliseconds > 0
              ? `${label} ${(milliseconds / 1000).toFixed(1)}秒`
              : "";
          })
          .filter(Boolean);
        return `｜建單耗時 ${totalSeconds} 秒${
          stages.length ? `（${stages.join("、")}）` : ""
        }`;
      }

      function beginAdminCreateMeasurement() {
        return { flow: window.AdminDiagnostics?.beginFlow?.("save"), requestId: "", confirmed: false, uiUpdated: false, code: "UNCONFIRMED" };
      }

      function bindAdminCreateMeasurementRequest(action, measurement) {
        const diagnosticRequestId = createAdminDiagnosticRequestId(action);
        if (measurement) {
          measurement.requestId = diagnosticRequestId;
          window.AdminDiagnostics?.bindRequestToFlow?.(diagnosticRequestId, measurement.flow);
        }
        return diagnosticRequestId;
      }

      function finishAdminCreateMeasurement(measurement) {
        if (!measurement) return;
        window.AdminDiagnostics?.finishFlow?.(measurement.flow, {
          outcome: measurement.uiUpdated ? "success" : "failure",
          code: measurement.uiUpdated ? "OK" : measurement.confirmed ? "SAVE_UI_UPDATE_FAILED" : measurement.code,
          requestId: measurement.requestId,
        });
      }

      async function finishAdminCreateOrder(result, feedback, submitButton, verifiedToken, measurement = null) {
        const createdOrderNo = String(result?.created?.orderNo || "").trim();
        if (createdOrderNo && measurement) {
          measurement.confirmed = true;
          window.AdminDiagnostics?.markFlow?.(measurement.flow, "save_confirmed", { requestId: measurement.requestId });
        }
        if (
          !createdOrderNo ||
          !result?.order ||
          String(result.order.orderNo || "").trim() !== createdOrderNo
        ) {
          throw new Error("ORDER_CREATE_LOCAL_UPDATE_FAILED");
        }

        if (seasonViewEnabled) {
          const currentToken=(window.AdminSessionStorage||sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
          if (!currentToken || currentToken!==verifiedToken) throw Error("ADMIN_SESSION_REQUIRED");
          adminCreateRequestContext=null;
          adminCreateOrderChecking=false; adminCreateOrderSubmitting=false;
          clearPendingAdminCreateRequest();
          markAdminSessionVerified(verifiedToken);
          closeAddOrderModal();
          const refreshed = await reloadSeasonCards(true);
          const visible = latestAdminOrders.some(o=>o.orderNo===createdOrderNo);
          if (refreshed && visible) scrollAdminOrderCardIntoView(createdOrderNo);
          const detail = !refreshed ? "清單待更新，請勿重複建立。" :
            visible ? "" : "未在清單中找到，請重新讀取或查詢歷史訂單。";
          setAdminRefreshState(false, `訂單 ${createdOrderNo} 已建立。${detail}`);
          if (measurement) measurement.uiUpdated=!!refreshed;
          return true;
        }
        adminCreateRequestContext = null;
        adminCreateOrderChecking = false;
        if (
          !applySingleOrderResponse(result.order, null, {
            refreshInBackground: false,
          })
        ) {
          throw new Error("ORDER_CREATE_LOCAL_UPDATE_FAILED");
        }
        clearPendingAdminCreateRequest();
        if (verifiedToken) markAdminSessionVerified(verifiedToken);

        adminCreateOrderSubmitting = false;
        closeAddOrderModal();
        updateStatsCounters();
        applyCurrentFilter();
        handleBatchCheckChange();
        updateNotifyButton();
        applyReadOnlyModeToRealOrders();
        scrollAdminOrderCardIntoView(createdOrderNo);
        setAdminRefreshState(
          false,
          `✅ 訂單 ${createdOrderNo} 已建立`,
        );
        const timing = formatAdminCreateDiagnostic(result.diagnostic).replace(/^｜/, "");
        const timingPanel = document.getElementById("adminCreateTiming");
        const timingText = document.getElementById("adminCreateTimingText");
        if (timingText) timingText.textContent = timing;
        if (timingPanel) { timingPanel.classList.toggle("hidden", !timing); timingPanel.open = false; }
        if (measurement) {
          measurement.uiUpdated = true;
          window.AdminDiagnostics?.markFlow?.(measurement.flow, "ui_updated", { requestId: measurement.requestId });
        }
        return true;
      }

      function showPendingAdminCreateOfflineState(options = {}) {
        const feedback =
          options.feedback || document.getElementById("new-order-feedback");
        const submitButton =
          options.submitButton || document.getElementById("new-order-submit");
        adminCreateOrderSubmitting = false;
        adminCreateOrderChecking = true;
        if (submitButton) {
          submitButton.disabled = true;
          submitButton.formNoValidate = true;
          submitButton.innerText = "等待網路恢復";
        }
        const message =
          "網路已中斷。系統已保留這次建單，網路恢復後會自動先查核，再安全完成原訂單。";
        if (feedback) {
          feedback.className = "admin-content-feedback is-error";
          feedback.innerText = message;
        }
        if (options.fromPageLoad === true) {
          setAdminRefreshState(false, `⚠️ ${message}`);
        }
        return false;
      }

      function isConfirmedAdminCreateRejection(response, result) {
        // A gateway/error/malformed success cannot prove that a write did not commit.
        // Only the backend's known pre-write validation rejections may clear the key.
        if (!response?.ok || result?.ok !== false || result?.action !== "adminCreateOrder") return false;
        return [
          "SEASON_REVISION_CONFLICT", "SEASON_DATE_ARCHIVED", "REQUEST_KEYS_INVALID", "ORDER_CREATE_VALUE_INVALID", "ORDER_CREATE_REQUIRED_FIELDS",
          "PAYMENT_METHOD_NOT_ALLOWED", "PAYMENT_STATE_INVALID", "PAYMENT_METHOD_INVALID",
          "DISCOUNT_AMOUNT_INVALID", "ITEMS_INVALID", "FINAL_AMOUNT_INVALID",
          "COD_COLLECTION_AMOUNT_INVALID", "DELIVERY_TIME_SLOT_INVALID",
          "EXPECTED_SHIPPING_DATE_REQUIRED", "EXPECTED_SHIPPING_DATE_INVALID",
          "SHIPPING_REQUEST_CONFLICT", "SHIPPING_BATCHES_NOT_CONFIGURED",
          "REQUESTED_SHIPPING_BATCH_UNAVAILABLE", "CUSTOMER_NOT_FOUND",
          "PRODUCT_STOCK_INSUFFICIENT"
        ].includes(String(result.errorCode || ""));
      }

      function getAdminCreateRecoveryFailureMessage(errorCode) {
        if (errorCode==="SEASON_REVISION_CONFLICT" || errorCode==="SEASON_DATE_ARCHIVED")
          return "產季已變更或日期已封存，沒有建立新單。請保留草稿，更新清單後重選出貨日。";
        return errorCode === "EXPECTED_SHIPPING_DATE_REQUIRED"
          ? "請選擇確定出貨日期。"
          : errorCode === "EXPECTED_SHIPPING_DATE_INVALID"
            ? "確定出貨日期格式不正確，請重新選擇。"
            : errorCode === "DELIVERY_TIME_SLOT_INVALID"
              ? "黑貓配達時段不正確，請重新選擇。"
              : errorCode === "PRODUCT_STOCK_INSUFFICIENT"
                ? "庫存不足，訂單尚未建立；請調整商品數量後再試。"
                : "訂單資料未通過後端檢查，訂單尚未建立；請確認內容後再試。";
      }

      async function performPendingAdminCreateOrderRecovery(options = {}) {
        const feedback =
          options.feedback || document.getElementById("new-order-feedback");
        const submitButton =
          options.submitButton || document.getElementById("new-order-submit");
        const pending = loadPendingAdminCreateRequest();
        const requestKey = String(
          pending?.requestKey || adminCreateRequestContext?.requestKey || "",
        ).trim();

        if (!requestKey) {
          adminCreateOrderChecking = false;
          adminCreateOrderSubmitting = false;
          if (submitButton) {
            submitButton.disabled = false;
            submitButton.innerText = "建立訂單";
          }
          if (feedback) {
            feedback.className = "admin-content-feedback is-error";
            feedback.innerText = "找不到待查核的建單識別碼，請重新整理訂單列表後搜尋。";
          }
          return false;
        }

        if (navigator.onLine === false) {
          return showPendingAdminCreateOfflineState(options);
        }

        adminCreateOrderChecking = true;
        adminCreateOrderSubmitting = true;
        if (submitButton) {
          submitButton.disabled = true;
          submitButton.formNoValidate = true;
          submitButton.innerText = "正在確認訂單結果…";
        }
        if (feedback) {
          feedback.className = "admin-content-feedback";
          feedback.innerText = "系統正在查詢原本的建單結果，不會再次建立或重扣庫存。";
        }

        // Policy budget, not a measured latency promise. A failed read must
        // never count as evidence that the original write did not arrive.
        const readDeadline = Date.now() + 45000;
        let lastStatus = "";
        let confirmedNotFoundCount = 0;
        let checkFailed = false;
        let sessionExpired = false;
        for (const delayMs of ADMIN_CREATE_AUTO_CHECK_DELAYS_MS) {
          if (delayMs > 0) {
            await new Promise((resolve) => window.setTimeout(resolve, Math.min(delayMs, Math.max(0, readDeadline - Date.now()))));
          }
          if (navigator.onLine === false) {
            return showPendingAdminCreateOfflineState(options);
          }
          if (!isPendingAdminCreateRequestActive(requestKey)) {
            return true;
          }
          const remainingMs = readDeadline - Date.now();
          if (remainingMs <= 0) { checkFailed = true; break; }
          let readingResponse = true;
          try {
            const recoverySessionToken = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "").trim();
            const response = await fetchWithTimeout(
              GAS_ORDERS_API_URL,
              {
                method: "POST",
                headers: {
                  "Content-Type": "text/plain;charset=utf-8",
                },
                diagnosticRequestId: bindAdminCreateMeasurementRequest("adminCheckCreateOrderResult", options.measurement),
                body: JSON.stringify({
                  action: "adminCheckCreateOrderResult",
                  adminSessionToken: recoverySessionToken,
                  requestKey,
                }),
              },
              Math.min(ADMIN_CREATE_CHECK_TIMEOUT_MS, remainingMs),
              true,
            );
            if (!isPendingAdminCreateRequestActive(requestKey)) return true;
            if (!response.ok) {
              checkFailed = true;
              if ([404, 408, 429].includes(response.status) || response.status >= 500) continue;
              break; // Includes HTTP 401/403: no automatic permission retries.
            }
            const result = await response.json();
            readingResponse = false;
            if (
              result?.action === "adminCheckCreateOrderResult" &&
              result?.errorCode === "ADMIN_SESSION_REQUIRED"
            ) {
              sessionExpired = true;
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
              break;
            }
            if (
              !response.ok ||
              result?.ok !== true ||
              result?.action !== "adminCheckCreateOrderResult"
            ) {
              checkFailed = true;
              break;
            }
            lastStatus = String(result.status || "");
            if (lastStatus === "completed") {
              return finishAdminCreateOrder(result, feedback, submitButton, recoverySessionToken, options.measurement);
            }
            if (lastStatus === "rolled_back" && result.protocol === 2) {
              clearPendingAdminCreateRequest();
              adminCreateRequestContext = null;
              adminCreateOrderSubmitting = false;
              adminCreateOrderChecking = false;
              if (submitButton) { submitButton.disabled = false; submitButton.formNoValidate = false; submitButton.innerText = "建立訂單"; }
              if (feedback) {
                feedback.className = "admin-content-feedback is-error";
                feedback.innerText = "原訂單未成立，庫存已確認回補。填寫內容已保留，請確認後再建立。";
              }
              return false;
            }
            if (lastStatus === "indeterminate") break;
            if (lastStatus !== "not_found") {
              checkFailed = true;
              break;
            }
            if (result.protocol !== 2 || result.safeToRetry !== true ||
                !/^adminCreateV2\|[A-Za-z0-9_-]{16,100}$/.test(requestKey)) {
              lastStatus = "indeterminate";
              break;
            }
            confirmedNotFoundCount += 1;
          } catch (error) {
            checkFailed = true;
            // Only retry transient transport/body failures. Business rejection
            // above stops immediately; an uncertain read can never permit resend.
            if (readingResponse && (error?.name === "AbortError" || error?.name === "TypeError" ||
                error?.name === "SyntaxError")) continue;
            break;
          }
        }

        const pendingPayload = getPendingAdminCreatePayload(pending);
        const canSafelyResend =
          isPendingAdminCreateRequestActive(requestKey) &&
          !sessionExpired &&
          !checkFailed &&
          lastStatus === "not_found" &&
          confirmedNotFoundCount === ADMIN_CREATE_AUTO_CHECK_DELAYS_MS.length &&
          pendingPayload;

        if (seasonViewEnabled && canSafelyResend && pendingPayload.seasonRevision!==seasonRevision) {
          // The three authoritative negative checks passed. A request from
          // before closure cannot commit now. Do not assign it a new revision.
          const msg = "產季已變更，原建單沒有補送。請先核對原單，再確認草稿和出貨日。";
          if (Number.isInteger(pendingPayload.seasonRevision) && pendingPayload.seasonRevision>=0 &&
              pendingPayload.seasonRevision<seasonRevision && readAdminCreateDraft()) {
            clearPendingAdminCreateRequest();
            adminCreateRequestContext=null;
          }
          adminCreateOrderChecking=!!loadPendingAdminCreateRequest(); adminCreateOrderSubmitting=false;
          if (submitButton) { submitButton.disabled=false; submitButton.formNoValidate=adminCreateOrderChecking;
            submitButton.innerText=adminCreateOrderChecking?"重新確認訂單結果":"建立訂單"; }
          if (feedback) {feedback.className="admin-content-feedback is-error";feedback.innerText=msg;}
          setAdminRefreshState(false,msg);
          return false;
        }
        if (canSafelyResend) {
          if (!pendingPayload.adminSessionToken) {
            sessionExpired = true;
            showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
          } else {
            if (submitButton) {
              submitButton.disabled = true;
              submitButton.innerText = "安全補送原訂單…";
            }
            if (feedback) {
              feedback.className = "admin-content-feedback";
              feedback.innerText =
                "後端已確認可沿用原識別碼補送，正在重新確認這筆訂單。";
            }
            try {
              const resendResponse = await fetchWithTimeout(
                GAS_ORDERS_API_URL,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "text/plain;charset=utf-8",
                  },
                  diagnosticRequestId: bindAdminCreateMeasurementRequest("adminCreateOrder", options.measurement),
                  body: JSON.stringify(pendingPayload),
                },
                ADMIN_CREATE_ORDER_TIMEOUT_MS,
                true,
              );
              const resendResult = await resendResponse.json();
              if (
                resendResponse.ok &&
                resendResult?.ok === true &&
                resendResult?.action === "adminCreateOrder" &&
                String(resendResult?.created?.orderNo || "").trim()
              ) {
                return finishAdminCreateOrder(
                  resendResult,
                  feedback,
                  submitButton,
                  pendingPayload.adminSessionToken,
                  options.measurement,
                );
              }

              const errorCode = String(resendResult?.errorCode || "");
              const serverConfirmedFailure = isConfirmedAdminCreateRejection(resendResponse, resendResult);
              if (errorCode === "ADMIN_SESSION_REQUIRED") {
                sessionExpired = true;
                (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
                showAdminAuthOverlay("⚠️ 登入已過期，請重新登入 LINE", true);
              } else if (
                serverConfirmedFailure &&
                errorCode !== "ORDER_CREATE_INDETERMINATE" &&
                errorCode !== "ORDER_CREATE_BUSY" &&
                errorCode !== "ADMIN_CREATE_REQUEST_KEY_CONFLICT"
              ) {
                clearPendingAdminCreateRequest();
                adminCreateRequestContext = null;
                adminCreateOrderSubmitting = false;
                adminCreateOrderChecking = false;
                if (submitButton) {
                  submitButton.disabled = false;
                  submitButton.innerText = "建立訂單";
                }
                if (feedback) {
                  feedback.className = "admin-content-feedback is-error";
                  feedback.innerText =
                    getAdminCreateRecoveryFailureMessage(errorCode);
                  if (submitButton) submitButton.formNoValidate = false;
                }
                return false;
              } else if (errorCode === "ADMIN_CREATE_REQUEST_KEY_CONFLICT") {
                lastStatus = "indeterminate";
              }
            } catch (error) {
              checkFailed = true;
            }
          }
        }

        adminCreateOrderSubmitting = false;
        adminCreateOrderChecking = true;
        if (navigator.onLine === false) {
          return showPendingAdminCreateOfflineState(options);
        }
        if (submitButton) {
          submitButton.disabled = sessionExpired;
          submitButton.innerText = sessionExpired
            ? "請先重新登入"
            : "重新確認訂單結果";
        }
        const unresolvedMessage =
          lastStatus === "indeterminate"
            ? "這筆訂單與庫存結果仍需核對。請勿重新建立或安排出貨，請先確認原訂單與庫存紀錄。"
            : pendingPayload
              ? "連線或後端目前無法完成確認。原訂單已保留，系統不會產生新的建單識別碼；稍後再按「重新確認訂單結果」。"
              : "這是舊版留下的待查核訂單，沒有可安全補送的原始內容。請重新整理後以客戶電話搜尋，請勿直接重建。";
        if (feedback) {
          feedback.className = "admin-content-feedback is-error";
          feedback.innerText = unresolvedMessage;
        }
        if (options.fromPageLoad === true) {
          setAdminRefreshState(false, `⚠️ ${unresolvedMessage}`);
        }
        return false;
      }

      async function checkPendingAdminCreateOrder(options = {}) {
        if (adminCreateRecoveryPromise) return adminCreateRecoveryPromise;
        const measurement = options.measurement || beginAdminCreateMeasurement();
        adminCreateRecoveryPromise = performPendingAdminCreateOrderRecovery(
          { ...options, measurement },
        ).finally(() => {
          adminCreateRecoveryPromise = null;
          if (!options.measurement) finishAdminCreateMeasurement(measurement);
        });
        return adminCreateRecoveryPromise;
      }

      function handleAdminCreateNetworkOffline() {
        if (!loadPendingAdminCreateRequest()) return;
        showPendingAdminCreateOfflineState();
      }

      function handleAdminCreateNetworkRestored() {
        if (!loadPendingAdminCreateRequest()) return;
        checkPendingAdminCreateOrder({ networkRestored: true }).catch(() => {
          // 回復由內部狀態處理，避免 online 事件產生未處理的 Promise。
        });
      }

      function handleAdminNetworkOffline() {
        if (typeof persistAdminCreateDraft === "function") {
          persistAdminCreateDraft();
        }
        handleAdminCreateNetworkOffline();
        if (hasRetryableAdminAuthCallback()) {
          setAdminNetworkRecoveryPending("authCallback");
          setAdminAuthRetryButtonMode(true);
          showAdminAuthOverlay(
            getAdminAuthErrorMessage("ADMIN_NETWORK_OFFLINE"),
            true,
            false,
            true,
            true,
          );
          return;
        }
        if (
          !adminInitialOrdersReady &&
          (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)
        ) {
          setAdminNetworkRecoveryPending("orders");
          showAdminAuthOverlay(
            "⚠️ 網路已斷線，登入仍保留；連線恢復後會自動重新讀取訂單。",
            false,
            true,
            true,
            true,
          );
        }
      }

      async function handleAdminNetworkRestored() {
        void flushPendingAdminAuthDiagnostics();
        handleAdminCreateNetworkRestored();
        if (adminNetworkRecoveryInFlight) return;
        const recovery = adminNetworkRecoveryPending;
        if (!recovery) return;
        adminNetworkRecoveryInFlight = true;
        try {
          if (ADMIN_NETWORK_SETTLE_MS > 0) {
            showAdminAuthOverlay(
              "網路已恢復，正在等待連線穩定...",
              false,
              false,
              false,
              true,
            );
            await new Promise(resolve =>
              window.setTimeout(resolve, ADMIN_NETWORK_SETTLE_MS),
            );
          }
          if (adminBrowserIsOffline()) return;
          if (recovery === "startAuth" || isAdminForceLoginQueued()) {
            clearAdminNetworkRecoveryPending("startAuth");
            await startAdminAuth(adminPendingAuthForceLogin);
            return;
          }
          if (recovery === "authCallback" && hasRetryableAdminAuthCallback()) {
            clearAdminNetworkRecoveryPending("authCallback");
            showAdminAuthOverlay(
              "網路已恢復，正在再次確認登入...",
              false,
              false,
              false,
              true,
            );
            window.location.reload();
            return;
          }
          if (
            recovery === "orders" &&
            (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)
          ) {
            for (
              let attempt = 0;
              attempt < ADMIN_NETWORK_RETRY_DELAYS_MS.length;
              attempt += 1
            ) {
              const delayMs = ADMIN_NETWORK_RETRY_DELAYS_MS[attempt];
              if (delayMs > 0) {
                showAdminAuthOverlay(
                  "連線仍在恢復，系統會再讀取一次訂單...",
                  false,
                  false,
                  false,
                  true,
                );
                await new Promise(resolve => window.setTimeout(resolve, delayMs));
              }
              if (adminBrowserIsOffline()) return;
              const recovered = await refreshAdminOrdersFromOverlay({
                networkRecovery: true,
              });
              if (recovered === true) return;
              if (adminNetworkRecoveryPending !== "orders") return;
            }
            showAdminAuthOverlay(
              "⚠️ 網路已恢復，但訂單仍無法讀取；登入資料已保留，請稍後按「重新讀取訂單」。",
              false,
              true,
            );
          }
        } finally {
          adminNetworkRecoveryInFlight = false;
        }
      }

      async function recoverPendingAdminCreateOrderOnLoad() {
        if (!loadPendingAdminCreateRequest()) return false;
        return checkPendingAdminCreateOrder({ fromPageLoad: true });
      }

      async function handleNewOrderSubmit(event) {
        event.preventDefault();
        if (adminCreateOrderSubmitting || adminGroupOrderSubmitting) return;
        if (adminCreateOrderChecking || loadPendingAdminCreateRequest()) {
          await checkPendingAdminCreateOrder();
          return;
        }
        if (adminCreateProductsRefreshing || adminAddOrderOpening) return;
        if (!(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)) {
          persistAdminCreateDraft();
          setAdminAuthRetryButtonMode(false);
          showAdminAuthOverlay("登入已過期，填寫內容已保留，請重新登入後繼續。", true);
          return;
        }
        const pendingChild = loadPendingAdminGroupCreateRequest();
        if (pendingChild?.action === "adminCreateGroupOrderChild") {
          if (getNewOrderGroupId() !== pendingChild.payload.groupOrderId) {
            setGroupOrderFeedback("上一筆團體子單結果尚未確認，請重新開啟新增訂單，先確認原子單結果。", true, "new-order-feedback");
            return;
          }
          await submitGroupChild(event);
          return;
        }
        if (!adminProductsReady) { await refreshAdminCreateProducts(); return; }

        if (getNewOrderGroupId()) {
          await submitGroupChild(event);
          return;
        }

        const feedback = document.getElementById("new-order-feedback");
        const submitButton = document.getElementById("new-order-submit");
        const modalRows = [
          ...document.querySelectorAll("#modal-product-list .product-edit-row"),
        ];
        const items = modalRows.map((row) => ({
          code: row.querySelector(".modal-spec-select")?.value || "",
          qty: Number(row.querySelector(".modal-qty-input")?.value || 0),
        }));
        const codes = items.map((item) => item.code);

        if (
          !items.length ||
          items.some(
            (item) =>
              !item.code || !Number.isInteger(item.qty) || item.qty <= 0,
          ) ||
          new Set(codes).size !== codes.length
        ) {
          feedback.className = "admin-content-feedback is-error";
          feedback.innerText = "商品至少一列，SKU 不可重複，數量須為正整數。";
          return;
        }

        if (items.every(item => getProductByCode(item.code)?.shippingRule === 'with_main')) {
          feedback.className = "admin-content-feedback is-error";
          feedback.innerText = groupShippingMessage('MAIN_PRODUCT_REQUIRED');
          return;
        }
        const payload = {
          action: "adminCreateOrder",
          adminSessionToken: String(
            (window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "",
          ).trim(),
          recipientName:
            document.getElementById("new-name")?.value.trim() || "",
          recipientPhone:
            document.getElementById("new-phone")?.value.trim() || "",
          recipientAddress:
            document.getElementById("new-address")?.value.trim() || "",
          buyerName:
            document.getElementById("new-sender-name")?.value.trim() || "",
          buyerPhone:
            document.getElementById("new-sender-phone")?.value.trim() || "",
          customerNote: document.getElementById("new-note")?.value.trim() || "",
          adminNote:
            document.getElementById("new-admin-note")?.value.trim() || "",
          showOaTextOrderMarker:
            document.getElementById("new-oa-text-order-marker")?.checked ===
            true,
          paymentState:
            document.getElementById("new-payment-method")?.value || "",
          expectedShippingDate:
            document.getElementById("new-expected-shipping-date")?.value || "",
          deliveryTimeSlot:
            document.getElementById("new-delivery-time-slot")?.value || "4",
          // Existing shipping fields are preserved. New create requests require
          // the durable receipt backend before this page is released.
          requestedShippingBatchId: "",
          discountAmount: Number(
            document.getElementById("new-discount-amount")?.value || 0,
          ),
          discountReason:
            document.getElementById("new-discount-reason")?.value.trim() || "",
          customerId: adminSelectedCustomer?.customerId || "",
          syncCustomerProfile:
            document.getElementById("admin-sync-customer-profile")?.checked ===
            true,
          items,
        };

        if (payload.paymentState === "cod" && document.getElementById("new-cod-amount-mode")?.value === "manual") {
          const raw = document.getElementById("new-cod-amount")?.value.trim() || "";
          if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
            feedback.className = "admin-content-feedback is-error";
            feedback.innerText = "代收金額須為 0 或正整數。";
            return;
          }
          payload.codCollectionAmount = Number(raw);
        }

        ensureAdminCreateRequestContext(payload);
        payload.requestKey = adminCreateRequestContext.requestKey;

        if (
          !payload.adminSessionToken ||
          !payload.recipientName ||
          !payload.recipientPhone ||
          !payload.recipientAddress ||
          !payload.buyerName ||
          !payload.buyerPhone ||
          !payload.expectedShippingDate ||
          !adminWorkflowIsValidDate(payload.expectedShippingDate) ||
          !["1", "2", "4"].includes(payload.deliveryTimeSlot) ||
          !Number.isInteger(payload.discountAmount) ||
          payload.discountAmount < 0
        ) {
          feedback.className = "admin-content-feedback is-error";
          feedback.innerText = "請完整填寫必填欄位，優惠金額須為非負整數。";
          return;
        }

        adminCreateOrderSubmitting = true;
        adminCreateOrderChecking = false;
        const createMeasurement = beginAdminCreateMeasurement();
        persistAdminCreateDraft();
        if (seasonViewEnabled) payload.seasonRevision = seasonRevision;
        storePendingAdminCreateRequest(payload);
        submitButton.disabled = true;
        submitButton.innerText = "建立中…";
        feedback.className = "admin-content-feedback";
        feedback.innerText = "";

        try {
          const response = await fetchWithTimeout(
            GAS_ORDERS_API_URL,
            {
              method: "POST",
              headers: {
                "Content-Type": "text/plain;charset=utf-8",
              },
              diagnosticRequestId: bindAdminCreateMeasurementRequest("adminCreateOrder", createMeasurement),
              body: JSON.stringify(payload),
            },
            ADMIN_CREATE_ORDER_TIMEOUT_MS,
            true,
          );
          const result = await response.json();
          if (
            !response.ok ||
            !result ||
            result.ok !== true ||
            result.action !== "adminCreateOrder" ||
            !result.created ||
            !String(result.created.orderNo || "").trim()
          ) {
            if (result?.errorCode === "ADMIN_SESSION_REQUIRED") {
              (window.AdminSessionStorage || sessionStorage).removeItem(ADMIN_LINE_SESSION_TOKEN_KEY);
              persistAdminCreateDraft();
              setAdminAuthRetryButtonMode(false);
              showAdminAuthOverlay("登入已過期，填寫內容已保留，請重新登入後繼續。", true);
            }
            const createError = new Error(
              result?.errorCode || "ORDER_CREATE_FAILED",
            );
            createError.serverConfirmed = isConfirmedAdminCreateRejection(response, result);
            createError.shortages = Array.isArray(result?.shortages)
              ? result.shortages
              : [];
            throw createError;
          }

          await finishAdminCreateOrder(result, feedback, submitButton, payload.adminSessionToken, createMeasurement);
        } catch (error) {
          createMeasurement.code = error?.name === "AbortError" ? "GAS_TIMEOUT"
            : error?.name === "TypeError" ? "NETWORK_ERROR" : error?.message || "UNCONFIRMED";
          feedback.className = "admin-content-feedback is-error";
          if (error.message === "ORDER_CREATE_LOCAL_UPDATE_FAILED") {
            feedback.innerText =
              "訂單已建立，但畫面未能加入新卡片。請重新整理後確認訂單編號，請勿重複建立。";
            submitButton.innerText = "請先重新整理確認";
            return;
          }
          if (
            error?.name === "AbortError" ||
            error?.serverConfirmed !== true ||
            ["ORDER_CREATE_INDETERMINATE", "ORDER_CREATE_BUSY", "ADMIN_CREATE_REQUEST_KEY_CONFLICT"].includes(error?.message)
          ) {
            adminCreateOrderSubmitting = false;
            adminCreateOrderChecking = true;
            await checkPendingAdminCreateOrder({
              feedback,
              submitButton,
              automatic: true,
              measurement: createMeasurement,
            });
            return;
          }
          clearPendingAdminCreateRequest();
          adminCreateRequestContext = null;
          adminCreateOrderChecking = false;
          adminCreateOrderSubmitting = false;
          submitButton.disabled = false;
          submitButton.innerText = "建立訂單";
          feedback.innerText =
            ["SEASON_REVISION_CONFLICT","SEASON_DATE_ARCHIVED"].includes(error.message)
              ? getAdminCreateRecoveryFailureMessage(error.message)
              : error.message === "EXPECTED_SHIPPING_DATE_REQUIRED"
              ? "請選擇確定出貨日期。"
              : error.message === "EXPECTED_SHIPPING_DATE_INVALID"
                ? "確定出貨日期格式不正確，請重新選擇。"
              : error.message === "DELIVERY_TIME_SLOT_INVALID"
                ? "黑貓配達時段不正確，請重新選擇。"
              : error.message === "COD_COLLECTION_AMOUNT_INVALID"
                ? "代收金額須為 0 或正整數，且僅適用貨到付款。"
              : error.message === "PRODUCT_STOCK_INSUFFICIENT"
                ? `庫存不足，訂單尚未建立。${
                    Array.isArray(error.shortages) && error.shortages.length
                      ? `\n${error.shortages
                          .map(
                            (item) =>
                              `${String(item?.grade || item?.code || "商品")} 目前剩 ${Number(item?.available) || 0} 盒，本次需要 ${Number(item?.requested) || 0} 盒。`,
                          )
                          .join("\n")}`
                      : ""
                  }`
              : "訂單建立失敗，請確認資料後再試。";
        } finally {
          finishAdminCreateMeasurement(createMeasurement);
        }
      }
      // The complete page DOM and all main-script declarations are now ready.
      // Begin the authorized read while optional printing/push modules download.
      let adminPageInitializationStarted = false;
      window.addEventListener("DOMContentLoaded", initializeAdminPage, { once: true });
      void initializeAdminPage();

// Presentation and receipt metadata never replace the on-disk inventory identity.
function catalogProjection_(p) {
  const citrus = p.variety === '日本蜜柑' || p.variety === '火燒柑' || p.shippingProfile === 'mikan'
  const pear = p.variety === '牛奶梨' || p.variety === '蔗香梨' || ['pear','legacyPear'].includes(p.shippingProfile)
  const attached = p.variety === '香茅系列' || p.shippingRule==='with_main'
  const series = String(p.productSeries || '').trim()
  const spec = pear ? p.category : attached ? (/300ml$/i.test(p.grade) ? '300ml' : '') : p.count
  let style = series
  if(citrus){
    if(series === '五斤' && spec === '5斤') style='禮盒版'
    if(series === 'Ｑ版五斤' && spec === '5斤' || series === 'Ｑ版') style='Q版'
    if(style === spec) style=''
  }
  if(attached && series === '香茅皂12塊贈露噴霧一瓶') style='12塊贈純露噴霧一瓶'
  if(attached && series === '單瓶' && spec==='300ml')style=''
  const base=attached ? String(p.grade).replace(/ 300ml$/i,'') : p.variety
  let label=citrus || attached ? [[base,spec].filter(Boolean).join(' '),style].filter(Boolean).join('｜') : ''
  let unit=attached && ['六瓶組','香茅皂12塊贈露噴霧一瓶'].includes(series) ? '組' : attached && series==='單瓶' ? '瓶' : '盒'
  const groupOptions=p.catalogGroupOptions
  if(groupOptions?.fields){
    const fields=groupOptions.fields
    const bits=[fields.group?p.variety:'',fields.name&&!citrus&&!pear?(attached?base:p.grade):'',
      fields.grade?p.grade:'',fields.package&&spec!=='一般禮盒'?spec:'',
      fields.variants!=='hide'?style:'',fields.count&&pear?p.count:'']
    label=Array.from(new Set(bits.filter(Boolean))).join('｜')||label
    if(!attached)unit=groupOptions.unit||unit
  }
  const custom=p.catalogDisplay
  const baseView={label,unit,spec,style,fruitCount:pear ? parseInt(p.count,10) : null}
  if(custom && custom.id===p.id && custom.code===p.code)return {...baseView,label:custom.label,unit:custom.unit,spec:custom.spec}
  return baseView
}

function catalogComponents_(p) {
 if(p.catalogDisplay&&Array.isArray(p.catalogDisplay.components))return p.catalogDisplay.components.map(part=>part.slice())
 const v=catalogProjection_(p)
 if(v.fruitCount)return [[p.variety+' '+p.grade,v.fruitCount,'顆']]
 if(['日本蜜柑','火燒柑'].includes(p.variety)&&/^\d+斤$/.test(p.count))return [[p.variety,parseInt(p.count,10),'斤']]
 if(p.variety==='香茅系列'){
  const lines={
   'PR-SPEC-0C-2':[['波比皂',12,'塊'],['純露噴霧',1,'瓶',true]],
   'PR-SPEC-0C':[['波比皂',6,'塊']],
   'PR-300ML-300C':[['純露噴霧 300ml',1,'瓶']],
   'PR-SPEC-0C-3':[['滾珠瓶',1,'瓶']],
   'PR-SPEC-0C-4':[['滾珠瓶',6,'瓶']]
  }
  return lines[p.code]||[]
 }
 return []
}

function normalizeCatalogComponents_(value) {
 if(!Array.isArray(value)||value.length>50)throw Error('CATALOG_COMPONENTS_INVALID')
 const seen=new Set()
 return value.map(part=>{
  if(!Array.isArray(part)||(part.length!==3&&part.length!==4))throw Error('CATALOG_COMPONENTS_INVALID')
  const name=typeof part[0]==='string'?part[0].trim().normalize('NFC'):''
  const quantity=part[1],unit=part[2],gift=part[3]===true
  if(!name||name.length>80||/[\u0000-\u001f\u007f<>｜|]/.test(name)||
     !Number.isSafeInteger(quantity)||quantity<1||quantity>100000||
     !['盒','瓶','組','袋','箱','包','罐','個','件','入','顆','塊','支','份','斤','公斤','克','毫升','公升','ml','g','kg'].includes(unit)||
     (part.length===4&&typeof part[3]!=='boolean'))throw Error('CATALOG_COMPONENTS_INVALID')
  const key=JSON.stringify([name,unit,gift])
  if(seen.has(key))throw Error('CATALOG_COMPONENTS_INVALID')
  seen.add(key)
  return gift?[name,quantity,unit,true]:[name,quantity,unit]
 })
}

function preparationTotals(orders,group,batch,exclude){
 const result=new Map(),unknown=new Set(),seen=new Set()
 for(const o of orders){
  if(['已取消','已寄出'].includes(o.orderStatus)||batch&&o.prepBatch!==batch)continue
  if(!o.orderNo||seen.has(o.orderNo)||typeof o.prepUnpaid!=='boolean'){
   unknown.add(o.orderNo||'缺少單號');continue
  }
  seen.add(o.orderNo)
  if(exclude&&o.prepUnpaid)continue
  const parsed=getManifestDisplayItems_(o)
  if(!parsed.reliable||parsed.items.reduce((s,i)=>s+i.qty,0)!==Number(o.totalBoxes)){
   unknown.add(o.orderNo);continue
  }
  for(const item of parsed.items){
   const id=item.id||getShippingManifestProductId(item.label,item.unitPrice)
   const product=id&&adminProductCatalog.find(p=>p.id===id)
   const itemGroup=item.group||(product&&product.variety)
   if(!itemGroup){unknown.add(o.orderNo);continue}
   if(group&&itemGroup!==group)continue
   const parts=item.id?item.components:catalogComponents_(Object.assign({},product,{catalogDisplay:undefined,catalogGroupOptions:undefined}))
   if(!parts.length)unknown.add(o.orderNo)
   for(const [label,amount,unit,gift] of parts){
    const key=JSON.stringify([label,unit])
    const stat=result.get(key)||{label,unit,qty:0,gifts:0,unpaid:0,orders:[]}
    const n=amount*item.qty
    stat.qty+=n
    if(gift)stat.gifts+=n
    if(o.prepUnpaid)stat.unpaid+=n
    stat.orders.push(o.orderNo+' × '+n)
    result.set(key,stat)
   }
  }
 }
 return {totals:[...result.values()],unknown:[...unknown]}
}

function preparationUnallocatedGroups_(groups, selectedGroup='') {
 const pending=[]
 for(const group of groups){
  if(group.status!=='open')continue
  for(const line of group.items||[]){
   if(!Number.isSafeInteger(line.remainingQty)||line.remainingQty<1)continue
   const product=adminProductCatalog.find(p=>p.code===line.code)
   if(selectedGroup&&product&&product.variety!==selectedGroup)continue
   const view=product&&catalogProjection_(product)
   pending.push({groupOrderId:group.groupOrderId,
    label:view?.label||(product&&getAdminProductOrderDisplayName(product))||line.code+'（商品待核對）',
    qty:line.remainingQty,unit:view?.unit||'份'})
  }
 }
 return pending
}

function renderCatalogPreparation(anchor,orders,pending,ready){
 document.getElementById('preparationList')?.remove()
 if(!ready)return
 const panel=document.createElement('details')
 panel.id='preparationList'
 const summary=document.createElement('summary')
 summary.textContent=pending?'未排程需求（不列入當日備貨）':'備貨明細（依目前出貨篩選）'
 panel.append(summary)
 function select(title,values){
  const el=document.createElement('select')
  el.setAttribute('aria-label',title)
  el.add(new Option(title,''))
  for(const v of new Set(values.filter(Boolean)))el.add(new Option(v,v))
  panel.append(el)
  return el
 }
 const group=select('全部商品群組',adminProductCatalog.map(p=>p.variety))
 const batch=select('全部批次',orders.map(o=>o.prepBatch))
 const skip=document.createElement('input'),label=document.createElement('label')
 skip.type='checkbox';label.append(skip,'排除未付轉帳')
 const details=document.createElement('section')
 const unallocated=document.createElement('section')
 panel.append(label,details,unallocated)
 let groups=null,groupError='',groupLoading=false
 function showUnallocated(){
  unallocated.replaceChildren()
  const heading=document.createElement('h4')
  heading.textContent='未分配團單預估（未列入出貨日或批次合計）'
  unallocated.append(heading)
  if(groupError){unallocated.append('團單讀取失敗，請重新整理。');return}
  if(groups===null){unallocated.append(groupLoading?'讀取團單中…':'團單尚未載入。');return}
  const entries=preparationUnallocatedGroups_(groups,group.value)
  if(!entries.length)unallocated.append('沒有未分配的團單商品。')
  for(const entry of entries){
   const line=document.createElement('div')
   line.textContent=entry.groupOrderId+'　'+entry.label+' × '+entry.qty+entry.unit
   unallocated.append(line)
  }
 }
 async function loadGroups(){
  if(typeof postGroupOrderAction!=='function'){
   unallocated.hidden=true
   return
  }
  if(groups!==null||groupLoading)return
  groupLoading=true;groupError='';showUnallocated()
  try{
   const result=await postGroupOrderAction({action:'adminReadGroupOrders'})
   if(!result||!Array.isArray(result.groups))throw Error()
   if(panel.isConnected)groups=result.groups
  }catch{groupError='failed'}
  finally{groupLoading=false;if(panel.isConnected)showUnallocated()}
 }
 function show(){
  details.replaceChildren()
  const report=preparationTotals(orders,group.value,batch.value,skip.checked)
  for(const line of report.totals){
   const row=document.createElement('details'),title=document.createElement('summary')
   title.textContent=line.label+' '+line.qty+' '+line.unit+'（含贈品 '+line.gifts+'、未付 '+line.unpaid+'）'
   row.append(title,line.orders.join('、'));details.append(row)
  }
  if(report.unknown.length)details.append('部分資料待核對，請勿依此總量備貨。'+report.unknown.join('、'))
  else if(!report.totals.length)details.append('所選範圍沒有待備貨商品。')
  showUnallocated()
 }
 panel.addEventListener('change',show)
 panel.addEventListener('toggle',()=>{if(panel.open){show();loadGroups()}})
 anchor.after(panel)
}

function openCatalogLayout(name){
 const state=adminSiteSettings.catalogLayouts
 if(!state||state.disabled||!adminProductCatalogVersion){setProductManagementFeedback('請重新載入商品設定。','error');return}
 const version=adminProductCatalogVersion,group=state.groups.find(g=>g.name===name)
 const products=adminProductCatalog.filter(p=>p.variety===name)
 const dlg=document.createElement('dialog')
 dlg.className='layout-dialog'
 dlg.setAttribute('aria-label', name+'・包裝與顯示')
 const make=(tag,text,parent=dlg)=>{const el=document.createElement(tag);el.textContent=text;parent.append(el);return el}
 const top=make('header','')
 make('h2',name+'・包裝與顯示',top)
 const dismiss=make('button','關閉',top)
 const body=make('div','');body.className='layout-body'
 const settings=make('section','',body);settings.className='layout-settings'
 const choices=make('div','',settings)
 make('h3','包裝選項',choices)
 const specLabel=make('label','包裝規格（每行一項）',choices)
 const specs=make('textarea','',specLabel)
 specs.rows=3
 specs.setAttribute('aria-label','包裝規格')
 const defaults=['日本蜜柑','火燒柑'].includes(name)?['5斤','10斤','30斤']:['牛奶梨','蔗香梨'].includes(name)?['一般禮盒','兩粒禮盒']:[]
 specs.value=(group?.specs||[...new Set([...defaults,...products.map(p=>catalogProjection_(p).spec).filter(Boolean)])]).join('\n')
 const list=()=>specs.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
 const options=group?.options||{
  fields:{group:name!=='香茅系列',name:!['牛奶梨','蔗香梨','日本蜜柑','火燒柑'].includes(name),
   grade:['牛奶梨','蔗香梨'].includes(name),count:['牛奶梨','蔗香梨'].includes(name),
   package:true,variants:'auto',photos:true},unit:'盒'
 }
 const optionBox=make('fieldset','',settings)
 make('legend','群組顯示欄位',optionBox)
 const checks=make('div','',optionBox);checks.className='layout-checks'
 const switches={}
 for(const [key,title] of [['group','顯示商品群組'],['name','顯示商品名稱'],['grade','顯示級別'],['package','顯示包裝規格'],['count','顯示每盒顆數']]){
  const label=make('label','',checks)
  const control=make('input','',label);control.type='checkbox';control.checked=!!options.fields[key]
  label.append(title);switches[key]=control
 }
 const variantsField=make('label','款式顯示 ',optionBox),variants=make('select','',variantsField)
 for(const [key,title] of [['auto','有款式時顯示'],['always','顯示'],['hide','隱藏']])variants.add(new Option(title,key))
 variants.value=options.fields.variants
 const unitField=make('label','預設銷售單位 ',optionBox),defaultUnit=make('select','',unitField)
 for(const value of ['盒','瓶','組','袋','箱','包','罐','個','件','入','顆','塊','支','份'])defaultUnit.add(new Option(value,value))
 defaultUnit.value=options.unit||'盒'
 const readOptions=()=>({fields:{...Object.fromEntries(Object.entries(switches).map(([k,v])=>[k,v.checked])),variants:variants.value,photos:true},unit:defaultUnit.value})
 make('p','更改顯示欄位會重組全組名稱，變更預設單位會套用到全組。',optionBox)
 const copy=make('select','',choices)
 copy.setAttribute('aria-label','複製其他群組的包裝選項')
 copy.add(new Option('複製其他群組的包裝選項',''))
 for(const g of state.groups.filter(g=>g.name!==name))copy.add(new Option(g.name,g.name))
 const title=make('h3','商品設定與預覽',body)
 make('small',products.length+' 個款式',title)
 make('p','選擇包裝後請核對名稱。每盒顆數、重量、售價與運費維持不變。',body)
 const fields=products.map(p=>{
  const view=catalogProjection_(p)
  const row=make('section','',body);row.className='layout-item'
  const box=make('div','',row)
  const identity=make('h4',view.label||getAdminProductOrderDisplayName(p),box)
  make('small',p.code,identity)
  const input=(tag,caption)=>{
   const label=make('label',caption,box)
   const el=make(tag,'',label)
   el.setAttribute('aria-label',caption)
   return el
  }
  const spec=input('select','包裝規格'),unit=input('select','銷售單位'),label=input('input','顯示名稱')
  const sync=(current=spec.value)=>{
   spec.replaceChildren(new Option('不顯示',''))
   for(const option of list())spec.add(new Option(option,option))
   if(current&&!list().includes(current))spec.add(new Option('請重新選擇 · '+current,current))
   spec.value=current||''
  }
  sync(view.spec)
  for(const v of ['盒','瓶','組','袋','箱','包','罐','個','件','入','顆','塊','支','份'])unit.add(new Option(v,v))
  unit.value=view.unit;label.maxLength=40
  label.value=view.label||getAdminProductOrderDisplayName(p)
  const components=input('textarea','每售一份的備貨內容')
  components.rows=3
  components.placeholder='品名｜數量｜單位｜贈品（選填）'
  components.value=catalogComponents_(p).map(part=>part.slice(0,3).join('｜')+(part[3]?'｜贈品':'')).join('\n')
  const readComponents=()=>normalizeCatalogComponents_(components.value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
   const parts=line.split(/[｜|]/).map(value=>value.trim())
   if(parts.length<3||parts.length>4||parts.length===4&&parts[3]!=='贈品')throw Error('CATALOG_COMPONENTS_INVALID')
   return [parts[0],Number(parts[1]),parts[2],parts[3]==='贈品']
  }))
  const aside=make('aside','',row)
  make('h4','即時預覽',aside)
  const preview=make('dl','',aside)
  function show(){
   const s=label.value.trim(),price='$'+formatAdminMoney(p.price)
   preview.replaceChildren()
   for(const t of ['建單　'+s+'｜'+price,'前台　'+(p.status==='上架'&&p.shippingRule!=='with_main'?s+'｜'+price:'未公開'),'明細　'+s+' × 1'+unit.value,'LINE 預覽　'+s+' 1'+unit.value+' '+price]){
    const split=t.indexOf('　')
    make('dt',t.slice(0,split),preview)
    make('dd',t.slice(split+1),preview)
   }
  }
  const generate=()=>{
   const opts=readOptions(),f=opts.fields
   const bits=[f.group&&p.variety,f.name&&p.grade===p.count&&p.grade!==spec.value&&p.grade,
    f.name&&p.grade!==p.count&&p.grade,f.grade&&p.grade,f.package&&spec.value!=='一般禮盒'&&spec.value,
    f.variants!=='hide'&&view.style,f.count&&p.count]
   label.value=[...new Set(bits.filter(Boolean))].join('｜');show()
  }
  spec.onchange=generate
  unit.onchange=label.oninput=show;show()
  return {sync:()=>sync(),generate,setDefaultUnit:value=>{unit.value=value;show()},read:()=>({id:p.id,code:p.code,spec:spec.value,unit:unit.value,label:label.value.trim(),components:readComponents()})}
 })
 optionBox.addEventListener('change',event=>{
  if(event.target===defaultUnit)fields.forEach(f=>f.setDefaultUnit(defaultUnit.value))
  else fields.forEach(f=>f.generate())
 })
 specs.oninput=()=>fields.forEach(f=>f.sync())
 copy.onchange=()=>{const g=state.groups.find(g=>g.name===copy.value);if(g){specs.value=[...new Set([...list(),...g.specs])].join('\n');specs.oninput()}}
 const bottom=make('footer','')
 const message=make('p','',bottom);message.setAttribute('role','status')
 const copyBox=make('details','',body)
 make('summary','複製已儲存的設定，建立新群組',copyBox)
 make('p','新群組會沿用欄位、包裝、預設單位及運費方案。可以再建立自己的商品。',copyBox)
 const targetName=make('input','',copyBox)
 targetName.placeholder='新的商品群組名稱';targetName.maxLength=40
 const copyGroupButton=make('button','複製群組設定',copyBox)
 let copyKey=''
 let lastTarget=''
 copyGroupButton.onclick=async()=>{
  const target=targetName.value.trim()
  if(!target){message.textContent='請輸入新群組名稱。';return}
  const token=(window.AdminSessionStorage||sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)
  if(!token){message.textContent='請重新登入。';return}
  if(target!==lastTarget){lastTarget=target;copyKey=(crypto.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2))}
  copyGroupButton.disabled=true
  try{
   const sourceRevision=(adminSiteSettings.productGroupSettings||[]).find(g=>g.name===name&&!g.deleted)?.revision||0
   const res=await fetchWithTimeout(GAS_ORDERS_API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'adminSaveProductGroup',copyGroup:{source:name,target,requestKey:copyKey,sourceRevision},expectedRevision:state.revision,catalogVersion:version,adminSessionToken:token})},60000,true)
   const reply=await res.json()
   if(!res.ok||!reply.ok||!reply.siteSettings||!Array.isArray(reply.products))throw Error(reply.error||'COPY_FAILED')
   if((window.AdminSessionStorage||sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)!==token||adminProductCatalogVersion!==version)throw Error()
   adminSiteSettings={...adminSiteSettings,...reply.siteSettings};adminProductCatalog=reply.products;adminProductCatalogVersion=reply.catalogVersion
   renderProductManagement();refreshNewOrderProductOptions();dlg.close()
  }catch{message.textContent='群組尚未確認建立。請重新整理核對名稱與設定。'}
  finally{copyGroupButton.disabled=false}
 }
 const close=make('button','取消',bottom),save=make('button','儲存設定',bottom)
 dismiss.onclick=close.onclick=()=>dlg.close()
 dlg.onclose=()=>dlg.remove()
 save.onclick=async()=>{
  let layout
  try{layout={name,specs:list(),items:fields.map(f=>f.read()),options:readOptions()}}
  catch{message.textContent='備貨內容請逐行填寫品名、正整數數量、單位及選填的贈品標記。';return}
  if(layout.items.some(x=>!x.label||x.spec&&!layout.specs.includes(x.spec))){message.textContent='請確認顯示名稱，並重新選擇已移除的包裝規格。';return}
  const token=(window.AdminSessionStorage||sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)
  if(!token){message.textContent='請重新登入。';return}
  save.disabled=true
  try{
   const res=await fetchWithTimeout(GAS_ORDERS_API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'adminSaveProductGroup',layout,expectedRevision:state.revision,catalogVersion:version,adminSessionToken:token})},60000,true)
   const reply=await res.json()
   if(!res.ok||!reply.ok||!reply.layouts||!Array.isArray(reply.products))throw Error()
   if((window.AdminSessionStorage||sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY)!==token||adminProductCatalogVersion!==version)throw Error()
   adminSiteSettings.catalogLayouts=reply.layouts;adminProductCatalog=reply.products
   renderProductManagement();refreshNewOrderProductOptions();dlg.close()
  }catch{message.textContent='未確認儲存，請重新讀取並核對設定。'}
  finally{save.disabled=false}
 }
 document.body.append(dlg);dlg.showModal()
}
