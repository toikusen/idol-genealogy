import type { CollectionCard } from '../../core/collection-catalog';

/**
 * Every visible COLLECTION string, in one place (繁體中文 only for now).
 * When the site gains Japanese, this object is what gets a sibling.
 * The Japanese tagline printed on the pack is artwork, not UI copy.
 */
export const COPY = {
  brand: 'COLLECTION',
  headline: '開一包，看看今天遇到誰。',
  homeLink: '回首頁（Idol Maps）',
  homeShort: '回首頁',
  packAll: '全偶像卡包',
  packGroup: '團體卡包',
  pickGroup: '選擇團體',
  searchGroup: '搜尋團體',
  noGroupMatch: '找不到符合的團體',
  groupCount: (n: number) => `${n} 位`,
  // Disbanded group packs (IDOL-050)
  disbandedSection: '已解散',
  disbandedNote: '收錄曾在團內的成員',
  disbandedPackNote: '已解散團體卡包：收錄曾在這個團體的成員。徽章只算現役成員，已畢業的卡不算進度。',
  open: (n: number) => `開啟 ${n} 張卡包`,
  openOne: '單抽 1 張',
  fast: '快速開包',
  sound: '音效',
  soundCredit: '音效來源',
  pool: (n: number) => `${n} 位成員・每位機率相同`,
  // Scope of ALL IDOLS, as 顏控9選 (IDOL-046)
  scope: '範圍',
  scopeCurrent: '現役成員',
  scopeAll: '包含畢業',
  scopeCount: (n: number) => `${n} 位`,
  // One line at 360 px: badges count current members only (owner, IDOL-048).
  scopeNote: '畢業、海外活動中成員不算徽章進度，徽章會集得較慢。',
  fairness: '沒有稀有度，同一卡包裡每位成員被抽到的機率都一樣；同一包不會重複。',
  loading: '正在準備卡片…',
  empty: '這個卡包目前沒有可以抽的成員',
  loadFailed: '卡片載入失敗',
  retry: '重試',
  unknownGroup: '找不到這個團體的卡包，先為你打開全偶像卡包。',
  book: '收藏冊',
  bookCount: (n: number) => `收藏冊・${n}`,
  skip: '跳過',
  skipPack: '跳過開包',
  tearNow: '幫我撕開',
  sealedAnnounce: '卡包已就位。按住封口往旁邊拖曳撕開，或按「幫我撕開」。',
  flip: '翻開',
  next: '下一張',
  viewPack: '查看整包',
  position: (i: number, n: number) => `${i} / ${n}`,
  revealAll: '全部翻開',
  tapToReveal: '點卡片翻開',
  revealed: (n: number, total: number) => `已翻開 ${n} / ${total}`,
  again: '再開一包',
  backToPacks: '回到卡包',
  cardsDrawn: (n: number) => `${n} 張`,
  newCards: (n: number) => `其中 ${n} 張是新收藏`,
  allSeen: '都已經在收藏冊裡了',
  groupProgress: '團體收藏進度',
  // Collection goals (IDOL-040)
  goalsTitle: '收集目標',
  goalName: { members: '收集成員', groups: '集滿團體' },
  goalTier: (kind: 'members' | 'groups', n: number, all: boolean) =>
    kind === 'members' ? (all ? `全部 ${n} 位` : `${n} 位`) : (all ? `全部 ${n} 團` : `${n} 團`),
  goalNext: (value: number, target: number) => `${value} / ${target}`,
  goalAllDone: '全部達成',
  goalTierDone: '已達成',
  /** What a badge was for: 「收集 25 位成員」. */
  goalWhat: (kind: 'members' | 'groups', threshold: number | 'all') => {
    if (kind === 'members') return threshold === 'all' ? '收集到全部現役成員' : `收集 ${threshold} 位成員`;
    return threshold === 'all' ? '集滿全部團體' : `集滿 ${threshold} 個團體`;
  },
  goalRemaining: (kind: 'members' | 'groups', value: number, badge: string, remaining: number) =>
    kind === 'members' ? `目前 ${value} 位，距「${badge}」還差 ${remaining} 位` : `目前 ${value} 團，距「${badge}」還差 ${remaining} 團`,
  // Badges (IDOL-043)
  badgeUnlocked: '解鎖新徽章',
  badgeCount: (i: number, n: number) => `${i} / ${n}`,
  badgeOk: '收下',
  badgeNext: '下一個徽章',
  badgesAnnounce: (names: string) => `解鎖徽章：${names}。`,
  badgeLocked: '未解鎖',
  badgeCurrent: '目前等級',
  complete: '收集完成',
  completeLong: 'COMPLETE COLLECTION',
  share: '分享',
  // Pack overview and zoom (IDOL-029)
  packDone: '開包完成',
  allRevealedTitle: (n: number) => (n === 1 ? '這張卡片，已經揭曉' : `這包抽到這 ${n} 位`),
  zoomHint: '點選卡片，放大查看或分享',
  viewBook: '查看收藏冊',
  zoomCard: (name: string, i: number, n: number) => `放大${name}，第 ${i} 張，共 ${n} 張`,
  zoomDialog: '本包卡片詳情',
  zoomClose: '關閉卡片詳情',
  prevCard: '上一張卡',
  nextCard: '下一張卡',
  zoomAnnounce: (i: number, n: number, name: string) => `第 ${i} 張，共 ${n} 張，${name}`,
  shareCard: '分享這張卡',
  card: (i: number) => `第 ${i} 張`,
  unrevealed: '尚未翻開',
  resultsAnnounce: (names: string, fresh: number) => `結果：${names}。${fresh > 0 ? `${fresh} 張新收藏。` : ''}`,
  meet: '認識這位偶像',
  groupPage: '看團體資料',
  close: '關閉',
  solo: 'SOLO',
  graduated: '已畢業',
  formerOf: (group: string) => `${group}・已畢業`,
  overseasOf: (group: string) => `${group}・海外活動中`,
  noColor: '未設定',
  white: '白',
  quantity: (n: number) => `收藏 ${n} 次`,
  collectedOn: (d: string) => `${d} 首次收藏`,
  formerMember: '已畢業：不算徽章進度，只在「包含畢業」卡包抽得到',
  overseasMember: '海外活動中：不在台灣現役名單，不算徽章進度，只在「包含畢業」卡包抽得到',
  photoWithdrawn: '照片已下架',

  // Opening stats (IDOL-417)
  packsOpened: '已開卡包',
  cardsTotal: '共抽卡片',
  packsUnit: '包',
  cardsUnit: '張',
  packsFloor: '早期的開包次數沒有完整保存，實際包數只會更多；抽到的張數是完整的。',

  // Storage
  storedHere: '收藏只存在這個瀏覽器裡：換瀏覽器、無痕視窗或清除網站資料都會讓它消失。',
  issue: {
    unavailable: '這個瀏覽器不允許網站儲存資料，收藏只在這個分頁有效，重新整理就會消失。',
    quota: '瀏覽器的儲存空間已滿，這次的卡沒有存進收藏冊；重新整理後會消失。',
    newer: '這個瀏覽器的收藏是由較新版本的網站寫入的，請重新整理頁面；在那之前新抽到的卡不會被儲存。',
    recovered: '先前的收藏資料無法讀取，已另外備份並重新開始。',
  },
  notSaved: '這包沒有存進收藏冊',

  // Collection book
  bookTitle: '我的收藏冊',
  bookLead: '抽到的卡會收進這裡。只看得到你自己的紀錄，不會公開。',
  total: '已收藏',
  groupsDone: '完成的團體',
  recent: '最近收藏',
  search: '搜尋成員或團體',
  allGroups: '全部團體',
  filterLabel: '團體篩選',
  sortLabel: '排序',
  sortName: '名稱',
  sortDate: '收藏日期',
  show: '顯示',
  showAll: '全部',
  showOwned: '已收藏',
  showMissing: '未收藏',
  missing: '還沒遇到',
  emptyBook: '還沒有卡，先去開一包。',
  noMatch: '沒有符合條件的卡片',
  showMore: (n: number) => `顯示更多（還有 ${n} 張）`,
  goOpen: '去開卡包',
  progress: (have: number, total: number) => `${have} / ${total}`,
  groupBook: (name: string) => `${name} 收藏冊`,
  openGroupPack: '開這個團體的卡包',
  groupNotFound: '找不到這個團體，或它目前沒有可以收藏的成員。',
  backToBook: '回到收藏冊',
  others: '其他收藏',
  othersLead: '已不在現役名單或照片已下架的卡，會一直留在你的收藏冊裡。',

  // Contribution
  missingIdol: '找不到你的推？',
  missingIdolText: '找不到喜歡的偶像或團體？資料由粉絲一起維護，你也可以提案新增。',
  missingIdolLink: '看看怎麼提案新增',

  // Share
  shareTitle: '分享',
  shareFormatX: '橫式（X）',
  shareFormatStory: '直式（限動）',
  shareText: '分享文字',
  shareDefault: (pack: boolean) => (pack ? '在 idolmaps 開了一包卡，抽到這幾位' : 'idolmaps 抽到這張偶像卡！你也來遇見新的推吧。'),
  shareTags: '#idolmaps #偶像收藏卡',
  shareGenerating: '正在產生圖片…',
  shareFailed: '圖片產生失敗，請再試一次。',
  shareNative: '分享圖片',
  shareSave: '下載圖片',
  shareX: '開啟 X 發文頁',
  shareCopy: '複製連結',
  shareCopied: '已複製連結',
  shareCopyFailed: '無法自動複製，請手動複製上面的連結',
  shareXHint: 'X 的發文頁不會自動附上圖片：先下載圖片，再在發文頁手動加入。',
  shareNativeDone: '已開啟分享選單；是否發布由你在該 App 裡決定。',
  shareSaved: '圖片已下載。',
  shareImageAlt: (pack: boolean) => (pack ? '這包卡片的分享圖' : '這張卡片的分享圖'),

  // Entry points on group / member pages
  entryGroupTitle: '收集這個團體的卡片',
  entryGroupSub: '開團體卡包，每位成員機率相同',
  // No group name: member pages skip the catalogue, so the group's pack may be empty and /gacha falls back to ALL IDOLS (IDOL-041).
  entryMemberTitle: '開偶像卡包',
  entryMemberSoloTitle: '開全偶像卡包',
  entryMemberSub: '隨機抽卡，每位成員機率相同，不保證抽到這位',
  entryCta: '開卡包 →',
  // Home carousel card (IDOL-041)
  homeBannerBadge: '收藏卡',
  homeBannerTitle: '偶像卡包',
  homeBannerSub: '開一包，看看今天遇到誰・每位成員機率相同',
  homeBannerCta: '開卡包',
  homeBannerLabel: '開偶像卡包：隨機抽卡，每位成員機率相同，收進你的收藏冊',

  // SEO
  seoGachaTitle: 'idolmaps COLLECTION｜免費開偶像收藏卡包',
  seoGachaDescription: '用 idolmaps 的台灣地下偶像資料開收藏卡包：免費、不用登入、沒有稀有度，每位成員機率相同。收集喜歡的團體，認識新的推。',
  seoBookTitle: '我的收藏冊｜idolmaps COLLECTION',
  seoBookDescription: '你在 idolmaps COLLECTION 收藏的偶像卡片。收藏只存在你的瀏覽器裡。',
} as const;

/**
 * The group line of a card: its current groups; for a member no longer current, the overseas group
 * they are still active in and 海外活動中 (IDOL-049 R1), else the last group and 已畢業 (never SOLO,
 * IDOL-046); SOLO only for a current solo member.
 */
export function groupLabel(card: CollectionCard, separator = ' / '): string {
  if (card.groups.length) return card.groups.map(g => g.name).join(separator);
  if (card.isCurrent) return COPY.solo;
  if (card.overseasGroup) return COPY.overseasOf(card.overseasGroup);
  return card.formerGroup ? COPY.formerOf(card.formerGroup) : COPY.graduated;
}
