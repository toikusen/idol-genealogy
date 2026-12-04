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
