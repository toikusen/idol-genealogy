# Technical Design

## 原則

抽卡結果、收藏資料、動畫三者分開。動畫只讀狀態，不決定任何事。

```
Card Catalog ──► Draw Engine ──► Open Flow (state) ──► Animation (sequencer + CSS)
     │                │
     │                └──► Collection Storage（每包寫一次）
     └── 資格過濾（啟用、現役、照片可用）
```

## Phase 0 已經存在的程式

| 檔案 | 角色 | 測試 |
|---|---|---|
| `src/app/core/collection-draw.ts` | `drawPack(pool, size, rng)`：去重 → partial Fisher–Yates → 等機率不放回；小卡池回傳整池 | `collection-draw.spec.ts`：不重複、小卡池、空卡池、重複 id 不加權、不改動輸入、同 seed 同結果、**分布測試**（30 人卡池抽 6 萬包，成員與每個位置的卡方值都要低於 29 自由度的 99.9 百分位 58.3） |
| `src/app/core/collection-open-flow.ts` | 開包狀態機（純函式）：`startOpening`／`advance`／`revealCard`／`revealAll`／`showResults`／`closeFlow` | `collection-open-flow.spec.ts`：階段順序、流程中重複開包被忽略、任何路徑（各階段跳過、全部揭開）結果相同、從結果頁可直接再開 |
| `src/app/core/collection-color.utils.ts` | 代表色正規化（`#rrggbb`／`#rgb`／少數英文色名，其餘視為無色）、依亮度選字色 | `collection-color.utils.spec.ts` |
| `src/app/pages/collection-prototype/` | 卡片、卡包、Prototype 頁（dev-only 路由） | 無（Prototype，Phase 1 改寫為正式頁時補） |

三個 `core/collection-*` 檔案可直接留用到 Phase 1。

## 動畫控制

- 一個 `async open()` 當 sequencer：每一步 `await wait(ms, signal)`，由單一 `AbortController` 取消（跳過、關閉、元件銷毀）。沒有互相依賴的巢狀 `setTimeout`。
- 位移用 FLIP（量前後位置，用 Web Animations API 補 transform）：卡包進場、發牌、結果重排。其餘是 CSS transition／keyframes。只動 `transform` 與 `opacity`。
- 時間表 `MOTION`（full／fast／reduced）是唯一來源，透過 CSS 自訂屬性（`--t-tear`、`--t-rise`、`--flip`）傳給樣式。
- 卡片傾斜的 `pointermove` 掛在 Angular zone 外，以 `requestAnimationFrame` 節流，只寫 CSS 變數；只在 `(hover: hover) and (pointer: fine)` 啟用。
- 圖片：按下開包就用與卡片相同的 URL 預載並 `decode()`；揭卡前最多等 500ms，之後不再等。單張失敗只會讓那張顯示 Placeholder。
- 沒有新增相依套件，沒有 WebGL／Canvas。

## Phase 1 需要的資料結構（提案，未實作）

```ts
interface Card {            // 穩定 id，不用名字或圖片 URL 當識別
  id: string;               // 建議＝member id（每人一張基本卡）；未來版本用 `${memberId}:${edition}`
  memberId: string;
  groupIds: string[];
  artworkUrl: string | null;
  color: string | null;     // 正規化後
  edition: 'base';
  status: 'active' | 'retired' | 'disabled';
  displayEligible: boolean; // 站內可顯示照片
  shareEligible: boolean;   // 可出現在分享圖
}
interface CollectionEntry { cardId: string; quantity: number; firstCollectedAt: string; lastCollectedAt: string; favorite: boolean; }
interface DrawResult { drawId: string; packId: string; cardIds: string[]; createdAt: string; }
```

- **Catalog 來源**：新增唯讀 RPC（或 view）回傳現役＋啟用的卡片，經 Pages Function 快取（比照 `functions/api/sukigao-candidates.ts`）。Prototype 借用 `get_sukigao_candidates`，它不含沒照片的成員、色名、團體 id、啟用旗標。需要 schema 變更，見 owner-decisions.md。
- **Guest Storage**：localStorage 一個 key，`{ version, entries, settings }`；寫入以 `drawId` 做冪等（同一包重送不重複計數）；`storage` 事件做多分頁同步；讀取失敗或格式不符時保留原始字串備份再重建；寫入失敗要明確告知「這次沒有存到」。repo 既有的 localStorage session 服務是 `core/sukigao-session.service.ts`，可先讀它再決定共用多少。
- **SSR**：抽卡頁只有外殼可 prerender；卡池在瀏覽器載入。個人收藏頁 noindex。
- **i18n**：repo 沒有機制。Phase 1 最小作法是 COLLECTION 範圍內的字典＋語言切換（Prototype 已有 zh／ja／en 字典雛形）；是否做成帶語系的 URL 會影響 prerender 與 hreflang，需要 owner 決定。
- **分享圖**：沿用 `sukigao-share-image.ts` 的 canvas 作法（Storage 回 `access-control-allow-origin: *`，已實測）。
- **Analytics**：沿用 `AnalyticsService.trackEvent()`，事件名照 Master Prompt §21；不送成員 id 做排行用途。

