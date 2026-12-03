import {
  afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, input, NgZone, output, viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { finishDuration, tearIntent, tearProgress, tearSettles } from '../../core/collection-tear';
import { wait } from './collection-motion';

export type PackVariant = 'all' | 'group';

/**
 * Pack artwork. Swapping the CSS pouch for a picture only touches this object:
 *   src     base pouch, no print (transparent PNG, the tear line runs straight across).
 *           null: the CSS foil stands in. The print overlay and the sheen stay as they are.
 *   height  pack height as a % of its width (the picture's aspect ratio × 100).
 *   tearY   the tear line, % of the width down from the top edge.
 *   notchX  where tearing starts (the notch), % of the width from the left edge.
 */
export const PACK_ART = { src: null as string | null, height: 164, tearY: 12, notchX: 3 };

/** Tilt of the lifted seal strip while dragging, and once it has fallen back. */
const LIFT_DRAG = 3;
const LIFT_REST = 1;

interface Gesture { id: number; x: number; y: number; from: number; length: number; state: 'tap' | 'pending' | 'tearing' | 'off' }

/**
 * The pack is three layers: the pouch artwork, a sheen on it that follows the
 * pointer, and the print over both. The seal strip above the tear line is the same
 * artwork seen through two clipping windows that split at the rip's end; the
 * windows move one way and their contents the other, so the foil never shifts.
 * Every pack uses the same artwork and the same timing; only the printed pack
 * name and its label colour differ.
 *
 * While `interactive`, the player tears it: a drag from the notch along the
 * line, or a tap on the pack. The component reports `tear` once the player has
 * torn far enough; the parent then calls `finishTear`.
 */
@Component({
  selector: 'app-collection-pack',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './collection-pack.component.css',
  template: `
    <div class="pack" #pack [attr.data-variant]="variant()" [class.has-image]="!!art.src" [class.is-interactive]="interactive()"
         [class.is-repeat]="!firstHint()" [class.is-reduced]="reduced()"
         [style.aspect-ratio]="'100 / ' + art.height" [style.--h]="art.height + 'cqw'" [style.--tear]="art.tearY + 'cqw'"
         [style.--notch]="art.notchX + '%'" [style.--art]="art.src ? 'url(' + art.src + ')' : null">
      <div class="shadow" data-part="sink"></div>
      <div class="wall" data-part="wall"></div>
      <div class="stack" #stack aria-hidden="true">
        <i></i><i></i><i><img src="/collection/idolmaps-symbol.svg" alt=""></i>
      </div>
      <div class="body" data-part="body">
        <div class="art"></div>
        <div class="sheen"></div>
        <div class="print">
          <div class="print__top"><span>OPEN</span><span>{{ count() }} CARDS</span></div>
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
        <div class="crimp crimp--bottom css-art"></div>
      </div>
      <div class="rip" data-part="rip"></div>
      <div class="seal" data-part="seal">
        <div class="win" data-part="fixed"><div class="win__in" data-part="fixedIn"><ng-container *ngTemplateOutlet="sealArt" /></div></div>
        <div class="win win--lifted" data-part="lifted"><div class="win__in" data-part="liftedIn"><ng-container *ngTemplateOutlet="sealArt" /></div></div>
      </div>
      @if (interactive()) {
        <div class="tip" data-part="tip">
          <span class="fold"></span>
          <span class="grip"></span>
        </div>
        <p class="hint" aria-hidden="true">{{ hint() }} <i>→</i></p>
      }
    </div>
    <ng-template #sealArt>
      <div class="art"></div>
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
  /** Waiting for the player: the tear line takes drags and the pack takes a tap. */
  readonly interactive = input(false);
  readonly reduced = input(false);
  /** The first pack of the visit nudges its hint arrow once; later packs keep it still. */
  readonly firstHint = input(true);
  readonly hint = input('');
  /** The player tore past the threshold, reached the end, or tapped the pack. */
  readonly tear = output<void>();

  protected readonly art = PACK_ART;
  private readonly zone = inject(NgZone);
  private readonly packRef = viewChild.required<ElementRef<HTMLElement>>('pack');
  private readonly stackRef = viewChild.required<ElementRef<HTMLElement>>('stack');
  /** The moving parts, looked up per call: the tip comes and goes with `interactive`. */
  private part(name: 'seal' | 'fixed' | 'fixedIn' | 'lifted' | 'liftedIn' | 'rip' | 'body' | 'wall' | 'sink' | 'tip'): HTMLElement | null {
    return this.packRef().nativeElement.querySelector(`[data-part="${name}"]`);
  }

  private progress = 0;
  private gesture: Gesture | null = null;
  private suppressClick = false;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (PACK_ART.src) new Image().src = PACK_ART.src;
      const el = this.packRef().nativeElement;
      const listeners: [string, (e: PointerEvent) => void][] = [
        ['pointerdown', this.onDown], ['pointermove', this.onMove], ['pointerup', this.onUp], ['pointercancel', this.onCancel],
      ];
      // Outside Angular: a drag must not run change detection on every move.
      this.zone.runOutsideAngular(() => {
        listeners.forEach(([type, fn]) => el.addEventListener(type, fn as EventListener));
        el.addEventListener('click', this.onClick);
      });
      destroyRef.onDestroy(() => {
        listeners.forEach(([type, fn]) => el.removeEventListener(type, fn as EventListener));
        el.removeEventListener('click', this.onClick);
      });
    });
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
    const el = this.packRef().nativeElement;
    el.classList.add('is-dragging', 'is-opening');
    if (this.reduced()) {
      this.render(1, 0);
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
    for (const name of ['body', 'wall', 'sink', 'rip'] as const) {
      this.part(name)!.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(12cqw)', opacity: 0 }],
        { duration: 180, easing: 'ease-out', fill: 'forwards' });
    }
    await wait(260, signal);
  }

  /** Linear run of the rip's end to `target`, one transform write per frame. */
  private tearTo(target: number, duration: number, signal: AbortSignal): Promise<void> {
    const from = this.progress;
    const start = performance.now();
    return new Promise((resolve, reject) => {
      const step = (now: number) => {
        if (signal.aborted) return reject(signal.reason);
        const k = duration > 0 ? Math.min(1, (now - start) / duration) : 1;
        this.progress = from + (target - from) * k;
        this.render(this.progress, LIFT_DRAG);
        if (k < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  /** Places the rip's end at `p` of the tear line: transforms only, no layout. */
  private render(p: number, lift: number): void {
    const tip = PACK_ART.notchX + p * (100 - PACK_ART.notchX);
    const set = (el: HTMLElement | null, transform: string) => {
      if (el) el.style.transform = transform;
    };
    set(this.part('fixed'), `translateX(${tip}%)`);
    set(this.part('fixedIn'), `translateX(${-tip}%)`);
    set(this.part('lifted'), `translateX(${tip - 100}%) rotate(${lift}deg)`);
    set(this.part('liftedIn'), `translateX(${100 - tip}%)`);
    set(this.part('rip'), `scaleX(${p})`);
    set(this.part('tip'), `translateX(${tip}%)`);
    const nudge = `translateX(${(Math.min(p, 1) * 2).toFixed(2)}px)`;
    set(this.part('body'), nudge);
    set(this.part('sink'), nudge);
  }

  private liftFor(p: number): number {
    return this.reduced() ? 0 : LIFT_DRAG * Math.min(1, p / 0.15);
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.interactive() || this.gesture || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = this.packRef().nativeElement;
    const onGrip = !!(e.target as Element).closest('.grip');
    this.suppressClick = false;
    this.gesture = {
      id: e.pointerId, x: e.clientX, y: e.clientY, from: this.progress,
      length: el.getBoundingClientRect().width * (1 - PACK_ART.notchX / 100),
      state: onGrip ? 'pending' : 'tap',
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
      const el = this.packRef().nativeElement;
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-dragging', 'is-touched');
    }
    this.progress = tearProgress(g.from, dx, g.length, this.progress);
    this.render(this.progress, this.liftFor(this.progress));
    if (this.progress >= 1) this.release('complete');
  };

  private readonly onUp = (e: PointerEvent): void => {
    const g = this.gesture;
    if (!g || e.pointerId !== g.id) return;
    if (g.state === 'tearing') this.release(tearSettles(this.progress));
    this.gesture = null;
  };

  /** The system took the gesture (scroll, call, palm): the rip stays where it is. */
  private readonly onCancel = (e: PointerEvent): void => {
    if (!this.gesture || e.pointerId !== this.gesture.id) return;
    this.suppressClick = true;
    if (this.gesture.state === 'tearing') this.release('hold');
    this.gesture = null;
  };

  /** A short tap on the pack tears it open, like the button. */
  private readonly onClick = (): void => {
    if (this.suppressClick || !this.interactive()) {
      this.suppressClick = false;
      return;
    }
    this.zone.run(() => this.tear.emit());
  };

  private release(outcome: 'complete' | 'hold'): void {
    this.gesture = null;
    if (outcome === 'complete') {
      this.zone.run(() => this.tear.emit());
      return;
    }
    // Let go short of the threshold: the fold light fades and the strip falls back (CSS transitions).
    this.packRef().nativeElement.classList.remove('is-dragging');
    this.render(this.progress, this.reduced() ? 0 : LIFT_REST);
  }
}
