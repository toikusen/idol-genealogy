# 需要 owner 決定的事項

每項附我的建議；我沒有替任何一項做決定，Prototype 也沒有動資料庫。前三項會擋住 Phase 1 公開上線。

## 1. 照片授權與分享資格（不可逆：圖一旦被分享就收不回來）

現況：資料庫沒有授權或來源欄位。卡池 294 張照片中 88 張是程式從 Instagram 抓的大頭貼，206 張是編輯／投稿者上傳、來源未記錄。

選項：
- a. 全部照片直接做卡、可分享。最快，風險最高。
- b. 站內顯示沿用現有成員頁的基礎；**分享圖只放已取得同意的卡**，其餘成員的分享圖用不含照片的版型。
- c. 只有取得同意的團體／成員才進卡池。最安全，初期卡池會很小。

建議：**b**，並在上線前先找幾個團體營運方談同意，讓第一批分享圖有真照片。同時要有照片下架與卡片停用的管道（見第 3 項）。這一項也請確認是否需要法務意見，我沒有能力判斷法律風險。

## 2. 照片品質：用現有頭像上線，還是先收卡面素材

現況：全部是 1:1 頭像（320–400px 為主，206 張有圓形黑角）。Prototype 以放大裁切處理，實際看得出偏糊、構圖偏緊。

選項：
- a. 用現有頭像＋D 卡面上線（D 的照片框最接近方形，受影響最小）。
- b. 新增「卡面用照片」上傳（直式、未裁切、建議短邊 ≥1000px），有新圖的成員才進卡池或才用新圖。
- c. a 先上，b 逐步替換。

建議：**c**。另外建議把裁切器改成保留方形原圖（圓形只在顯示時用 CSS 做），這會改動既有上傳流程，需另外評估。

## 3. 資料庫 schema 變更

Phase 1 至少需要：每張卡的啟用／停用、站內顯示資格、分享資格、（若採 2b）卡面用照片欄位，以及一支回傳卡片目錄的唯讀 RPC。

選項：
- a. 在 `members` 加欄位（`card_enabled`、`card_share_eligible`、`card_artwork_url`）。
- b. 新表 `collection_cards`（`id`、`member_id`、`edition`、`artwork_url`、`status`、`display_eligible`、`share_eligible`），未來的平行版本直接加列。

建議：**b**，預設 `share_eligible = false`。注意這個 repo 的 migration 歷史與實際部署有落差，上之前要先在正式環境實測確認。

## 4. 主卡面

建議 **D（Editorial × Photocard 混合）**，評分與理由在 design-direction.md §2。若決定先收直式宣傳照（2b），B 值得重評。

## 5. 產品定位文字與地區卡包

Master Prompt 寫「日本地下偶像」、地區例子是 TOKYO／OSAKA；資料庫是台灣地下偶像，且沒有地區欄位。請確認對外文案的定位。地區卡包建議延後到有資料為止，不要用推測分類。

## 6. 收藏資格的範圍

建議沿用顏控9選的現役規則。需要確認是否包含：研修生／候補生團體（8 團）、solo（24 位，卡面印 SOLO）、`support` 身分。建議全部包含，理由是「每位偶像都值得被收藏」；但沒有照片的 3 位會是 Placeholder 卡，建議先不進卡池。

## 7. 多語系做到什麼程度

現況：全站只有繁中，沒有 i18n 機制。
- a. COLLECTION 頁內切換語言（不改 URL），只索引中文版。
- b. 帶語系的 URL＋hreflang（動到 prerender、sitemap、middleware）。

建議：Phase 1 用 **a**；b 是全站層級的工程，另立專案。日文文案上線前請找母語者看過，Prototype 裡的日文是我寫的。

## 8. 字體

品牌規範寫 Cormorant Garamond／Shippori Mincho，但站上沒有載入。要不要為 COLLECTION 自架字體（Cormorant Garamond 拉丁字很小；日文明朝即使子集化也有體積成本）？建議：自架 Cormorant Garamond，日文用系統明朝，並在 Windows／Android 實看後再決定。

## 9. 卡包的鐳射程度

參考圖是彩虹鐳射；我做的是品牌色系的珠光箔（design-direction.md §1）。若想要更強的鐳射感，等於在品牌色盤外加色，請明確指示。

## 10. 首次進入的既有彈窗與廣告

手機首次進站會跳 PWA 安裝 sheet 與 cookie banner，蓋住卡包；app shell 也有 AdSense。Master Prompt 要求首次進入不顯示 Modal。是否在抽卡頁停用 PWA 提示與廣告？這會改動既有元件的行為，Phase 0 沒有動。

## 11. 代表色資料清理

24 位沒有代表色、5 筆格式不規則（`red`、`purple`、`yellow`、尾端空白）。程式端已容錯；是否要修正正式資料（寫入正式資料庫）請決定。色彩卡包（Phase 2）另外需要一份色系對照。

## 12. 路由命名與既有排行頁

`/gacha`＋`/collection` 或其他命名？「gacha」一詞是否合適？另外站上已有 `/leaderboard`（瀏覽數排行），建議 COLLECTION 的任何頁面都不連過去。

## 13. E2E 工具

Master Prompt 要求 E2E 與 Responsive 測試，repo 沒有 E2E 工具。Phase 1 是否引入 Playwright（devDependency）？建議引入，只跑抽卡主流程。
