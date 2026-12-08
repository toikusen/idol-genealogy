import { CollectionCard } from '../../core/collection-catalog';
import { SupabaseImgPipe } from '../../shared/supabase-img.pipe';
import { isDiscPhoto, printedWidth } from './collection-card.component';
import { groupLabel } from './collection.copy';

/**
 * Share images for idolmaps COLLECTION, drawn with the Canvas API (no
 * html-to-image dependency). Two sizes: X / link cards (1200×630) and
 * Stories (1080×1920).
 *
 * Photos are requested with crossOrigin so the canvas stays exportable; a
 * photo that can't be read that way is retried through the same-origin
 * /api/sukigao-photo proxy, and after that the card is drawn with the brand
 * placeholder, so one bad photo never blocks the image. A card that is not
 * share-eligible is always drawn with the placeholder.
 */

export type ShareFormat = 'x' | 'story';
export type ShareKind = 'pack' | 'card' | 'complete';

export const SHARE_SIZE: Record<ShareFormat, { w: number; h: number }> = {
  x: { w: 1200, h: 630 },
  story: { w: 1080, h: 1920 },
};

export interface Rect { x: number; y: number; w: number; h: number }

const CARD_RATIO = 85 / 55;
const PAPER = '#f3f0e9';
const INK = '#211b38';
const SERIF_LATIN = '"Cormorant Garamond", Didot, "Bodoni 72", Georgia, serif';
const SERIF_JP = '"Shippori Mincho", "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Noto Serif CJK JP", "Songti TC", serif';
const SANS = '"Hiragino Sans", "Noto Sans JP", "PingFang TC", "Noto Sans TC", system-ui, sans-serif';

/**
 * Lays `n` cards out in `area` as large as they fit: tries 1–3 rows, rows
 * centred, the last row centred too. Pure, for tests.
 */
export function cardGrid(n: number, area: Rect, gap: number): Rect[] {
  if (n <= 0) return [];
  let best = { w: 0, rows: 1, cols: n };
  for (let rows = 1; rows <= Math.min(3, n); rows++) {
    const cols = Math.ceil(n / rows);
    const w = Math.min((area.w - gap * (cols - 1)) / cols, ((area.h - gap * (rows - 1)) / rows) / CARD_RATIO);
    if (w > best.w) best = { w, rows, cols };
  }
  const w = Math.floor(best.w);
  const h = Math.floor(w * CARD_RATIO);
  const totalH = best.rows * h + (best.rows - 1) * gap;
  const top = area.y + (area.h - totalH) / 2;
  const rects: Rect[] = [];
  for (let r = 0; r < best.rows; r++) {
    const inRow = Math.min(best.cols, n - r * best.cols);
    const rowW = inRow * w + (inRow - 1) * gap;
    const left = area.x + (area.w - rowW) / 2;
    for (let c = 0; c < inRow; c++) rects.push({ x: Math.round(left + c * (w + gap)), y: Math.round(top + r * (h + gap)), w, h });
  }
  return rects;
}

/** Breaks `text` into at most `maxLines` lines that fit; the last one gets an ellipsis if text is left over. */
export function wrapLines(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, maxWidth: number, maxLines: number): string[] {
  const chars = Array.from(text);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < chars.length; i++) {
    const next = line + chars[i];
    if (ctx.measureText(next).width <= maxWidth || !line) {
      line = next;
      continue;
    }
    if (lines.length === maxLines - 1) {
      return [...lines, ellipsize(ctx, line + chars.slice(i).join(''), maxWidth)];
    }
    lines.push(line);
    line = chars[i];
  }
  return [...lines, line].filter(Boolean);
}

function ellipsize(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop();
  return `${chars.join('')}…`;
}

export interface ShareImageInput {
  format: ShareFormat;
  kind: ShareKind;
  cards: readonly CollectionCard[];
  /** Printed above the cards: a group name for 'complete', otherwise optional. */
  title?: string;
}

export async function renderShareImage(input: ShareImageInput): Promise<Blob> {
  if (typeof document === 'undefined') throw new Error('renderShareImage needs a browser');
  await ensureFonts();
  const photos = await Promise.all(input.cards.map(c => (c.shareEligible ? loadPhoto(c.photo) : Promise.resolve(null))));
  const { w, h } = SHARE_SIZE[input.format];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  const area = input.format === 'x' ? drawXFrame(ctx, input) : drawStoryFrame(ctx, input);
  const gap = input.format === 'x' ? 16 : 28;
  cardGrid(input.cards.length, area, gap).forEach((rect, i) => drawCard(ctx, input.cards[i], photos[i], rect));

  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Export failed'))), 'image/png'));
}

const headline = (input: ShareImageInput) =>
  input.kind === 'complete' ? 'COMPLETE COLLECTION' : input.kind === 'card' ? 'MY COLLECTION' : 'PACK OPENED';

