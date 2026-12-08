import { TestBed } from '@angular/core/testing';
import { CollectionCard } from '../../core/collection-catalog';
import { CollectionCardComponent, RETRY_MS } from './collection-card.component';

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

  describe('touch drives the film', () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
    const touch = (el: HTMLElement, type: string, fx: number, pointerType = 'touch') => {
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerType, pointerId: 7, isPrimary: true, clientX: r.left + r.width * fx, clientY: r.top + r.height * 0.85,
      }));
    };
    const style = (el: HTMLElement) => ({ glow: el.style.getPropertyValue('--glow'), gx: el.style.getPropertyValue('--gx'), ry: el.style.getPropertyValue('--ry') });

    it('lights the film where the finger is on a turned foil card, without tilting, and fades on lift', async () => {
      const { fixture, el } = create({ foil: true, faceUp: true });
      el.style.width = '250px';
      touch(el, 'pointerdown', 0.2);
      touch(el, 'pointermove', 0.2);
      await frame();
      expect(style(el)).toEqual({ glow: '1', gx: '77.0%', ry: '' });
      touch(el, 'pointermove', 0.8);
      await frame();
      expect(style(el).gx).toBe('23.0%');
      touch(el, 'pointerup', 0.8);
      expect(style(el).glow).toBe('');
      fixture.destroy();
    });

    it('stays out when the finger lifts in the same frame as its last move', async () => {
      const { fixture, el } = create({ foil: true, faceUp: true });
      el.style.width = '250px';
      touch(el, 'pointermove', 0.3);
      touch(el, 'pointerup', 0.3);
      await frame();
      expect(style(el).glow).toBe('');
      fixture.destroy();
    });

    it('stays out when the mouse leaves in the same frame as its last move', async () => {
      if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return pending('no hover pointer here');
      const { fixture, el } = create({ foil: true, faceUp: true, tilt: true });
      el.style.width = '250px';
      touch(el, 'pointermove', 0.3, 'mouse');
      await frame();
      expect(style(el).glow).toBe('1');
      touch(el, 'pointermove', 0.6, 'mouse');
      touch(el, 'pointerleave', 0.6, 'mouse');
      await frame();
      expect(style(el)).toEqual({ glow: '', gx: '', ry: '' });
      fixture.destroy();
    });

    it('fades when the page takes the gesture for a scroll', async () => {
      const { fixture, el } = create({ foil: true, faceUp: true });
      el.style.width = '250px';
      touch(el, 'pointermove', 0.5);
      await frame();
      expect(style(el).glow).toBe('1');
      touch(el, 'pointercancel', 0.5);
      expect(style(el).glow).toBe('');
      fixture.destroy();
    });

    it('does nothing face down, on a missing card, or without foil', async () => {
      for (const inputs of [{ foil: true, faceUp: false }, { foil: true, missing: true }, { foil: false }]) {
        const { fixture, el } = create(inputs);
        el.style.width = '250px';
        touch(el, 'pointermove', 0.5);
        await frame();
        expect(style(el).glow).withContext(JSON.stringify(inputs)).toBe('');
        fixture.destroy();
      }
    });

    it('lets vertical scrolling through but keeps sideways drags on a turned foil card', () => {
      const { fixture, card } = create({ foil: true, faceUp: true });
      expect(getComputedStyle(card).touchAction).toBe('pan-y pinch-zoom');
      fixture.destroy();
    });
  });
});

describe('CollectionCardComponent photo loading (IDOL-028)', () => {
  const PHOTO = 'https://x.supabase.co/storage/v1/object/public/member-photos/ig/a.jpg';
  const create = () => {
    const fixture = TestBed.createComponent(CollectionCardComponent);
    fixture.componentRef.setInput('card', { ...CARD, photo: PHOTO });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, img: () => el.querySelector('.photo img') as HTMLImageElement | null };
  };

  it('shows the print under the photo until it loads', () => {
    const { fixture, el, img } = create();
    expect(el.querySelector('.photo')!.classList).toContain('is-loading');
    expect(el.querySelector('.photo__empty')).not.toBeNull();
    img()!.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(el.querySelector('.photo')!.classList).not.toContain('is-loading');
    expect(el.querySelector('.photo__empty')).toBeNull();
  });

  it('asks again after each failure, then keeps the print', () => {
    jasmine.clock().install();
    try {
      const { fixture, el, img } = create();
      const first = img()!.getAttribute('src')!;
      for (const [n, ms] of RETRY_MS.entries()) {
        img()!.dispatchEvent(new Event('error'));
        jasmine.clock().tick(ms);
        fixture.detectChanges();
        expect(img()!.getAttribute('src')).toBe(`${first}#retry${n + 1}`);
      }
      img()!.dispatchEvent(new Event('error'));
      fixture.detectChanges();
      expect(img()).toBeNull();
      expect(el.querySelector('.photo')!.classList).not.toContain('is-loading');
      expect(el.querySelector('.photo__empty span')!.textContent).toBe('IDOLMAPS COLLECTION');
    } finally {
      jasmine.clock().uninstall();
    }
  });
});

describe('CollectionCardComponent back (IDOL-036)', () => {
  it('shows the pearl back, served at its full 560 × 868 size', async () => {
    const fixture = TestBed.createComponent(CollectionCardComponent);
    fixture.componentRef.setInput('card', CARD);
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const url = getComputedStyle((fixture.nativeElement as HTMLElement).querySelector('.back')!).backgroundImage.match(/url\("?([^")]+)/)![1];
    expect(url).toContain('/collection/card-back-r2.webp');
    const img = new Image();
    img.src = url;
    await img.decode();
    expect([img.naturalWidth, img.naturalHeight]).toEqual([560, 868]);
    fixture.destroy();
  });

  it('lights the waiting back in pearl white, blended soft-light, not a flat amber wash', () => {
    const fixture = TestBed.createComponent(CollectionCardComponent);
    fixture.componentRef.setInput('card', CARD);
    fixture.componentRef.setInput('idle', true);
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const after = getComputedStyle((fixture.nativeElement as HTMLElement).querySelector('.back')!, '::after');
    expect(after.mixBlendMode).toBe('soft-light');
    expect(after.backgroundImage).toContain('rgb(255, 248, 251)');
    fixture.destroy();
  });
});
