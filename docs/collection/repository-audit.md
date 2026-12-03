# Repository 調查

查詢日 2026-12-03。資料數字由 anon key 唯讀查詢 `members`／`groups`／`history` 後在本機計算，沒有寫入。

## 1. 架構

| 項目 | 實際查到 | 位置 |
|---|---|---|
| 框架 | Angular 19.2，standalone component、signals、新控制流 | `package.json`、`src/app` |
| Routing | 單一 `Routes` 陣列，全部 `loadComponent` lazy；資料頁用 lazy resolver | `src/app/app.routes.ts`、`src/app/core/page-data.resolvers.ts` |
| SSR | `@angular/ssr`；**build 時 prerender**（`prerender-routes.txt` 由 `scripts/generate-routes.mjs` 查 Supabase 產生，同時寫 sitemap） | `angular.json`、`scripts/generate-routes.mjs` |
| Hydration | `provideClientHydration()`；長時間 timer 需放在 zone 外（近期有兩個相關修正 commit `a668299a`、`c3aa9923`） | `src/app/app.config.ts` |
| 部署 | Cloudflare Pages＋Pages Functions；middleware 對未 prerender 的動態實體回 SPA shell，並控制 `X-Robots-Tag` | `functions/_middleware.ts`、`functions/api/*` |
| PWA | Angular service worker（production 才啟用） | `ngsw-config.json`、`app.config.ts` |
| 樣式 | Tailwind 3 ＋ 全站 CSS 變數；有 dark theme（`data-theme`） | `tailwind.config.js`、`src/styles.css`、`src/app/core/theme.service.ts` |
| 資料來源 | Supabase（Postgres＋RLS＋RPC＋Edge Functions）；前端用 publishable key | `src/app/core/supabase.service.ts`、`supabase/migrations/`（121 支）、`supabase/functions/` |
| 會員 | Supabase Auth，Google 登入；`user_favorites`、通知偏好、`user_roles`（superadmin/admin/editor） | `src/app/pages/login`、`core/favorites.service.ts`、`core/auth.guard.ts` |
| i18n | **沒有。** 全站繁體中文寫死在 template；`<html lang="zh-TW">`；沒有 hreflang、沒有 i18n 套件 | `src/index.html`；全 repo 搜尋 `i18n|transloco|ngx-translate|hreflang|LOCALE_ID` 只命中 `scripts/seo-audit.mjs` |
| Analytics | GA4（`G-MHSKDZ2NZF`），`AnalyticsService.trackEvent()`；`/admin` 不計 page view | `src/index.html`、`src/app/core/analytics.service.ts` |
| 廣告 | AdSense，`app-ad-banner` 放在 app shell | `src/app/app.component.html`、`shared/ad-banner` |
| 圖片 | Supabase Storage bucket `member-photos`（`members/`、`ig/`、`groups/`…）；`supabaseImg` pipe 改走 `/storage/v1/render/image/` 帶 `width`/`quality`。實測該端點回 200、`image/jpeg`、`cache-control: public, max-age=3600`、`access-control-allow-origin: *` | `src/app/shared/supabase-img.pipe.ts`、`core/storage.service.ts` |
| 分享圖 | 已有 canvas 產圖的先例（顏控9選，1080×1350） | `src/app/pages/sukigao/sukigao-share-image.ts` |
| 測試 | Karma＋Jasmine（87 個 spec 檔）；`node --test` 跑 middleware；沒有 Playwright／Cypress 設定，沒有 E2E | `angular.json`、`package.json` |
| 文件慣例 | `docs/brand/`（Logo 規範）、`docs/superpowers/specs|plans/YYYY-MM-DD-*.md`（歷次功能設計） | `docs/` |

既有、性質相近的功能：**顏控9選**（`/sukigao`）。它有純函式引擎（`core/sukigao-engine.ts`，含 seeded RNG）、localStorage session、候選人 RPC（`get_sukigao_candidates`，migration 108）與 Pages Function 快取（`functions/api/sukigao-candidates.ts`）。COLLECTION 可以照這個分層做。

## 2. 品牌（`docs/brand/GUIDELINES.md`）

