import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, inject, input, NgZone, output, signal, viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import {
  backDuration, dragProgress, finishDuration, inTearBand, TEAR_BUZZ_MS, tearIntent, tearProgress, tearSettles,
} from '../../core/collection-tear';
import { wait } from './collection-motion';

export type PackVariant = 'all' | 'group';

/**
 * Pack artwork. Changing the picture only touches this file:
 *   base    the finished pack per variant, print and foil baked in: /collection/pack/<stem>.webp,
 *           <stem>@2x.webp, <stem>.png (transparent, the tear line straight across). The group pack
 *           leaves out the group name, which is set live. null: the CSS pouch and CSS print.
 *   open    the same pack after the tear (same canvas, cap gone). null: the CSS mouth.
 *           Stems carry the art round (pack-all-r4): /collection/* is cached for 30 days
 *           (public/_headers), so a new picture ships under a new name and only these strings change.
 *   height  pack height as a % of its width (the picture's aspect ratio × 100).
 *   tearY   the tear line, % of the width down from the top edge (measured on the picture).
 *   notchX  where tearing starts: the tip of the V notch, % of the width from the left edge.
 *   endX    where the tear line leaves the pouch on the right, % of the width.
 */
export interface PackArt {
  base: Readonly<Record<PackVariant, string>> | null;
  open: Readonly<Record<PackVariant, string>> | null;
  height: number; tearY: number; notchX: number; endX: number;
}

export const PACK_ARTS = {
  /**
   * Full-bleed illustrated pack (IDOL-017 final, owner 2026-12-03). Measured on the 1250 × 2050 originals:
   * tear line y = 367 (deepest point of the notch), notch tip x = 76, right edge x = 1186.
   */
  fullart: {
    base: { all: 'pack-all-r4', group: 'pack-group-r4' },
    open: { all: 'open-all-r4', group: 'open-group-r4' },
    height: 164, tearY: 29.36, notchX: 6.08, endX: 94.88,
  },
  /** The CSS pouch from IDOL-016: the fallback when the picture does not load. */
  css: { base: null, open: null, height: 164, tearY: 12, notchX: 3, endX: 100 },
} satisfies Record<string, PackArt>;

export const PACK_ART: PackArt = PACK_ARTS.fullart;

const PACK_DIR = '/collection/pack/';
export const packSrcset = (stem: string) => `${PACK_DIR}${stem}.webp 1x, ${PACK_DIR}${stem}@2x.webp 2x`;

/**
 * Rough set width of a name in ems: CJK and full-width 1, Latin capitals 0.72, spaces 0.3, the rest 0.58.
 * Errs wide: an overestimate only means a smaller size.
 */
export const nameWidth = (text: string) =>
  [...text].reduce((w, ch) => w + (/[⺀-鿿＀-￯]/.test(ch) ? 1 : /\s/.test(ch) ? 0.3 : /[A-Z\u{1D400}-\u{1D7FF}]/u.test(ch) ? 0.72 : 0.58), 0);

/** Group name on the art, in its 1250-px canvas (IDOL-017 compose.py): 60 px, at most 1020 px wide. */
const NAME_MAX = 60;
const NAME_FIELD = 1020;
const NAME_MIN = 28;

/** The art's rule: 60 px, 2 px smaller at a time while wider than the field. Past the minimum it is clipped. */
export function packNameSize(name: string): number {
  const width = nameWidth(name);
  let size = NAME_MAX;
  while (size > NAME_MIN && width * size > NAME_FIELD) size -= 2;
  return size;
}

/** What the pack says it holds: the cards this pack really opens, "1 CARD" or "n CARDS". */
export function packCountLabel(n: number): string {
  return `${n} ${n === 1 ? 'CARD' : 'CARDS'}`;
}

/**
 * The torn flap peels up from the rip's end: a vertical shear (skewY) hinged on the tear line there, so
 * the column at the rip's end does not move at all and the strip's top edge stays joined; the farther
 * towards the notch, the higher. (A rotation would swing the top edge sideways at the hinge, a rise would
 * leave a step.) The angle grows with the tear.
 */
const LIFT_MAX = 7;
/** Reduced motion: a fixed shallow angle, so the slit still shows without the flap swinging. */
const LIFT_REDUCED = 4;

