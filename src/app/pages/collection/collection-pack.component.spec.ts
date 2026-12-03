import { TestBed } from '@angular/core/testing';
import { CollectionPackComponent, nameWidth, PACK_ART, PackArt, PACK_ARTS, packNameSize, packSrcset } from './collection-pack.component';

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

  it('serves 1x and 2x WebP', () => {
    expect(packSrcset('pack-all-r3')).toBe('/collection/pack/pack-all-r3.webp 1x, /collection/pack/pack-all-r3@2x.webp 2x');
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
