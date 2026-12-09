import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, OnDestroy, signal, untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AnalyticsService } from '../../core/analytics.service';
import { Catalog, CatalogGroup, CollectionCard, findPackGroup, inGroup, isCardId, packPool, PoolScope } from '../../core/collection-catalog';
import { CollectionCatalogService } from '../../core/collection-catalog.service';
import { drawPack, PACK_SIZE } from '../../core/collection-draw';
import { goalsReached, ReachedGoal, thresholdParam } from '../../core/collection-goals';
import { NextDestination, PackFunnel } from '../../core/collection-funnel';
import {
  advance, allRevealed, closeFlow, IDLE_FLOW, OpenFlowState, revealAll, revealCard, showResults, skipToReveal, startOpening,
} from '../../core/collection-open-flow';
import { CollectionStorageService, CommitResult } from '../../core/collection-storage.service';
import { GachaUsageService } from '../../core/gacha-usage.service';
import { DrawResult } from '../../core/collection-store';
import { SeoService } from '../../core/seo.service';
import { PackSound } from './collection-sound';
import { SupabaseImgPipe } from '../../shared/supabase-img.pipe';
import { CollectionCardComponent } from './collection-card.component';
import { BACK_GLASS_MS, backIdles, flipFx, MOTION, Motion, motionMode, newDrawId, nextFrame, turnTime, wait } from './collection-motion';
import { CollectionPackComponent, PACK_ART, packSrcset } from './collection-pack.component';
import { CollectionZoomComponent } from './collection-zoom.component';
import { COPY, groupLabel } from './collection.copy';

const CARD_PHOTO_WIDTH = 720;
/** Same breakpoint as gacha.component.css: below it the reveal shows one card at a time. */
const NARROW = '(max-width: 699px)';
const SWIPE_PX = 40;
/** The unlock dialog waits for the results FLIP (420 ms + stagger). */
const BADGE_DELAY_MS = 600;

export interface GroupProgress { id: string; name: string; have: number; total: number }

/**
 * An element's box without its transform: same centre, layout size. The hero pack is tilted, and its
 * bounding box is about 8 % wider than the pack, so a FLIP from it would start too large (IDOL-035).
 */
export const untilted = (el: HTMLElement): DOMRect => {
  const r = el.getBoundingClientRect();
  const { offsetWidth: w, offsetHeight: h } = el;
  return new DOMRect(r.x + (r.width - w) / 2, r.y + (r.height - h) / 2, w, h);
};

/**
 * /gacha: pick a pack, open it, keep the cards.
 *
 * Three things stay apart on purpose:
 *   draw     core/collection-draw        decides the cards, before any animation
 *   store    core/collection-storage     one write per pack, at draw time
 *   flow     core/collection-open-flow   which phase we are in, which cards are up
 * and this component only plays the phases.
 */
