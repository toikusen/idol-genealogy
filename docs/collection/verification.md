# 驗證紀錄

2026-12-03，本機 `ng serve --port 4311 --no-hmr`，Playwright（Chromium）實際操作 `http://localhost:4311/dev/collection`。資料為正式資料庫唯讀。

## 自動化測試

| 指令 | 結果 |
|---|---|
| `npx ng test --watch=false --browsers=ChromeHeadless --include='src/app/core/collection-*.spec.ts'` | 15／15 通過 |
| `npx ng test --watch=false --browsers=ChromeHeadless`（全站） | 988／988 通過（含新增的 15 個） |

## 實際操作過的流程

| 項目 | 作法 | 結果 |
|---|---|---|
| 完整開包 | 1280、375、390、768、1024、1440 各跑一次：開包→翻一張→全部揭開→結果 | 全部到達 results；五張卡都在視窗內；頁面無水平捲動 |
| 連點兩下主按鈕 | `dblclick` | 只開一包，5 張 |
| 鍵盤 | focus 第一張按 Enter、Tab 到下一張按 Space | 各翻開一張 |
| 逐張翻完 | 依序點完五張 | 自動進入結果；`aria-live` 內容為「結果: 五個名字. N 張新收藏」 |
| 卡片詳情 | 結果頁點卡 | `<dialog>` 開啟；連結為 `/member/<id>`；Esc 關閉 |
| 跳過 | 從結果頁再開一包，於 opening 階段按跳過 | 立即 results，5／5 正面 |
| 快速模式 | 勾選後開包 | 0.81 秒進入 reveal，自動翻完 |
| 單抽 | 單抽 1 張 | 1 張卡 |
| 小卡池 | 團體卡包選 AXIA（2 人） | 按鈕變「開啟 2 張卡包」，開出 2 張且都屬於該團 |
| Reduced motion | `prefers-reduced-motion: reduce` 模擬 | 流程可走完；卡片 `.inner` 的 transform 翻面前後皆為 `none`（無旋轉） |
| 圖片失效 | 比較板的「圖片失效」測試卡（不存在的 Storage URL） | 顯示品牌 Placeholder |
| 語言 | 切到日文＋團體卡包 | 文案切換，卡包印出團名 |
| Console | 上述流程期間 | 0 個 error |

## 截圖（`docs/collection/screenshots/`，**未進版控**）

這個 repo 在 GitHub 上是公開的，截圖裡是真實成員照片做成的卡片，在照片授權（owner-decisions.md 第 1 項）決定前不應公開，所以資料夾已列入 `docs/collection/.gitignore`，檔案只在產生它們的那台機器上。重拍方式：照 README 啟動後依下表操作。

| 寬度 | 首頁 | 揭卡 | 結果 |
|---|---|---|---|
| 375×667 | `375-1-home.png` | `375-2-reveal.png` | `375-3-results.png` |
| 390×844 | `390-1-home.png` | `390-2-reveal.png` | `390-3-results.png` |
| 768×1024 | `768-1-home.png` | `768-2-reveal.png` | `768-3-results.png` |
| 1024×768 | `1024-1-home.png` | `1024-2-reveal.png` | `1024-3-results.png` |
| 1440×900 | `1440-1-home.png` | `1440-2-reveal.png` | `1440-3-results.png` |

其他：`1440-board-all-designs.png`（14 組 × A/B/C/D 並排＋卡背＋兩款卡包）、`375-board-row.png`、`1440-opening-tear.png`、`1440-opening-rise.png`、`1440-opening-deal.png`、`1440-flip-mid.png`、`1440-card-detail.png`、`375-home-group-pack-ja.png`、`390-reduced-motion-reveal.png`。


## 待驗證（沒有實測）

- **實機**：iOS Safari、Android Chrome 都沒測。3D 翻卡、`cqw`、`dvh`、`color-mix()`、`text-wrap: balance` 在 Safari 的表現未確認。Firefox 未測。
- **效能**：沒有量 fps，沒有做 Slow 4G 或 CPU throttle。
- **高 DPR**：截圖是 DPR 1。照片在 2x／3x 螢幕上的模糊程度只能從素材尺寸推估，沒有實看。
- **螢幕報讀器**：只確認了 ARIA 屬性與 live region 的文字，沒有用 VoiceOver 實際聽。
- **觸控**：手機寬度是桌面 Chromium 用滑鼠點；橫向滑動的 scroll-snap 手感沒有用手指試。
- **Production build**：沒有跑 `pnpm build`（會 prerender 全站並查詢資料庫）。dev build 與 Karma 編譯通過。Prototype 路由以 `canMatch` 在 production 關閉，但元件仍會被打包成 lazy chunk；production 的單一元件樣式上限 32kB，三個樣式檔為 8.6kB、10.0kB、11.6kB（未壓縮原始檔）。
- **Dark theme**：Prototype 只有亮色。
- **字體**：未載入 Cormorant Garamond／Shippori Mincho，截圖是系統字（macOS：Didot、Hiragino）。Windows／Android 會是別的字。
- **Zoom 後的大圖**：只用 480px 寬的轉檔圖，未做 srcset。

## r1 revision (after the design review)

Changed: D card face (square photo on top, circle-on-black avatars shown as a full circle on the paper ground, one colour dot with its name, hollow ring + 「未設定」 when no colour), both packs on the same silver pearl foil (only the printed name and label colour differ), card-back pattern contrast halved, home actions on one row at 375 px, results grouped (24 px / 28 px), 240 px cards on desktop, two columns on phones, results title counts the cards and mentions new ones only when there are any.

Re-verified: `ng test` 988/988; 375×812 and 1440×900 walked through home → tear → rise → reveal → results with no console errors. Screenshots `375-r1-*.png` and `1440-r1-*.png` are local only (`screenshots/` is ignored: the repo is public and they show real member photos).

Not done as specified, and why:

- Name label under the card when the printed name drops below 12 px: only the comparison-board thumbnails (~115 px) are that small, and they are a prototype-only view. Add it with the collection book grid.
- Collection-book entry: a non-interactive session counter chip in the header. The book itself is Phase 1.
- The site's floating login / theme buttons were not moved (existing components); the actions now sit above them instead.
- Pack: embossed blossom and vertical side text removed so the foil reads as structure; the tagline is kept as overprint.
- Lowest-resolution photo on a real phone: not checked, no device in this environment.
- Tweaks to the spec numbers: colour name set at 4.4cqw (11 px at 250 px), mouth lip 2.2cqw, results group centred vertically in the stage, phone results columns sized from the row width (162 px at 375 px) so the scrollbar cannot break the two columns.

> Phase 1 的驗證紀錄見 [phase1-report.md](phase1-report.md)。以上為 Phase 0。
