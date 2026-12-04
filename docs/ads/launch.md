# 廣告版位：上線紀錄

## IDOL-AD-01 廣告不再推動版面（2026-12-04）

- 起因：owner 回報「首頁有很多 Google Adsense 廣告，造成整個版面都跑版」。Seri 複審 PR #8 可合，owner 要求優先上線。純前端，沒有 migration、沒動正式資料庫或 storage。
- 原因（上線前在正式站量測）：
  1. AdSense 自動廣告的頁內版位，首頁載入後最多插入 9 個單元（頁首、熱門格線、生日列、分頁內容內），手機 CLS 0.29；`/sukigao` 插在 hero 內，桌機 0.12。版位位置是 AdSense 後台設定，程式碼無法移動。
  2. 自動廣告單元寬 1200px、從 x=720 起，讓 10 個桌機頁面出現水平捲軸。
  3. 手動版位（`app-ad-banner`）用 `data-ad-format="auto"`，高度不定，沒填到時收合，下方內容跳動；底部版位在頁面還在載資料時位於首屏內被推走。
- 內容：
  - `app-ad-banner` 改為固定 280px 保留框，不再用 `data-ad-format`。只有 `data-ad-status="filled"` 算有廣告；`unfilled`、`unfill-optimized`、載入器 10 秒內沒回應（被擋）都當沒填到。
  - 沒填到的版位：在視窗下方直接 `display:none`；在畫面內或已捲過（視窗上方）先 `visibility:hidden`，回到視窗下方才收合。不在讀者上方收合，因為頁底與沒有 scroll anchoring 的瀏覽器會讓畫面跳動（本機實測手機首頁 0.19）。
  - `styles.css`：`body { overflow-x: clip }`、`.google-auto-placed { max-width: 100%; overflow: hidden }`；路由頁面 `min-height: 100svh`，底部版位從首屏之下開始。
  - Cookie 橫幅與同意行為沒動，沒有移除任何廣告。
- 合併 commit：`38359a00`（`--no-ff` 合併 `toikusen/fix-adsense-ad-layout` 的 0fc513db），2026-12-04 14:33:02 CST push。合併前（重工鎖下）production build、`pnpm run verify:prod-sim` PASS（750 路由預渲染）、單元測試 1092/1092；本機 `wrangler pages dev --compatibility-date=2026-05-25`、攔下全部 Google 廣告與 GA 請求，33 條路由 × 1440／390：沒有水平溢出、沒回應的版位最後都收合、在畫面內回報 `unfilled`／`unfill-optimized`／`filled` 位移 0 次。
- Cloudflare Pages（idol-maps）部署完成：2026-12-04 14:39:37 CST（GitHub check 06:39:37Z）。GitHub Pages 的 `pages-build-deployment` 失敗是既有狀況，和這次無關。
- 正式站 curl：`/` 200、`/gacha` 200；兩頁都引用 `main-IA7ZKWRU.js`，正式站檔案與本機 build 的 sha256 相同（529faae57f82a0fd…）。
- 還需要 owner 在 AdSense 後台做：廣告 > 依網站 > idolmaps.com > 編輯 > 廣告格式 > 關閉「頁內廣告」（橫幅／多重廣告）> 套用至網站（選單名稱可能略有出入）。沒關之前首頁與 `/sukigao` 仍會被自動廣告推動（修正後實測 0.07／0.25、0.12／0.05，桌機／手機）；關閉後的預覽量測為 0.00–0.04。重疊格式（插頁、錨定）不造成位移，可保留。
- 未處理（不是廣告造成，是頁面自己載入資料時換內容）：`/events` 0.46／0.59、`/collection` 0.06／0.11、`/wanted` 0.05／0.12、`/contributors` 0.05／0.10（桌機／手機，本機不載廣告）。
- 待確認：固定 280px 版位的實際廣告填充率，上線後看 AdSense 報表。
- 量測規則：不要對正式站跑會載入廣告的自動化量測（會產生真實 AdSense 曝光與 GA 假流量）。量測只用本機 wrangler 並攔下 Google 廣告與 GA 請求。當時的量測腳本不在 repo；截圖在 `~/.orca/bots/ui/artifacts/idol-ads-shots/`（不進版控）。
- 回復：`git revert -m 1 38359a00` 後 push master。不涉及資料庫。

## IDOL-AD-02 頁面載入資料時不再跳動（2026-12-04）

- 起因：IDOL-AD-01 量測時留下的「未處理」項目：頁面自己載入資料時替換內容，把下方內容推走。owner 規則：任何頁面載入時都不能跳動。Seri 複審 PR #9 可合。純前端，沒有 migration、沒動正式資料庫或 storage。
- 原因：`/events`、`/collection`、`/wanted`、`/contributors` 載入中只顯示一行「載入中…」，資料回來後整塊長高，下方的月曆 iframe／說明／頁尾被推出畫面；`/events` 的相關團體標籤在活動之後約 1 秒才補上，每張卡片再長高一次；`/sukigao` 範圍／人數選項（各寬度皆 267px）在 pool 回來後才出現，推走開始按鈕。
- 內容：
  - `/events`：今日之後的區塊在任何狀態（載入中、讀取失敗、14 天內沒有活動、內容很短）都至少一整屏高（`.upcoming-section { min-height: 100vh }`），下方 Google 行事曆 iframe 一開始就在首屏之外、之後不會移動；團體清單改為和行事曆同時抓（原本依序）。
  - `/collection`、`/contributors`、`/wanted`：載入中區塊 `min-height: 100vh`。
  - `/sukigao`：載入中的說明行保留 16.7rem（= `.sk-setup` + 人數說明的實測 267px；改 `.sk-setup` 要重新量）。
- CLS（本機 `wrangler pages dev --compatibility-date=2026-05-25`，攔下全部 Google 廣告與 GA 請求；修正前 → 後，桌機 1440／手機 390）：`/events` 0.465／0.509 → 0／0；`/collection` 0.065／0.108 → 0／0；`/wanted` 0.048／0.120 → 0／0；`/contributors` 0.074／0.149 → 0／0；`/sukigao` 0.015／0.045 → 0.002／0。行事曆 API 被擋（讀取失敗）時 `/events` 0／0。合併前在含 PR #8 的 master 上量 33 條路由 × 2 寬度，最大 0.011（`/privacy` 手機，JF Openhuninn 字型 `font-display: swap` 換字，不是資料載入）。
- 合併 commit：`54c90efc`（`--no-ff` 合併 `toikusen/fix-idol-maps-data` 的 3b523728），2026-12-04 15:25:53 CST push。合併前 production build（重工鎖下）、單元測試 1093/1093、`pnpm run verify:prod-sim` PASS（核心頁 8/8、預渲染 750/750）、PR #9 checks 全綠。
- Cloudflare Pages（idol-maps）部署完成：2026-12-04 15:28:01 CST（GitHub check 07:28:01Z）。GitHub Pages 的 `build` 失敗是既有狀況（cdc2bb0f 也失敗），和這次無關。
- 正式站 curl：`/` 200、`/events` 200；引用 `main-JDSOIEWX.js`，正式站檔案與本機 build 的 sha256 相同（59419de7b40403ab…）。
- 量測：上線前曾對正式站跑過一次（12 次頁面載入，當時未攔廣告），之後只用本機 wrangler。量測腳本不在 repo；截圖與表格在 `~/.orca/bots/ui/artifacts/idol-ads-shots/data-cls/`（不進版控）。
- 回復：`git revert -m 1 54c90efc` 後 push master。不涉及資料庫。
