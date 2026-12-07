# IDOL-033-IMPL：抽卡頁與首頁去 AI 感、/gacha 卡包放大（2026-12-07）

分支 `feat/idol-033-de-ai`，疊在 PR #17（`feat/idol-032-pack-sound`，head `61b3157d`）上。
依據：`research/IDOL-033/scan-1207.md`（在 `toikusen/idol-033-scan-proposal`）與 owner 12-07 20:1x 的三個決定。

## 結論

- 卡包：手機方案 A，390×844 佔視窗高 **56.6%**；桌面方案 B，1440×900 佔 **72.2%**，左卡包、右標題與按鈕。
- 手機 390 第一次造訪（cookie 橫幅出現）：方案 A 會讓開包按鈕被橫幅蓋住（按鈕底 727，橫幅頂 618），所以**橫幅還在時卡包維持舊尺寸（40.6%）**，按鈕底 596，在橫幅之上；按下同意後卡包變成 A。這是在 owner 決定之外加的一條規則，請確認。
- 360／375 頁首沒有被擠壞：品牌、音效、收藏冊互不重疊，沒有橫向捲動。
- 單元測試 1150/1150；e2e collection 27/27、prod-sim 9/9；`sw-update` 1 條略過（需要新舊兩份 dist，本次沒跑）。
- 卡面、卡包圖、動畫、抽卡與寫入邏輯、音效邏輯、開包入口開關都沒動。

## 量測（`shots/measure-before.json`、`shots/measure-after.json`）

本機 `pnpm build`（含 prerender）＋ `wrangler pages dev`，Chrome，封鎖 service worker、廣告與統計、所有非 GET（只放行唯讀 `rpc/get_*`）。before＝`61b3157d`，after＝本分支。卡包外框含 -3° 傾斜。

| | before 佔視窗高 | after 佔視窗高 | before 開包按鈕底 | after 開包按鈕底 |
|---|---|---|---|---|
| 390×844（已同意 cookie） | 40.6% | **56.6%**（寬 78.6%） | 609 | 727（< 844，在第一屏） |
| 1440×900（已同意 cookie） | 42.3% | **72.2%** | 662 | 576 |

第一次造訪（cookie 橫幅出現）：

| 視窗 | 橫幅頂 | after 開包按鈕底 | 完整在橫幅之上 | after 卡包佔高 |
|---|---|---|---|---|
| 390×844 | 618 | 596 | 是 | 40.6%（橫幅在時維持舊尺寸） |
| 375×667 | 441 | 433 | 是 | 30.4%（既有矮螢幕規則，沒動） |
| 360×780 | 554 | 467 | 是 | 30.4% |
| 1440×900 | 685 | 576 | 是 | 72.2% |

頁首（`/gacha`，高 800）：

| 寬 | 品牌右緣 | 音效 | 收藏冊 | scrollWidth | 結果 |
|---|---|---|---|---|---|
| 360 | 178 | 206–250 | 256–348 | 360 | 正常 |
| 375 | 178 | 221–265 | 271–363 | 375 | 正常 |

before 與 after 的頁首數字相同（頁首沒改）。e2e 的 `header fits at 360/375/390` 6 條也通過。

## 改了什麼

### /gacha
- 卡包：手機 `min(78vw, 360px, 33.5dvh)`（方案 A）；寬 ≥960 且高 ≥801 時 `min(92vw, 460px, 42.7dvh)`，改左右排（方案 B）。高 ≤800 的矮螢幕規則沒動。
- cookie 橫幅還在、寬 <960 且高 ≥801 時，卡包維持舊尺寸（見結論）。
- 刪掉英文標語兩處：`EVERY IDOL DESERVES TO BE COLLECTED`（HTML、文案 key、樣式）、`FREE TO COLLECT · NO RARITY · EVERY IDOL MATTERS`（HTML、樣式）。
- 結果頁：刪掉「本包收穫」眉標（放大檢視頂端的「本包收穫 /」也一起拿掉，只留 `1 / 5`），標題從 46px（手機 32px）縮成 22px（手機 18px）一行。
- 說明區：改成靠左的一般段落，「找不到你的推？」拿掉外框卡，連結改成文字連結。
- 按鈕箭頭：「查看收藏冊」、「看看怎麼提案新增」拿掉 `→`。

