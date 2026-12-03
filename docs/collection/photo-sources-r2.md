# Photo sources and the D-face treatment trial (r2)

Read-only check on 2026-12-03, with the public key. Nothing was written.

## Is there an uncropped original behind the 206 circle avatars? No.

- **Upload flow**: `src/app/shared/photo-upload/photo-upload.component.ts` (`renderCrop`, line 365) draws the chosen area onto a canvas, clips it to a circle and exports a JPEG (quality 0.92). Only that blob is uploaded, through `StorageService.uploadCropped` (`src/app/core/storage.service.ts`), to `member-photos/members/<timestamp>-<random>.jpg`. The source file never leaves the browser. The black corners are the JPEG fill outside the circle, so they are burned in.
- **Bucket**: one public bucket, `member-photos`, with folders `members/ groups/ companies/ team/` (cropper) and `ig/` (edge function). One object per upload, no size variants, no "original" folder in any code path. Listing the bucket is not possible with the public key (migration 082 dropped the listing policy), so this is from the code and from the URLs in the database, not from a bucket listing. A listing needs the service role or the dashboard.
- **Other image columns**: none. `members` has only `photo_url`; the other photo columns in the migrations are RPC return columns and the photography-policy fields.
- **All 505 members**: 288 point at `members/`, 190 at `ig/`, 27 have no photo. No external hosts.

## Pixel sizes of the 294 photos in the prototype pool

| Source | Count | Sizes | Corners |
|---|---|---|---|
| `members/` (cropper) | 206 | 400×400: 82 · 1000×1000: 80 · 710–978: 42 · 413: 2 (105 of the 206 are 800 px or more) | black on all 206 |
| `ig/` (Instagram) | 88 | 320×320: 87 · 318×318: 1 | none |

The cropper never enlarges: its output is the selected source pixels, capped at 1000 px (`OUTPUT_MAX`). The 82 at 400 px date from an earlier, lower cap or from small sources.
The Instagram photos come from `supabase/functions/ig-photo/index.ts`, which stores `profile_pic_url_hd` as delivered. 320 px is what Instagram serves there; nothing larger is kept.

## Three treatments, each applied to every member

Toggle on `/dev/collection`, above the comparison board (`fit` input on the card, D only).

| | What it does | Sharpness | Reads as one set |
|---|---|---|---|
| a · all circles | Square photos get the same circular mask | Best: nothing is enlarged | Yes. Cost: square photos lose their corners (about 21% of the area), which clips some hair bows and hands |
| b · all squares, zoomed | Circle sources enlarged 1.43× to their inscribed square | Worst: a 400 px source shows 280 px, under the 320 px Instagram floor | Yes as a shape, but foreheads, hands and shoulders are cut on photos that were framed for a circle |
| c · all squares, blurred corners | Circle at full size, corners filled with a blurred copy | Same as a | No: the circle is still visible inside a soft halo, and dark photos get smudged corners |

Recommendation: **a**. It is the only one that is both unenlarged and uniform. The real fix is upstream: store the square source next to the circle crop from now on, and re-upload for the members who matter most; that is a Phase 1 decision, not part of this prototype.

## Pack logo ground

Compared side by side under the card back: the r1 Blush block, a printed label (keyline, die-cut corners, a paper edge, one line of micro print), and the logo straight on the foil.
Full colour is only approved on white or Blush (`docs/brand/GUIDELINES.md` §4), so the foil version uses the one-colour Stage Purple logo. It is made by masking the official SVG in CSS; before production the one-colour file should come from `build.py` / `export_variants.py` as the guidelines say.
