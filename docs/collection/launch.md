# COLLECTION 上線步驟與回復

這個分支**沒有**套用 migration、沒有部署。程式在 migration 未套用時也能動：`COLLECTION_RPC_LIVE = false`（`src/app/core/collection-catalog.service.ts`）時，卡池讀既有的 `get_sukigao_candidates` ＋ `groups` ＋ `members.color_name`，每張卡都當作 active。

## 上線前檢查：本機重現正式環境（必做，過了才合併）

`ng serve`、`pnpm build` 與一般 e2e 都不經過 Cloudflare Pages 的資產伺服器與 `_redirects`，而 middleware 的去尾斜線只在 hostname 為 `idolmaps.com` 時生效。2026-12-03 第一次上線的 `/gacha` 轉址迴圈（Pages 308 → `/gacha/`，middleware 301 → `/gacha`）就是這樣漏掉的。

```sh
pnpm -s test:functions        # 含 scripts/redirects.test.ts：每個 prerender 靜態路由都要有 `<route> <route>/ 200`
pnpm build
npx wrangler pages dev dist/idol-genealogy/browser --port 8790 --ip 127.0.0.1 --compatibility-date=2026-05-25
# 另一個終端：一定要帶正式站的 Host，middleware 才會套用正式站規則
for p in /gacha /gacha/ "/gacha?group=<group id>" /collection /collection/groups/<group id> /groups /companies /members /; do
  curl -s -o /dev/null -w "%{http_code} %{redirect_url}  $p\n" -H "Host: idolmaps.com" "http://127.0.0.1:8790$p"
done
E2E_BASE_URL=http://idolmaps.com E2E_HOST_MAP=127.0.0.1:8790 npx playwright test
```

預期：`/gacha`、`/groups`、`/companies`、`/members`、`/` 為 200；`/gacha/`、`/collection/` 為 301 到無斜線版本（只跳一次）；`/gacha?group=` 200 且 `X-Robots-Tag: noindex, follow`；`/collection*` 200 且 `X-Robots-Tag: noindex, nofollow`；e2e 全過。

- 這次部署有新增路由時，還要跑 `e2e/sw-update.spec.ts`（見下面「新增路由時：舊 service worker 升級測試」）。
- `--compatibility-date`：wrangler 4.93 內建的 runtime 最新只支援到 2026-05-25，不指定會用今天的日期而啟動失敗。
- `E2E_HOST_MAP` 模式下，e2e 把 `idolmaps.com`（含 Chrome 因 HSTS 升級成 https 的請求）轉送到本機 Pages 並帶正式站 Host，同時封鎖 Service Worker（它的請求會繞過 Playwright 直達正式站）與 AdSense（自動廣告的插頁 `#google_vignette` 會攔下連結點擊）。

### 新增路由時：舊 service worker 升級測試（IDOL-013）

回訪者的 service worker 會先用快取裡的舊 app shell 回應導覽，之後才檢查新版，所以新版加的路由第一次會被舊 app 判成 404（2026-12-03 `/gacha` 上線時發生）。現在 404 頁會檢查新版、把分頁切到新版後自動重載一次（`reloadOntoNewVersion`，`src/app/pages/not-found/not-found.component.ts`）。要實測需要兩個 production build：

```sh
# 舊版：暫時把 app.routes.ts 的新路由改名（例如 'gacha' → 'gacha-renamed'），build 後另存，再還原
pnpm build && cp -R dist/idol-genealogy/browser /tmp/dist-old && git checkout src/app/app.routes.ts
pnpm build   # 新版
SW_OLD_DIST=/tmp/dist-old SW_NEW_DIST=dist/idol-genealogy/browser \
  E2E_BASE_URL=http://127.0.0.1:8791 npx playwright test e2e/sw-update.spec.ts
```

測試自己啟停 `wrangler pages dev`：舊版裝好 SW → 換成新版 → 開 `/gacha` 必須顯示抽卡頁（最多自動重載一次）、真的 404 不重載、伺服器關掉後仍能離線開站。沒給這兩個環境變數時這個測試會 skip。

## 階段 A：不套 migration 直接上線（可行）

1. 先完成上面的「上線前檢查」。合併到 master → Cloudflare Pages 照常 build（`pnpm build` 會重產 prerender／sitemap，/gacha 進 sitemap）。
2. 上線後檢查：
   - `https://idolmaps.com/gacha` 回 200，`<link rel=canonical>` 為 `https://idolmaps.com/gacha`，robots `index, follow`。
   - `/collection`、`/collection/groups/<id>` 回 SPA shell，`X-Robots-Tag: noindex`（`functions/_middleware.ts` 的 `isSpaRoute`）。
   - `/gacha?group=<id>` 有 `X-Robots-Tag: noindex`（既有的 query 規則），canonical 仍是 `/gacha`。