/** The torn flap's shear angle (deg) at progress `p` (0..1). */
export function flapLift(p: number, reduced: boolean): number {
  if (p <= 0) return 0;
  if (reduced) return LIFT_REDUCED;
  return LIFT_MAX * Math.sqrt(Math.min(p, 1));
}

interface Gesture { id: number; x: number; y: number; length: number; dir: 1 | -1; state: 'tap' | 'pending' | 'tearing' | 'off' }

/**
 * The pack is one finished picture (print and foil baked in), plus the group name
 * set live on the group pack. The seal strip above the tear line is the same
 * artwork seen through two clipping windows that split at the rip's end; the
 * windows move one way and their contents the other, so the print never shifts.
 * Every pack uses the same artwork and the same timing; only the printed pack
 * name and its label colour differ.
 *
 * While `interactive`, the player tears it by hand: press anywhere in the seal
 * band and drag sideways. Left alone for 2 s, the scored tear line shows where
 * (IDOL-027 A: short scores along the seal's lower edge, a glint running left to
 * right); it fades as soon as a drag starts. A tap never tears; it wiggles the
 * seal and shows the scores at once. The component reports `tear` once the player has torn far enough; the
 * parent then calls `finishTear`. The button below the pack is the alternative.
 */
@Component({
  selector: 'app-collection-pack',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './collection-pack.component.css',
  template: `
    <div class="pack" #pack [attr.data-variant]="variant()" [class.has-image]="!!baseStem()" [class.has-open]="!!openStem()"
         [class.is-interactive]="canTear()" [class.is-reduced]="reduced()"
         [style.aspect-ratio]="'100 / ' + art().height" [style.--h]="art().height + 'cqw'" [style.--tear]="art().tearY + 'cqw'"
         [style.--notch]="art().notchX + '%'" [style.--end]="art().endX + '%'">
      <div class="shadow" data-part="sink"></div>
      <div class="wall" data-part="wall"></div>
      <div class="stack" #stack aria-hidden="true">
        <i></i><i></i><i></i>
      </div>
      <div class="body" data-part="body">
        <div class="art"><ng-container *ngTemplateOutlet="pic; context: { $implicit: baseStem() }" /></div>
        @if (openStem() && wantMouth()) {
          <div class="mouth"><ng-container *ngTemplateOutlet="pic; context: { $implicit: openStem() }" /></div>
        }
        <div class="sheen"></div>
        @if (baseStem()) {
          <!-- The pictures carry no count: set here, like the group name. The open buttons already say it. -->
          <p class="pack-count" aria-hidden="true">{{ countLabel() }}</p>
          @if (variant() === 'group') {
            <!-- The group pack picture leaves the name line empty: set here, as IDOL-017 compose.py does. -->
            <p class="pack-name" [style.--name]="nameSize()">{{ title() }}</p>
          }
        } @else {
        <div class="print">
          <div class="print__top"><span>OPEN</span><span>{{ countLabel() }}</span></div>
          <div class="print__plate">
            @if (variant() === 'all') {
              <!-- One-colour Stage Purple master from docs/brand/build.py, printed straight on the foil. -->
              <img src="/collection/idolmaps-horizontal-mono.svg" alt="Idol Maps" width="744" height="256">
            } @else {
              <p>{{ title() }}</p>
            }
          </div>
          <p class="print__collection">COLLECTION</p>
          <p class="print__label">{{ variant() === 'all' ? 'ALL IDOLS' : 'GROUP PACK' }}</p>
          <p class="print__tagline">引くたびに、新しい推しに出会える。</p>
        </div>
        }
        <div class="crimp crimp--bottom css-art"></div>
      </div>
      <div class="rip" data-part="rip"><div class="rip__in" data-part="ripIn"></div></div>
      <div class="seal" data-part="seal">
        <div class="win" data-part="fixed"><div class="win__in" data-part="fixedIn"><ng-container *ngTemplateOutlet="sealArt" /></div></div>
        <div class="win win--lifted" data-part="lifted"><div class="win__in" data-part="liftedIn"><ng-container *ngTemplateOutlet="sealArt" /></div></div>
      </div>
      @if (canTear()) {
        <div class="tip" data-part="tip">
          <span class="fold"></span>
          <span class="grip"></span>
        </div>
        <div class="score" aria-hidden="true"><div class="score__lit"><i></i></div></div>
      }
    </div>
    <ng-template #pic let-stem>
      @if (stem) {
        <picture>
          <source type="image/webp" [attr.srcset]="srcset(stem)">
          <img [src]="dir + stem + '.png'" alt="" draggable="false" (error)="artFailed(stem)">
        </picture>
      }
    </ng-template>
    <ng-template #sealArt>
      <div class="art"><ng-container *ngTemplateOutlet="pic; context: { $implicit: baseStem() }" /></div>
      <div class="sheen"></div>
      <div class="crimp css-art"></div>
      <span class="cut css-art"></span>
    </ng-template>
  `,
  imports: [NgTemplateOutlet],
})
export class CollectionPackComponent {
  readonly variant = input<PackVariant>('all');
  /** Group name, printed on the group pack. */
  readonly title = input('');
  readonly count = input(5);
  /** Waiting for the player: the seal band takes drags; a tap only shows how. */
  readonly interactive = input(false);
  readonly reduced = input(false);
  /** The player let go past the threshold or dragged the rip to the end. */
  readonly tear = output<void>();
  /** A drag on the seal turned into a tear (once per pack; the funnel's pack_tear_start). */
  readonly tearStart = output<void>();
  private tearStarted = false;

