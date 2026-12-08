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
  const open = (entry: typeof ENTRY | null, missing?: boolean, card: CollectionCard = CARD) => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(CollectionDetailComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    fixture.componentInstance.show(card, entry, missing);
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

  it('a member of a disbanded group reads 已畢業 on the face, the group line and the note, with no group link (IDOL-049)', () => {
    const { fixture } = open(ENTRY, false, { ...CARD, groups: [], formerGroup: '解散團', isCurrent: false });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.dt__card .group')!.textContent!.trim()).toBe('解散團・已畢業');
    expect(el.querySelector('.dt__groups')!.textContent!.trim()).toBe('解散團・已畢業');
    expect([...el.querySelectorAll('.dt__meta')].map(p => p.textContent!).join()).toContain('已畢業');
    expect(el.textContent).not.toContain('已不在現役名單');
    expect(el.querySelector('a[href^="/group/"]')).toBeNull();
    fixture.componentInstance.close();
    fixture.destroy();
  });

  it('a member still active overseas reads 海外活動中, with no 已畢業 anywhere (IDOL-049 R1)', () => {
    const { fixture } = open(ENTRY, false, { ...CARD, groups: [], formerGroup: '海外團', overseasGroup: '海外團', isCurrent: false });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.dt__card .group')!.textContent!.trim()).toBe('海外團・海外活動中');
    expect(el.querySelector('.dt__groups')!.textContent!.trim()).toBe('海外團・海外活動中');
    expect([...el.querySelectorAll('.dt__meta')].map(p => p.textContent!).join()).toContain('海外活動中');
    expect(el.textContent).not.toContain('已畢業');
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