**`COLLECTION_RPC_LIVE = false` 的整段期間，沒有單卡下架的管道。** 唯一能讓一張卡消失的方式是走既有流程把該成員的 `members.photo_url` 拿掉：這同時會讓成員頁、顏控9選失去照片，而且 `/api/sukigao-candidates` 的邊緣快取（5 分鐘，Supabase 故障時最長 24 小時的 stale 副本）會延後生效。需要正常下架能力就要做階段 B。

## 階段 B：套 migration 122，開啟下架功能

**先處理 migration history 漂移**：已知 repo 的 migration 編號和正式庫 `supabase_migrations.schema_migrations` 不一致（有手動跑過的 SQL），`supabase migration list`／`db push` 的結果不可信。不要用 `db push`。

1. 在正式庫實測確認沒有同名物件：
   ```sql
   select to_regclass('public.collection_cards');                       -- 應為 null
   select proname from pg_proc where proname in ('get_collection_cards','set_collection_card_status');  -- 應為 0 列
   select proname from pg_proc where proname = 'is_staff';              -- 應有 1 列（122 依賴它）
   select version from supabase_migrations.schema_migrations where version = '122';  -- 應為 0 列
   ```
2. 在 SQL Editor 執行 `supabase/migrations/122_collection_cards.sql` 全文。若要讓 history 對齊，再手動 `insert into supabase_migrations.schema_migrations(version, name) values ('122', 'collection_cards')`；有沒有插入要記下來，回復時要對應刪除。
   接著執行 `supabase/migrations/123_collection_cards_former_group.sql`（IDOL-049：畢業／解散團成員的卡多回 `former_group`，卡面顯示「團名・已畢業」；仍在海外團活動的成員多回 `overseas_group`，卡面顯示「海外團名・海外活動中」，`is_current` 規則不變；它 drop 再重建 `get_collection_cards()`，權限一併重設）。history 對齊同上，version `123`、name `collection_cards_former_group`。回復 123 只要重跑 122 裡 `get_collection_cards()` 那段（先 `drop function public.get_collection_cards();`），前端缺欄位時退回只顯示「已畢業」。
   驗證：`select count(*) from get_collection_cards() where not is_current and former_group is null;` 應接近 0（只剩從沒有團體紀錄的前成員）。
3. 驗證 RPC（anon key）：
   ```sh
   curl -s "$SUPABASE_URL/rest/v1/rpc/get_collection_cards" -H "apikey: $PUBLISHABLE" -H "Content-Type: application/json" -d '{}' \
     | jq '[.[] | select(.is_current == true)] | length'
   ```
   以 `is_current = true` 的筆數比對（兩支函式用同一條「現役」規則；`get_sukigao_candidates()` 只回有照片的成員，含前成員）：
   ```sql
   select (select count(*) from get_collection_cards() where is_current and photo_url is not null) as cards,
          (select count(*) from get_sukigao_candidates() where is_current) as candidates;   -- 兩者應相等
   select count(*) from get_collection_cards() where is_current and photo_url is null;      -- 沒照片的現役成員，Phase 0 調查時為 3
   select count(*) from get_collection_cards() where card_status <> 'active';               -- 應為 0
   select count(*) from get_collection_cards() where cardinality(group_ids) <> (select count(distinct x) from unnest(group_ids) x);  -- 應為 0
   ```
4. 把 `COLLECTION_RPC_LIVE` 改為 `true`，部署。上線後確認 `/api/collection-cards?v=1` 回 200、/gacha 開包正常、console 無 404。

> `COLLECTION_RPC_LIVE = true` 之後，edge 與直連 RPC 都失敗時頁面會顯示「載入失敗」，**不會**退回 fallback（fallback 把每張卡都當 active，會讓下架的卡回來）。

## 下架一張卡（階段 B 之後）

### SQL Editor（站方，最直接）

SQL Editor 以 `postgres` 身分執行，`auth.uid()` 為 null、`is_staff()` 為 false，**呼叫 `set_collection_card_status` 會丟 42501**。請直接寫表：