### 站首頁
- 報告試作 `6301df1a`：刪 `Archive · 記録庫` 與漸層細線、副標改正體 500、區塊標題只留中文（搜尋結果／最近更新／團體／公司／協助補充資料）。
- 全站粉紫漸層（body 的 `background-image` 與 `app.component` 的 `.global-ambient-bg`，淺色與深色）維持 master 的樣子，只在首頁與 /gacha（含開包流程）不顯示（owner 12-08）。做法是 `src/styles.css` 一條 `body:has(app-home, app-gacha)` 規則：跟著路由元件走，prerender 的 HTML 與切頁後的畫面一致，不需要 JS。`:has()` 要 Safari 15.4 以上，更舊的 Safari 首頁與 /gacha 會照舊顯示漸層。e2e `ambient gradient (light|dark)` 檢查 /、/gacha 沒有漸層，/events、/about 有，以及從 /about 點回首頁後沒有。前後對照圖（1440，淺色與深色，/about 與首頁）：`~/Desktop/idol-maps-IDOL-033-shots_2026-12-07/r2/`，before＝`61b3157d`。
- 分類 tab：拿掉英文副標（Members／Groups／Companies／Events／Venues）。
- 搜尋框：拿掉毛玻璃 `backdrop-filter`、柔陰影與內光，改成實底＋1px 邊框、6px 圓角。
- 推廣卡（別擋我推、顏控9選）：圓角 18→8px；「試試看→／開始玩→」從粉色膠囊改成底線文字、拿掉箭頭；手機上整張卡就是連結，所以藏起這段文字；顏控9選的頭像 44→52px（手機 38→44px），讓兩張卡看起來不一樣。深色模式的「試試看」用較亮的粉色（#f09abb），原本的 #c2457d 在深色底只有約 3.6:1。

## 改了哪些句子

只改對照表打 ★ 的句子，一律用「改寫 1」。沒打星號的都沒動。

| 位置 | 原句 | 改成 |
|---|---|---|
| `collection.copy.ts` `eyebrow` | EVERY IDOL DESERVES TO BE COLLECTED | （刪除） |
| `collection.copy.ts` `headline` | 每一次開包，都是新的相遇。 | 開一包，看看今天遇到誰。 |
| `gacha.component.html` 說明區 | FREE TO COLLECT · NO RARITY · EVERY IDOL MATTERS | （刪除） |
| `collection.copy.ts` `packHaul` | 本包收穫 | （刪除；結果頁與放大檢視都拿掉） |
| `collection.copy.ts` `allRevealedTitle`（多張） | 五張卡片，已全數揭曉 | 這包抽到這 5 位（數字照實際張數） |
| `collection.copy.ts` `shareDefault`（整包） | idolmaps 開了一包偶像卡！你也來遇見新的推吧。 | 在 idolmaps 開了一包卡，抽到這幾位 |
| `collection.copy.ts` `emptyBook` | 收藏冊還是空的。開一包，認識第一位偶像吧。 | 還沒有卡，先去開一包。 |
| `home.component.html` hero | Archive · 記録庫 | （刪除） |
| `home.component.html` 關於 第 2 段 | ……讓散落在各社群平台的資訊得以被系統性地保存。 | ……把散在各社群的資訊整理在同一個地方。 |
| `home.component.html` 關於 第 3 段 | 無論是想查詢某位成員的團體歷史、了解某個團體的成員組成變遷，還是想掌握特定場地的近期演出行程，都可以在這裡找到紀錄。 | 想查某位成員待過哪些團、某團換過哪些人、某個場地最近有什麼演出，都可以在這裡找。 |
| `home.component.html` 什麼是台灣地下偶像 第 3 段 | 然而，這些資訊往往只存在於粉絲的記憶和已消失的社群貼文裡——Idol Maps 的目標，就是在資訊散佚之前，把每一段活動歷程都記錄下來。 | 很多資料只留在粉絲的記憶和已經刪掉的貼文裡。我們想趁還找得到的時候，把它們記下來。 |