- 色：Plum Pink `#dc6390`、Stage Purple `#4b3a8f`、Ink `#2d2440`、Night Lilac `#9d90f7`、Idol Pink `#e879a0`、Blush `#fdf4f9`；深色底 `#211b38`。
- 字：Logo 是 Cormorant Garamond 650（已轉外框）。規範寫站內字體為 Cormorant Garamond／Shippori Mincho／Noto Sans JP，**但站上實際只載入 JF Openhuninn（粉圓）**（`src/styles.css` 唯一的 `@font-face`）；`index.html` 沒有載入其他 webfont。
- 禁止事項：不可用字型重打 wordmark、不可加陰影漸層、不可把彩色版直接放在雜亂照片上。

## 3. 資料足夠度

收藏資格沿用顏控9選的「現役」規則（migration 108）：`history.status in (active, trainee, concurrent, support)`、未離團、團體未解散；或無團體且非海外經歷（solo）。

| 指標 | 數字 |
|---|---|
| `members` 總數 | 505（有照片 478） |
| 符合資格的現役成員 | **297**（在現役團體 273、僅 solo 24；同時屬於多團 11） |
| 其中有照片 | **294**（缺 3） |
| 其中有代表色 `color` | **273**（缺 24）；格式為 `#rrggbb` 的 268，另有 `red`、`purple`×2、`yellow`、`#9175c0 `（尾端空白）共 5 筆不規則 |
| 其中有色名 `color_name` | 196（169 種不同寫法，例：白色、水色、草莓紅、流星金、白/黑） |
| 照片＋代表色都有 | 271 |
| 有 `name_roman` | 290；有 `name_hiragana` 226 |
| `groups` 總數 | 144（未解散 80） |
| 至少有 1 位現役成員的團體 | **67**（≥5 人 32 團、<5 人 35 團；中位數 4、最大 8；其中 `is_trainee` 8 團） |
| 現役成員同名 | ちゆ×2、Mio×2、Yuna×2（卡面必須同時顯示團體） |

**地區欄位：不可靠，實際上不存在。** `groups`、`members` 都沒有地區／城市欄位。只有 `venues.region`（north/central/south，場地用）與 `history.external_country`（海外經歷，自由文字：日本、香港、香港 Hong Kong、上海、台灣、美國）。地區卡包目前做不出來。

**代表色：** 可用但需正規化。白色是最常見的色（`#ffffff` 類至少 10 位）；另有近黑、金色命名。色彩卡包需要先把 156 種 hex 歸到色系。

## 4. 照片實況

全數抽查卡池 294 張（以 48px 縮圖讀四角像素分類；另抽 59 張讀原圖尺寸）：

| 來源 | 張數 | 尺寸 | 形狀 |
|---|---|---|---|
| `member-photos/members/`（站內上傳，經裁切器） | 206 | 多為 400×400，少數 618～1000 | **圓形裁切、四角純黑**，1:1 |
| `member-photos/ig/`（`ig-photo` edge function 抓 Instagram 大頭貼） | 88 | 320×320 | 完整方形，1:1 |

抽樣 59 張：短邊中位數 400px，<600px 的 40 張。沒有任何直式或橫式原圖。

影響：5:7 卡面在 2x 手機上寬 300 CSS px 就需要約 600px 素材；圓形裁切還得再放大約 1.36 倍才能避開黑角。Prototype 已照這個實況處理（見 design-direction.md §2）。

## 5. 照片授權現況

- **沒有授權、來源、credit、著作權欄位。** `members`／`groups` 的完整欄位已列出比對；全部 migration 搜尋 `license|credit|copyright|attribution|photo_source` 只命中歌曲 credit。
- `photo_status`／`photo_notes`／`video_status`／`video_notes`／`photography_source`（migration 066）是**現場攝影規定**（粉絲能不能拍），不是照片使用權。現役成員中 `photo_status` 有值的只有 14 位。
- 88 張照片是程式從 Instagram 抓的大頭貼；206 張由編輯／投稿者上傳，來源未記錄。
- 現有的下架管道：`/contact` 頁與資料修正提案流程；沒有針對照片的卡片啟用／停用機制。

## 6. 對 COLLECTION 的限制

- 首次進入手機版會跳出既有的 PWA 安裝 sheet 與 cookie banner，會蓋住卡包（實測 375 寬）。
- 站上已有 `/leaderboard`（瀏覽數排行）。COLLECTION 不應連到它或沿用它的數據。
- 新路由若要被搜尋到，需加進 `generate-routes.mjs`（prerender＋sitemap）並通過 `indexability` 檢查。
