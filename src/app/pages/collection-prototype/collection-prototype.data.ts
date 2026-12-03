import { normalizeMemberColor } from '../../core/collection-color.utils';
import { CollectionCard } from './collection-card.component';

export type Lang = 'zh' | 'ja' | 'en';

/** Prototype copy. The site has no i18n layer yet; Phase 1 needs a real one (see docs/collection). */
export const COPY: Record<Lang, Record<string, string>> = {
  zh: {
    headline: '每一次開包，都是新的相遇。', open5: '開啟 5 張卡包', open1: '單抽 1 張', fast: '快速開包',
    all: '全偶像卡包', group: '團體卡包', pool: '位成員・每位機率相同', skip: '跳過', revealAll: '全部揭開',
    again: '再開一包', close: '回到卡包', results: '結果', isNew: '張新收藏', drawn: '張', book: '收藏冊', progress: '已揭開',
    meet: '認識這位偶像', tapToReveal: '點卡片揭開', loading: '正在準備卡池…', empty: '這個卡池目前沒有成員',
    failed: '卡池載入失敗', retry: '重試', unrevealed: '尚未揭開', card: '第', sessionOnly: 'Prototype：收藏只記在這個分頁，重新整理就會清空',
  },
  ja: {
    headline: '引くたびに、新しい推しに出会える。', open5: 'パックを開ける（5枚）', open1: '1枚だけ引く', fast: 'クイック開封',
    all: 'ALL IDOLS パック', group: 'グループパック', pool: '人・全員おなじ確率', skip: 'スキップ', revealAll: 'すべてめくる',
    again: 'もう一度引く', close: 'パックに戻る', results: '結果', isNew: '枚が新しい出会い', drawn: '枚', book: 'コレクション', progress: 'めくった枚数',
    meet: 'このアイドルを知る', tapToReveal: 'カードをタップしてめくる', loading: 'カードを準備中…', empty: 'このパックにはまだメンバーがいません',
    failed: '読み込みに失敗しました', retry: '再試行', unrevealed: 'まだめくっていません', card: 'カード', sessionOnly: 'Prototype：コレクションはこのタブだけに保存されます',
  },
  en: {
    headline: 'Every pack, someone new to love.', open5: 'Open a 5-card pack', open1: 'Draw 1 card', fast: 'Quick open',
    all: 'All Idols', group: 'Group pack', pool: 'members · equal odds for everyone', skip: 'Skip', revealAll: 'Reveal all',
    again: 'Open another', close: 'Back to packs', results: 'Results', isNew: 'new to your collection', drawn: 'cards', book: 'Collection', progress: 'Revealed',
    meet: 'Meet this idol', tapToReveal: 'Tap a card to reveal', loading: 'Preparing the pool…', empty: 'No members in this pack yet',
    failed: 'Could not load the pool', retry: 'Retry', unrevealed: 'not revealed yet', card: 'Card', sessionOnly: 'Prototype: your collection lives in this tab only',
  },
};

/** Durations in ms. One table drives both the sequencer and the CSS (via custom properties). */
export interface Motion {
  focus: number; tear: number; rise: number; deal: number; stagger: number; flip: number;
  /** Longest the reveal waits for photos once the pack is open. */
  imageGrace: number;
  /** Beat between the last flip and the results layout. */
  settle: number;
  /** Fast mode flips the cards itself. */
  autoReveal: boolean;
  /** No travelling or rotating elements: fades only. */
  reduced: boolean;
}

export const MOTION: Record<'full' | 'fast' | 'reduced', Motion> = {
  // 320 + 480 + 380 + (480 + 4×70) ≈ 1.9 s to "cards ready to flip".
  full: { focus: 320, tear: 480, rise: 380, deal: 480, stagger: 70, flip: 360, imageGrace: 500, settle: 650, autoReveal: false, reduced: false },
  // 110 + 220 + 150 + (220 + 4×25) ≈ 0.8 s, then the cards flip themselves.
  fast: { focus: 110, tear: 220, rise: 150, deal: 220, stagger: 25, flip: 220, imageGrace: 250, settle: 150, autoReveal: true, reduced: false },
  // Reduced motion cuts straight from the sealed pack to the same row of card backs.
  reduced: { focus: 120, tear: 0, rise: 0, deal: 0, stagger: 0, flip: 150, imageGrace: 400, settle: 200, autoReveal: false, reduced: true },
};

