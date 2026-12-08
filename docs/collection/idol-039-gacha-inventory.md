# IDOL-039 抽卡機制盤點（/gacha、/collection）

盤點日期：2026-12-08。分支 `toikusen/nautilus`（HEAD `3bf29210`）。只讀：沒有改程式；資料只用 publishable key 做 GET／唯讀 RPC。

## 一句話現況

一種卡（每位成員一張 base 卡）、兩種卡包（ALL IDOLS、單一團體）、等機率不放回、沒有稀有度／保底／次數限制；收藏只存在瀏覽器 localStorage，不用登入；重複卡只累加數量。這些是產品原則刻意的選擇，不是缺漏（`docs/collection/product-spec.md:7`、`:21-26`）。

## 現況表

| # | 項目 | 現況 | 證據 |
|---|---|---|---|
| 1 | 卡包種類 | **ALL IDOLS**（全卡池）與 **GROUP**（`?group=<uuid>`，單一團體）兩種；單抽（1 張）與五張包兩種張數 | `src/app/pages/collection/gacha.component.ts:72-82`、`gacha.component.html:43-44`；`collection-catalog.ts:160-164` |
| 1a | ALL 卡池組成 | 可抽 = 現役 && 卡片啟用 && 有照片；同一成員只算一次 | `src/app/core/collection-catalog.ts:139-143` |
| 1b | GROUP 卡池組成 | 從 ALL 卡池中，該成員「目前所屬團體」含此團者；solo 成員不屬任何團體包。未知／空團體 id 退回 ALL 並提示 | `collection-catalog.ts:144-151`；`gacha.component.ts:216-227` |
| 1c | 卡池資料來源 | 正式站走 fallback：`get_sukigao_candidates()`（migration 108，顏控9選的現役規則）＋ `groups` 用團名對 id。`COLLECTION_RPC_LIVE = false`；migration 122 `get_collection_cards()` **未套用**（正式站呼叫回 PGRST202） | `src/app/core/collection-catalog.service.ts:18-35`；`supabase/migrations/122_collection_cards.sql:3-7` |
| 2 | 稀有度／閃卡 | **沒有稀有度、星級、數值**。`foil` 只是卡面視覺效果（膜光、邊光），結果、詳情、放大一律 `[foil]="true"`，與機率無關 | `product-spec.md:7`；`collection-card.component.ts:43,83,100`；`gacha.component.html:139`；`collection-detail.component.ts:26`；`collection-zoom.component.ts:49` |
| 2a | 機率表 | 同卡池均等抽樣、不放回（partial Fisher–Yates）；重複 id 先去重，跨團成員不加權。不讀人氣或收藏狀態 | `src/app/core/collection-draw.ts:1-31` |
| 2b | 保底 | **沒有** | `collection-draw.ts` 全檔無任何狀態輸入 |
| 3 | 重複卡 | 同包內不會重複；跨包重複時 `quantity + 1`、更新 `lastCollectedAt`，新卡才進 `newIds` 顯示 NEW。詳情頁顯示「收藏 N 次」。沒有分解／碎片／交換 | `src/app/core/collection-store.ts:103-115`；`collection.copy.ts:71`；`collection-detail.component.ts:32`；`product-spec.md:25` |
| 4 | 存檔 | **localStorage** 單一 key `idolmaps.collection`（`{version, entries, draws, settings}`）；毀損時備份到 `idolmaps.collection.backup.<ts>`；跨分頁用 `storage` 事件同步；draw id 冪等（記最近 30 包）。無 Supabase 寫入、無帳號同步 | `src/app/core/collection-storage.service.ts:5-6,31-65,104-128`；`collection-store.ts:7-9,22-28` |
| 4a | 登入 | 不需要 | `product-spec.md:11`；collection 相關程式沒有 auth 呼叫 |
| 4b | 每日次數／冷卻 | **沒有**；只防連點（flow 進行中再按無效） | `product-spec.md:26`；`gacha.component.ts:272-276` |
| 4c | 其他本機設定 | 「快速開包」存在收藏文件 `settings.fast`；音效開關另存 localStorage | `collection-store.ts:17-20`；`collection-sound.ts:33,39` |
| 5 | 卡面變體 | 每成員一張 base 卡，卡 id = member id。DB 設計有 `edition` 欄位但限制 `check (edition = 'base')`，且未部署 | `collection-catalog.ts:1-6,10-13`；`122_collection_cards.sql:20-24` |
| 5a | 卡背 | 全站一種：`/collection/card-back-r2.webp`（IDOL-036 珍珠卡背），卡包舞台的牌堆也用同一張 | `collection-card.component.css:46-48`；`collection-pack.component.css:372` |
| 5b | 卡背光效 IDOL-036（已上 master） | `.back::after` 珍珠白 radial-gradient + `mix-blend-mode: soft-light`；reveal 階段播 `glass`（540 ms 起、1.6 s）；等待翻牌時 `data-idle` 播 `drift` 漂浮＋`pane` 呼吸，`--i` 逐張錯開 720 ms；翻開 `.is-up` 關掉 | `collection-card.component.css:50-85` |
| 5c | 卡背光效 IDOL-037 | 落地閃光＋斜向光掃（每 4.2 s），只加 overlay。**只在 `feat/idol-037-card-sheen`（`47e22d59`），未併入 HEAD** | `git show --stat 47e22d59` |
| 5d | 卡包美術 | 兩款：`pack-all-r4`、`pack-group-r4`（撕開版 `open-*-r4`），圖片載入失敗退回 CSS 版 | `collection-pack.component.ts:31-45,210` |
| 7 | 收集進度 | 有：收藏冊總數 `owned/pool`、每團 `have/total`、完成團數 `groupsDone`、「收集完成 / COMPLETE COLLECTION」字樣；開包後顯示這包推進的團體進度，團體集滿送 GA `group_collection_complete` | `collection-book.component.ts:75-81`；`collection.copy.ts:46-47`；`gacha.component.ts:583-599` |
| 7a | 成就／徽章 | **沒有**。`core/badge.utils.ts` 的徽章是投稿貢獻者用（`my-contributions`、`contributors`），與收藏無關；成就列在「Phase 2 以後不做」 | `src/app/core/badge.utils.ts:8-14`；`product-spec.md:51` |