## 分階段實作計畫

**Phase 1（公開 MVP）**，依序：
1. owner 決定照片授權、卡面、schema（阻擋項）。
2. Schema＋catalog RPC＋後台啟用／停用開關（migration，需核准後才上）。
3. 把 Prototype 拆成正式的 `/gacha`：卡片與卡包元件留用，移除比較板與設計切換，接 catalog。
4. Collection Storage＋每包一次寫入＋持久化測試。
5. `/collection`、`/collection/groups/:id`。
6. 分享圖（X 橫式、Story 直式）＋Web Share／下載 fallback。
7. i18n 字典、SEO（title／description／canonical／OG、prerender 清單）、GA 事件。
8. 團體頁、成員頁入口。
9. 實機 QA：iOS Safari、Android Chrome、Slow 4G、CPU throttle；補 E2E（repo 目前沒有 E2E 工具，需決定是否引入 Playwright）。

**Phase 2**：色彩卡包（需色系歸類）、每日主題、新邂逅卡包、挑戰、成就、會員同步。地區卡包要先有地區資料。

**Phase 3**：活動卡包、授權衣裝系列、官方合作。

## 卡包圖載入（IDOL-016／017）

- 已知且接受（PM 2026-12-03）：從 `/gacha?group=<id>` 進站時，預渲染的 HTML 是全偶像包，首屏會先載入 `pack-all` 再換成 `pack-group`，多一張圖（1x 約 34 KB／2x 約 93 KB）。
- 已知限制（Seri 複審 49b1d35e，不改）：首頁卡包在全偶像／團體之間切換時，新的圖不經 decode 閘（首頁卡包本來就不能撕，只可能短暫空白），decode 閘只在卡包元件第一次畫出時檢查一次。
- 已知限制（同上，不改）：`setPointerCapture` 失敗時（極少見），撕到一半在卡包外放開不會收到 pointerup，手勢會停在 tearing，要再撕需先在卡包上點一下讓 pointerup 送達；「幫我撕開」按鈕不受影響。
- 拖曳才撕（IDOL-018，取代 IDOL-016 的「點卡包＝撕開」）：
  - 根因：IDOL-016 只有缺口上 44×44 px 的 grip 能開始拖曳（1440 時一半在卡包外），其他地方按下都算點擊，點擊直接 emit `tear`；所以 owner 點卡包就自動撕完，在封口中段拖則完全沒反應。
  - 起點：封口一帶都可以（`inTearBand`）：卡包頂端到撕線下方 max(32 px, 14cqw)，整個寬度；袋身按下不撕。橫向移動超過 6 px 且橫多於直才算開始撕，否則交給捲頁（卡包 `touch-action: pan-y`，橫拖不被捲動搶走，直滑照常捲頁）。
  - 方向：左右都可以，方向在開始撕的那一刻定；裂口永遠從左側缺口往右走（圖只有一個缺口），進度＝該方向位移／撕線長度，拖回去裂口跟著合上。
  - 放開：< 60%（`TEAR_DONE` 沿用）彈回（`TEAR_BACK_MS` 200 ms × 已撕比例；reduced motion 直接歸零）；≥ 60% 或拖到底自動撕完。pointercancel 一律不撕、彈回；第二根手指（非 primary）被忽略，第一指繼續拉。`tear` 送出後到切到 opening 之前，再按下不會起新手勢。彈回途中再按下會從當下位置接著撕。
  - 點一下：不撕；封口輕晃（`seal-wiggle`，reduced motion 不晃）＋顯示提示「按住封口往旁邊拉開」。提示第一包自動出現，之後的包只在點擊後出現。
  - 替代：「幫我撕開」次要（ghost）按鈕，開包時自動聚焦，Enter／Space 可撕；卡包本身不加 tab stop（按鈕已涵蓋鍵盤）。快速模式與 reduced motion 行為不變。
  - 寫入：結果在進入 SEALED 前就寫入；`tear` 只把等待中的 promise resolve 一次，拖一半切頁／重整不會再寫（e2e 驗證）。
