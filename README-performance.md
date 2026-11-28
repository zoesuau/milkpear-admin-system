# 登入頁靜態檔案

主要程式與樣式由 index.html 移到 `admin-app.<hash>.js` 和 `admin-style.<hash>.css`，讓 LINE 登入前後不同網址可以共用瀏覽器快取。首次下載的程式總量沒有減少；本次減少的是每次導航必須重新取得的 HTML。

兩者保持原內容與原執行位置。主要程式仍是 classic script，在頁面 DOM 後、選用的列印／推播模組前開始初始化。請勿直接改為 module、async 或搬到 head。

修改目前 HTML 引用的程式或樣式後，執行 `node build-admin-assets.mjs`，將產生新內容雜湊檔名並更新 preload 和實際引用。發佈必須包含 HTML 與兩個引用檔案。保留前一版資源，讓快取舊 HTML 的使用者可完成載入。

直接執行 `node --test test_admin_static_assets.mjs` 可檢查實際發佈檔案、雜湊與載入順序。舊 VM 測試從 HTML 抽取函式，請以 `node --import ./test-source-loader.mjs <測試檔名>` 執行；這個 adapter 只在測試時展開外部程式與樣式。

本次正式候選與後端回歸證據位於專案工作區 `outputs/admin-speed-20261128/`。瀏覽器預覽使用本機合成資料，不能代表正式 LINE 或 Sheets 的耗時。
