function confirmProductSetting(message, title = "確認商品設定") {
  const dialog = document.getElementById("product-setting-confirmation");
  if (dialog.open) return Promise.resolve(false);
  dialog.querySelector("#product-setting-confirmation-title").textContent = title;
  dialog.querySelector("p").textContent = message;
  dialog.returnValue = "";
  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    dialog.showModal();
  });
}

const shippingSaveButton = document.getElementById("shipping-save");
const shippingSaveStatus = document.getElementById("shipping-save-status");
let shippingSavedRates = null;
let shippingSettingsRequestPending = false;

function displayShippingPhase(phase, text) {
  const form = document.getElementById("shipping-settings-form");
  form.dataset.phase = phase;
  window.CatalogFreight?.phase(phase);
  form.querySelector(".rate-workspace").inert = ["loading","failed","saving"].includes(phase);
  form.querySelector(".rate-workspace").setAttribute("aria-busy",String(["loading","saving"].includes(phase)));
  shippingSaveStatus.textContent = text;
  shippingSaveButton.textContent = phase==="saving" ? "儲存中…" : "儲存運費設定";
}

async function loadAdminShippingSettings() {
  if (shippingSettingsRequestPending) return;
  shippingSettingsRequestPending = true;
  shippingSaveButton.disabled = true;
  displayShippingPhase("loading", "正在讀取運費設定…");
  try {
    const products = await fetchAdminProductCatalogFromGas({ fresh: true, preserveDraft: true });
    if (!Array.isArray(products)) throw new Error("PRODUCT_CATALOG_UNAVAILABLE");
    shippingSavedRates = adminSiteSettings.seasonalShippingRates || null;
    window.CatalogFreight?.profiles();
    document.getElementById("shipping-settings-form").dispatchEvent(new CustomEvent("shipping-rates-loaded", { detail: shippingSavedRates }));
    displayShippingPhase(shippingSavedRates ? "ready" : "default", shippingSavedRates ? "已載入運費設定" : "目前使用原有運費。儲存後會啟用以下產季方案。");
    shippingSaveButton.disabled = false;
  } catch {
    displayShippingPhase("failed", "運費設定讀取失敗，請按「重新讀取」。");
  } finally {
    shippingSettingsRequestPending = false;
  }
}

async function saveAdminShippingSettings() {
  if (shippingSettingsRequestPending || shippingSaveButton.disabled || !window.CatalogFreight.canSave()) return;
  const form = document.getElementById("shipping-settings-form");
  if (!form.reportValidity()) return;
  const detail = {};
  form.dispatchEvent(new CustomEvent("shipping-rates-requested", { detail }));
  let rates;
  try {
    rates = normalizeSeasonalShippingRates(detail.rates);
  } catch {
    displayShippingPhase("error", "請確認所有費率皆為有效整數，且本島完整箱免運。");
    return;
  }
  if (!await confirmProductSetting("儲存後會更新訂購頁和後台的新單運費。確定儲存？", "確認儲存運費")) return;
  const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "");
  shippingSettingsRequestPending = true;
  shippingSaveButton.disabled = true;
  displayShippingPhase("saving", "正在儲存運費設定…");
  try {
    const response = await fetchWithTimeout(GAS_ORDERS_API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "adminSaveSeasonalShipping", adminSessionToken: token, rates, expected: shippingSavedRates }),
    }, 20000, true);
    const result = await response.json();
    if (!response.ok || result?.ok !== true || result?.action !== "adminSaveSeasonalShipping") throw new Error(result?.error);
    shippingSavedRates = normalizeSeasonalShippingRates(result.rates);
    adminSiteSettings.seasonalShippingRates = shippingSavedRates;
    updateNewOrderAmountPreview();
    form.dispatchEvent(new CustomEvent("shipping-rates-saved",{detail:shippingSavedRates}));
    displayShippingPhase("saved", "已儲存運費設定。");
  } catch (error) {
    displayShippingPhase("error", error.message === "SEASONAL_SHIPPING_CONFLICT"
      ? "運費已由其他裝置更新，請重新讀取後核對。"
      : "未能確認儲存結果。可重新開啟設定核對，或再按一次儲存。");
  } finally {
    shippingSettingsRequestPending = false;
    shippingSaveButton.disabled = false;
  }
}
