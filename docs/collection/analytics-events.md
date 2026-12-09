# COLLECTION 的 GA4 事件：哪些會重發、怎麼去重

2026-12-09 · IDOL-049。所有事件都走 `AnalyticsService.trackEvent()`（`src/app/core/analytics.service.ts`），只在瀏覽器送，GA4 端不做任何事件層級去重。
事件**不帶**成員 id、團體 id、draw id，也沒有使用者 id（設計上避免做出人氣排行，見 technical-design.md）。所以「同一包／同一人」的去重只能靠下面寫的程式端保護，或在報表上改看使用者數。

GA4 自訂維度（`pack_type`、`scope`、`destination` 等）尚未在後台註冊，要 owner 帳號，不在本單範圍。

## 一覽

| 事件 | 什麼時候送 | 會重發的情況 | 程式端保護 | 報表怎麼看 |
|---|---|---|---|---|
| `gacha_view` | /gacha 每次進頁（元件建立後） | 返回上一頁再回來、重新整理、多分頁各算一次 | 無 | 看「使用者數」或「工作階段數」，不要看事件數 |
| `collection_view` | /collection、/collection/groups/:id 每次進頁（`page` = book / group） | 同上 | 無 | 同上 |
| `gacha_entry_click` | 首頁／團體／成員頁的卡包入口被點 | 每次點都送 | 無 | 事件數＝點擊數，本來就該重複計 |
| `pack_select` | 切全偶像或選團體 | 重複點同一個選項也會送 | 無 | 當「操作次數」看；要算有多少人選過團體包，用使用者數＋`pack_type` |
| `pack_open` | 每開一包（含「再開一包」） | 每包一次；開包中連點被 `startOpening()` 擋掉 | 開包流程狀態機 | 事件數＝開包數 |
| `pack_open_success` / `pack_open_failure` | `pack_open` 同時，看存檔結果二選一 | 不會同一包兩個都送 | 同上 | 失敗率 = failure ÷ pack_open。`reason` 是 `quota` / `unavailable` / `newer` / `unknown` |
| `card_reveal` | 每張卡翻面（`position` 1–5） | 同一包同一張只送一次（翻過的卡狀態不變就不送） | `revealCard()` 回傳同一個 state 時略過 | 只算一張一張手動翻的；「全部翻開」與「略過」不送，看 `pack_all_revealed` 的 `method` |
| `pack_tear_start` / `pack_torn` / `pack_skip` / `pack_all_revealed` / `pack_next_click` | 開包漏斗（IDOL-031） | **每包每個事件最多一次** | `PackFunnel`（`core/collection-funnel.ts`）依 draw id 去重 | 可直接用事件數做漏斗；`pack_next_click` 的 `destination` 只記第一次離開方式 |
| `collection_goal_reached` | 一包讓收集目標跨過某一階（`goal`、`threshold`） | 見下方「目標與集滿」 | 只在**存檔成功**時送（IDOL-049） | 用「使用者數」，不要用事件數 |
| `group_collection_complete` | 一包讓某團從未集滿變成集滿 | 見下方「目標與集滿」 | 只在**存檔成功**時送（IDOL-049） | 同上 |
| `share_sheet_open` | 開卡片放大畫面的分享 | 每次開都送 | 無 | 操作次數 |
| `share_image_generate` | 分享面板產生圖片（`ok` true/false） | 每次開面板、切橫式／直式、按重試都會再產一次 | 無 | 不要當「分享次數」；成功率 = ok:true ÷ 全部 |
| `share_click` | 分享面板裡按下某個分享方式（`share_method`） | 每按一次 | 無 | 真正的分享意圖看這個 |
| `contribution_click` | 「找不到你的推？」連結 | 每點一次 | 無 | 點擊數 |

## 目標與集滿：為什麼會重發

徽章與集滿都是「每次開包時，拿開包前後的收藏比對」算出來的（`core/collection-goals.ts`），不存「已經送過」的紀錄。所以下面幾種情況同一個人會再送一次：

1. **卡池變動**：成員畢業、團體解散、卡片下架會讓卡池變小，已達成的目標可能退回未達成；新成員加入會讓集滿的團變成未集滿。之後再跨過就再送一次。
2. **收藏不見**：清除網站資料、換瀏覽器、無痕視窗，收藏從零開始，所有目標會重新達成。
3. **多分頁**：兩個分頁幾乎同時開包，各自拿自己的「開包前」比較，同一階可能兩邊都送。

存檔失敗（`pack_open_failure`）的那一包不送這兩個事件，也不跳徽章，因為那包沒有進收藏冊。

**去重做法**：GA4 沒有 draw id 或使用者 id 可以對，所以不要用事件數算「達成人數」。在探索報表用「總使用者數」搭配 `goal` × `threshold`（或 `group_collection_complete` 的使用者數），同一個 GA client 重送只算一人。跨裝置、清資料後的重送仍會多算，這是目前設計下的上限；要精準去重需要加 draw id 參數並在 GA4 註冊維度，另開單。

## 資料庫端的開包紀錄（IDOL-396，migration 124）

GA4 之外，每開一包會呼叫 `log_gacha_pack()` 寫一列到 `gacha_pack_log`（`core/gacha-usage.service.ts`，失敗不影響開包）。後台「抽卡使用統計」（`/admin/gacha-stats`，限 admin／superadmin）讀 `get_gacha_admin_stats()` 的彙總數字，不回傳任何個別瀏覽器的資料。

- 玩家＝不重複瀏覽器：瀏覽器在 localStorage `idolmaps.collection.player` 存一個隨機 UUID，資料庫只存它的 sha256。清資料、換裝置、無痕視窗都會算成新玩家；localStorage 不能用時每次載入算一人。
- 同一包重送靠 (瀏覽器, draw id) 去重；每個瀏覽器每天最多記 500 包，每個 IP（只存加鹽雜湊）每天最多 2500 包，超過的包不記、不報錯。
- 記錄從 migration 124 套用當天開始，之前的開包數只能看 GA4 的 `pack_open`。
- SQL 測試：`scripts/test-gacha-stats-sql.sh`（本機暫時 Postgres，不碰 Supabase）。