/** X: brand column on the left, cards on the right. Returns the card area. */
function drawXFrame(ctx: CanvasRenderingContext2D, input: ShareImageInput): Rect {
  const { w, h } = SHARE_SIZE.x;
  frame(ctx, w, h, 22);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(33, 27, 56, 0.62)';
  ctx.font = `600 17px ${SANS}`;
  spaced(ctx, 'IDOLMAPS', 72, 118, 6);
  ctx.fillStyle = INK;
  ctx.font = `600 52px ${SERIF_LATIN}`;
  spaced(ctx, 'COLLECTION', 70, 178, 3);
  ctx.font = `600 26px ${SERIF_LATIN}`;
  ctx.fillStyle = '#4b3a8f';
  spaced(ctx, headline(input), 72, 252, 3);
  if (input.title) {
    ctx.fillStyle = INK;
    ctx.font = `600 34px ${SERIF_JP}`;
    wrapLines(ctx, input.title, 340, 2).forEach((line, i) => ctx.fillText(line, 72, 316 + i * 44));
  }
  // The address alone closes the column, its baseline level with the cards' bottom.
  ctx.fillStyle = INK;
  ctx.font = `600 30px ${SERIF_LATIN}`;
  spaced(ctx, 'idolmaps.com', 72, 566, 1.5);
  return { x: 480, y: 52, w: 668, h: 526 };
}

/** Story: where the card area ends, about 60 px above the address's letters. */
export const STORY_CARDS_BOTTOM = 1620;

/** Story: brand on top, cards in the middle, the address at the bottom; clear of the app chrome. */
function drawStoryFrame(ctx: CanvasRenderingContext2D, input: ShareImageInput): Rect {
  const { w, h } = SHARE_SIZE.story;
  frame(ctx, w, h, 30);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(33, 27, 56, 0.62)';
  ctx.font = `600 24px ${SANS}`;
  spacedCentered(ctx, 'IDOLMAPS', w / 2, 250, 9);
  ctx.fillStyle = INK;
  ctx.font = `600 92px ${SERIF_LATIN}`;
  spacedCentered(ctx, 'COLLECTION', w / 2, 340, 8);
  ctx.fillStyle = '#4b3a8f';
  ctx.font = `600 34px ${SERIF_LATIN}`;
  spacedCentered(ctx, headline(input), w / 2, 410, 4);
  let top = 460;
  if (input.title) {
    ctx.fillStyle = INK;
    ctx.font = `600 48px ${SERIF_JP}`;
    const lines = wrapLines(ctx, input.title, 860, 2);
    lines.forEach((line, i) => ctx.fillText(line, w / 2, 488 + i * 60));
    top = 488 + lines.length * 60;
  }
  ctx.fillStyle = INK;
  ctx.font = `600 46px ${SERIF_LATIN}`;
  spacedCentered(ctx, 'idolmaps.com', w / 2, 1712, 2);
  // The cards take the room down to the address (no line between them since IDOL-042 R2).
  return { x: 80, y: top + 10, w: w - 160, h: STORY_CARDS_BOTTOM - top - 10 };
}

function frame(ctx: CanvasRenderingContext2D, w: number, h: number, inset: number): void {
  ctx.strokeStyle = 'rgba(33, 27, 56, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  ctx.strokeStyle = 'rgba(33, 27, 56, 0.2)';
  ctx.lineWidth = 1;
  ctx.strokeRect(inset + 8, inset + 8, w - inset * 2 - 16, h - inset * 2 - 16);
}

