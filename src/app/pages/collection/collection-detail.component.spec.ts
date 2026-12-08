import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CollectionCard } from '../../core/collection-catalog';
import { CollectionDetailComponent } from './collection-detail.component';

const CARD = {
  id: 'm1', memberId: 'm1', name: '天鳩 姬愛', roman: 'Tenkyuu Kyua', groups: [{ id: 'g1', name: 'ZETTA' }],
  color: '#f21c1c', colorName: '熱血紅', photo: null, isCurrent: true, active: true, shareEligible: true,
} satisfies CollectionCard;
const ENTRY = { quantity: 1, firstCollectedAt: '2026-12-06T00:00:00Z', lastCollectedAt: '2026-12-06T00:00:00Z' };

describe('CollectionDetailComponent close-up foil (IDOL-026)', () => {
  const open = (entry: typeof ENTRY | null, missing?: boolean) => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    fixture.componentInstance.show(CARD, entry, missing);
    fixture.detectChanges();
    return { fixture, card: (fixture.nativeElement as HTMLElement).querySelector('.dt__card .card') as HTMLElement };
  };

  it('puts the foil, film and edge on a collected card in the close-up', () => {
    const { fixture, card } = open(ENTRY);
    expect(card.hasAttribute('data-foil')).toBeTrue();
    expect(card.querySelector('.sheen .film')).not.toBeNull();
    expect(card.querySelector('.name .ink')).not.toBeNull();
    fixture.componentInstance.close();
    fixture.destroy();
  });

  it('keeps a card not collected yet plain', () => {
    const { fixture, card } = open(null);
    expect(card.hasAttribute('data-foil')).toBeFalse();
    fixture.componentInstance.close();
    fixture.destroy();
  });

  it('a card that left the pool, not collected, opened from a link, is not shown as missing (IDOL-042)', () => {
    const { fixture, card } = open(null, false);
    expect(card.classList).not.toContain('is-missing');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('還沒遇到');
    fixture.componentInstance.close();
    fixture.destroy();
  });

  it('a pool card not collected yet is missing', () => {
    const { fixture, card } = open(null);
    expect(card.classList).toContain('is-missing');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('還沒遇到');
    fixture.componentInstance.close();
    fixture.destroy();
  });

  it('tells the page when it closes', async () => {
    const { fixture } = open(ENTRY);
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    const dialog = (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
    const fired = new Promise(r => dialog.addEventListener('close', r, { once: true })); // queued, not synchronous
    fixture.componentInstance.close();
    await fired;
    expect(closed).toBe(1);
    fixture.destroy();
  });
});
