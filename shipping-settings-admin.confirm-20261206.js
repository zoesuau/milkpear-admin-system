function confirmProductSetting(message) {
  const dialog = document.getElementById("product-setting-confirmation");
  if (dialog.open) return Promise.resolve(false);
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

async function loadAdminShippingSettings() {
  if (shippingSettingsRequestPending) return;
  shippingSettingsRequestPending = true;
  shippingSaveButton.disabled = true;
  shippingSaveStatus.textContent = "正在讀取運費設定…";
  try {
    const products = await fetchAdminProductCatalogFromGas({ fresh: true, preserveDraft: true });
    if (!Array.isArray(products)) throw new Error("PRODUCT_CATALOG_UNAVAILABLE");
    shippingSavedRates = adminSiteSettings.seasonalShippingRates || null;
    document.getElementById("shipping-settings-form").dispatchEvent(new CustomEvent("shipping-rates-loaded", { detail: shippingSavedRates }));
    shippingSaveStatus.textContent = shippingSavedRates ? "" : "目前使用原有運費。儲存後會啟用以下產季方案。";
    shippingSaveButton.disabled = false;
  } catch {
    shippingSaveStatus.textContent = "運費設定讀取失敗。請返回系統設定後再重新開啟。";
  } finally {
    shippingSettingsRequestPending = false;
  }
}

async function saveAdminShippingSettings() {
  if (shippingSettingsRequestPending || shippingSaveButton.disabled) return;
  const form = document.getElementById("shipping-settings-form");
  if (!form.reportValidity()) return;
  const detail = {};
  form.dispatchEvent(new CustomEvent("shipping-rates-requested", { detail }));
  let rates;
  try {
    rates = normalizeSeasonalShippingRates(detail.rates);
  } catch {
    shippingSaveStatus.textContent = "請確認所有費率皆為有效整數，且本島完整箱免運。";
    return;
  }
  if (!await confirmProductSetting("儲存後會更新訂購頁和後台的新單運費。確定儲存？")) return;
  const token = String((window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY) || "");
  shippingSettingsRequestPending = true;
  shippingSaveButton.disabled = true;
  shippingSaveStatus.textContent = "正在儲存運費設定…";
  try {
    const response = await fetchAdminRecoverableResponse(GAS_ORDERS_API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "adminSaveSeasonalShipping", adminSessionToken: token, rates, expected: shippingSavedRates }),
    }, ADMIN_READ_PRODUCT_CATALOG_TIMEOUT_MS);
    const result = await response.json();
    if (!response.ok || result?.ok !== true || result?.action !== "adminSaveSeasonalShipping") throw new Error(result?.error);
    shippingSavedRates = normalizeSeasonalShippingRates(result.rates);
    adminSiteSettings.seasonalShippingRates = shippingSavedRates;
    updateNewOrderAmountPreview();
    shippingSaveStatus.textContent = "已儲存運費設定。";
  } catch (error) {
    shippingSaveStatus.textContent = error.message === "SEASONAL_SHIPPING_CONFLICT"
      ? "運費已由其他裝置更新，請重新開啟設定。"
      : "未能確認儲存結果。可重新開啟設定核對，或再按一次儲存。";
  } finally {
    shippingSettingsRequestPending = false;
    shippingSaveButton.disabled = false;
  }
}