/** The card face B, drawn: same frame, fade, type and colour rules as collection-card.component. */
function drawCard(ctx: CanvasRenderingContext2D, card: CollectionCard, photo: HTMLImageElement | null, r: Rect): void {
  const u = r.w / 100; // 1cqw
  ctx.save();
  ctx.shadowColor = 'rgba(20, 16, 30, 0.22)';
  ctx.shadowBlur = 4 * u;
  ctx.shadowOffsetY = 1.6 * u;
  roundRect(ctx, r.x, r.y, r.w, r.h, 5 * u);
  ctx.fillStyle = photo ? '#2a2438' : '#e9e3d8';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, r.x, r.y, r.w, r.h, 5 * u);
  ctx.clip();
  if (photo) {
    const zoom = isDiscPhoto(card.photo) ? 1.24 : 1;
    const side = r.h * zoom; // square source, fills the height
    const dx = r.x + (r.w - side) / 2;
    const dy = r.y + (r.h - side) / 2;
    ctx.drawImage(photo, dx, dy, side, side);
  } else {
    drawPlaceholder(ctx, r, u);
  }
  const fadeTop = r.y + r.h * 0.44;
  const fade = ctx.createLinearGradient(0, r.y + r.h, 0, fadeTop);
  fade.addColorStop(0, 'rgba(18, 14, 28, 0.9)');
  fade.addColorStop(0.42, 'rgba(18, 14, 28, 0.62)');
  fade.addColorStop(1, 'rgba(18, 14, 28, 0)');
  ctx.fillStyle = fade;
  ctx.fillRect(r.x, fadeTop, r.w, r.h - (fadeTop - r.y));

  // Caption, bottom up: meta row, reading, name.
  const left = r.x + 5.6 * u;
  const width = r.w - 11.2 * u;
  const y = r.y + r.h - 5.4 * u;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(18, 14, 28, 0.45)';
  ctx.shadowBlur = u;

  const tone = !card.color ? '未設定' : card.colorName ?? (card.color === '#ffffff' ? '白' : '');
  ctx.font = `500 ${4.4 * u}px ${SANS}`;
  const toneText = ellipsize(ctx, tone, width * 0.4 - 4.4 * u);
  const toneW = ctx.measureText(toneText).width;
  const dotR = 1.4 * u;
  const dotX = r.x + r.w - 5.6 * u - toneW - 1.6 * u - dotR;
  ctx.fillText(toneText, r.x + r.w - 5.6 * u - toneW, y);
  ctx.beginPath();
  ctx.arc(dotX, y - 1.6 * u, dotR, 0, Math.PI * 2);
  if (card.color) {
    ctx.fillStyle = card.color;
    ctx.fill();
  }
  ctx.lineWidth = 0.4 * u;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `500 ${5.2 * u}px ${SANS}`;
  const group = groupLabel(card);
  ctx.fillText(ellipsize(ctx, group, dotX - dotR - 3.2 * u - left), left, y);

  const roman = card.roman?.trim();
  const long = printedWidth(card.name) > 10;
  const nameSize = (long ? 7.2 : 8.4) * u;
  const lineH = (long ? 8.4 : 9.6) * u;
  ctx.font = `600 ${nameSize}px ${SERIF_JP}`;
  const nameLines = wrapLines(ctx, card.name, width, 2);
  // Baselines, bottom up: meta row, then the reading, then the name's last line.
  let nameBase = y - 7.8 * u;
  if (roman && roman.toLowerCase() !== card.name.trim().toLowerCase() && !(nameLines.length > 1 && printedWidth(group) > 11)) {
    ctx.font = `italic 500 ${4.8 * u}px ${SERIF_LATIN}`;
    ctx.fillText(ellipsize(ctx, roman, width), left, y - 7.2 * u);
    nameBase = y - 13.2 * u;
  }
  ctx.font = `600 ${nameSize}px ${SERIF_JP}`;
  [...nameLines].reverse().forEach((line, i) => ctx.fillText(line, left, nameBase - i * lineH));
  ctx.restore();
}

function drawPlaceholder(ctx: CanvasRenderingContext2D, r: Rect, u: number): void {
  ctx.fillStyle = '#e9e3d8';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h * 0.34;
  const s = 34 * u / 100; // the blossom outline is drawn in a -50..50 box
  ctx.strokeStyle = 'rgba(33, 27, 56, 0.35)';
  ctx.lineWidth = 0.8 * s;
  for (const [x, y] of [[0, -19], [18.07, -5.87], [11.17, 15.37], [-11.17, 15.37], [-18.07, -5.87]]) {
    ctx.beginPath();
    ctx.arc(cx + x * s, cy + y * s, 16.5 * s, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number): void {
  for (const ch of text) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + spacing;
  }
}

function spacedCentered(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, spacing: number): void {
  const chars = [...text];
  const total = chars.reduce((sum, ch) => sum + ctx.measureText(ch).width, 0) + spacing * (chars.length - 1);
  const align = ctx.textAlign;
  ctx.textAlign = 'left';
  spaced(ctx, text, cx - total / 2, y, spacing);
  ctx.textAlign = align;
}

/** Waits for the brand serif (and gives up after 2.5 s: fallback fonts still make a usable image). */
async function ensureFonts(): Promise<void> {
  if (!document.fonts?.load) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load(`600 60px "Cormorant Garamond"`),
        document.fonts.load(`italic 500 20px "Cormorant Garamond"`),
      ]),
      new Promise(resolve => setTimeout(resolve, 2500)),
    ]);
  } catch {
    // Fallback fonts are fine.
  }
}

const imgPipe = new SupabaseImgPipe();
const PHOTO_WIDTH = 720;

async function loadPhoto(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return null;
  const direct = imgPipe.transform(url, PHOTO_WIDTH, 85) ?? url;
  return (await loadImage(direct)) ?? (await loadImage(`/api/sukigao-photo?src=${encodeURIComponent(direct)}`));
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const timer = setTimeout(() => resolve(null), 8000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(isReadable(img) ? img : null);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

/** True when drawing this image would not taint the canvas. */
function isReadable(img: HTMLImageElement): boolean {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 1, 1);
    ctx.getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  }
}
