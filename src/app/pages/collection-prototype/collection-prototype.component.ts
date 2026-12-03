import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, OnDestroy, signal, viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { drawPack, PACK_SIZE } from '../../core/collection-draw';
import {
  advance, allRevealed, closeFlow, IDLE_FLOW, OpenFlowState, revealAll, revealCard, showResults, startOpening,
} from '../../core/collection-open-flow';
import { SupabaseService } from '../../core/supabase.service';
import { SupabaseImgPipe } from '../../shared/supabase-img.pipe';
import { CardDesign, CollectionCard, CollectionCardComponent, PhotoFit } from './collection-card.component';
import { CollectionPackComponent, PackStage } from './collection-pack.component';
import {
  BOARD_MEMBER_IDS, BOARD_TEST_CARDS, CandidateRow, COPY, Lang, MOTION, Motion, toCard,
} from './collection-prototype.data';

const CARD_PHOTO_WIDTH = 480;

/** Resolves after `ms`, or rejects as soon as the run is aborted (skip, close, destroy). */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}

const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

/**
 * Phase 0 prototype of idolmaps COLLECTION. Dev-only route, nothing is stored.
 *
 * Three things stay apart on purpose:
 *   draw      core/collection-draw       decides the cards, before any animation
 *   flow      core/collection-open-flow  which phase we are in, which cards are up
 *   motion    this file                  one cancellable sequence that plays the phases
 */
