import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from '@angular/core';

export type PackVariant = 'all' | 'group';
/** sealed → torn (seal off, mouth open) → risen (cards pushed out of the mouth). */
export type PackStage = 'sealed' | 'torn' | 'risen';

/**
 * The pack is three sheets: a back wall, the front pouch, and the seal strip
 * above the tear line. Both packs are the same pouch: same foil, seals and
 * highlights; only the printed pack name and its label colour differ.
 * Opening lifts the seal off and pushes a stack of card
 * backs out of the mouth, between the two walls.
 */
@Component({
  selector: 'app-collection-pack',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './collection-pack.component.css',
  template: `
    <div class="pack" [attr.data-variant]="variant()" [attr.data-stage]="stage()" [attr.data-plate]="plate()">
      <div class="wall"></div>
      <div class="stack" #stack aria-hidden="true">
        <i></i><i></i><i><img src="/collection/idolmaps-symbol.svg" alt=""></i>
      </div>
      <div class="front">
        <div class="foil"></div>
        <div class="print">
          <div class="print__top"><span>OPEN</span><span>{{ count() }} CARDS</span></div>
          <div class="print__plate">
            @if (variant() === 'all' && plate() === 'foil') {
              <span class="print__mono" role="img" aria-label="Idol Maps"></span>
            } @else if (variant() === 'all') {
              <img src="/collection/idolmaps-horizontal.svg" alt="Idol Maps" width="744" height="256">
            } @else {
              <p>{{ title() }}</p>
            }
            @if (plate() === 'label') { <span class="print__micro">TAIWAN IDOL ARCHIVE · IDOLMAPS.COM</span> }
          </div>
          <p class="print__collection">COLLECTION</p>
          <p class="print__label">{{ variant() === 'all' ? 'ALL IDOLS' : 'GROUP PACK' }}</p>
          <p class="print__tagline">引くたびに、新しい推しに出会える。</p>
        </div>
        <div class="crimp crimp--bottom"></div>
        <div class="lip"></div>
      </div>
      <div class="seal">
        <div class="foil"></div>
        <div class="crimp"></div>
        <span class="seal__cut"></span>
      </div>
    </div>
  `,
})
export class CollectionPackComponent {
  readonly variant = input<PackVariant>('all');
  readonly stage = input<PackStage>('sealed');
  /** Group name, printed on the group pack. */
  readonly title = input('');
  readonly count = input(5);
  /**
   * r2 trial for the logo ground. tile: flat Blush block (r1). label: a printed, die-cut label.
   * foil: one-colour Stage Purple straight on the foil.
   */
  readonly plate = input<'tile' | 'label' | 'foil'>('tile');

  private readonly stackRef = viewChild.required<ElementRef<HTMLElement>>('stack');

  /** Where the stack of card backs sits right now, for handing the cards over to the reveal. */
  stackRect(): DOMRect {
    const top = this.stackRef().nativeElement.lastElementChild as HTMLElement;
    return top.getBoundingClientRect();
  }
}