```sql
-- 下架
insert into public.collection_cards (member_id, edition, status, note, updated_at, updated_by)
values ('<member uuid>', 'base', 'disabled', '理由', now(), null)
on conflict (member_id, edition) do update
   set status = excluded.status, note = excluded.note, updated_at = now(), updated_by = null;

-- 恢復
update public.collection_cards
   set status = 'active', note = null, updated_at = now(), updated_by = null
 where member_id = '<member uuid>' and edition = 'base';
```

（以上兩段與 migration 122 已在本機 PostgreSQL 17 以 stub 表實跑過；正式庫未跑。）

### staff 帳號（登入網站後，在瀏覽器 console）

```js
// 站內 SupabaseService 的 client，或任何以 staff 身分登入的 supabase-js client
await supabase.rpc('set_collection_card_status', { p_member_id: '<member uuid>', p_status: 'disabled', p_note: '理由' });
await supabase.rpc('set_collection_card_status', { p_member_id: '<member uuid>', p_status: 'active' });
```

### 生效時間

- 下一次載入卡池時，該卡不再被抽到；已收藏者看到品牌 placeholder（RPC 回 `photo_url = null`），分享圖也改畫 placeholder。
- 一般情況：`/api/collection-cards` 邊緣快取 5 分鐘 ＋ 瀏覽器內 catalog 快取 5 分鐘，最慢約 10 分鐘。
- **Supabase 故障時**：edge 會改送最後一份成功的 stale 副本。這份副本以 Cache API 存在各 colo，Cloudflare 後台的 purge **清不到**。原本共用設定是 24 小時，COLLECTION 這支已縮為 1 小時（`functions/api/collection-cards.ts` 的 `STALE_SECONDS`）。也就是說，下架後若剛好碰上 Supabase 故障，該卡最長可能在 1 小時內又出現。
- 急件（必須立刻全面生效）：把 `functions/api/collection-cards.ts` 的 `CACHE_VERSION` 加 1 並部署。快取鍵改變，所有 colo 的一般與 stale 副本同時失效；前端分頁最慢仍可能保留 5 分鐘的記憶體快取。

## 回復

| 狀況 | 作法 |
|---|---|
| RPC 有問題 | `COLLECTION_RPC_LIVE` 改回 `false` 重新部署。前端回到 fallback 卡池，不需要動資料庫。**此後沒有單卡下架管道**（見階段 A）。 |
| 整個移除 migration 122 | 先完成上一步並部署，備份 `select * from collection_cards`，再執行下方 SQL。會遺失所有下架紀錄。 |
| 整個功能下線 | revert 這個分支的合併 commit 並部署。使用者 localStorage 裡的 `idolmaps.collection` 不會被清掉，之後重新上線收藏還在。 |

```sql
drop function if exists public.set_collection_card_status(uuid, text, text);
drop function if exists public.get_collection_cards();
drop table if exists public.collection_cards;
-- 只有在階段 B 第 2 步手動插入過時才需要：
delete from supabase_migrations.schema_migrations where version = '122' and name = 'collection_cards';
```

## 上線紀錄：IDOL-016 手撕開包、滿版卡包圖、張數（2026-12-03）

- owner 在 Item 269 核准；Seri 短審 49b1d35e..c75a901f 可合、無必修。
- 合併 commit：`06fa3d92`（`--no-ff` 合併 `toikusen/idol-016-tear-open` 的 c75a901f），2026-12-03 19:06:25 CST push。合併前 origin/master 為 d35b68bb（IDOL-013），已完全包含在分支內，沒有衝突。
- Cloudflare Pages（idol-maps）部署完成：2026-12-03 19:09:35 CST（GitHub check 時間 11:09:35Z；19:09:37 起正式站 /gacha 的 HTML 出現 `pack-all-r4`）。GitHub Actions 的 `pages build and deployment` 失敗是 GitHub Pages 的既有狀況，每次 master push 都如此，與 Cloudflare 部署無關。
- 驗證（正式站 https://idolmaps.com）：
  - HTTP：`/gacha`、`/collection`、`/collection/groups/<id>`、`/`、`/group/<id>`、`/member/<id>`、`/groups`、`/companies` 皆 200、無轉址；`/gacha/` 301 一次到 `/gacha` 後 200。
  - `/gacha` HTML 引用 `pack-all-r4`（.png／.webp／@2x.webp），`pack-all-r4.webp`、`pack-all-r4@2x.webp`、`open-all-r4.webp` 回 200。
  - Playwright（Chrome，390×844 與 1440×900）：開 5 張包→沿撕線拖曳撕開→翻卡→結果頁；首頁與撕前卡包顯示 5 CARDS，單抽 1 CARD，不足 5 人的團體包（AXIA，4 位）首頁與撕前皆 4 CARDS；實際載入的卡包圖 pack-all／open-all／pack-group／open-group 的 r4 @2x 全部 200；沒有 console error 或 pageerror。截圖在 `docs/collection/screenshots/prod-idol016-*.png`（不進版控）。
