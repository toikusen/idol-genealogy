import { TestBed } from '@angular/core/testing';
import { CollectionPackComponent, nameWidth, PACK_ART, PackArt, PACK_ARTS, packNameSize, packSrcset } from './collection-pack.component';

describe('collection pack art', () => {
  it('uses pack B, with its torn picture', () => {
    expect(PACK_ART).toBe(PACK_ARTS.lilac);
    expect(PACK_ART.base).toBe('pack-lilac-r2');
    expect(PACK_ART.open).toBe('pack-open-r2');
    expect(PACK_ARTS.pearl.open).toBeNull();
  });

  it('keeps the tear line inside the pouch, measured on the 1250 × 2050 canvas', () => {
    for (const art of [PACK_ARTS.lilac, PACK_ARTS.pearl]) {
      expect(art.height).toBe(164);
      expect(art.notchX).toBeLessThan(art.endX);
    }
    expect(PACK_ARTS.lilac.tearY * 12.5).toBeCloseTo(304, 0);
    expect(PACK_ARTS.pearl.tearY * 12.5).toBeCloseTo(307, 0);
  });

  it('serves 1x and 2x WebP', () => {
    expect(packSrcset('pack-lilac-r2')).toBe('/collection/pack/pack-lilac-r2.webp 1x, /collection/pack/pack-lilac-r2@2x.webp 2x');
  });

  it('sets short group names on one line at full size, shrinks, then wraps onto two lines', () => {
    expect(packNameSize('AXIA')).toEqual({ size: 17, lines: 1 });
    const mid = packNameSize('月宵◇クレシェンテ');
    expect(mid.lines).toBe(1);
    expect(mid.size).toBeLessThanOrEqual(17);
    expect(mid.size).toBeGreaterThanOrEqual(11);
    const long = packNameSize('とっても長いアイドルグループの名前がここに入りますプロジェクト');
    expect(long.lines).toBe(2);
    expect(long.size).toBeGreaterThanOrEqual(9);
    expect(long.size).toBeLessThanOrEqual(13);
    // Capitals are wide: a mixed name that would just fit by character count wraps instead (seen in WebKit).
    expect(packNameSize('存在証明 NO FACE NO REaLiTY').lines).toBe(2);
    for (const name of ['AXIA', '月宵◇クレシェンテ', 'Very Long English Group Name']) {
      const { size, lines } = packNameSize(name);
      if (lines === 1) expect(size * nameWidth(name)).toBeLessThanOrEqual(170.01);
    }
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
    const fixture = create({ ...PACK_ARTS.lilac, base: 'pack-missing-r0' });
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
    const rip = new DOMMatrix(getComputedStyle(el.querySelector('.rip')!).transform).a;
    expect(rip).toBeGreaterThan(0.2);
    fixture.destroy();
  });
});
