import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, NgZone,
  OnDestroy, signal,
} from '@angular/core';
import { readableOn } from '../../core/collection-color.utils';
import { SupabaseImgPipe } from '../../shared/supabase-img.pipe';

/** A: Editorial · B: Full bleed · C: Signature colour · D: Editorial × Photocard hybrid. */
export type CardDesign = 'A' | 'B' | 'C' | 'D';

export interface CollectionCard {
  id: string;
  name: string;
  roman: string | null;
  /** Group label as printed on the card; empty for solo members. */
  group: string;
  /** Normalised `#rrggbb`, or null when the member has no colour set. */
  color: string | null;
  colorName: string | null;
  photo: string | null;
}

/** Neutral stock for members without a colour: same print quality, no colour claim. */
const NO_COLOR = '#d9d3c7';

/** CJK glyphs count 1, everything else about half: a rough printed width. */
const printedWidth = (text: string) =>
  [...text].reduce((w, ch) => w + (/[⺀-鿿＀-￯]/.test(ch) ? 1 : 0.56), 0);

/**
 * mixed: circles stay circles, squares stay squares (r1).
 * circle: every photo behind the same circular mask.
 * zoom: circle sources enlarged to their inscribed square, so every photo is square.
 * extend: circle sources at full size, the corners filled with a blurred copy of the photo.
 */
export type PhotoFit = 'mixed' | 'circle' | 'zoom' | 'extend';

@Component({
  selector: 'app-collection-card',
  standalone: true,
  imports: [SupabaseImgPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './collection-card.component.css',
  template: `
    <div class="card" [class.is-up]="faceUp()" [class.is-tilt]="tilt()" [attr.data-design]="design()"
         [class.no-color]="!card().color" [class.no-roman]="hideRoman()" [attr.data-fit]="fit()"
         [style.--mc]="card().color ?? noColor" [style.--mc-ink]="ink()">
      <div class="tilt">
        <div class="inner">
          <div class="face back" aria-hidden="true">
            <div class="back__frame">
              <img class="back__mark" src="/collection/idolmaps-symbol.svg" alt="" width="256" height="256">
              <span class="back__label">COLLECTION</span>
            </div>
          </div>
          <div class="face front">
            <div class="photo" [class.is-disc]="disc()">
              @if (card().photo && !failed()) {
                @if (disc() && design() === 'D' && fit() === 'extend') {
                  <img class="photo__fill" [src]="card().photo | supabaseImg: photoWidth()" alt="" decoding="async" draggable="false">
                }
                <img [src]="card().photo | supabaseImg: photoWidth()" alt="" decoding="async" draggable="false"
                     (error)="failed.set(true)">
              } @else {
                <div class="photo__empty">
                  <svg viewBox="-50 -50 100 100" aria-hidden="true">
                    <g><circle cx="0" cy="-19" r="16.5"/><circle cx="18.07" cy="-5.87" r="16.5"/>
                    <circle cx="11.17" cy="15.37" r="16.5"/><circle cx="-11.17" cy="15.37" r="16.5"/>
                    <circle cx="-18.07" cy="-5.87" r="16.5"/></g>
                  </svg>
                  <span>PHOTO COMING SOON</span>
                </div>
              }
            </div>
            <div class="caption">
              <div class="nameline">
                <p class="name" [attr.data-size]="nameSize()" [attr.data-long]="longName() ? '' : null">{{ card().name }}</p>
                <span class="tone">
                  <i class="swatch"></i>
                  @if (card().colorName) { <span class="tone__name">{{ card().colorName }}</span> }
                </span>
              </div>
              @if (roman()) { <p class="roman">{{ roman() }}</p> }
              <div class="meta">
                <span class="group">{{ card().group || 'SOLO' }}</span>
                <span class="series">COLLECTION</span>
                <span class="tone tone--meta"><i class="swatch"></i><span class="tone__name">{{ toneLabel() }}</span></span>
              </div>
            </div>
            <div class="sheen"></div>
          </div>
        </div>
      </div>
      @if (isNew() && faceUp()) { <span class="new">NEW</span> }
    </div>
  `,
})
export class CollectionCardComponent implements OnDestroy {
  readonly card = input.required<CollectionCard>();
  readonly design = input<CardDesign>('D');
  readonly faceUp = input(true);
  readonly isNew = input(false);
  /** Pointer tilt + sheen. The same for every card; only where a pointer can hover. */
  readonly tilt = input(false);
  readonly photoWidth = input(480);
  /** D only (r2 trial): how circle-on-black and square sources are made to look like one set. */
  readonly fit = input<PhotoFit>('mixed');

  protected readonly noColor = NO_COLOR;
  protected readonly failed = signal(false);
  protected readonly ink = computed(() => readableOn(this.card().color ?? NO_COLOR));
  protected readonly nameSize = computed(() => {
    const width = printedWidth(this.card().name);
    return width <= 4 ? 'l' : width <= 6.5 ? 'm' : 's';
  });
  // ── D (main face) type rules, at the 250 px reference width: 222 px of caption ──
  /** Past ~10 full-width glyphs the name drops from 21 px to 18 px. */
  protected readonly longName = computed(() => printedWidth(this.card().name) > 10);
  /** A two-line name over a long group name: the reading moves to the detail view. */
  protected readonly hideRoman = computed(() =>
    printedWidth(this.card().name) > 12 && printedWidth(this.card().group) > 11);
  /** The dot is never the only cue: it always carries a word. */
  protected readonly toneLabel = computed(() => {
    const { color, colorName } = this.card();
    if (!color) return '未設定';
    return colorName ?? (color === '#ffffff' ? '白' : '');
  });
  /**
   * Photos uploaded through the site's cropper are circles on a black square
   * (206 of the 294 in the pool on 2026-12-03); faces A–C zoom in until the
   * black corners fall outside the frame; D keeps the whole circle on paper instead. Prototype heuristic: by storage folder.
   */
  protected readonly disc = computed(() => !!this.card().photo?.includes('/member-photos/members/'));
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
      if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
      // Outside the zone: pointermove must not trigger change detection.
      this.zone.runOutsideAngular(() => {
        const move = (e: PointerEvent) => {
          if (!this.tilt() || this.frame) return;
          this.frame = requestAnimationFrame(() => {
            this.frame = 0;
            const r = this.host.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width - 0.5;
            const y = (e.clientY - r.top) / r.height - 0.5;
            this.host.style.setProperty('--rx', `${(-y * 10).toFixed(2)}deg`);
            this.host.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`);
            this.host.style.setProperty('--gx', `${(50 - x * 90).toFixed(1)}%`);
            this.host.style.setProperty('--glow', '1');
          });
        };
        const leave = () => ['--rx', '--ry', '--gx', '--glow'].forEach(p => this.host.style.removeProperty(p));
        this.host.addEventListener('pointermove', move);
        this.host.addEventListener('pointerleave', leave);
        this.detach = () => {
          this.host.removeEventListener('pointermove', move);
          this.host.removeEventListener('pointerleave', leave);
        };
      });
    });
  }

  ngOnDestroy(): void {
    this.detach?.();
    if (this.frame) cancelAnimationFrame(this.frame);
  }
}