@Component({
  selector: 'app-gacha',
  standalone: true,
  imports: [RouterLink, CollectionCardComponent, CollectionPackComponent, CollectionZoomComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './gacha.component.html',
  styleUrls: ['./collection-fonts.css', './collection-ui.css', './gacha.component.css'],
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class GachaComponent implements OnDestroy {
  private readonly catalogService = inject(CollectionCatalogService);
  protected readonly storage = inject(CollectionStorageService);
  private readonly analytics = inject(AnalyticsService);
  private readonly usage = inject(GachaUsageService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly imgUrl = new SupabaseImgPipe();
  protected readonly t = COPY;
  /** Digits in 收藏冊・n (1–5): narrow phones fold the brand to IDOLMAPS by this (gacha.component.css). */
  protected readonly bookDigits = computed(() => Math.min(String(this.storage.count()).length, 5));

  // ── Catalogue and pack choice ──
  protected readonly loadState = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly catalog = signal<Catalog | null>(null);
  /** null: ALL IDOLS. Otherwise the group id of a group pack. */
  protected readonly groupId = signal<string | null>(null);
  protected readonly packKind = signal<'all' | 'group'>('all');
  /** ALL IDOLS only: current members, or 包含畢業. Starts at current on every visit, never stored (IDOL-046). */
  protected readonly scope = signal<PoolScope>('current');
  protected readonly unknownGroup = signal(false);
  protected readonly groupQuery = signal('');
  /** A current group, or a disbanded one (IDOL-050: everyone who was in it, badges unchanged). */
  protected readonly group = computed(() => {
    const catalog = this.catalog();
    return catalog ? findPackGroup(catalog, this.groupId()) : null;
  });
  protected readonly disbandedPack = computed(() => this.packKind() === 'group' && !!this.group()?.disbanded);
  protected readonly activePool = computed(() => {
    const catalog = this.catalog();
    if (!catalog) return [];
    return packPool(catalog, this.packKind() === 'group' ? this.groupId() : null, this.scope());
  });
  /** The scope this pack is drawn in: a current group's pack is its current members, a disbanded group's everyone. */
  private readonly packScope = computed<PoolScope>(() =>
    (this.disbandedPack() ? 'all' : this.packKind() === 'group' ? 'current' : this.scope()));
  protected readonly packCount = computed(() => Math.min(PACK_SIZE, this.activePool().length));
  protected readonly ready = computed(() => this.loadState() === 'ready' && this.packCount() > 0);
  protected readonly filteredGroups = computed(() => this.matching(this.catalog()?.groups ?? []));
  /** Disbanded groups, their own section under the current ones (IDOL-050). */
  protected readonly filteredDisbanded = computed(() => this.matching(this.catalog()?.disbanded ?? []));
  private matching(groups: readonly CatalogGroup[]): readonly CatalogGroup[] {
    const q = this.groupQuery().trim().toLowerCase();
    return q ? groups.filter(g => g.name.toLowerCase().includes(q)) : groups;
  }
  /**
   * Collected / total for the chosen pack: a personal count, never anyone else's. Always current members,
   * as the book and the badges count them, so 包含畢業 never changes it (IDOL-046).
   */
  protected readonly packProgress = computed(() => {
    const entries = this.storage.doc().entries;
    const catalog = this.catalog();
    const pool = catalog ? packPool(catalog, this.packKind() === 'group' ? this.groupId() : null, 'current') : [];
    return { have: pool.filter(id => entries[id]).length, total: pool.length };
  });

  // ── Opening ──
  protected readonly flow = signal<OpenFlowState>(IDLE_FLOW);
  protected readonly packLeaving = signal(false);
  protected readonly openedCount = signal(PACK_SIZE);
  /** The pack type that is on stage (the choice on the page may change underneath). */
  protected readonly stageKind = signal<'all' | 'group'>('all');
  protected readonly stageTitle = signal('');
  /** The group of the pack on stage, null for ALL IDOLS: its cards show that group's colour (migration 128). */
  private readonly stageGroupId = signal<string | null>(null);
  protected readonly cards = computed(() => {
    const catalog = this.catalog();
    const groupId = this.stageGroupId();
    return this.flow().cards.map(id => catalog?.cards.get(id)).filter((c): c is CollectionCard => !!c)
      .map(c => inGroup(c, groupId, catalog?.groupColors));
  });
  /** The share image keeps the card's own colour, as the book does: a card is one member, one colour. */
  protected readonly bookCard = (card: CollectionCard) => this.catalog()?.cards.get(card.id) ?? card;
  protected readonly fx = flipFx;
  protected readonly idles = backIdles;
  /** The row and its landing light are done: the backs may start their idle loop. */
  protected readonly landed = signal(false);
  protected readonly revealedCount = computed(() => this.flow().revealed.filter(Boolean).length);
  /** "Flip all" is turning the cards one by one: its button waits. */
  protected readonly flipping = signal(false);
  protected readonly inPack = computed(() => ['preparing', 'sealed', 'opening'].includes(this.flow().phase));
  protected readonly showPack = computed(() => this.inPack() || this.packLeaving());
  /** Phones: the reveal shows one card at a time; this is the one on screen. Kept across rotation. */
  protected readonly narrow = signal(false);
  protected readonly current = signal(0);
  protected readonly soloAction = computed(() => {
    const i = this.current();
    if (!this.flow().revealed[i]) return COPY.flip;
    return i < this.cards().length - 1 ? COPY.next : COPY.viewPack;
  });
  protected readonly showCards = computed(() => this.flow().phase === 'reveal' || this.flow().phase === 'results');
  protected readonly newIds = signal<ReadonlySet<string>>(new Set());
  protected readonly newCount = computed(() => this.cards().filter(c => this.newIds().has(c.id)).length);
  protected readonly saved = signal(true);
  protected readonly motion = signal<Motion>(MOTION.full);
  protected readonly announcement = signal('');
  /** Groups this pack added a new card to, with the progress after the pack. */
  protected readonly touchedGroups = signal<GroupProgress[]>([]);
  /** Collection goals this pack has just reached (IDOL-040). */
  protected readonly reachedGoals = signal<ReachedGoal[]>([]);
  /** The badge on show in the unlock dialog (IDOL-043), -1 when none. */
  protected readonly badgeIndex = signal(-1);
  protected readonly badgeShown = computed(() => this.reachedGoals()[this.badgeIndex()] ?? null);
  /** Snapshotted with stageTitle when the pack opens, so a later ?group= change cannot split link and image. */

  private readonly heroPack = viewChild<ElementRef<HTMLElement>>('heroPack');
  private readonly stagePack = viewChild<CollectionPackComponent>('stagePack');
  private readonly stagePackEl = viewChild<ElementRef<HTMLElement>>('stagePackEl');
  private readonly cardsEl = viewChild<ElementRef<HTMLElement>>('cardsEl');
  private readonly skipBtn = viewChild<ElementRef<HTMLElement>>('skipBtn');
  private readonly tearBtn = viewChild<ElementRef<HTMLElement>>('tearBtn');
  private readonly soloBtn = viewChild<ElementRef<HTMLElement>>('soloBtn');
  private readonly summaryEl = viewChild<ElementRef<HTMLElement>>('summaryEl');
  private readonly groupDialog = viewChild<ElementRef<HTMLDialogElement>>('groupDialog');
  private readonly badgeDialog = viewChild<ElementRef<HTMLDialogElement>>('badgeDialog');
  protected readonly zoom = viewChild.required(CollectionZoomComponent);
  protected readonly isNewCard = (id: string) => this.newIds().has(id);

  private run: AbortController | null = null;
  /** The pack part of a run; aborting only this one skips to the card backs. */
  private packRun: AbortController | null = null;
  private onTear: (() => void) | null = null;
  private swipe: { x: number; y: number } | null = null;
  private swiped = false;
  private onAllRevealed: (() => void) | null = null;
  private reducedMotion = false;
  /** The card a tap just turned, and until when (performance.now()) a second tap on it is ignored. */
  private turning: { index: number; until: number } | null = null;
  /** The pending unlock dialog (BADGE_DELAY_MS after the results). */
  private badgeTimer: ReturnType<typeof setTimeout> | undefined;
  private returnFocus: HTMLElement | null = null;
  /** The opening funnel (IDOL-031): each step at most once per pack. */
  private readonly funnel = new PackFunnel((event, params) => this.analytics.trackEvent(event, params));
  /** Tear, flip, flip-all and new-card sounds (IDOL-032). */
  private readonly sound = new PackSound();
  protected readonly soundOn = signal(this.sound.enabled);
  /** How this pack's cards came face up, for pack_all_revealed. */
  private revealMethod: 'one_by_one' | 'flip_all' | 'skip' = 'one_by_one';

  constructor() {
    const seo = inject(SeoService);
    seo.setPage(COPY.seoGachaTitle, COPY.seoGachaDescription, '/gacha');
    // After setPage, which resets robots to index: the pack stays out of search until COLLECTION launches.
    seo.setRobotsNoIndex(true);
    // ?group=ID: a group pack straight away (links from group and member pages).
    effect(() => {
      const state = this.flow();
      if ((state.phase !== 'reveal' && state.phase !== 'results') || !allRevealed(state)) return;
      untracked(() => this.funnel.track('pack_all_revealed', { size: state.cards.length, method: this.revealMethod, pack_type: this.stageKind() }));
    });
    const destroyRef = inject(DestroyRef);
    this.route.queryParamMap.pipe(takeUntilDestroyed(destroyRef)).subscribe(params => {
      const id = params.get('group');
      this.groupId.set(id && isCardId(id) ? id : null);
      this.packKind.set(id ? 'group' : 'all');
      this.checkGroup();
    });
    afterNextRender(() => {
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const narrow = window.matchMedia(NARROW);
      const onWidth = () => {
        this.narrow.set(narrow.matches);
        // Wide again with every card up: carry on to the results as the wide layout does.
        if (!narrow.matches) this.checkAllRevealed();
      };
      onWidth();
      narrow.addEventListener('change', onWidth);
      destroyRef.onDestroy(() => narrow.removeEventListener('change', onWidth));
      this.analytics.trackEvent('gacha_view');
      void this.load();
    });
  }

  ngOnDestroy(): void {
    this.run?.abort();
    clearTimeout(this.badgeTimer);
  }

  protected async load(): Promise<void> {
    this.loadState.set('loading');
    try {
      this.catalog.set(await this.catalogService.load());
      this.loadState.set('ready');
      this.checkGroup();
    } catch {
      this.loadState.set('failed');
    }
  }

  /** An unknown or empty group id falls back to ALL IDOLS, with a note. */
  private checkGroup(): void {
    const catalog = this.catalog();
    if (!catalog || this.packKind() !== 'group') return;
    const requested = this.route.snapshot.queryParamMap.get('group');
    if (this.groupId() && this.group()) {
      this.unknownGroup.set(false);
      return;
    }
    if (requested) this.unknownGroup.set(true);
    this.packKind.set('all');
  }

  protected selectAll(): void {
    this.packKind.set('all');
    this.unknownGroup.set(false);
    this.analytics.trackEvent('pack_select', { pack_type: 'all' });
    void this.router.navigate([], { queryParams: { group: null }, replaceUrl: true });
  }

  protected openGroupPicker(): void {
    this.groupQuery.set('');
    this.groupDialog()?.nativeElement.showModal();
  }

  protected pickGroup(id: string): void {
    this.groupDialog()?.nativeElement.close();
    this.groupId.set(id);
    this.packKind.set('group');
    this.unknownGroup.set(false);
    // No group id in the event. The URL below does carry it; AnalyticsService strips it from
    // page_location (analyticsPath), so neither path adds up to a group popularity table.
    this.analytics.trackEvent('pack_select', { pack_type: 'group' });
    void this.router.navigate([], { queryParams: { group: id }, replaceUrl: true });
  }

  protected setSound(on: boolean): void {
    this.sound.setEnabled(on);
    this.soundOn.set(on);
  }

  protected setFast(fast: boolean): void {
    this.storage.setFast(fast);
  }

  protected setSheen(event: PointerEvent): void {
    const el = event.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--sx', `${(100 - ((event.clientX - r.left) / r.width) * 100).toFixed(0)}%`);
  }

  /** Draws, stores, then plays the opening. The pack is final and saved before the first frame moves. */
  protected async open(size: number): Promise<void> {
    // Every way in is a click, which iOS counts as a gesture (a touch pointerdown is not): unlock the tear
    // sound here, since a drag tear fires later in pointermove, outside any gesture.
    this.sound.prime('tear');
    if (!this.ready()) return;
    const pool = this.activePool();
    const ids = drawPack(pool, size);
    const started = startOpening(this.flow(), ids);
    if (started === this.flow()) return; // mid-flow double tap, or an empty pool

    const packId = this.packKind() === 'group' && this.groupId() ? this.groupId()! : 'all';
    const drawId = newDrawId();
    const result = this.commit({ drawId, packId, cardIds: ids, createdAt: new Date().toISOString() });
    const before = result.before;
    this.newIds.set(new Set(result.newIds));
    this.saved.set(result.saved);
    this.touchedGroups.set(this.progressFor(ids, before, result.saved));
    // A badge is a promise that the pack is in the book: an unsaved pack (the results say so) earns none.
    this.reachedGoals.set(result.saved ? this.goalsFor(before) : []);
    // Fetched now, so a badge is ready by the time its dialog opens.
    for (const { badge } of this.reachedGoals()) new Image().src = `${badge.image}.webp`;
    clearTimeout(this.badgeTimer);
    this.badgeIndex.set(-1);
    this.badgeDialog()?.nativeElement.close();
    // After the badge preload and timer reset, so nothing about the log can get in their way.
    this.usage.logPack({
      drawId,
      packType: packId === 'all' ? 'all' : this.disbandedPack() ? 'disbanded' : 'group',
      groupId: packId === 'all' ? null : packId,
      memberIds: ids,
      newCards: result.newIds.length,
      saved: result.saved,
      goals: this.reachedGoals().map(({ goal, threshold }) => `${goal}:${thresholdParam(threshold)}`),
    });

    const mode = motionMode(this.reducedMotion, this.storage.doc().settings.fast);
    const motion = MOTION[mode];
    const scope = this.packScope();
    this.analytics.trackEvent('pack_open', { pack_type: packId === 'all' ? 'all' : 'group', scope, size: ids.length, motion: mode });
    if (!result.saved) this.analytics.trackEvent('pack_open_failure', { reason: this.storage.issue() ?? 'unknown' });
    else this.analytics.trackEvent('pack_open_success', { pack_type: packId === 'all' ? 'all' : 'group', scope, size: ids.length, new_cards: result.newIds.length });

    const hero = this.flow().phase === 'idle' ? this.heroPack()?.nativeElement : undefined;
    const from = hero && untilted(hero);
    if (this.flow().phase === 'idle') this.returnFocus = document.activeElement as HTMLElement | null;
    this.run?.abort();
    const run = this.run = new AbortController();
    const photosReady = this.preload(ids);

    this.sound.warm();
    this.motion.set(motion);
    this.openedCount.set(ids.length);
    this.stageKind.set(packId === 'all' ? 'all' : 'group');
    this.stageGroupId.set(packId === 'all' ? null : packId);
    this.funnel.start(drawId);
    this.revealMethod = 'one_by_one';
    if (motion.skipPack) this.funnel.track('pack_skip', { method: 'fast', pack_type: this.stageKind() });
    // The torn picture is needed only once the player tears: fetched now, while the pack travels and waits.
    const torn = PACK_ART.open?.[this.stageKind()];
    if (torn) Object.assign(new Image(), { srcset: packSrcset(torn) });
    this.stageTitle.set(this.group()?.name ?? '');
    this.packLeaving.set(false);
    this.landed.set(false);
    this.current.set(0);
    this.announcement.set('');
    this.flow.set(started);

    try {
      await nextFrame();
      this.skipBtn()?.nativeElement.focus({ preventScroll: true });
      const stack = motion.skipPack ? undefined : await this.playPack(run, from, motion, photosReady);

      // REVEAL: the stack hands over to the real cards, face down; or, pack skipped, the backs fade in.
      this.packLeaving.set(!!stack);
      this.flow.update(skipToReveal);
      await nextFrame();
      this.dealFrom(stack, motion);
      const dealt = stack ? motion.deal + motion.stagger * ids.length : 150;
      await wait(dealt, run.signal);
      this.packLeaving.set(false);
      void wait(Math.max(0, BACK_GLASS_MS - dealt), run.signal).then(() => this.landed.set(true), () => {});
      const first = this.narrow() ? this.soloBtn() : undefined;
      (first?.nativeElement ?? this.cardsEl()?.nativeElement.querySelector('button') as HTMLElement | null)?.focus({ preventScroll: true });
      this.announcement.set(COPY.position(this.current() + 1, ids.length));

      if (!allRevealed(this.flow())) {
        await new Promise<void>((resolve, reject) => {
          this.onAllRevealed = resolve;
          run.signal.addEventListener('abort', () => reject(run.signal.reason), { once: true });
        });
      }
      // A first-time card may still be glowing: its debut holds the turn back (IDOL-022).
      await wait(motion.flip + motion.settle + (result.newIds.length ? motion.debut : 0), run.signal);
      this.finish();
    } catch (reason) {
      if (!run.signal.aborted) {
        // The animation broke, not the pack: it is already saved. Show the cards.
        this.finish();
        throw reason;
      }
    }
  }

  /**
   * PREPARING → SEALED → OPENING. Resolves with the stack's place for the deal, or undefined when the
   * pack was skipped (or reduced motion cut straight to the backs). Only the whole run's abort throws.
   */
  private async playPack(
    run: AbortController, from: DOMRect | undefined, motion: Motion, photosReady: Promise<unknown>,
  ): Promise<DOMRect | undefined> {
    const pack = this.packRun = new AbortController();
    run.signal.addEventListener('abort', () => pack.abort(run.signal.reason), { once: true });
    try {
      // PREPARING: the pack travels to the middle of a dimmed stage.
      this.focusPack(from, motion);
      await wait(motion.focus, pack.signal);

      // SEALED: wait for the player. The pack is already drawn and saved; leaving now loses nothing.
      this.flow.update(advance);
      await nextFrame();
      this.tearBtn()?.nativeElement.focus({ preventScroll: true });
      this.announcement.set(COPY.sealedAnnounce);
      await new Promise<void>((resolve, reject) => {
        this.onTear = resolve;
        pack.signal.addEventListener('abort', () => reject(pack.signal.reason), { once: true });
      });

      // OPENING: the rest of the line tears, the seal comes off, the card backs rise.
      this.flow.update(advance);
      await this.stagePack()?.finishTear(pack.signal);
      if (motion.reduced) return undefined;
      // Photos get a short grace period; after that a card may still be loading when it flips.
      await Promise.race([photosReady, wait(motion.imageGrace, pack.signal)]);
      return this.stagePack()?.stackRect();
    } catch (reason) {
      if (run.signal.aborted || !pack.signal.aborted) throw reason;
      return undefined; // "skip the pack": on to the card backs
    } finally {
      this.onTear = null;
      this.packRun = null;
    }
  }

  /** "Tear it for me" (button, Enter, Space) or a drag past the threshold; a tap on the pack does not tear. */
  protected tearNow(method: 'drag' | 'button'): void {
    if (!this.onTear) return;
    this.tearStarted(method);
    this.funnel.track('pack_torn', { method, pack_type: this.stageKind() });
    this.sound.play('tear');
    this.onTear();
  }

  /** The first drag on the seal (or the button, which tears in one go). */
  protected tearStarted(method: 'drag' | 'button'): void {
    this.funnel.track('pack_tear_start', { method, pack_type: this.stageKind() });
  }

  /** Skip the pack only: the same cards, face down, ready to flip. */
  protected skipPack(): void {
    if (this.packRun && !this.funnel.has('pack_torn')) this.funnel.track('pack_skip', { method: 'skip_pack', pack_type: this.stageKind() });
    this.packRun?.abort();
  }

  /** The way out after the reveal (IDOL-029): pack_next_click, once per pack. */
  protected trackNext(destination: NextDestination): void {
    this.funnel.track('pack_next_click', { destination, pack_type: this.stageKind() });
  }

  /** "Open another": the same pack size again, through the usual open(). */
  protected openAgain(): void {
    this.trackNext('open_again');
    void this.open(this.openedCount() === 1 ? 1 : 5);
  }

  /** Phone reveal: flip the card on screen, then move to the next, then the whole pack. */
  protected soloStep(): void {
    const i = this.current();
    if (!this.flow().revealed[i]) {
      this.reveal(i);
      this.announcement.set(this.cardLabel(this.cards()[i], i, true));
    } else if (i < this.cards().length - 1) {
      this.goTo(i + 1);
    } else {
      this.skip();
    }
  }

  protected swipeStart(event: PointerEvent): void {
    // A swipe that ended outside a card left no click to swallow: start every press clean.
    this.swiped = false;
    this.swipe = this.narrow() && event.isPrimary ? { x: event.clientX, y: event.clientY } : null;
  }

  /** Left swipe: next card; right swipe: back one. A swipe is not also a tap on the card. */
  protected swipeEnd(event: PointerEvent): void {
    const start = this.swipe;
    this.swipe = null;
    if (!start || this.flow().phase !== 'reveal') return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) <= Math.abs(event.clientY - start.y)) return;
    this.swiped = true;
    const to = this.current() + (dx < 0 ? 1 : -1);
    if (to >= 0 && to < this.cards().length) this.goTo(to);
  }

  private goTo(index: number): void {
    // Focus follows only when it was on the cards (that card is about to hide) or nowhere; a focused
    // control elsewhere (the step button, close, share) keeps it.
    const active = document.activeElement;
    const list = this.cardsEl()?.nativeElement;
    const onCards = !active || active === document.body || !!list?.contains(active);
    this.current.set(index);
    this.announcement.set(COPY.position(index + 1, this.cards().length));
    if (!onCards) return;
    void nextFrame().then(() => {
      (this.cardsEl()?.nativeElement.querySelector('li.is-current button') as HTMLElement | null)?.focus({ preventScroll: true });
    });
  }

  /** Tap on a card: flip it; a card that is already up moves on to the next one. */
  protected tapCard(index: number, event: Event): void {
    if (this.swiped) {
      this.swiped = false;
      return;
    }
    const state = this.flow();
    if (state.phase === 'results') {
      this.zoom().show(index, event.currentTarget as HTMLElement);
      return;
    }
    // Cards take taps once the last one has landed.
    if (state.phase !== 'reveal' || this.packLeaving()) return;
    // A second tap while the card is still turning (or holding its debut) would skip it mid-effect.
    if (this.turning?.index === index && performance.now() < this.turning.until) return;
    if (this.narrow()) {
      this.soloStep();
      return;
    }
    if (!state.revealed[index]) {
      this.reveal(index);
      return;
    }
    const next = state.revealed.findIndex(up => !up);
    const slot = (event.currentTarget as HTMLElement).closest('ul')?.children[next] as HTMLElement | undefined;
    slot?.scrollIntoView({ behavior: this.motion().reduced ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
    slot?.querySelector('button')?.focus({ preventScroll: true });
  }

  /** "Flip all": the face-down cards turn one after another, `flipStagger` apart; reduced motion, all at once. */
  protected async revealEverything(): Promise<void> {
    const { flipStagger } = this.motion();
    const run = this.run;
    const down = this.flow().revealed.flatMap((up, i) => (up ? [] : [i]));
    if (down.length) {
      this.revealMethod = 'flip_all';
      // One fan for the lot, not a flip per card.
      this.sound.play('revealAll');
    }
    if (!flipStagger || !run) {
      this.flow.update(revealAll);
      this.checkAllRevealed();
      return;
    }
    this.flipping.set(true);
    try {
      for (const [k, i] of down.entries()) {
        if (k) await wait(flipStagger, run.signal);
        this.flow.update(s => revealCard(s, i));
      }
    } catch {
      return; // skipped or closed mid-way: finish() shows every card anyway
    } finally {
      this.flipping.set(false);
    }
    this.checkAllRevealed();
  }

  /** Straight to the results. Same cards: only the animation is dropped. */
  protected skip(): void {
    if (this.inPack() && !this.funnel.has('pack_torn')) this.funnel.track('pack_skip', { method: 'skip_all', pack_type: this.stageKind() });
    if (!allRevealed(this.flow())) {
      this.revealMethod = 'skip';
      this.sound.play('revealAll');
    }
    this.run?.abort();
    this.finish();
  }

  protected close(): void {
    // ✕ or Esc on the results is a way out too; mid-pack closes stay out of the funnel.
    if (this.flow().phase === 'results') this.trackNext('close');
    this.run?.abort();
    this.flow.update(closeFlow);
    this.returnFocus?.focus({ preventScroll: true });
  }

  protected onEscape(): void {
    if (document.querySelector('dialog[open]')) return; // a dialog handles its own Esc
    if (this.flow().phase === 'results') this.close();
    else if (this.inPack()) this.skipPack();
    else if (this.flow().phase !== 'idle') this.skip();
  }

  protected cardLabel(card: CollectionCard, index: number, up: boolean): string {
    const position = COPY.card(index + 1);
    const groups = groupLabel(card, '、');
    return up ? `${position}：${card.name}（${groups}）${this.newIds().has(card.id) ? '，NEW' : ''}` : `${position}：${COPY.unrevealed}`;
  }

  protected trackContribution(): void {
    this.analytics.trackEvent('contribution_click', { from: 'gacha' });
  }

  private reveal(index: number): void {
    const before = this.flow();
    this.flow.update(s => revealCard(s, index));
    if (this.flow() !== before) {
      this.analytics.trackEvent('card_reveal', { position: index + 1 });
      const card = this.cards()[index];
      this.sound.play('flip');
      if (card && this.newIds().has(card.id)) this.sound.play('newCard');
      this.turning = { index, until: performance.now() + turnTime(this.motion(), !!card && this.newIds().has(card.id)) };
    }
    // One at a time, the last card waits for "view the whole pack".
    if (!this.narrow()) this.checkAllRevealed();
  }

  private checkAllRevealed(): void {
    if (!allRevealed(this.flow())) return;
    this.onAllRevealed?.();
    this.onAllRevealed = null;
  }

  /** Stores the pack; a store that throws counts as not saved, so the opening still plays and says so. */
  private commit(draw: DrawResult): CommitResult {
    const shown = this.storage.doc().entries;
    try {
      return this.storage.commit(draw);
    } catch {
      return { saved: false, newIds: [], before: shown };
    }
  }

  /** Opens the unlock dialog on badge `i`, if the results are still up. */
  private async showBadge(i: number): Promise<void> {
    const dialog = this.badgeDialog()?.nativeElement;
    if (!dialog || this.flow().phase !== 'results' || !this.reachedGoals()[i]) return;
    // Never over another dialog (a zoomed card, the share sheet): wait for it to close, then look again,
    // since closing one can open the next (zoom → share).
    const other = document.querySelector<HTMLDialogElement>('dialog[open]:not(.cx-badge)');
    if (other) {
      other.addEventListener('close', () => void nextFrame().then(() => this.showBadge(i)), { once: true });
      return;
    }
    this.badgeIndex.set(i);
    // Open once the badge is rendered, so the dialog has its button to focus.
    await nextFrame();
    if (this.badgeIndex() !== i || this.flow().phase !== 'results') return;
    if (document.querySelector('dialog[open]:not(.cx-badge)')) {
      this.badgeIndex.set(-1);
      return void this.showBadge(i);
    }
    if (!dialog.open) dialog.showModal();
    this.focusBadgeButton();
  }

  private focusBadgeButton(): void {
    this.badgeDialog()?.nativeElement.querySelector<HTMLElement>('.cx-badge__ok')?.focus();
  }

  /** "Next badge", or "got it" on the last one. Several badges from one pack come one after another. */
  protected nextBadge(): void {
    const next = this.badgeIndex() + 1;
    if (next < this.reachedGoals().length) {
      this.badgeIndex.set(next);
      // The badge's markup is new (its animation replays): put focus back on its button.
      void nextFrame().then(() => this.focusBadgeButton());
    } else this.badgeDialog()?.nativeElement.close();
  }

  /** The dialog closed (button, Esc, a tap outside): back to the results. */
  protected badgeClosed(): void {
    this.badgeIndex.set(-1);
    if (this.flow().phase === 'results') this.summaryEl()?.nativeElement.focus({ preventScroll: true });
  }

  /** Goals this pack has just reached; one collection_goal_reached event each. */
  private goalsFor(before: Readonly<Record<string, unknown>>): ReachedGoal[] {
    const catalog = this.catalog();
    if (!catalog) return [];
    const reached = goalsReached(catalog, before, this.storage.doc().entries);
    for (const { goal, threshold } of reached) {
      this.analytics.trackEvent('collection_goal_reached', { goal, threshold: thresholdParam(threshold) });
    }
    return reached;
  }

  /** Progress of each group this pack added a new card to; fires the completion event once, for a saved pack only. */
  private progressFor(ids: readonly string[], before: Readonly<Record<string, unknown>>, saved: boolean): GroupProgress[] {
    const catalog = this.catalog();
    if (!catalog) return [];
    const after = this.storage.doc().entries;
    const fresh = ids.filter(id => !before[id] && after[id]);
    const touched = new Map<string, GroupProgress>();
    for (const id of fresh) {
      for (const g of catalog.cards.get(id)?.groups ?? []) {
        const group = catalog.groups.find(x => x.id === g.id);
        if (!group || touched.has(g.id)) continue;
        const have = group.cardIds.filter(c => after[c]).length;
        touched.set(g.id, { id: g.id, name: group.name, have, total: group.cardIds.length });
        if (saved && have === group.cardIds.length) this.analytics.trackEvent('group_collection_complete', { from: 'gacha' });
      }
    }
    return [...touched.values()].sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  }

  /** Results layout. The cards glide from where they were to where they land (FLIP). */
  private finish(): void {
    if (this.flow().phase === 'results' || this.flow().phase === 'idle') return;
    const before = this.cardRects();
    this.packLeaving.set(false);
    this.flow.update(showResults);
    const badges = this.reachedGoals();
    this.announcement.set(COPY.resultsAnnounce(this.cards().map(c => c.name).join('、'), this.newCount())
      + (badges.length ? COPY.badgesAnnounce(badges.map(b => b.badge.name).join('、')) : ''));
    void nextFrame().then(() => this.summaryEl()?.nativeElement.focus({ preventScroll: true }));
    // A badge comes up once the cards have landed (the FLIP below takes about half a second).
    if (badges.length) this.badgeTimer = setTimeout(() => void this.showBadge(0), this.motion().reduced ? 0 : BADGE_DELAY_MS);
    if (this.motion().reduced || before.length === 0) return;
    void nextFrame().then(() => {
      this.cardRects().forEach((after, i) => {
        const was = before[i];
        // Cards that were off screen (phone, one at a time) simply land.
        if (!was?.width || !after.width) return;
        const el = this.cardsEl()!.nativeElement.children[i] as HTMLElement;
        el.animate([
          { transform: `translate(${was.left - after.left}px, ${was.top - after.top}px) scale(${was.width / after.width})` },
          { transform: 'none' },
        ], { duration: 420, delay: i * 30, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)', fill: 'backwards' });
      });
    });
  }

  private cardRects(): DOMRect[] {
    const list = this.cardsEl()?.nativeElement;
    return list ? Array.from(list.children, el => el.getBoundingClientRect()) : [];
  }

  private focusPack(from: DOMRect | undefined, motion: Motion): void {
    const el = this.stagePackEl()?.nativeElement;
    if (!el) return;
    if (motion.reduced) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motion.focus });
      return;
    }
    const to = el.getBoundingClientRect();
    const start = from
      ? `translate(${from.left + from.width / 2 - to.left - to.width / 2}px, ${from.top + from.height / 2 - to.top - to.height / 2}px) scale(${from.width / to.width})`
      : 'translateY(24px) scale(0.94)';
    el.animate([
      { transform: start, opacity: from ? 1 : 0 },
      { transform: 'translateY(-6px) scale(1.03)', opacity: 1, offset: 0.7 },
      { transform: 'none', opacity: 1 },
    ], { duration: motion.focus, easing: 'cubic-bezier(0.25, 0.8, 0.3, 1)' });
  }

  /** Each card starts on the stack and travels to its slot, one after another. */
  private dealFrom(stack: DOMRect | undefined, motion: Motion): void {
    const list = this.cardsEl()?.nativeElement;
    if (!list) return;
    Array.from(list.children).forEach((child, i) => {
      const el = child as HTMLElement;
      if (motion.reduced || !stack) {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
        return;
      }
      const to = el.getBoundingClientRect();
      const dx = stack.left + stack.width / 2 - to.left - to.width / 2;
      const dy = stack.top + stack.height / 2 - to.top - to.height / 2;
      el.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${stack.width / to.width}) rotate(${(i - 2) * 1.5}deg)` },
        { transform: 'none' },
      ], {
        duration: motion.deal,
        delay: i * motion.stagger,
        easing: 'cubic-bezier(0.16, 0.8, 0.24, 1)',
        fill: 'backwards',
      });
    });
  }

  /** Warms the cache with the exact URLs the cards will request. Never rejects. */
  private preload(ids: readonly string[]): Promise<unknown> {
    const byId = this.catalog()?.cards;
    return Promise.allSettled(ids.map(id => {
      const src = this.imgUrl.transform(byId?.get(id)?.photo, CARD_PHOTO_WIDTH);
      if (!src) return Promise.resolve();
      const img = new Image();
      img.src = src;
      return img.decode();
    }));
  }
}
