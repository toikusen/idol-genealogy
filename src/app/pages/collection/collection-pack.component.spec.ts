import { TestBed } from '@angular/core/testing';
import { CollectionPackComponent, flapLift, nameWidth, packCountLabel, PACK_ART, PackArt, PACK_ARTS, packNameSize, packSrcset } from './collection-pack.component';

describe('collection pack art', () => {
  it('uses the full-bleed pack, a closed and a torn picture per variant, with versioned names', () => {
    expect(PACK_ART).toBe(PACK_ARTS.fullart);
    for (const stems of [PACK_ART.base!, PACK_ART.open!]) {
      expect(Object.keys(stems).sort()).toEqual(['all', 'group']);
      for (const stem of Object.values(stems)) expect(stem).toMatch(/-r\d+$/);
    }
  });

  it('keeps the tear inside the pouch, measured on the 1250 × 2050 canvas', () => {
    expect(PACK_ART.height).toBe(164);
    expect(PACK_ART.tearY * 12.5).toBeCloseTo(367, 0);
    expect(PACK_ART.notchX).toBeLessThan(PACK_ART.endX);
    expect(PACK_ART.endX).toBeLessThanOrEqual(100);
  });

  it('lifts the torn flap more as the tear goes on, up to 7°; reduced motion only stands it off the line', () => {
    expect(flapLift(0, false)).toEqual({ deg: 0, rise: 0 });
    const at = [0.1, 0.4, 0.8, 1].map(p => flapLift(p, false));
    for (let i = 1; i < at.length; i++) expect(at[i].deg).toBeGreaterThan(at[i - 1].deg);
    expect(flapLift(0.4, false).deg).toBeGreaterThan(4);
    expect(flapLift(1, false)).toEqual({ deg: 7, rise: 1.2 });
    expect(flapLift(0.4, true)).toEqual({ deg: 0, rise: 2 });
    expect(flapLift(0, true).rise).toBe(0);
  });

  it('says how many cards the pack holds, singular for one', () => {
    expect(packCountLabel(1)).toBe('1 CARD');
    expect(packCountLabel(3)).toBe('3 CARDS');
    expect(packCountLabel(5)).toBe('5 CARDS');
  });

  it('serves 1x and 2x WebP', () => {
    expect(packSrcset('pack-all-r4')).toBe('/collection/pack/pack-all-r4.webp 1x, /collection/pack/pack-all-r4@2x.webp 2x');
  });

  it('sets the group name at 60 px and shrinks it 2 px at a time to fit 1020 px', () => {
    expect(packNameSize('AXIA')).toBe(60);
    // 12 full-width characters (the sample on the art) need 1020 / 12 = 85 → still 60.
    expect(packNameSize('月宵クレシェンテ偶像研究部')).toBe(60);
    for (const name of ['存在証明 NO FACE NO REaLiTY', 'とっても長いアイドルグループの名前がここに入ります', 'Very Long English Group Name Here']) {
      const size = packNameSize(name);
      expect(size % 2).toBe(0);
      expect(size).toBeGreaterThanOrEqual(28);
      if (size > 28) expect(size * nameWidth(name)).toBeLessThanOrEqual(1020);
    }
    expect(packNameSize('とっても長いアイドルグループの名前がここに入ります')).toBeLessThan(60);
  });
});

const until = async (check: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise(r => setTimeout(r, 25));
};

describe('CollectionPackComponent', () => {
  const create = (art: PackArt = PACK_ARTS.css, interactive = true) => {
    const fixture = TestBed.createComponent(CollectionPackComponent);
    fixture.componentRef.setInput('artwork', art);
    fixture.componentRef.setInput('interactive', interactive);
    fixture.autoDetectChanges();
    document.body.appendChild(fixture.nativeElement);
    (fixture.nativeElement as HTMLElement).style.width = '250px';
    return fixture;
  };

  it('falls back to the CSS pouch when the picture does not load, and only then takes a tear', async () => {
    const fixture = create({ ...PACK_ARTS.fullart, base: { all: 'pack-missing-r0', group: 'pack-missing-r0' } });
    const el = fixture.nativeElement as HTMLElement;
    // Not decoded yet: a blank pack must not be tearable.
    expect(el.querySelector('.grip')).toBeNull();
    await until(() => !!el.querySelector('.print'));
    expect(el.querySelector('.pack')!.classList.contains('has-image')).toBeFalse();
    expect(el.querySelector('.print')).not.toBeNull();
    expect(el.querySelector('picture')).toBeNull();
    expect(el.querySelector('.grip')).not.toBeNull();
    fixture.destroy();
  });

  it('sets the real card count on the picture pack, hidden from screen readers', () => {
    const fixture = create(PACK_ARTS.fullart, false);
    const el = fixture.nativeElement as HTMLElement;
    const count = () => el.querySelector('.pack-count')!;
    expect(count().textContent!.trim()).toBe('5 CARDS');
    expect(count().getAttribute('aria-hidden')).toBe('true');
    fixture.componentRef.setInput('count', 1);
    fixture.detectChanges();
    expect(count().textContent!.trim()).toBe('1 CARD');
    fixture.componentRef.setInput('variant', 'group');
    fixture.componentRef.setInput('count', 3);
    fixture.detectChanges();
    expect(count().textContent!.trim()).toBe('3 CARDS');
    // Below the tear line, on the pouch: it goes with the body, not the seal strip.
    expect(count().closest('.body')).not.toBeNull();
    fixture.destroy();
  });

  it('tears on a new press even when the last one never got its pointerup', async () => {
    const fixture = create();
    const el = fixture.nativeElement as HTMLElement;
    await until(() => !!el.querySelector('.grip'));
    const send = (target: Element, type: string, x: number, y: number) => target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0,
    }));
    const body = el.querySelector('.body')!;
    const box = body.getBoundingClientRect();
    // Pressed on the pack, dragged 20 px, released somewhere else: no pointerup reaches the pack.
    send(body, 'pointerdown', box.left + 100, box.top + 100);
    send(body, 'pointermove', box.left + 120, box.top + 100);

    const grip = el.querySelector('.grip')!.getBoundingClientRect();
    const x = grip.left + grip.width / 2;
    const y = grip.top + grip.height / 2;
    send(el.querySelector('.grip')!, 'pointerdown', x, y);
    send(el.querySelector('.grip')!, 'pointermove', x + 30, y);
    send(el.querySelector('.grip')!, 'pointermove', x + 80, y);
    expect(Number((el.querySelector('.rip') as HTMLElement).dataset['progress'])).toBeGreaterThan(0.2);
    fixture.destroy();
  });
});