- 回復：`git revert -m 1 06fa3d92` 後 push master（Cloudflare Pages 自動部署回前一版）。不涉及資料庫與 migration；使用者 localStorage 的收藏不受影響。回訪者的舊 service worker 會在下次檢查更新時換回前一版。

## 上線紀錄：IDOL-018 拖曳才撕開、封口交界連續（2026-12-03／12-04）

- 第一段（拖曳才撕開）：合併 commit `dfbf7708`（`--no-ff` 合併 `toikusen/idol-018-drag-tear` 的 500ec260），2026-12-03 19:38:33 CST push。合併前 ng test 1076/1076、production build＋`wrangler pages dev` 上 e2e 13/13。點一下不再撕開；在封口一帶按住橫拖才撕，<60% 彈回、≥60% 撕完；「幫我撕開」按鈕與 Enter／Space 為替代方式。
- 第二段（封口對齊，owner 看影片回報「上面沒有對齊，像是完全斷開」）：合併 commit `724097ad`（`--no-ff` 合併 `toikusen/idol-018-seam` 的 61ec177f，Seri 複審可合），2026-12-04 02:21:35 CST push。上蓋改成以撕裂前端撕線上的點為鉸鏈的 skewY、袋身不再跟著位移、視窗位移對齊整數裝置像素、上蓋外框拿掉 transition（彈回時不再落後）。合併前 ng test 1078/1078、build＋wrangler 上 e2e 13/13。
- Cloudflare Pages 部署完成：2026-12-04 02:25:28 CST 之前（正式站 /gacha 在這個時間第一次回傳新的 `main-HX53CN7F.js`，與本機 build 相同）。
- 正式站驗證（Playwright Chrome，390×844 與 1440×900，先載入一次再重新整理以換掉舊 SW）：點一下卡包仍是 sealed、進度 0；拖到 50% 時上蓋外框右緣與右段窗左緣差 0px，放大截圖交界連續；放手後彈回為 0、仍 sealed；拖過門檻進 reveal、5 張卡背；「幫我撕開」可用。我們的程式沒有 console error；1440 有一條 `Permissions policy violation: unload is not allowed in this document.`，推論來自第三方廣告腳本。截圖在 `docs/collection/screenshots/prod-idol018-seam-*.png`（不進版控）。
- 回復：`git revert -m 1 724097ad`（只撤封口修正）或再加 `git revert -m 1 dfbf7708`（撤回拖曳才撕開）後 push master。不涉及資料庫；localStorage 收藏不受影響。

## 上線紀錄：IDOL-019 卡片改偶像小卡 55:85（2026-12-04）

- owner 12-04 選 C（Item 281）；Seri 審 b70577ca 可合、無必修。卡包維持 250×410、撕線不動；卡片 5:7 → 55:85（桌機 220×340、單張詳情 272×420、手機單張 234×362）；圓形黑角照片放大 1.28 → 1.24 倍；分享圖卡片同比例。
- 合併 commit：`3a71f790`（`--no-ff` 合併 `toikusen/idol-019-card-ratio`），2026-12-04 02:58:41 CST push。合併前 ng test 1078/1078、test:functions 8/8、production build＋`wrangler pages dev` 上 e2e 13 passed／1 skipped；之後 master 只多了 `.github/workflows/ci.yml`（6f7fc027），rebase 後未重跑。
- 上線前照片檢查：腳本跑全部 478 位成員（新舊裁切並排、圓框半徑與臉框），沒有需要調 object-position 的成員；wrangler 本機 390 抽到兩位圓框照成員（天川未來、ヰ湛詩）放大單張大卡與詳情四角，無黑角。
- Cloudflare Pages（idol-maps）部署完成：2026-12-04 03:16:14 CST（GitHub check 19:16:14Z；03:17:07 正式站 /gacha 回傳新的 `main-DFAAR2ZI.js`，lazy chunk 含 55/85）。佇列比平常慢約 17 分鐘。
- 正式站驗證（Playwright Chrome，390×844 與 1440×900，先載入再重新整理換掉舊 SW）：開包五張、單張大卡、結果頁、詳情、收藏冊、團體頁、分享圖橫式／直式皆正常；桌機卡 220×340、卡包 250×410；無橫向捲動；沒有 pageerror。console 的 `net::ERR_FAILED` 是測試自己擋掉的廣告請求；1440 另有一條 google.com frame-ancestors report-only 與一條 504，推論來自第三方廣告，來源網址未查明。截圖不進版控。
- 回復：`git revert -m 1 3a71f790` 後 push master。不涉及資料庫；localStorage 收藏不受影響。

