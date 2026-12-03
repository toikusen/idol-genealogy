# IDOL-010 Phase 0 回報

2026-12-03。Phase 0 做完即停，沒有做 Phase 1 的任何項目。

## 分支與 commit

- 分支：`toikusen/collection-phase0`（worktree：`/Users/seitumbp2025/orca/workspaces/idol-genealogy/collection-phase0`）
- `6ab638bf` ✨ feat(collection): Prototype、抽樣引擎、狀態機、測試
- `22e7adce` 📝 docs(collection): 調查與設計文件
- 本檔案所在的 commit：回報
- **沒有 push。** GitHub repo 是公開的，文件裡明寫了照片授權的缺口（含 88 張 Instagram 大頭貼的來源），是否公開請 PM／owner 決定。要推的話：`git -c credential.helper='!gh auth git-credential' push -u origin toikusen/collection-phase0`
- Commit 作者沿用這台機器與最近 5 個 commit 相同的設定（`sei`，信箱網域是 neutec.com.tw）。派工說「不要用公司信箱」，但 repo 既有 commit 用的就是這個信箱，兩者衝突；我沒有改。尚未 push，要換信箱可以直接 amend。

## 文件

`docs/collection/`：`README.md`、`repository-audit.md`、`product-spec.md`、`design-direction.md`、`technical-design.md`、`verification.md`、`owner-decisions.md`。

## Prototype 怎麼開

```sh
cd /Users/seitumbp2025/orca/workspaces/idol-genealogy/collection-phase0
npx ng serve --port 4311 --no-hmr
# http://localhost:4311/dev/collection
```

唯讀讀取正式資料庫；沒有寫入、沒有 schema 變更、沒有新增相依套件、沒有部署。唯一動到的既有檔案是 `src/app/app.routes.ts`（加一條 production 不會 match 的路由）；另外在 `public/collection/` 放了兩個品牌 SVG 的副本。

## 截圖

`/Users/seitumbp2025/orca/workspaces/idol-genealogy/collection-phase0/docs/collection/screenshots/`（24 張，未進版控，清單在 verification.md）。375／390／768／1024／1440 各有首頁、揭卡、結果三張。

## 資料足夠度

| | |
|---|---|
| 符合收藏資格的現役成員 | 297 |
| 有照片 | 294 |
| 有代表色 | 273（5 筆格式不規則） |
| 有現役成員的團體 | 67（≥5 人的 32 團） |
| 地區欄位 | 不存在，不可用 |
| 照片授權／來源欄位 | 不存在 |
| 照片形狀 | 294 張全是 1:1 頭像：206 張圓形黑角（多為 400px）、88 張 IG 320px |

## 卡面建議

D（Editorial × Photocard 混合）41 分 ＞ A 38 ＞ B 31 ＞ C 30。D 的照片框最接近方形，對現有頭像裁切最少、照片佔比最高（約 76%）；C 最容易被讀成等級（無色成員的灰卡、白卡、彩度落差）。評分是我看截圖後的判斷，沒有使用者測試。

## 需要 owner 決定（細節與建議在 owner-decisions.md）

1. 照片授權與分享資格 — 建議站內顯示沿用現況、分享圖只放已同意的卡
2. 用現有頭像上線或先收卡面素材 — 建議先上、逐步替換
3. Schema：建議新表 `collection_cards`
4. 主卡面：建議 D
5. 定位文字（日本 vs 台灣）與地區卡包延後
6. 收藏資格範圍（研修生、solo、support）
7. 多語系做到頁內切換或帶語系 URL
8. 是否自架品牌字體
9. 卡包鐳射程度（我做的是品牌色珠光箔，不是彩虹鐳射）
10. 抽卡頁是否停用 PWA 提示、cookie banner、廣告
11. 是否清理正式資料的代表色
12. 路由命名；不連到 `/leaderboard`
13. Phase 1 是否引入 Playwright 做 E2E

## 測試

- 新增 15 個單元測試全過（含 6 萬包的分布測試）；全站 988／988 通過。
- 瀏覽器實測項目與結果在 verification.md。

## 沒有實測（待驗證）

- iOS Safari、Android、Firefox 實機；觸控滑動手感
- fps、Slow 4G、CPU throttle
- 2x／3x 螢幕上照片的實際模糊程度
- 螢幕報讀器實聽
- Production build（`pnpm build`）
- Dark theme（沒做）
- 品牌字體（截圖是 macOS 系統字 Didot／Hiragino）
- `text-wrap: balance`（日文標語斷行的修正）是最後一輪截圖之後才加的，`375-home-group-pack-ja.png` 仍是修正前的樣子，修正後沒有重拍
- 音效（沒做，沒有具使用權的素材）
