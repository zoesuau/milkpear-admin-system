import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const sources = Array.from(html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi), match => new URL(match[1], import.meta.url));
function readEntry(pattern) {
  const matches = sources.filter(url => pattern.test(url.pathname));
  assert.equal(matches.length, 1, `後台入口應載入一份 ${pattern}`);
  return readFileSync(matches[0], "utf8");
}

const app = readEntry(/\/admin-app\.[^/]+\.js$/);
function appFunction(name) {
  const fn = app.match(new RegExp(`^([ \t]*)function ${name}\\([\\s\\S]*?^\\1}`, "m"));
  assert.ok(fn, `後台入口找不到 ${name}`);
  return fn[0];
}

const context = {
  adminProductsReady: true,
  adminProductCatalog: [
    { id: "general", code: "G1", variety: "牛奶梨", grade: "12 A", count: "10顆", category: "一般禮盒", price: 800 },
    { id: "two-piece", code: "T2", variety: "蔗香梨", grade: "30 A", count: "2顆", category: "兩粒禮盒", price: 600 },
  ],
  adminSiteSettings: {},
};
vm.createContext(context);
vm.runInContext(readEntry(/\/seasonal-shipping\.js$/), context);
vm.runInContext(readEntry(/\/variant-editor[^/]*\.js$/), context);
const keywords = app.match(/const OFFSHORE_SHIPPING_KEYWORDS\s*=\s*\[[^\]]*\];/);
assert.ok(keywords, "後台入口找不到離島地址設定");
vm.runInContext(keywords[0], context);
const functions = [
  "getProductGroupConfig", "getAdminProductShippingRule", "getAdminProductDisplayName",
  "normalizeAdminProductCategory", "normalizeAdminProductCode", "getProductByCode",
  "parsePositiveIntegerQuantity", "normalizeOrderItem", "normalizeMoney",
  "parseGroupShippingRule", "calculateGroupShipping", "isOffshoreShippingAddress",
  "calculateShippingFeeByAddress", "calculateOrderAmount", "hasIncompleteAdminTwoPieceSelection",
];
vm.runInContext(functions.map(appFunction).join("\n"), context);
context.adminSiteSettings.seasonalShippingRates = context.defaultSeasonalShippingRates();

const regions = [
  ["臺北市中正區", false], ["澎湖縣馬公市", true],
  ["臺東縣蘭嶼鄉", true], ["屏東縣琉球鄉", true],
];
for (const [address, offshore] of regions) {
  for (const [qty, mainlandFee, offshoreFee] of [
    [1, 150, 300], [2, 150, 300], [3, 250, 350], [4, 250, 350],
    [5, 250, 350], [6, 0, 400], [7, 150, 700], [12, 0, 800],
  ]) {
    const quote = context.calculateOrderAmount([{ productCode: "T2", qty }], "銀行轉帳", 0, address);
    assert.equal(quote.valid, true);
    assert.equal(quote.totalBoxes, qty, "總盒數必須保留實體盒數");
    assert.equal(quote.shippingFee, offshore ? offshoreFee : mainlandFee, `${address} 兩粒裝 ${qty} 盒`);
  }
  const mixed = context.calculateOrderAmount(
    [{ productCode: "G1", qty: 1 }, { productCode: "T2", qty: 3 }], "銀行轉帳", 0, address,
  );
  assert.equal(mixed.valid, true);
  assert.equal(mixed.totalBoxes, 4);
  assert.equal(mixed.shippingFee, offshore ? 350 : 250, `${address} 一般 1 盒加兩粒裝 3 盒`);
}
assert.equal(context.hasIncompleteAdminTwoPieceSelection([{ code: "T2", qty: 5 }]), true);
assert.equal(context.hasIncompleteAdminTwoPieceSelection([{ code: "T2", qty: 6 }]), false);
assert.match(
  app,
  /String\(order\.orderSource \|\| ""\)\.trim\(\) !== "管理端"[\s\S]*?hasIncompleteAdminTwoPieceSelection\(items\)/,
  "編輯 LINE 訂單時不得把兩粒裝改成奇數盒",
);

console.log("admin two-piece odd shipping preview: ok");
