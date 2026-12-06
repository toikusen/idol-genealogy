import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, NgZone,
  OnDestroy, signal,
} from '@angular/core';
import { CollectionCard } from '../../core/collection-catalog';
import { isSquarePhoto } from '../../core/storage.service';
import { SupabaseImgPipe } from '../../shared/supabase-img.pipe';
import { FlipFx } from './collection-motion';
import { COPY } from './collection.copy';

/** CJK glyphs count 1, everything else about half: a rough printed width. */
export const printedWidth = (text: string) =>
  [...text].reduce((w, ch) => w + (/[⺀-鿿＀-￯]/.test(ch) ? 1 : 0.56), 0);

/**
 * Photos that went through the site's cropper before IDOL-012 are a circle
 * burned onto a black square (every file under members/ on 2026-12-03);
 * Instagram avatars (ig/) and newer `sq-` uploads are plain squares. The card
 * zooms circles until the black corners leave the frame.
 */
export const isDiscPhoto = (url: string | null) =>
  !!url?.includes('/member-photos/members/') && !isSquarePhoto(url);

/**
 * idolmaps COLLECTION card, face B (Full Bleed): the photo is the card, the
 * name sits on a dark fade at the bottom. Every card uses the same frame,
 * fade, type and shadow; only the photo source decides the zoom.
 */
