# idolmaps COLLECTION

**Phase 1（MVP）已完成**：見 [phase1-report.md](phase1-report.md)，上線與回復見 [launch.md](launch.md)，GA 事件的重發與去重見 [analytics-events.md](analytics-events.md)。以下為 Phase 0 紀錄；其中 `/dev/collection` prototype 已在 Phase 1 移除。

## Phase 0

2026-12-03 · branch `toikusen/collection-phase0` · 只做 Phase 0（調查＋設計探索＋Prototype），未實作收藏儲存、分享、SEO、Analytics。

| 文件 | 內容 |
|---|---|
| [repository-audit.md](repository-audit.md) | 現有架構、資料實況與數字、照片授權現況 |
| [product-spec.md](product-spec.md) | 產品規格、MVP Scope |
| [design-direction.md](design-direction.md) | 四種卡面（A/B/C＋D 混合）、卡包、卡背、動畫分鏡、自我評估、四角度審查 |
| [technical-design.md](technical-design.md) | 技術設計、資料結構、分階段實作計畫 |
| [verification.md](verification.md) | 實測紀錄、截圖清單、沒實測的項目 |
| [owner-decisions.md](owner-decisions.md) | 需要 owner 決定的事項與建議 |

## 開 Prototype

```sh
pnpm install            # 若尚未安裝
npx ng serve --port 4311 --no-hmr
# http://localhost:4311/dev/collection
```

- 路由只在非 production 的 environment 才會 match（`src/app/app.routes.ts`），不在任何導覽裡。
- `--no-hmr`：Angular 19 的元件 HMR 在這次開發中回傳過舊樣式，關掉比較保險。
- 卡池是即時讀正式資料庫（唯讀：`get_sukigao_candidates` RPC ＋ `members.id,color_name`）。不寫入任何資料；「收藏」只存在記憶體，重新整理就清空。
- 沒有新增任何 npm 相依套件。

## 三個最重要的發現

1. **現有照片不是卡面等級的素材。** 卡池 294 張照片全部是 1:1 頭像：206 張是站內裁切器輸出的「圓形＋黑色四角」JPEG（多為 400×400），88 張是從 Instagram 抓的 320×320 大頭貼。沒有任何直式或未裁切的原圖。
2. **資料庫沒有照片授權／來源欄位。** `photo_status`、`photography_source` 是「現場可否拍照」的攝影規定，不是照片使用權。
3. **資料庫是台灣地下偶像，沒有地區欄位。** Master Prompt 寫「日本地下偶像」與 TOKYO／OSAKA 地區卡包；實際站名是「台灣地下偶像資料庫」，團體與成員都沒有活動地區欄位。

卡面建議：**D（Editorial × Photocard 混合）**，理由見 design-direction.md。