## 6. 資料統計（正式站，2026-12-08 唯讀抓取）

方法：`GET /rest/v1/{members,groups,history,companies}` 分頁全抓、`POST /rest/v1/rpc/get_sukigao_candidates`，再用與 `cardsFromFallback`＋`buildCatalog` 相同規則（UUID、非測試名、`is_current !== false`、有照片、團名對得到 id）在本機重算。

### 卡池

| 指標 | 數值 |
|---|---|
| `members` 總筆數 | 506（全部非測試資料） |
| 有照片（＝`get_sukigao_candidates` 回傳數） | 479 |
| 現役 | 295 |
| 現役但沒照片 | 0 |
| **ALL IDOLS 卡池** | **295 張** |
| 其中沒有團體（solo，只出現在 ALL 包） | 25 |
| 同時屬多團 | 11 |
| 可開的 GROUP 卡包數 | 67 團 |

### 每團成員數分布

| 區間 | GROUP 卡包大小（現役可抽成員） | 歷來成員（history 所有紀錄，145 團） |
|---|---|---|
| 0 人 | — | 11 |
| 1–4 人 | **35 團**（1 人 4、2 人 8、3 人 10、4 人 13） | 61 |
| 5–9 人 | **32 團**（5 人 19、6 人 9、7 人 2、8 人 2） | 61 |
| 10+ 人 | **0 團**（最大 8） | 12（最大 21） |

推論：35/67 團的卡包小於 5 張，其中 4 團只有 1 張卡；一包就能集滿的團不少，GROUP 包的「收集」壽命很短。

### 可用的成員關係欄位（有值筆數）

