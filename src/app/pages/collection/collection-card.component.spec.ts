import { TestBed } from '@angular/core/testing';
import { CollectionCard } from '../../core/collection-catalog';
import { CollectionCardComponent } from './collection-card.component';

const CARD = {
  id: 'm1', memberId: 'm1', name: '天鳩 姬愛', roman: 'Tenkyuu Kyua', groups: [{ id: 'g1', name: 'ZETTA' }],
  color: '#f21c1c', colorName: '熱血紅', photo: null, isCurrent: true, active: true, shareEligible: true,
} satisfies CollectionCard;

describe('CollectionCardComponent foil (IDOL-026)', () => {
  const create = (inputs: Record<string, unknown>) => {
    const fixture = TestBed.createComponent(CollectionCardComponent);
    fixture.componentRef.setInput('card', CARD);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, card: el.querySelector('.card') as HTMLElement };
  };

  it('stamps the name, rings the edge, lays the film and golds the NEW label on a turned face', () => {
    const { fixture, el, card } = create({ foil: true, faceUp: true, isNew: true });
    expect(card.hasAttribute('data-foil')).toBeTrue();
    expect(el.querySelector('.name .ink')!.textContent).toBe('天鳩 姬愛');
    expect(el.querySelector('.sheen .film')).not.toBeNull();
    expect(el.querySelector('.sheen .edge')).not.toBeNull();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      expect(getComputedStyle(el.querySelector('.ink')!).animationName).toMatch(/stamp$/);
      expect(getComputedStyle(el.querySelector('.new')!).animationName).toMatch(/new-in, .*label-pass$/);
    }
    fixture.destroy();
  });

  it('keeps the film out of the top 57 % of the card', () => {
    const { fixture, el } = create({ foil: true, faceUp: true });
    const film = getComputedStyle(el.querySelector('.film')!);
    expect(film.maskImage || film.getPropertyValue('-webkit-mask-image')).toContain('57%');
    fixture.destroy();
  });

  it('stays plain face down, on a missing card, and without the foil input', () => {
    for (const inputs of [{ foil: true, faceUp: false }, { foil: true, missing: true }, { foil: false }]) {
      const { fixture, el, card } = create(inputs);
      expect(card.hasAttribute('data-foil')).withContext(JSON.stringify(inputs)).toBeFalse();
      if (!(inputs as { foil: boolean }).foil) expect(el.querySelector('.film')).toBeNull();
      fixture.destroy();
    }
  });
});