## 上線紀錄：IDOL-012 成員照片存成方形原圖（2026-12-04）

- owner 睡覺中授權 coordinator 判斷；Seri 複審 342feedd 可合、無必修。純前端，沒有 migration、沒動正式資料庫或 storage。
- 合併 commit：`76ab3630`（`--no-ff` 合併 `toikusen/idol-012-square-photo` 的 0bd52a17），2026-12-04 04:29:22 CST push。合併前（重工鎖下）ng test 1080/1080、`test:functions` 8/8、production build（750 路由預渲染）、`wrangler pages dev` 加正式站 Host 的轉址檢查（/gacha 200、/gacha/ 301 一次）與 e2e 13 passed／1 skipped（sw-update 沒有新路由，照規定 skip）。
- Cloudflare Pages（idol-maps）部署完成：2026-12-04 04:40:06 CST（GitHub check 20:40:06Z；04:40:11 起正式站 /gacha 引用 `main-4AJZDDPC.js`，與本機 build 相同）。
- 正式站驗證（Playwright Chrome，390×844 與 1440×900，載入後重新整理以換掉舊 SW；擋掉廣告請求，沒有上傳任何檔案）：成員頁舊照片 `img.member-portrait` 的 border-radius 為 50%、圓形顯示正常；/gacha 開 5 張包、幫我撕開、全部翻開，10 張卡照片全部載入，舊圓形照片 `is-disc`（1.24×）、IG 照片不放大，外觀正常；我們的程式沒有 console error 或 pageerror。正式站目前沒有 `sq-` 照片，新方形照片要等第一次有人用裁切器上傳後才會出現（本機已用攔截上傳驗過）。截圖在 `docs/collection/screenshots/prod-idol012-*.png`（不進版控）。
- 回復：`git revert -m 1 76ab3630` 後 push master。已上傳的 `sq-` 照片在頁面上仍是 CSS 圓框，卡面會被當舊圖放大 1.24×（只是裁多一點，不露黑角）；不需要動 storage。

## 上線紀錄：IDOL-021 卡背「開演前的花窗」與 Ui 的開包／翻牌動態（2026-12-04）

- owner 2026-12-04 選定花窗卡背；Seri 複審 PR #6 可合、無必修，Hiyo 看過 1440／390 全部翻開連拍，節奏符合 Ui 的稿。純前端，沒有 migration、沒動正式資料庫或 storage。
- 合併 commit：`c3e16779`（`--no-ff` 合併 `toikusen/feat-idol-021-stained` 的 d6bcd984），2026-12-04 11:42:11 CST push。合併前（重工鎖下）collection 單元測試 41/41、`pnpm run verify:prod-sim` PASS（750 路由預渲染）、`wrangler pages dev` 上 e2e/collection.spec.ts 13/13。
- Cloudflare Pages（idol-maps）部署完成：2026-12-04 11:44:29 CST（GitHub check 03:44:29Z；11:47:58 正式站 /gacha 引用 `main-WHQJ32D3.js`，與本機 build 相同）。
- 正式站 curl（IDOL-021 上線當時）：`/` 200、`/gacha` 200、`/collection/card-back-r1.webp` 200 `image/webp`（112012 bytes）。IDOL-036 起改為 `/collection/card-back-r2.webp`：2026-12-08 14:19 CST 正式站實測 200 `image/webp`（48540 bytes）。
- 卡背圖：`public/collection/card-back-r2.webp`（560×868，IDOL-036 珍珠版，cwebp `-m 6 -q 90`，48540 bytes；r1 為 IDOL-021 花窗版）；換圖時改檔名的 `-rN`，因為 `/*.webp` 快取 30 天。截圖與連拍在 `~/.orca/bots/ui/artifacts/idol-021-shots/`（不進版控）。
- 回復：`git revert -m 1 c3e16779` 後 push master。不涉及資料庫；localStorage 收藏不受影響。

## 上線紀錄：IDOL-022 翻牌特效（Ui 的 C + E）（2026-12-04）

