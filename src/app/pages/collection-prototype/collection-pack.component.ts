import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from '@angular/core';

export type PackVariant = 'all' | 'group';
/** sealed → torn (seal off, mouth open) → risen (cards pushed out of the mouth). */
export type PackStage = 'sealed' | 'torn' | 'risen';

const PETALS = `<circle cx="0" cy="-19" r="16.5"/><circle cx="18.07" cy="-5.87" r="16.5"/>
  <circle cx="11.17" cy="15.37" r="16.5"/><circle cx="-11.17" cy="15.37" r="16.5"/><circle cx="-18.07" cy="-5.87" r="16.5"/>`;

/**
 * The pack is three sheets: a back wall, the front pouch, and the seal strip
 * above the tear line. Opening lifts the seal off and pushes a stack of card
 * backs out of the mouth, between the two walls.
 */
@Component({
  selector: 'app-collection-pack',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './collection-pack.component.css',
  template: `
    <div class="pack" [attr.data-variant]="variant()" [attr.data-stage]="stage()">
      <div class="wall"></div>
      <div class="stack" #stack aria-hidden="true">
        <i></i><i></i><i><img src="/collection/idolmaps-symbol.svg" alt=""></i>
      </div>
      <div class="front">
        <div class="print">
          <div class="print__top"><span>IDOLMAPS PRESENTS</span><span>{{ count() }} CARDS</span></div>
          <svg class="print__flower" viewBox="-50 -50 100 100" aria-hidden="true">
            <g>${PETALS}</g><circle class="core" r="4.4"/>
          </svg>
          @if (variant() === 'all') {
            <img class="print__logo" src="/collection/idolmaps-horizontal.svg" alt="Idol Maps" width="744" height="256">
          } @else {
            <p class="print__group">{{ title() }}</p>
          }
          <p class="print__collection">COLLECTION</p>
          <p class="print__label">{{ variant() === 'all' ? 'ALL IDOLS' : 'GROUP PACK' }}</p>
          <p class="print__tagline">引くたびに、新しい推しに出会える。</p>
          <p class="print__side">アイドルマップス コレクション</p>
        </div>
        <div class="crimp crimp--bottom"></div>
        <div class="foil"></div>
      </div>
      <div class="seal">
        <div class="crimp"></div>
        <span class="seal__cut">OPEN</span>
        <div class="foil"></div>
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

  private readonly stackRef = viewChild.required<ElementRef<HTMLElement>>('stack');

  /** Where the stack of card backs sits right now, for handing the cards over to the reveal. */
  stackRect(): DOMRect {
    const top = this.stackRef().nativeElement.lastElementChild as HTMLElement;
    return top.getBoundingClientRect();
  }
}
