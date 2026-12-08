# COLLECTION Phase 1 報告

2026-12-03 · branch `toikusen/collection-phase0` · 依 owner 12-03 決定與 Master Prompt §23 Phase 1。未部署、未合併、未套 migration、未寫入正式資料。

## 怎麼開起來看

```sh
pnpm install
npx ng serve --port 4320 --no-hmr     # 4311 留給 PM；4320 被占用就換一個
# http://localhost:4320/gacha
# http://localhost:4320/collection
# http://localhost:4320/gacha?group=<group uuid>
```

`ng serve` 沒有 Pages Functions，所以 `/api/sukigao-candidates` 在 dev 會 500，程式自動退回直連 Supabase RPC（顏控9選 同樣行為）。要連 Functions 一起看：`pnpm build && npx wrangler pages dev dist/idol-genealogy/browser`。

## 做了什麼

| 範圍 | 位置 |
|---|---|
| 路由 `/gacha`、`/collection`、`/collection/groups/:id` | `src/app/app.routes.ts`、`src/app/pages/collection/` |
| 卡池（current-member 規則、停用卡不抽、無照片不進池） | `src/app/core/collection-catalog*.ts` |
| 抽卡（池內等機率、包內不重複） | `src/app/core/collection-draw.ts`（Phase 0） |
| 開包狀態機（完整／快速／跳過／reduced motion） | `src/app/core/collection-open-flow.ts`、`collection-motion.ts` |
| 收藏儲存（localStorage、版本升級、壞資料備份、容量滿、被封鎖、多分頁、一包只寫一次） | `src/app/core/collection-store.ts`、`collection-storage.service.ts` |
| 分享圖 1200×630／1080×1920、Web Share files、fallback | `collection-share-image.ts`、`collection-share.component.ts` |
| 卡面 B（Full Bleed） | `collection-card.component.*` |
| 卡包 logo（單色直印箔面，由 build.py 產生） | `docs/brand/build.py`、`public/collection/idolmaps-horizontal-mono.svg` |
| 文案集中 | `collection.copy.ts`（只有繁中） |
| 入口 | 團體頁、成員頁 `app-collection-entry` |
| PWA 安裝提示在 /gacha 停用 | `app.component.html` |
| SEO：/gacha index；/collection* noindex；query 一律 noindex | `generate-routes.mjs`、`functions/_middleware.ts` |
| migration 122（只寫檔） | `supabase/migrations/122_collection_cards.sql`、`functions/api/collection-cards.ts` |
| 上線與回復 | [launch.md](launch.md) |

## 測試

| 種類 | 指令 | 結果 |
|---|---|---|
| Unit（全站） | `npx ng test --watch=false --browsers=ChromeHeadless` | 1046／1046 通過（Phase 0 時 988；審查修正後再加 11） |
| E2E（Playwright, Chrome） | `npx playwright test`（4320 被占用時：自行 `ng serve --port 4330` 後 `E2E_BASE_URL=http://localhost:4330 npx playwright test`） | 7／7 通過：主流程＋重新整理後收藏仍在、跳過不改變結果（preparing 與 reveal 兩個時點）、連點只寫一次、reduced motion＋鍵盤＋aria-live＋Esc、首次造訪 375×667／390×844／1024×768 cookie banner 不蓋住卡包切換／快速開包／兩個開包按鈕 |
| Middleware | `pnpm test:functions` | 7／7 通過（新增 /collection noindex 一項） |
| Production build | `pnpm build` | exit 0，749 routes prerendered，無 budget 警告。gacha chunk 46.56 kB（傳輸 12.07 kB），initial total 711.83 kB |

Unit 涵蓋：等機率分布（卡方）、包內不重複、小池／空池、停用卡不抽、無照片不抽、未知團體回空池；儲存的版本升級、壞資料備份、newer 版唯讀、容量滿、storage 被封鎖、同 drawId 只寫一次、storage 事件同步；狀態機各轉移；分享圖排版；收藏冊排序／篩選。

## 瀏覽器實測

`scripts/collection-screens.mjs`，Playwright 驅動系統 Chrome，dev server 4320，正式資料唯讀。375／390／768／1024／1440 各跑：首頁（首次造訪含 cookie banner、關掉後）→ 開包中 → 揭卡 → 結果 → 收藏冊 → 團體頁；1440 另拍分享 dialog（X／Story）、卡片詳情；另輸出兩種分享圖原尺寸。

- 每個寬度：無水平捲動；CLS 最大 0.004。
- Console：唯一 error 是 dev 專屬的 `/api/sukigao-candidates` 500（見上）。
- 截圖：`docs/collection/screenshots/p1-*.png`（50 張，**未進版控**，含真人照片）。分享圖原尺寸：`p1-share-x.png`、`p1-share-story.png`。