@Component({
  selector: 'app-collection-prototype',
  standalone: true,
  imports: [RouterLink, CollectionCardComponent, CollectionPackComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './collection-prototype.component.html',
  styleUrl: './collection-prototype.component.css',
})
export class CollectionPrototypeComponent implements OnDestroy {
  private readonly supabase = inject(SupabaseService);
  private readonly imgUrl = new SupabaseImgPipe();

  protected readonly designs: CardDesign[] = ['A', 'B', 'C', 'D'];
  protected readonly designNames: Record<CardDesign, string> = {
    A: 'Editorial', B: 'Full Bleed', C: 'Signature Color', D: 'Hybrid A×B',
  };
  protected readonly langs: Lang[] = ['zh', 'ja', 'en'];
  protected readonly placeholder = BOARD_TEST_CARDS[2];

  // ── Prototype controls ──
  protected readonly lang = signal<Lang>('zh');
  protected readonly design = signal<CardDesign>('D');
  protected readonly fits: PhotoFit[] = ['mixed', 'circle', 'zoom', 'extend'];
  protected readonly fitNames: Record<PhotoFit, string> = {
    mixed: 'r1 混排', circle: 'a 全部圓形', zoom: 'b 全部方形・放大', extend: 'c 全部方形・模糊延伸',
  };
  protected readonly photoFit = signal<PhotoFit>('mixed');
  protected readonly fast = signal(false);
  protected readonly packKind = signal<'all' | 'group'>('all');
  protected readonly groupName = signal('');
  protected readonly t = computed(() => COPY[this.lang()]);

  // ── Pool ──
  protected readonly loadState = signal<'loading' | 'ready' | 'failed'>('loading');
  private readonly pool = signal<CollectionCard[]>([]);
  private readonly byId = computed(() => new Map(this.pool().map(c => [c.id, c])));
  /** Groups in name order: a neutral order, not a ranking. */
  protected readonly groups = computed(() => {
    const sizes = new Map<string, number>();
    for (const card of this.pool()) if (card.group) sizes.set(card.group, (sizes.get(card.group) ?? 0) + 1);
    return [...sizes].map(([name, size]) => ({ name, size })).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  });
  protected readonly activePool = computed(() =>
    this.packKind() === 'all' ? this.pool() : this.pool().filter(c => c.group === this.groupName()));
  /** A pool smaller than five opens a smaller pack. */
  protected readonly packCount = computed(() => Math.min(PACK_SIZE, this.activePool().length));
  protected readonly board = computed(() => {
    const cards = this.pool();
    const picked = BOARD_MEMBER_IDS
      .map(prefix => cards.find(c => c.id.startsWith(prefix)))
      .filter((c): c is CollectionCard => !!c);
    return [...picked, ...BOARD_TEST_CARDS];
  });

  // ── Opening ──
  protected readonly flow = signal<OpenFlowState>(IDLE_FLOW);
  protected readonly packStage = signal<PackStage>('sealed');
  /** The spent pack drops away while the cards are dealt. */
  protected readonly packLeaving = signal(false);
  protected readonly openedCount = signal(PACK_SIZE);
  protected readonly cards = computed(() =>
    this.flow().cards.map(id => this.byId().get(id)).filter((c): c is CollectionCard => !!c));
  protected readonly revealedCount = computed(() => this.flow().revealed.filter(Boolean).length);
  protected readonly showPack = computed(() =>
    this.flow().phase === 'preparing' || this.flow().phase === 'opening' || this.packLeaving());
  protected readonly showCards = computed(() => this.flow().phase === 'reveal' || this.flow().phase === 'results');
  /** Session-only stand-in for the collection: ids seen before this pack was drawn. */
  private readonly seen = new Set<string>();
  protected readonly newIds = signal<ReadonlySet<string>>(new Set());
  protected readonly collected = signal(0);
  protected readonly newCount = computed(() => this.cards().filter(c => this.newIds().has(c.id)).length);
  protected readonly motion = signal<Motion>(MOTION.full);
  protected readonly announcement = signal('');
  protected readonly zoomed = signal<CollectionCard | null>(null);

  private readonly heroPack = viewChild<ElementRef<HTMLElement>>('heroPack');
  private readonly stagePack = viewChild<CollectionPackComponent>('stagePack');
  private readonly stagePackEl = viewChild<ElementRef<HTMLElement>>('stagePackEl');
  private readonly cardsEl = viewChild<ElementRef<HTMLElement>>('cardsEl');
  private readonly zoomDialog = viewChild<ElementRef<HTMLDialogElement>>('zoomDialog');

  private run: AbortController | null = null;
  private onAllRevealed: (() => void) | null = null;
  private reducedMotion = false;

  constructor() {
    afterNextRender(() => {
      this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      void this.loadPool();
    });
  }

  ngOnDestroy(): void {
    this.run?.abort();
  }

  /**
   * Prototype pool: current members with a photo, from the 顏控9選 RPC (read-only).
   * Phase 1 needs its own card catalogue with eligibility flags; see docs/collection.
   */
  protected async loadPool(): Promise<void> {
    this.loadState.set('loading');
    try {
      const db = this.supabase.client;
      const [candidates, colors] = await Promise.all([
        db.rpc('get_sukigao_candidates'),
        db.from('members').select('id,color_name'),
      ]);
      if (candidates.error) throw candidates.error;
      const colorNames = new Map<string, string | null>(
        ((colors.data ?? []) as { id: string; color_name: string | null }[]).map(r => [r.id, r.color_name]));
      const rows = (candidates.data ?? []) as CandidateRow[];
      const cards = rows.filter(r => r.is_current !== false).map(r => toCard(r, colorNames.get(r.id) ?? null));
      this.pool.set(cards);
      this.groupName.set(this.groups().find(g => g.size >= PACK_SIZE)?.name ?? this.groups()[0]?.name ?? '');
      this.loadState.set('ready');
    } catch {
      this.loadState.set('failed');
    }
  }

  protected setSheen(event: PointerEvent): void {
    const el = event.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--sx', `${(100 - ((event.clientX - r.left) / r.width) * 100).toFixed(0)}%`);
  }

  /** Draws, then plays the opening. The pack is final before the first frame moves. */
  protected async open(size: number): Promise<void> {
    const ids = drawPack(this.activePool().map(c => c.id), size);
    const started = startOpening(this.flow(), ids);
    if (started === this.flow()) return; // mid-flow double tap, or an empty pool

    // The one write per pack: what is new is settled here, not when an animation ends.
    this.newIds.set(new Set(ids.filter(id => !this.seen.has(id))));
    ids.forEach(id => this.seen.add(id));
    this.collected.set(this.seen.size);

    const motion = this.reducedMotion ? MOTION.reduced : this.fast() ? MOTION.fast : MOTION.full;
    const from = this.flow().phase === 'idle' ? this.heroPack()?.nativeElement.getBoundingClientRect() : undefined;
    const run = this.run = new AbortController();
    const photosReady = this.preload(ids);

    this.motion.set(motion);
    this.openedCount.set(ids.length);
    this.packStage.set('sealed');
    this.packLeaving.set(false);
    this.announcement.set('');
    this.flow.set(started);

    try {
      // PREPARING: the pack travels to the middle of a dimmed stage.
      await nextFrame();
      this.focusPack(from, motion);
      await wait(motion.focus, run.signal);

      // OPENING: the seal comes off, the cards push out of the mouth.
      this.flow.update(advance);
      this.packStage.set('torn');
      await wait(motion.tear, run.signal);
      this.packStage.set('risen');
      await wait(motion.rise, run.signal);
      // Photos get a short grace period; after that a card may still be loading when it flips.
      await Promise.race([photosReady, wait(motion.imageGrace, run.signal)]);

      // REVEAL: the stack hands over to the real cards.
      const stack = this.stagePack()?.stackRect();
      this.packLeaving.set(true);
      this.flow.update(advance);
      await nextFrame();
      this.dealFrom(stack, motion);
      await wait(motion.deal + motion.stagger * ids.length, run.signal);
      this.packLeaving.set(false);

      if (motion.autoReveal) {
        for (let i = 0; i < ids.length; i++) {
          this.flow.update(s => revealCard(s, i));
          await wait(60, run.signal);
        }
      } else if (!allRevealed(this.flow())) {
        await new Promise<void>((resolve, reject) => {
          this.onAllRevealed = resolve;
          run.signal.addEventListener('abort', () => reject(run.signal.reason), { once: true });
        });
      }
      await wait(motion.flip + motion.settle, run.signal);
      this.finish();
    } catch (reason) {
      if (!run.signal.aborted) throw reason;
    }
  }

  /** Tap on a card: flip it; a card that is already up moves on to the next one. */
  protected tapCard(index: number, event: Event): void {
    const state = this.flow();
    if (state.phase === 'results') {
      this.zoom(this.cards()[index]);
      return;
    }
    // Cards take taps once the last one has landed.
    if (state.phase !== 'reveal' || this.packLeaving()) return;
    if (!state.revealed[index]) {
      this.flow.update(s => revealCard(s, index));
      this.checkAllRevealed();
      return;
    }
    const next = state.revealed.findIndex(up => !up);
    const slot = (event.currentTarget as HTMLElement).closest('ul')?.children[next] as HTMLElement | undefined;
    slot?.scrollIntoView({ behavior: this.motion().reduced ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
    slot?.querySelector('button')?.focus({ preventScroll: true });
  }

  protected revealEverything(): void {
    this.flow.update(revealAll);
    this.checkAllRevealed();
  }

  /** Straight to the results. Same cards: only the animation is dropped. */
  protected skip(): void {
    this.run?.abort();
    this.finish();
  }

  protected close(): void {
    this.run?.abort();
    this.flow.update(closeFlow);
  }

  protected zoom(card: CollectionCard): void {
    this.zoomed.set(card);
    this.zoomDialog()?.nativeElement.showModal();
  }

  protected closeZoom(): void {
    this.zoomDialog()?.nativeElement.close();
  }

  protected cardLabel(card: CollectionCard, index: number, up: boolean): string {
    const position = `${this.t()['card']} ${index + 1}`;
    return up ? `${position}: ${card.name}${card.group ? `（${card.group}）` : ''}` : `${position}: ${this.t()['unrevealed']}`;
  }

  private checkAllRevealed(): void {
    if (!allRevealed(this.flow())) return;
    this.onAllRevealed?.();
    this.onAllRevealed = null;
  }

  /** Results layout. The cards glide from where they were to where they land (FLIP). */
  private finish(): void {
    if (this.flow().phase === 'results') return;
    const before = this.cardRects();
    this.packLeaving.set(false);
    this.flow.update(showResults);
    const names = this.cards().map(c => c.name).join('、');
    const fresh = this.newCount() > 0 ? ` ${this.newCount()} ${this.t()['isNew']}` : '';
    this.announcement.set(`${this.t()['results']}: ${names}.${fresh}`);
    if (this.motion().reduced || before.length === 0) return;
    void nextFrame().then(() => {
      this.cardRects().forEach((after, i) => {
        const was = before[i];
        if (!was) return;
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
        // Slight overshoot: the card arrives with a little momentum, then settles once.
        easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.08)',
        fill: 'backwards',
      });
    });
  }

  /** Warms the cache with the exact URLs the cards will request. Never rejects. */
  private preload(ids: readonly string[]): Promise<unknown> {
    return Promise.allSettled(ids.map(id => {
      const src = this.imgUrl.transform(this.byId().get(id)?.photo, CARD_PHOTO_WIDTH);
      if (!src) return Promise.resolve();
      const img = new Image();
      img.src = src;
      return img.decode();
    }));
  }
}