@Component({
  selector: 'app-collection-card',
  standalone: true,
  imports: [SupabaseImgPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './collection-card.component.css',
  template: `
    <div class="card" [class.is-up]="faceUp()" [class.is-tilt]="tilt()" [class.is-missing]="missing()"
         [class.no-color]="!card().color" [class.no-roman]="hideRoman()" [style.--mc]="card().color"
         [attr.data-fx]="fx() === 'none' ? null : fx()" [attr.data-idle]="idle() ? '' : null"
         [attr.data-foil]="foil() && faceUp() && !missing() ? '' : null">
      @if (fx() === 'debut') {
        <!-- Behind the card: the dimming, the falling light (six motes, one card on screen on phones) and the glow. -->
        <span class="omen" aria-hidden="true"></span><span class="burst" aria-hidden="true"></span>
        @for (m of motes; track $index) {
          <i class="mote" aria-hidden="true" [style.left.%]="m[0]" [style.top.%]="m[1]" [style.animation-delay.ms]="$index * 18"></i>
        }
      }
      <div class="tilt">
        <div class="inner">
          <div class="face back" aria-hidden="true"></div>
          <div class="face front">
            <div class="photo" [class.is-disc]="disc()">
              @if (!missing() && card().photo && !failed()) {
                <img [src]="card().photo | supabaseImg: photoWidth()" alt="" decoding="async" draggable="false"
                     [attr.loading]="lazy() ? 'lazy' : null" (error)="failed.set(true)">
              } @else {
                <div class="photo__empty">
                  <svg viewBox="-50 -50 100 100" aria-hidden="true">
                    <g><circle cx="0" cy="-19" r="16.5"/><circle cx="18.07" cy="-5.87" r="16.5"/>
                    <circle cx="11.17" cy="15.37" r="16.5"/><circle cx="-11.17" cy="15.37" r="16.5"/>
                    <circle cx="-18.07" cy="-5.87" r="16.5"/></g>
                  </svg>
                  @if (!missing()) { <span>IDOLMAPS COLLECTION</span> }
                </div>
              }
            </div>
            <div class="caption">
              <p class="name" [attr.data-long]="longName() ? '' : null"><span class="ink">{{ card().name }}</span></p>
              @if (roman()) { <p class="roman">{{ roman() }}</p> }
              <div class="meta">
                <span class="group">{{ groupLabel() }}</span>
                <span class="tone"><i class="swatch"></i><span class="tone__name">{{ toneLabel() }}</span></span>
              </div>
            </div>
            <div class="sheen">@if (foil()) { <i class="film"></i><i class="edge"></i> }</div>
          </div>
        </div>
      </div>
      @if (isNew() && faceUp()) { <span class="new">NEW</span> }
    </div>
  `,
})
export class CollectionCardComponent implements OnDestroy {
  readonly card = input.required<CollectionCard>();
  readonly faceUp = input(true);
  readonly isNew = input(false);
  /** How the card turns on the opening stage (flipFx); 'none' everywhere else. */
  readonly fx = input<FlipFx>('none');
  /** Face down and waiting on the stage: float and breathe (backIdles). Its place in the row comes in as --i. */
  readonly idle = input(false);
  /** Foil on the turned face (IDOL-026): stamped name, edge line, holo film, gold NEW. Its clock offset comes in as --n. */
  readonly foil = input(false);
  /** Not collected yet: the same frame in a neutral print, name and colour kept, no photo. */
  readonly missing = input(false);
  /** Pointer tilt. The same for every card; only where a pointer can hover. */
  readonly tilt = input(false);
  /** Requested pixel width. Sources are 320–1000 px; the server never enlarges. */
  readonly photoWidth = input(720);
  readonly lazy = input(false);

  /** Where the debut's motes fall, % of the card (Ui's prototype E). */
  protected readonly motes = [[-3, 20], [99, 50], [15, 0], [91, 3], [1, 88], [102, 80]] as const;
  protected readonly failed = signal(false);
  protected readonly disc = computed(() => isDiscPhoto(this.card().photo));
  /** Past ~10 full-width glyphs the name drops from 21 px to 18 px (at the 250 px reference width). */
  protected readonly longName = computed(() => printedWidth(this.card().name) > 10);
  protected readonly groupLabel = computed(() => this.card().groups.map(g => g.name).join(' / ') || COPY.solo);
  /** A two-line name over a long group name: the reading moves to the detail view. */
  protected readonly hideRoman = computed(() =>
    printedWidth(this.card().name) > 12 && printedWidth(this.groupLabel()) > 11);
  /** The dot is never the only cue: it always carries a word. */
  protected readonly toneLabel = computed(() => {
    const { color, colorName } = this.card();
    if (!color) return COPY.noColor;
    return colorName ?? (color === '#ffffff' ? COPY.white : '');
  });
  /** The reading is dropped when it only repeats the name. */
  protected readonly roman = computed(() => {
    const { roman, name } = this.card();
    const value = roman?.trim();
    return value && value.toLowerCase() !== name.trim().toLowerCase() ? value : null;
  });

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private frame = 0;
  private detach: (() => void) | null = null;

  constructor() {
    effect(() => { this.card().photo; this.failed.set(false); });
    afterNextRender(() => {
      const hover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      // Outside the zone: pointermove must not trigger change detection.
      this.zone.runOutsideAngular(() => {
        const move = (e: PointerEvent) => {
          // A mouse tilts the card (results only, hover devices). A finger held down on a turned foil card
          // drives the film the same way, without the tilt (FACE3: slide inside the close-up on phones).
          const mouse = e.pointerType === 'mouse';
          if (mouse ? !hover || !this.tilt() : !this.filmByTouch()) return;
          if (this.frame) return;
          this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            const r = this.host.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width - 0.5;
            const y = (e.clientY - r.top) / r.height - 0.5;
            if (mouse) {
              this.host.style.setProperty('--rx', `${(-y * 10).toFixed(2)}deg`);
              this.host.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`);
            }
            this.host.style.setProperty('--gx', `${(50 - x * 90).toFixed(1)}%`);
            this.host.style.setProperty('--glow', '1');
          });
        };
        // The finger lifts (or the page takes the gesture for a scroll): the film fades on its own transition.
        // A move queued in the same frame would set --glow back to 1 after this: drop it first.
        const cancelFrame = () => { if (this.frame) { cancelAnimationFrame(this.frame); this.frame = 0; } };
        const lift = (e: PointerEvent) => {
          cancelFrame();
          if (e.pointerType !== 'mouse') this.host.style.removeProperty('--glow');
        };
        const leave = (e: PointerEvent) => {
          cancelFrame();
          if (e.pointerType === 'mouse') ['--rx', '--ry', '--gx', '--glow'].forEach(p => this.host.style.removeProperty(p));
          else lift(e);
        };
        const events = [['pointermove', move], ['pointerup', lift], ['pointercancel', lift], ['pointerleave', leave]] as const;
        events.forEach(([type, fn]) => this.host.addEventListener(type, fn));
        this.detach = () => events.forEach(([type, fn]) => this.host.removeEventListener(type, fn));
      });
    });
  }

  /** Touch drives the film only where there is one: a turned, collected foil card. */
  private filmByTouch(): boolean {
    return this.foil() && this.faceUp() && !this.missing();
  }

  ngOnDestroy(): void {
    this.detach?.();
    if (this.frame) cancelAnimationFrame(this.frame);
  }
}