  /** The artwork to draw; PACK_ART unless a test passes another. */
  readonly artwork = input<PackArt>(PACK_ART);
  /**
   * The picture is drawn only once it has decoded; a picture that fails to load gives way to the CSS
   * pouch (or, for the torn picture alone, the CSS mouth). Until then the pack takes no drag or tap,
   * so nobody tears an empty frame; the buttons below the pack work throughout.
   */
  private readonly artState = signal<'loading' | 'ready' | 'failed'>('loading');
  private readonly openFailed = signal(false);
  protected readonly art = computed<PackArt>(() => {
    const art = this.artwork();
    if (this.artState() === 'failed') return PACK_ARTS.css;
    return this.openFailed() && art.open ? { ...art, open: null } : art;
  });
  protected readonly baseStem = computed(() => this.art().base?.[this.variant()] ?? null);
  protected readonly openStem = computed(() => this.art().open?.[this.variant()] ?? null);
  /** The torn picture is fetched once the pack can be torn (the stage), never for the page's pack. */
  protected readonly wantMouth = signal(false);
  protected readonly canTear = computed(() => this.interactive() && this.artState() !== 'loading');
  protected readonly dir = PACK_DIR;
  protected readonly srcset = packSrcset;
  protected readonly nameSize = computed(() => packNameSize(this.title()));
  protected readonly countLabel = computed(() => packCountLabel(this.count()));
  private readonly zone = inject(NgZone);
  private readonly packRef = viewChild.required<ElementRef<HTMLElement>>('pack');
  private readonly stackRef = viewChild.required<ElementRef<HTMLElement>>('stack');
  /** The moving parts, looked up per call: the tip comes and goes with `interactive`. */
  private part(name: 'seal' | 'fixed' | 'fixedIn' | 'lifted' | 'liftedIn' | 'rip' | 'ripIn' | 'body' | 'wall' | 'sink' | 'tip'): HTMLElement | null {
    return this.packRef().nativeElement.querySelector(`[data-part="${name}"]`);
  }