| 欄位 | 全部成員（506） | 卡池成員（295） | 備註 |
|---|---|---|---|
| `members.birthdate` | 475 | 284 | 全是 `MM-DD`，**沒有年份**，算不出年齡 |
| `members.company_id` | 6 | 4 | 幾乎沒填；公司多半掛在團體上 |
| 透過團體的公司（`groups.company_id`） | — | 168 位成員所屬團有公司 | 145 團中 63 團有 `company_id`；`companies` 31 筆 |
| `members.color` / `color_name` | 456 / 307 | 272 / 195 | 代表色 |
| `members.name_roman` / `name_hiragana` / `nickname` | 474 / 334 / 292 | — | |
| `members.instagram` / `x` | 471 / 157 | — | |
| `history` 筆數 | 769（`is_approved` 皆非 false） | — | |
| `history.joined_at`（加入／出道日） | 769（覆蓋 483 位成員） | — | 團體成立日 `groups.founded_at` 145/145 |
| `history.left_at` | 459（316 位成員有） | — | |
| `history.status` | graduated 373、active 302、transferred 44、support 14、concurrent 12、hiatus 10、trainee 6、withdrawn 5、null 3 | — | 畢業狀態可用 |
| `history.name_at_time` | 254 | — | 當時名義 |
| `history.role` | 11 | — | 幾乎沒填 |
| 有跨團經歷的成員 | 160 | — | 可做「系譜」類主題 |
| `groups.disbanded_at` / `is_trainee` | 70 / 13 | — | |

## 改動地圖

難度：S（≤1 天）、M（2–4 天）、L（1 週以上或牽涉 schema／帳號）。所有項目都要先過 `product-spec.md:7` 的原則（無稀有度、等機率、不排行、無登入懲罰）；有衝突的地方已標出。

### A. 多版本卡面（同成員多種卡面）

| 要動的地方 | 內容 |
|---|---|
| `supabase/migrations/122_collection_cards.sql:20-24` | 拿掉 `check (edition = 'base')`，加 `artwork_url`；**122 本身還沒上線**，要先照 `docs/collection/launch.md` 套 122 並把 `COLLECTION_RPC_LIVE` 翻 true |
| `get_collection_cards()` | 每成員回多列（每 edition 一列），回 `edition`、`artwork_url` |
| `core/collection-catalog.ts:10-28,83-102,139-164` | `CollectionCard.id` 改為 `${memberId}:${edition}`（或新 UUID）；`isCardId` 目前只收 UUID，要放寬；`pool` 決定版本怎麼進池（版本平分機率才不違反「同卡池每位成員機率相同」） |
| `core/collection-store.ts:85-96` | `sanitize` 用 `isCardId` 過濾 entry key，新 id 格式會被丟掉 → 需 `DOC_VERSION` 2 與 `UPGRADES[1]` |
| `collection-book` / `collection-group` / 進度計算 | 進度要分「成員收集」與「版本收集」，否則多版本會讓 `have/total` 失真 |
| `collection-card.component.*` | 依 edition 換版型／照片 |

難度 **L**。風險：localStorage 文件升版（回不去、舊分頁遇 `newer` 會停寫）；照片授權（`owner-decisions.md` §1）每個版本都要重談；122 未部署且 migration 歷史有落差。

### B. 重複卡換碎片

| 要動的地方 | 內容 |
|---|---|
| `core/collection-store.ts:22-28,103-115` | 文件加 `shards` 或從 `quantity - 1` 推算；加 `spend` 操作（要冪等、要帶 id） |
| `core/collection-storage.service.ts` | 新增寫入方法，沿用 read-modify-write 與 `storage` 事件 |
| `gacha.component.ts:278-290` 結果區、`collection-detail.component.ts:32` | 顯示獲得碎片、兌換 UI |
| 兌換規則 | 「用碎片指定換某成員」會讓機率不再均等的說法變複雜，要 owner 決定 |

