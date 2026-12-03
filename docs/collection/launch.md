# COLLECTION 上線步驟與回復

這個分支**沒有**套用 migration、沒有部署。程式在 migration 未套用時也能動：`COLLECTION_RPC_LIVE = false`（`src/app/core/collection-catalog.service.ts`）時，卡池讀既有的 `get_sukigao_candidates` ＋ `groups` ＋ `members.color_name`，每張卡都當作 active。

## 階段 A：不套 migration 直接上線（可行）

1. 合併到 master → Cloudflare Pages 照常 build（`pnpm build` 會重產 prerender／sitemap，/gacha 進 sitemap）。
2. 上線後檢查：
   - `https://idolmaps.com/gacha` 回 200，`<link rel=canonical>` 為 `https://idolmaps.com/gacha`，robots `index, follow`。
   - `/collection`、`/collection/groups/<id>` 回 SPA shell，`X-Robots-Tag: noindex`（`functions/_middleware.ts` 的 `isSpaRoute`）。
   - `/gacha?group=<id>` 有 `X-Robots-Tag: noindex`（既有的 query 規則），canonical 仍是 `/gacha`。
3. 這個階段**不能下架單張卡**。要下架只能用既有方式改成員照片（`members.photo_url` 清掉 → 卡池自動排除；已收藏的人看到品牌 placeholder）。

## 階段 B：套 migration 122，開啟下架功能

**先處理 migration history 漂移**：已知 repo 的 migration 編號和正式庫 `supabase_migrations.schema_migrations` 不一致（有手動跑過的 SQL），`supabase migration list`／`db push` 的結果不可信。不要用 `db push`。

1. 在正式庫實測確認沒有同名物件：
   ```sql
   select to_regclass('public.collection_cards');                       -- 應為 null
   select proname from pg_proc where proname in ('get_collection_cards','set_collection_card_status');  -- 應為 0 列
   select proname from pg_proc where proname = 'is_staff';              -- 應有 1 列（122 依賴它）
   ```
2. 在 SQL Editor 執行 `supabase/migrations/122_collection_cards.sql` 全文（單一交易）。若要讓 history 對齊，再手動 `insert into supabase_migrations.schema_migrations(version, name) values ('122', 'collection_cards')`——依目前團隊對漂移的處理慣例決定。
3. 驗證 RPC（anon key）：
   ```sh
   curl -s "$SUPABASE_URL/rest/v1/rpc/get_collection_cards" -H "apikey: $PUBLISHABLE" -H "Content-Type: application/json" -d '{}' | jq 'length'
   ```
   列數應等於 `select count(*) from members`（RPC 回全部成員；前成員 `is_current=false` 不進卡池，只用來顯示已收藏的卡）。`is_current and photo_url is not null` 的筆數應等於 `get_sukigao_candidates` 的筆數；`card_status` 全為 `active`。
4. 把 `COLLECTION_RPC_LIVE` 改為 `true`，部署。上線後確認 `/api/collection-cards` 回 200、/gacha 開包正常、console 無 404。

## 下架一張卡（階段 B 之後）

登入 staff 帳號後在瀏覽器 console 或 SQL Editor：

```sql
select set_collection_card_status('<member uuid>', 'disabled', '理由');
-- 恢復
select set_collection_card_status('<member uuid>', 'active', null);
```

- 立即從新的開包中消失；已收藏者看到品牌 placeholder（`photo_url` 由 RPC 回 null）。
- 分享圖也會改畫 placeholder。
- 邊緣快取：`/api/collection-cards` 快取 5 分鐘，瀏覽器內 catalog 也快取 5 分鐘。最慢約 10 分鐘全面生效；急件可在 Cloudflare purge `/api/collection-cards`。

## 回復

| 狀況 | 作法 |
|---|---|
| RPC 有問題 | `COLLECTION_RPC_LIVE` 改回 `false` 重新部署。前端回到 fallback 卡池，不需要動資料庫。 |
| 整個移除 migration 122 | 先完成上一步並部署，再執行：`drop function if exists public.set_collection_card_status(uuid, text, text); drop function if exists public.get_collection_cards(); drop table if exists public.collection_cards;`。會遺失所有下架紀錄，執行前先 `select * from collection_cards` 備份。 |
| 整個功能下線 | revert 這個分支的合併 commit 並部署。使用者 localStorage 裡的 `idolmaps.collection` 不會被清掉，之後重新上線收藏還在。 |