隨版面一起改、不在 ★ 清單的字（屬於 owner 決定 2 的版面範圍，不是改寫文案）：區塊標題雙語→中文（試作）、tab 英文副標、按鈕／連結的 `→`。

沒動的（沒打星號）：單張結果「這張卡片，已經揭曉」、單張分享文字、`點選卡片，放大查看或分享`、`COMPLETE COLLECTION`、團體／成員頁入口的 `開卡包 →`（入口仍關閉）、卡包上的日文標語、頁尾 `偶像成員記録 · Idol Archive`、收藏冊頁的 `看看怎麼提案新增 →`（`/collection`，不在抽卡頁範圍）。

## 前後對照圖

截圖不放在 repo 裡（60 張 PNG，約 16.5 MB）：截圖在 Item 329 與桌面資料夾 `~/Desktop/idol-maps-IDOL-033-shots_2026-12-07/`（另含兩份 measure json）。repo 只留量測 json 與截圖腳本。

檔名 `<畫面>-<寬>-<主題>-<before|after>.png`，寬 1440（1440×900）與 390（390×844），主題 light／dark。每次開包是隨機抽卡，前後圖裡的成員不同。

| 畫面 | 檔名 |
|---|---|
| /gacha 首頁 | `gacha-{1440,390}-{light,dark}-{before,after}.png` |
| 開包：撕開前（封口） | `flow-sealed-…` |
| 開包：撕開後（卡背） | `flow-torn-…` |
| 開包：翻第一張 | `flow-flip-…` |
| 開包：結果頁 | `flow-results-…` |
| 站首頁 | `home-{1440,390}-{light,dark}-{before,after}.png` |
| 第一次造訪（cookie 橫幅） | `gacha-banner-{390x844,375x667,360x780,1440x900}-{before,after}.png` |
| /gacha 頁首 | `header-{360,375}-{before,after}.png` |

深色主題、方案 B 的開包流程：`flow-*-1440-dark-after.png`，撕開、翻牌、結果都正常，沒有 console error。

重跑：`BASE=http://127.0.0.1:<port> node research/IDOL-033/impl/shots.mjs <before|after>`（先 `pnpm build`，再 `wrangler pages dev dist/idol-genealogy/browser`）。腳本會把 PNG 寫進 `research/IDOL-033/impl/shots/`，不要 commit。

## 測試

- 單元測試：`ng test` 1150/1150 通過。新增：`collection.copy.spec.ts`（★ 文案、沒有 eyebrow／packHaul、按鈕沒有箭頭）、`home.component.spec.ts`（沒有記録庫、tab 沒有英文、搜尋框沒有毛玻璃與陰影、推廣卡沒有箭頭、副標不是斜體）。
- e2e（`E2E_BASE_URL=http://idolmaps.com E2E_HOST_MAP=127.0.0.1:8793`，對本機 `wrangler pages dev`）：collection 27/27。新增 `hero at 390×844`、`hero at 1440×900` 兩條（卡包佔高範圍、開包按鈕在第一屏、桌面左右排、頁面沒有英文標語）；結果頁標題改成「這包抽到這 5 位」，並檢查沒有「本包收穫」、「查看收藏冊」沒有箭頭。
- prod-sim（`PROD_SIM_HOST=127.0.0.1:8793`）：9/9。
- `pnpm build`（prerender 751 條路由）成功。

## 沒驗到

- Safari、iOS／Android 實機都沒看。cookie 橫幅那條規則用 `:has()`，Safari 15.4 以上才支援；較舊的 Safari 會直接用方案 A，按鈕可能被橫幅蓋住（點卡包本身仍可開包）。
- `sw-update.spec.ts` 沒跑（需要新舊兩份 dist）。
- 卡包從首頁飛到開包舞台的動畫：舞台上的卡包沒有放大（約束是不動動畫），所以點下去時卡包會「變小」，桌面方案 B 尤其明顯（首頁 72%，舞台約 44%，從 `flow-sealed-1440-*-after.png` 目測）。要不要一起放大舞台卡包，請 owner 決定。
- 1024×768 等「寬 ≥960 但高 ≤800」的螢幕仍走既有的矮螢幕規則（18dvh），不是方案 B；這是原本就有的行為，沒改。