/** A neutral test chart: the pink frame and the oval show what a crop keeps. */
function testChart(w: number, h: number, label: string): string {
  const s = Math.min(w, h);
  return 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}'><rect width='${w}' height='${h}' fill='#cfc8bb'/>` +
    `<path d='M0 0L${w} ${h}M${w} 0L0 ${h}' stroke='#211b38' stroke-opacity='.22' stroke-width='2'/>` +
    `<ellipse cx='${w / 2}' cy='${h * 0.38}' rx='${s * 0.2}' ry='${s * 0.26}' fill='#e4ded3' stroke='#211b38' stroke-width='3'/>` +
    `<rect x='8' y='8' width='${w - 16}' height='${h - 16}' fill='none' stroke='#dc6390' stroke-width='6'/>` +
    `<text x='${w / 2}' y='${h * 0.84}' font-family='sans-serif' font-size='${s * 0.1}' text-anchor='middle' fill='#211b38'>${label}</text></svg>`
  );
}

/**
 * Comparison-board members, by id prefix: long names, kana, Latin, a maths-alphabet
 * name, a 320 px Instagram avatar, white / yellow / navy colours, no colour, no group.
 */
export const BOARD_MEMBER_IDS = [
  '091aa1f6', // 南十字 杏樹 · long reading · violet
  '2287e25a', // 萬醬 𝚆𝚊𝚗-𝚌𝚑𝚊n · maths-alphabet glyphs · lilac
  'ccb1c836', // ちゆ · two kana · red
  '25fea1d0', // Key a.k.a SOXI · Latin, no colour, no group
  '6780d417', // 白石雪乃 · white
  '8d545dbf', // 福原小波 · teal · 320 px avatar
  '064a940f', // 雛菜 Hina · yellow · long group name
  '05523a66', // 梓 · one glyph · navy · two groups
  '647520f9', // Kana-Kana · orange
  'ba3a5e5d', // ぬめ · green
];

/** Cases the database cannot supply today: every stored photo is a 1:1 square. */
export const BOARD_TEST_CARDS: CollectionCard[] = [
  { id: 'test-portrait', name: '縦長テスト', roman: 'Portrait 3:4 source', group: 'TEST CHART', color: '#dc6390', colorName: '梅粉', photo: testChart(600, 800, '3 : 4') },
  { id: 'test-landscape', name: '横長テスト', roman: 'Landscape 16:9 source', group: 'TEST CHART', color: '#2f6fde', colorName: '藍', photo: testChart(960, 540, '16 : 9') },
  { id: 'test-missing', name: '照片未提供', roman: 'No photo on file', group: 'TEST CHART', color: '#800080', colorName: '紫羅蘭', photo: null },
  { id: 'test-broken', name: '圖片失效', roman: 'Broken image URL', group: 'TEST CHART', color: null, colorName: null, photo: 'https://ziiagdrrytyrmzoeegjk.supabase.co/storage/v1/object/public/member-photos/members/does-not-exist.jpg' },
];

export interface CandidateRow {
  id: string;
  name: string;
  name_roman: string | null;
  photo_url: string | null;
  color: string | null;
  group_names: string[] | null;
  is_current?: boolean | null;
}

export const toCard = (row: CandidateRow, colorName: string | null): CollectionCard => ({
  id: row.id,
  name: row.name.trim(),
  roman: row.name_roman,
  group: (row.group_names ?? []).join(' / '),
  color: normalizeMemberColor(row.color),
  colorName: colorName?.trim() || null,
  photo: row.photo_url,
});