  private progress = 0;
  private gesture: Gesture | null = null;
  /** `tear` went out: no new gesture until the parent takes over (phase → opening). */
  private torn = false;
  private suppressClick = false;
  /** The rip springing shut after a short release; a new press stops it where it is. */
  private springing: AbortController | null = null;
  /** The pack's layout width (fractional, unscaled), kept by a ResizeObserver. */
  private width = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    effect(() => {
      if (this.interactive()) this.wantMouth.set(true);
    });
    afterNextRender(() => {
      const el = this.packRef().nativeElement;
      const base = this.baseStem() ? el.querySelector<HTMLImageElement>('.body > .art img') : null;
      if (!base) this.artState.set('ready');
      else base.decode().then(() => this.artState.update(s => (s === 'loading' ? 'ready' : s)), () => this.artFailed(this.baseStem()));
      const listeners: [string, (e: PointerEvent) => void][] = [
        ['pointerdown', this.onDown], ['pointermove', this.onMove], ['pointerup', this.onUp], ['pointercancel', this.onCancel],
      ];
      // Outside Angular: a drag must not run change detection on every move.
      const sizes = typeof ResizeObserver === 'undefined' ? null
        : new ResizeObserver(([entry]) => (this.width = entry.contentRect.width));
      this.zone.runOutsideAngular(() => {
        sizes?.observe(el);
        listeners.forEach(([type, fn]) => el.addEventListener(type, fn as EventListener));
        el.addEventListener('click', this.onClick);
      });
      destroyRef.onDestroy(() => {
        this.springing?.abort();
        sizes?.disconnect();
        listeners.forEach(([type, fn]) => el.removeEventListener(type, fn as EventListener));
        el.removeEventListener('click', this.onClick);
      });
    });
  }

  /** A pack picture failed to load: the base falls back to the CSS pouch, the torn one to the CSS mouth. */
  protected artFailed(stem: string | null): void {
    if (stem && stem === this.openStem()) this.openFailed.set(true);
    else this.artState.set('failed');
  }

  /** Where the stack of card backs sits right now, for handing the cards over to the reveal. */
  stackRect(): DOMRect {
    const top = this.stackRef().nativeElement.lastElementChild as HTMLElement;
    return top.getBoundingClientRect();
  }

  /**
   * Tears the rest of the line from wherever the rip has reached, then the seal comes off and the
   * card backs rise out of the mouth. Reduced motion: the line is simply torn and nothing travels.
   */
  async finishTear(signal: AbortSignal): Promise<void> {
    this.gesture = null;
    this.springing?.abort();
    const el = this.packRef().nativeElement;
    el.classList.add('is-dragging', 'is-opening');
    if (this.reduced()) {
      this.render(1);
      this.part('seal')!.style.opacity = '0';
      return;
    }
    await this.tearTo(1, finishDuration(this.progress), signal);
    const lift = 'translate(18cqw, -10cqw) rotate(-8deg)';
    this.part('seal')!.animate([
      { transform: 'none', opacity: 1 },
      { transform: lift, opacity: 1, offset: 100 / 170 },
      { transform: lift, opacity: 0 },
    ], { duration: 170, easing: 'ease-out', fill: 'forwards' });
    await wait(80, signal);
    this.stackRef().nativeElement.animate([{ transform: 'none' }, { transform: 'translateY(-58cqw)' }],
      { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
    this.part('rip')!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: 'ease-out', fill: 'forwards' });
    for (const name of ['body', 'wall', 'sink'] as const) {
      this.part(name)!.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(12cqw)', opacity: 0 }],
        { duration: 180, easing: 'ease-out', fill: 'forwards' });
    }
    await wait(260, signal);
  }

  /** Ease-out run of the rip's end to `target`, one transform write per frame. */
  private tearTo(target: number, duration: number, signal: AbortSignal): Promise<void> {
    const from = this.progress;
    const start = performance.now();
    return new Promise((resolve, reject) => {
      const step = (now: number) => {
        if (signal.aborted) return reject(signal.reason);
        const k = duration > 0 ? Math.min(1, (now - start) / duration) : 1;
        this.progress = from + (target - from) * (1 - (1 - k) ** 3);
        this.render(this.progress);
        if (k < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  /** Places the rip's end at `p` of the tear line: transforms only, no layout. */
  private render(p: number): void {
    const { notchX, endX } = this.art();
    const tip = notchX + p * (endX - notchX);
    const lift = flapLift(p, this.reduced());
    // Whole device pixels: a window and its content shifted by a fractional amount would be resampled,
    // and the untorn strip would no longer match the closed pack pixel for pixel.
    // Layout width, not the on-screen box: the stage's entrance scale must not pull the rip off the finger.
    const width = this.width || this.packRef().nativeElement.offsetWidth;
    const dpr = globalThis.devicePixelRatio || 1;
    const at = Math.round((tip / 100) * width * dpr) / dpr;
    const off = at - width;
    const set = (el: HTMLElement | null, transform: string) => {
      if (el) el.style.transform = transform;
    };
    set(this.part('fixed'), `translateX(${at}px)`);
    set(this.part('fixedIn'), `translateX(${-at}px)`);
    set(this.part('lifted'), `translateX(${off}px) skewY(${lift}deg)`);
    set(this.part('liftedIn'), `translateX(${-off}px)`);
    // The inside of the pouch shows from the notch to the rip's end: another window, same trick.
    const rip = this.part('rip');
    set(rip, `translateX(${off}px)`);
    set(this.part('ripIn'), `translateX(${-off}px)`);
    if (rip) rip.dataset['progress'] = p.toFixed(3);
    set(this.part('tip'), `translateX(${at}px)`);
    // The pouch below the line stays put: the untorn strip must meet it exactly as on the closed pack.
  }

  private readonly onDown = (e: PointerEvent): void => {
    // A press that never got its pointerup (released outside the pack, say) is simply replaced;
    // only a tear in progress holds the pointer, and it has it captured.
    if (!this.canTear() || this.torn || this.gesture?.state === 'tearing' || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const box = this.packRef().nativeElement.getBoundingClientRect();
    const { tearY, notchX, endX } = this.art();
    const inBand = inTearBand(e.clientY - box.top, (tearY * box.width) / 100, box.width);
    this.suppressClick = false;
    this.gesture = {
      id: e.pointerId, x: e.clientX, y: e.clientY, dir: 1,
      length: box.width * ((endX - notchX) / 100),
      state: inBand ? 'pending' : 'tap',
    };
  };

  private readonly onMove = (e: PointerEvent): void => {
    const g = this.gesture;
    if (!g || e.pointerId !== g.id || g.state === 'off') return;
    const dx = e.clientX - g.x;
    if (g.state !== 'tearing') {
      const intent = tearIntent(dx, e.clientY - g.y);
      if (!intent) return;
      // Moved: whatever happens next, this press is no longer a tap.
      this.suppressClick = true;
      if (g.state === 'tap' || intent === 'scroll') {
        g.state = 'off';
        return;
      }
      g.state = 'tearing';
      g.dir = dx < 0 ? -1 : 1;
      // Caught mid-spring: carry on from where the rip is now, not from shut.
      this.springing?.abort();
      g.x -= g.dir * this.progress * g.length;
      const el = this.packRef().nativeElement;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone (or synthetic): the drag still works, just uncaptured.
      }
      // A tap's "show me now" ends here: after a spring back the line waits out its 2 s again.
      el.classList.remove('is-nudged');
      el.classList.add('is-dragging', 'is-touched');
      if (!this.tearStarted) {
        this.tearStarted = true;
        this.zone.run(() => this.tearStart.emit());
      }
    }
    this.progress = dragProgress(this.progress, tearProgress(e.clientX - g.x, g.dir, g.length));
    this.render(this.progress);
    if (this.progress >= 1) this.release('complete');
  };

  private readonly onUp = (e: PointerEvent): void => {
    const g = this.gesture;
    if (!g || e.pointerId !== g.id) return;
    if (g.state === 'tearing') this.release(tearSettles(this.progress));
    this.gesture = null;
  };

  /**
   * The system took the gesture (scroll, call, palm): the rip springs shut, unless the tear is already
   * locked past half, which never goes back (IDOL-027): then it finishes as on a release.
   */
  private readonly onCancel = (e: PointerEvent): void => {
    if (!this.gesture || e.pointerId !== this.gesture.id) return;
    this.suppressClick = true;
    if (this.gesture.state === 'tearing') this.release(tearSettles(this.progress));
    this.gesture = null;
  };

  /** A tap does not tear: the seal wiggles and the hint shows how. */
  private readonly onClick = (): void => {
    const suppressed = this.suppressClick;
    this.suppressClick = false;
    if (suppressed || !this.canTear()) return;
    const el = this.packRef().nativeElement;
    el.classList.remove('is-nudged', 'is-touched');
    void el.offsetWidth; // restart the wiggle on every tap
    el.classList.add('is-nudged');
  };

  private release(outcome: 'complete' | 'back'): void {
    this.gesture = null;
    if (outcome === 'complete') {
      this.torn = true;
      globalThis.navigator?.vibrate?.(TEAR_BUZZ_MS);
      this.zone.run(() => this.tear.emit());
      return;
    }
    // Let go short of the threshold: the rip springs shut.
    const el = this.packRef().nativeElement;
    el.classList.remove('is-dragging');
    const shut = () => {
      this.springing = null;
      el.classList.remove('is-touched');
    };
    if (this.reduced()) {
      this.progress = 0;
      this.render(0);
      shut();
      return;
    }
    const spring = this.springing = new AbortController();
    this.tearTo(0, backDuration(this.progress), spring.signal).then(shut, () => undefined);
  }
}