難度 **M**（純本機）。風險：localStorage 可被使用者任意改，碎片沒有防作弊意義（只要不當貨幣就無所謂）；和「沒有貨幣」（`product-spec.md:26`）直接衝突，需 owner 拍板。推論：`quantity` 已經記了，先做「重複數 → 顯示」幾乎零成本。

### C. 主題卡包

| 要動的地方 | 內容 |
|---|---|
| `core/collection-catalog.ts:160-164` `packPool` | 由 `groupId` 擴成 pack 定義（`{kind, filter}`）；目前只認 null／團體 id |
| `gacha.component.ts:72-82,278,302` | `packKind` 只有 `'all' | 'group'`；`packId` 寫進存檔與 GA `pack_type` |
| `collection-pack.component.ts:31-45` | 每款卡包要一組美術（`pack-*`、`open-*`、@2x、png），或沿用 CSS 版加字 |
| `gacha.component.html` 卡包選擇 UI、`?group=` 路由參數 | 新增 `?pack=` |
| 資料 | 可行主題（依上表有值筆數）：**生日月**（475/506，`MM-DD` 夠用）、**代表色**（456）、**同公司**（經團體 168/295）、**出道年**（`history.joined_at` 全有）、**同期／跨團系譜**（160 位跨團）。不可行：年齡（生日無年份）、地區（無欄位，`owner-decisions.md` §5） |

難度 **M**（篩選邏輯 S，美術與 UI 佔大頭）。風險：小卡池（同 GROUP 包，很多主題會 < 5 人）；「色彩卡包」「每日主題」原列 Phase 2（`product-spec.md:51`）。

### D. 收集目標

| 要動的地方 | 內容 |
|---|---|
| `collection-book.component.ts:75-81` | 已有總數、每團、完成團數，可直接延伸（例如「集滿 N 團」「收集 N 位」里程碑） |
| `gacha.component.ts:583-599` `progressFor` | 已在開包後算觸及團體進度並觸發 `group_collection_complete`，可掛目標達成提示 |
| `collection.copy.ts` | 文案 |
| 新純函式（建議 `core/collection-goals.ts` + spec） | 由 `entries` + `catalog` 算目標狀態，不需新存檔欄位 |

難度 **S–M**。風險：卡池會變（畢業成員退池、新成員進池），「已完成」可能倒退，要定義是否保留；成就原列 Phase 2；不得做成排行。

### E. 每日回訪

| 要動的地方 | 內容 |
|---|---|
| `core/collection-store.ts` | 記 `lastVisitDay` 或每日紀錄（需升 `DOC_VERSION`） |
| `gacha.component.ts` | 每日一次的「今日卡包／今日推薦團體」入口 |
| 推播 | 站上已有 `push-notification.service.ts`、`push-opt-in.service.ts`，可評估掛收藏提醒 |
| 時區 | 「一天」要以 Asia/Taipei 計（122 的 SQL 也用 Asia/Taipei） |

難度 **M**。風險：`product-spec.md:7` 禁止「假限時、登入懲罰」，所以只能做加分（今日主題）不能做限制（每日次數、斷簽懲罰）；localStorage 可改系統時間繞過，故不可綁任何稀缺資源；只存本機，換裝置就沒有連續紀錄。

### 跨項目共同前提

1. **migration 122 + `COLLECTION_RPC_LIVE`**：A 必要，C 若要用 `color_name`／團體 id 以外的欄位也建議先上（fallback 用團名對 id，`collection-catalog.ts:104-121`）。
2. **帳號同步**：B／D／E 只存在 localStorage，清除瀏覽資料就沒了；要跨裝置需新表＋登入，屬 L，且原列 Phase 2。
3. **存檔升版**：A、B、E 都會動 `CollectionDoc`，建議一次規劃 v2，避免連續升版。

## 沒有足夠資料

- 實際每日開包數、重複率、使用者留存：需 GA 匯出（事件 `pack_open`、`pack_open_success`、`group_collection_complete`）才能判斷哪個方向最有價值。
- IDOL-037 是否會併入：目前只在 `feat/idol-037-card-sheen`，無 PR／合併紀錄可查。