- owner 2026-12-04 選 C + E 合併並核准上線；Seri 複審 PR #7 可合，建議 1（手機逐張點時，首次收藏卡翻牌中的第二次點擊會跳到下一張）已在 9ce8f10e 修掉並補 e2e。純前端，沒有 migration、沒動正式資料庫或 storage，頁面載入不寫資料。
- 內容：每張卡翻開時從近白顯色回照片（250 ms，C）；首次收藏卡（同 NEW 徽章的 newIds）翻前停 500 ms、周圍變暗加 6 顆光點落下，翻開後背後放射光暈加白色外框（E），不疊 C 自己的 NEW 光暈；重複卡只有發白顯色。減少動態只留 120 ms 疊淡、NEW 徽章靜態；快速開包保留發白顯色、不做 debut。最壞情況全部翻開（5 張都是首次收藏）含光暈 1730 ms。
- 合併 commit：`dd44f51e`（`--no-ff` 合併 `toikusen/feat-idol-022-collection` 的 9ce8f10e），2026-12-04 13:15:11 CST push。合併前（重工鎖下）collection 單元測試 45/45、`pnpm run verify:prod-sim` PASS（750 路由預渲染，f7d5d7b3）、production build 加 `wrangler pages dev --compatibility-date=2026-05-25` 上 e2e/collection.spec.ts 14/14（9ce8f10e）。
- Cloudflare Pages（idol-maps）部署完成：2026-12-04 13:17:27 CST（GitHub check 05:17:27Z）。GitHub Pages 的 `pages-build-deployment` 失敗是既有狀況（579bf53d 也一樣），和這次無關。
- 正式站 curl：`/` 200、`/gacha` 200；兩頁都引用 `main-Z5VWZO6S.js`，正式站檔案與本機 build 的 sha256 相同（9482791e26ea5647…）。
- 錄影與連拍（1440／390，兩張重複、三張首次收藏）在 `~/.orca/bots/ui/artifacts/idol-022-shots/`（不進版控）。
- 回復：`git revert -m 1 dd44f51e` 後 push master。不涉及資料庫；localStorage 收藏不受影響。

## 上線紀錄：IDOL-036 珍珠卡背（2026-12-08）

- owner 2026-12-08 選定 B 珍珠（原圖只去放射線）並選 q90 壓縮（cwebp `-m 6 -q 90`，343058 → 48540 bytes，560×868），14 時核准上線；Seri 審 PR #21 可合、無必修。純前端，沒有 migration、沒動正式資料庫或 storage。
- 內容：`card-back-r1.webp`（花窗）換成 `card-back-r2.webp`（珍珠），卡片與卡包開口的卡背堆兩處。落地光與待翻呼吸光從琥珀色（為花窗透光調）改為珍珠白加 `mix-blend-mode: soft-light`，避免在淺色卡背上洗成米黃；keyframes、時間、浮動幅度不變。
- 合併 commit：`43bd25ea`（`--no-ff` 合併 `feat/idol-036-pearl-card-back` 的 5e056109），2026-12-08 14:16:15 CST push。合併前（重工鎖下，在合併 commit 上）collection 單元測試 98/98、`pnpm run verify:prod-sim` PASS（751 路由預渲染、核心頁 8/8）、`wrangler pages dev --compatibility-date=2026-05-25` 上 e2e/collection.spec.ts 41/41（本機 `/collection/card-back-r2.webp` 200 `image/webp` 48540 bytes）。PR #20 未合，沒有動。
- Cloudflare Pages（idol-maps）部署完成：2026-12-08 14:19:01 CST（GitHub check 06:19:01Z）。
- 正式站 curl（14:19:14 CST）：`/` 200、`/gacha` 200、`/collection/card-back-r2.webp` 200 `image/webp` 48540 bytes；`/gacha` 引用 `main-YYULKIV7.js`，正式站檔案與本機 build 的 sha256 相同（b81eff819acb1a7f…）。
- 正式站截圖（Playwright Chrome，1440×900 與 390×844 各開一次包，擋掉 Service Worker、廣告與分析請求；非 GET 寫入只放行 `get_collection_cards`、`get_sukigao_candidates`，被攔下的只有 Cloudflare 的 `/cdn-cgi/rum` 兩次，沒有程式寫入）：待翻卡背靜止與呼吸最亮兩個時間點，在 `~/Desktop/idol-maps-IDOL-036_2026-12-08/prod/`（不進版控）。
- 回復：`git revert -m 1 43bd25ea` 後 push master。r1 圖會隨 revert 回來；不涉及資料庫，localStorage 收藏不受影響。