### Cookie banner／廣告實際遮擋

- 首次造訪：「快速開包」開關已移到卡包切換那一排；高度 ≤ 800px 的螢幕（375×667、1024×768）卡包縮小、隱藏英文 eyebrow。五個寬度實測卡包切換、快速開包、兩個開包按鈕都在 banner 上方（截圖腳本的 `coveredByCookieBanner` 皆為空，e2e 也有檢查）。banner 仍蓋住下方的說明區，按下同意後不再出現。
- 開包舞台（z-index 3000）在 banner 之上，開包流程中不會被蓋。
- /gacha 版面內沒有廣告位；既有全站廣告元件未改動，本機 dev 未載入廣告腳本，**實際廣告遮擋待驗證**。

## 沒照規格做的地方

| 項目 | 原因 |
|---|---|
| 「找不到你的偶像」連到 `/guide`，不是直接開「提案新增」 | 既有提案面板沒有可直接開啟的 URL；要加就得改既有頁面行為 |
| 下架只能用 RPC／SQL，沒有管理介面 | Phase 1 範圍外；步驟寫在 launch.md |
| migration 未套用前，卡的團體 id 由團名對應 | `get_sukigao_candidates` 只回團名；同名團體會對錯（目前資料無重名） |
| Analytics 事件不帶成員或團體 id；COLLECTION 頁送給 GA 的 page_location 去掉 `?group=` 並把 `/collection/groups/<id>` 合併成 `/collection/groups` | 避免任何人能從 GA 排出各團開包數或比較人氣（§2）。入口事件 `gacha_entry_click`（IDOL-041 起，只帶 `source=group|member|home_banner`，舊名 `collection_entry_click`） |
| 開包舞台不處理瀏覽器上一頁 | 上一頁會直接離開 /gacha；收藏在開包前就已寫入，不會遺失 |
| 沒有左右滑動切換卡包 | 用選擇器即可，避免和卡片傾斜手勢衝突 |
| 收藏寫入時機：抽完立刻寫，動畫之後才顯示 | 這樣跳過、關頁、動畫中斷都不會掉包或重寫 |
| Phase 0 prototype（/dev/collection、A/C/D、比較板）已刪除 | owner 決定 |
| 新增 devDependency `@playwright/test` 1.49.1 | E2E 需要；用系統 Chrome，不下載瀏覽器。pnpm 11 重新解析 lockfile 時有一些既有套件的 peer 欄位變動 |

## 待驗證（沒有實測）

- iOS Safari、Android Chrome 實機（3D 翻面、`backdrop`、`<dialog>`、Web Share files）。
- 2x／3x 實體螢幕上照片的模糊程度。
- 效能：fps、Slow 4G、CPU 降速。
- VoiceOver／TalkBack 實際朗讀（只驗證了 aria-live 內容與焦點移動）。
- Web Share 在手機上真的帶檔案分享到 X／IG。
- 深色主題：COLLECTION 頁刻意維持紙色，未在深色主題下逐頁檢查周邊站框。
- migration 122 在正式庫的行為（未套用，`COLLECTION_RPC_LIVE=false`）。只在本機 PostgreSQL 17 以 stub 表跑過：團體去重、id／團名對齊、SQL Editor 呼叫 `set_collection_card_status` 會丟 42501、直接 upsert 下架／恢復、回復用的 drop。`functions/api/collection-cards.ts` 沒有實際跑過。
- GA 實際收到的 page_location／page_referrer（只驗證了送給 gtag 的參數）。
- Windows 上的字型（無 Hiragino／Mincho 時的替代字）。
- Production 環境的廣告實際遮擋。
- Cloudflare 上 `/collection` 的 `X-Robots-Tag` 實際回應（只跑了 middleware 單元測試）。

## 還不夠好的地方

一般粉絲角度：
- 照片偏軟：來源是 320–400px 頭像，B 卡面又要放大 1.28 倍藏黑角，大卡時看得出來。只能靠更好的原圖解決。
- 開包沒有音效，手感主要靠動畫。
- 有顏色但沒填顏色名稱的成員，只有色點沒有文字。
- 首次造訪手機上 cookie banner 佔掉不少畫面。
- 收藏只在這個瀏覽器，換手機或清資料就沒了（頁面有寫明）。

偶像營運角度：
- 沒有自助下架；要找站方用 SQL／RPC 處理，一般最多約 10 分鐘全面生效，碰上 Supabase 故障時 edge 的 stale 副本可能讓它最長 1 小時內又出現（急件要改 CACHE_VERSION 重新部署）。上線前（RPC_LIVE=false）完全沒有單卡下架管道。
- 無法指定代表照片或提供卡面專用照片。
- 頁面固定紙色，不跟站內深色主題。