- 撕口（PM 驗收 56bffa4a 後補強）：撕開的那段上蓋隨進度翹起（`flapLift`：IDOL-018 seam 起改為以撕裂前端撕線上的點為鉸鏈的 skewY，最多 7°、不再上移：鉸鏈那一欄完全不動、封口上緣連續、每一點只上下移不左右移，所以交界沒有階梯、標誌不錯位、左端不凸出卡包；原本 rotate＋translateY 會讓上緣在交界錯開一階），底下露出近黑深紫的袋內與鋸齒狀亮邊，撕到的位置有小翹角亮點；reduced motion 固定 4°、不隨進度變大，裂縫仍看得到。E2E 用截圖像素量 40% 時的暗縫高度（≥ 5 CSS px，目前 7）。
- 卡包張數（Item 269）：圖檔不含張數，`.pack-count` 以即時文字疊在袋身（1250×2050 座標右上對齊 (1138,1800)，Arial Narrow Bold 52px 的對應樣式），數字是這一包實際開出的張數（5、單抽 1、不足 5 人的團體為實際人數），單數 CARD、複數 CARDS；`aria-hidden`，張數由按鈕唸。

## 成員照片：方形原圖（IDOL-012）

**資料流（改前讀到的現況）**

1. 後台表單用 `app-photo-upload`（`src/app/shared/photo-upload/photo-upload.component.ts`），`folder` 決定 storage 子目錄：`members`／`groups`／`companies`／`team`。
2. 選檔（JPG／PNG、≤5MB）→ FileReader 讀成 data URL → 300px 裁切框，圓形半徑 130px 的預覽（遮罩只是畫面效果）。
3. 「確認裁切」→ `renderCrop()` 在 canvas 上畫圓的外接正方形，邊長＝圓對應的來源像素（上限 1000px），輸出 JPEG 0.92。**改前**會先 `ctx.arc()+clip()`，圓外變透明，存成 JPEG 後成了黑角。
4. `StorageService.uploadCropped()` 上傳到 Supabase Storage bucket `member-photos` 的 `{folder}/{檔名}.jpg`，`upsert:false`，回傳 public URL。
5. 表單把 URL 寫進 `members.photo_url`（groups／companies 同理），沒有其他欄位記錄格式。
6. 顯示時 `supabaseImg` pipe 把 `/object/public/` 換成 `/render/image/public/?width=…&resize=contain`；各頁用 `rounded-full`／`border-radius:50%` 或 `object-fit:cover` 的圓框顯示，所以舊圖的黑角本來就被切掉。
7. 卡面（`collection-card`、`collection-share-image`）用 `isDiscPhoto()` 判斷舊圓形圖並放大 1.24 倍（IDOL-019 起；55:85 卡面）把黑角推出框外；`ig/` 的 IG 頭像本來就是方形。

**改動**

- `renderCrop()` 不再 clip，先鋪白底（防 PNG 透明區變黑）再畫圖 → 上傳的是完整方形。裁切框仍顯示圓形預覽；clamp 本來就以圓的外接正方形為界，所以方形範圍一定被原圖填滿。
- 裁切框：方框（CIRCLE_R×2，即實際存檔範圍）以外變暗，圓形外框保留當頁面顯示範圍；框上方一行說明圓與方框的差別，提醒卡片是直式、人物放中間。
- 新檔名加前綴 `sq-`（`SQUARE_PHOTO_PREFIX`），`isSquarePhoto(url)` 以 `/member-photos/<folder>/sq-…` 判斷新格式；不用新欄位、不用 migration。
- `isDiscPhoto()` 排除 `sq-`：新方形照片在卡面直接滿版、不放大；舊照片維持放大裁切。
- 放大燈箱（`photo-lightbox`）對 `sq-` 照片加 `border-radius:50%`，外觀和舊圓形照片一致。其他頁面本來就用 CSS 圓框，不用改。
- 舊照片不改、不重傳、不轉檔。

**上線與回復**：純前端，部署即生效；沒有資料或 storage 結構變動。回復＝ revert 這個 commit；回復後已上傳的 `sq-` 照片在頁面上仍是圓框（CSS），卡面會被當舊圖放大 1.24 倍（只是裁多一點，不會露黑角）。
