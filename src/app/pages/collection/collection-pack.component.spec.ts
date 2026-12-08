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

  it('lifts the torn flap more as the tear goes on, up to 7°; reduced motion holds a fixed 4°', () => {
    expect(flapLift(0, false)).toBe(0);
    const at = [0.1, 0.4, 0.8, 1].map(p => flapLift(p, false));
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1]);
    expect(flapLift(0.4, false)).toBeGreaterThan(4);
    expect(flapLift(1, false)).toBe(7);
    expect(flapLift(0.1, true)).toBe(4);
    expect(flapLift(0.9, true)).toBe(4);
    expect(flapLift(0, true)).toBe(0);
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

  /** Pointer events on the pack, in pack-relative px (the pack is 250 px wide). */
  const pointer = (el: HTMLElement) => {
    const pack = el.querySelector('.pack')!;
    return (type: string, x: number, y: number, init: PointerEventInit = {}) => {
      const box = pack.getBoundingClientRect();
      pack.dispatchEvent(new PointerEvent(type, {
        bubbles: true, clientX: box.left + x, clientY: box.top + y, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, ...init,
      }));
    };
  };
  const progress = (el: HTMLElement) => Number((el.querySelector('.rip') as HTMLElement).dataset['progress'] ?? 0);
  /** A ready, tearable pack and its event helpers. CSS pouch: tear line 12 % down → 30 px, band to 30 + 35 = 65 px. */
  const ready = async (reduced = false) => {
    const fixture = create();
    fixture.componentRef.setInput('reduced', reduced);
    const el = fixture.nativeElement as HTMLElement;
    await until(() => !!el.querySelector('.grip'));
    let tears = 0;
    fixture.componentInstance.tear.subscribe(() => tears++);
    return { fixture, el, send: pointer(el), tears: () => tears };
  };
  /** Press at (x, y), move `dx` across in a few steps, and leave the pointer down. */
  const drag = (send: ReturnType<typeof pointer>, x: number, y: number, dx: number) => {
    send('pointerdown', x, y);
    for (let k = 1; k <= 5; k++) send('pointermove', x + (dx * k) / 5, y + 1);
  };

  it('does not tear on a tap: the seal wiggles and the scored line shows', async () => {
    const { fixture, el, send, tears } = await ready();
    send('pointerdown', 120, 40);
    send('pointerup', 120, 40);
    send('click', 120, 40);
    send('pointerdown', 120, 300);
    send('pointerup', 120, 300);
    send('click', 120, 300);
    expect(tears()).toBe(0);
    expect(progress(el)).toBe(0);
    expect(el.querySelector('.pack')!.classList).toContain('is-nudged');
    fixture.destroy();
  });

  it('tears from anywhere in the seal band, not from the pouch below it', async () => {
    const { fixture, el, send, tears } = await ready();
    drag(send, 200, 300, 120);
    expect(progress(el)).toBe(0);
    send('pointerup', 320, 300);
    drag(send, 120, 60, 80);
    expect(progress(el)).toBeGreaterThan(0.25);
    expect(tears()).toBe(0);
    fixture.destroy();
  });

  it('springs back when let go short of 50 %, and the click after the drag is not a tap', async () => {
    const { fixture, el, send, tears } = await ready(true);
    drag(send, 60, 30, 100);
    expect(progress(el)).toBeGreaterThan(0.35);
    send('pointerup', 160, 31);
    send('click', 160, 31);
    expect(progress(el)).toBe(0);
    expect(tears()).toBe(0);
    expect(el.querySelector('.pack')!.classList).not.toContain('is-nudged');
    fixture.destroy();
  });

  it('peels the flap from the rip\'s end: no sideways shift, no step at the hinge, the untorn strip untouched', async () => {
    const { fixture, el, send } = await ready();
    drag(send, 20, 30, 110);
    const p = progress(el);
    expect(p).toBeGreaterThan(0.4);
    const lifted = new DOMMatrix(getComputedStyle(el.querySelector('.win--lifted')!).transform);
    // skewY only: every point keeps its x (the top edge cannot swing past the hinge or out of the pack),
    // and with the origin on the tear line at the rip's end, that column does not move at all.
    expect([lifted.a, lifted.c, lifted.d]).toEqual([1, 0, 1]);
    expect(lifted.b).toBeCloseTo(Math.tan((flapLift(p, false) * Math.PI) / 180), 3);
    const win = el.querySelector('.win--lifted')!.getBoundingClientRect();
    const fixedBox = el.querySelector('.win:not(.win--lifted)')!.getBoundingClientRect();
    // The two windows meet at the rip's end; the fixed one is not lifted.
    expect(Math.abs(fixedBox.left - (win.right))).toBeLessThan(1);
    // The pouch below the line does not move, and the offsets are whole device pixels (no resampling).
    expect((el.querySelector('.body') as HTMLElement).style.transform).toBe('');
    const shift = new DOMMatrix(getComputedStyle(el.querySelector('.win:not(.win--lifted)')!).transform).e * devicePixelRatio;
    expect(shift).toBeCloseTo(Math.round(shift), 6);
    expect(fixedBox.top).toBeCloseTo((el.querySelector('.seal') as HTMLElement).getBoundingClientRect().top, 3);
    fixture.destroy();
  });

  it('keeps the flap joined to the untorn strip on every frame of the spring back', async () => {
    const { fixture, el, send } = await ready();
    const lifted = el.querySelector('.win--lifted')!;
    const fixed = el.querySelector('.win:not(.win--lifted)')!;
    expect(getComputedStyle(lifted).transitionDuration).toBe('0s');
    drag(send, 20, 30, 110);
    send('pointerup', 130, 31);
    const gaps: number[] = [];
    while (progress(el) > 0) {
      await new Promise(r => requestAnimationFrame(r));
      // skewY keeps x, so the flap's box ends exactly at its hinge.
      gaps.push(Math.abs(lifted.getBoundingClientRect().right - fixed.getBoundingClientRect().left));
    }
    expect(gaps.length).toBeGreaterThan(2);
    expect(Math.max(...gaps)).toBeLessThan(0.01);
    fixture.destroy();
  });

  it('springs back over time without reduced motion', async () => {
    const { fixture, el, send } = await ready();
    drag(send, 60, 30, 100);
    send('pointerup', 160, 31);
    await until(() => progress(el) === 0, 1000);
    expect(progress(el)).toBe(0);
    fixture.destroy();
  });

  it('tears once when let go past 50 %, either way', async () => {
    const { fixture, el, send, tears } = await ready(true);
    drag(send, 200, 30, -170);
    expect(progress(el)).toBeGreaterThan(0.5);
    send('pointerup', 30, 31);
    send('click', 30, 31);
    expect(tears()).toBe(1);
    fixture.destroy();
  });

  it('springs back when let go at exactly 50 % (the line is 242.5 px)', async () => {
    const { fixture, el, send, tears } = await ready(true);
    drag(send, 20, 30, 121.25);
    expect(progress(el)).toBe(0.5);
    send('pointerup', 141.25, 31);
    expect(progress(el)).toBe(0);
    expect(tears()).toBe(0);
    fixture.destroy();
  });

  it('locks past 50 %: dragging back does not close the rip, the release tears it and buzzes 12 ms', async () => {
    const buzz = spyOn(navigator, 'vibrate').and.returnValue(true);
    const { fixture, el, send, tears } = await ready(true);
    drag(send, 20, 30, 150);
    const locked = progress(el);
    expect(locked).toBeGreaterThan(0.5);
    for (const x of [120, 60, 0]) send('pointermove', x, 31);
    expect(progress(el)).toBe(locked);
    // Forward still goes on.
    send('pointermove', 190, 31);
    expect(progress(el)).toBeGreaterThan(locked);
    expect(buzz).not.toHaveBeenCalled();
    send('pointerup', 0, 31);
    expect(tears()).toBe(1);
    expect(buzz).toHaveBeenCalledOnceWith(12 as unknown as Iterable<number>);
    fixture.destroy();
  });

  it('draws no curled corner at the rip\'s end on the picture pack, only on the CSS pouch (IDOL-038)', async () => {
    const shown = (el: HTMLElement) => {
      const fold = getComputedStyle(el.querySelector('.fold')!);
      return fold.display !== 'none' && Number(fold.opacity) > 0;
    };
    const fixture = create(PACK_ARTS.fullart);
    const el = fixture.nativeElement as HTMLElement;
    await until(() => !!el.querySelector('.grip'));
    expect(el.querySelector('.pack')!.classList).toContain('has-image');
    drag(pointer(el), 50, 60, 60);
    expect(el.querySelector('.pack')!.classList).toContain('is-touched');
    expect(shown(el)).toBeFalse();
    fixture.destroy();

    const css = await ready();
    drag(css.send, 20, 30, 60);
    await new Promise(r => setTimeout(r, 200));
    expect(shown(css.el)).toBeTrue();
    css.fixture.destroy();
  });

  const opacity = (el: Element) => Number(getComputedStyle(el).opacity);
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

  it('keeps the scored line hidden for the first 2 s untouched; a tap shows it at once', async () => {
    const { fixture, el, send } = await ready();
    const score = el.querySelector('.score')!;
    expect(el.querySelector('.hint')).toBeNull();
    await sleep(500);
    expect(opacity(score)).toBe(0);
    send('pointerdown', 120, 300);
    send('pointerup', 120, 300);
    send('click', 120, 300);
    await sleep(500);
    expect(opacity(score)).toBe(1);
    fixture.destroy();
  });

  /** The CSS transition running on `el`, paused so the test, not the wall clock, decides how far it got. */
  const transition = (el: Element) => {
    const [fade] = el.getAnimations();
    expect(fade).withContext('a transition on ' + el.className).toBeDefined();
    fade.pause();
    return fade;
  };

  // Steps the fade by hand: sampling it with real sleeps raced the 100 ms transition on a busy runner.
  it('fades the scored line out over about 100 ms once a drag starts', async () => {
    const { fixture, el, send } = await ready();
    const score = el.querySelector('.score')!;
    send('click', 120, 300);
    expect(opacity(score)).toBe(1);
    drag(send, 20, 30, 40);
    expect(el.querySelector('.pack')!.classList).toContain('is-touched');
    const fade = transition(score);
    expect(fade.effect!.getComputedTiming().duration).toBe(100);
    fade.currentTime = 40;
    // Mid-fade: neither still full nor already gone.
    const mid = opacity(score);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    fade.finish();
    expect(opacity(score)).toBe(0);
    // Let go short: once shut, the line waits out its 2 s again (the tap's shortcut is spent).
    send('pointerup', 60, 31);
    expect(el.querySelector('.pack')!.classList).not.toContain('is-nudged');
    await until(() => !el.querySelector('.pack')!.classList.contains('is-touched'));
    const back = transition(score);
    expect(back.effect!.getTiming().delay).toBe(2000);
    back.currentTime = 1999;
    expect(opacity(score)).toBe(0);
    fixture.destroy();
  });

  describe('leaves no curled corner behind', () => {
    const foldShown = (el: HTMLElement) => {
      const fold = el.querySelector('.fold')!;
      fold.getAnimations().forEach(a => a.finish());
      const style = getComputedStyle(fold);
      return style.display !== 'none' && Number(style.opacity) > 0;
    };

    it('once the tear is done', async () => {
      const { fixture, el, send, tears } = await ready();
      drag(send, 20, 30, 150);
      expect(foldShown(el)).toBeTrue();
      send('pointerup', 170, 31);
      expect(tears()).toBe(1);
      await fixture.componentInstance.finishTear(new AbortController().signal);
      expect(foldShown(el)).toBeFalse();
      fixture.destroy();
    });

    it('after a pull that springs back', async () => {
      const { fixture, el, send } = await ready();
      drag(send, 20, 30, 80);
      expect(foldShown(el)).toBeTrue();
      send('pointerup', 100, 31);
      await until(() => progress(el) === 0 && !el.querySelector('.pack')!.classList.contains('is-touched'));
      expect(progress(el)).toBe(0);
      expect(foldShown(el)).toBeFalse();
      fixture.destroy();
    });
  });

  it('reduced motion shows the still scored line from the start, no 2 s wait', async () => {
    const { fixture, el } = await ready(true);
    fixture.detectChanges();
    await sleep(50);
    expect(opacity(el.querySelector('.score')!)).toBe(1);
    fixture.destroy();
  });

  it('reduced motion keeps the scores but drops the glint', async () => {
    const { fixture, el } = await ready(true);
    fixture.detectChanges();
    expect(el.querySelector('.pack')!.classList).toContain('is-reduced');
    expect(getComputedStyle(el.querySelector('.score__lit')!).display).toBe('none');
    expect(el.querySelector('.score')).not.toBeNull();
    fixture.destroy();
  });

  it('tears once the rip reaches the end, before the release', async () => {
    const { fixture, send, tears } = await ready(true);
    drag(send, 10, 30, 300);
    expect(tears()).toBe(1);
    send('pointerup', 310, 31);
    expect(tears()).toBe(1);
    fixture.destroy();
  });

  it('on pointercancel short of 50 % springs back, never tears', async () => {
    const { fixture, el, send, tears } = await ready(true);
    drag(send, 10, 30, 100);
    expect(progress(el)).toBeGreaterThan(0.35);
    expect(progress(el)).toBeLessThanOrEqual(0.5);
    send('pointercancel', 110, 31);
    send('pointerup', 110, 31);
    expect(tears()).toBe(0);
    expect(progress(el)).toBe(0);
    // A second finger is ignored; the first keeps pulling.
    drag(send, 10, 30, 40);
    send('pointermove', 240, 31, { pointerId: 2, isPrimary: false });
    send('pointerup', 240, 31, { pointerId: 2, isPrimary: false });
    expect(progress(el)).toBeLessThan(0.3);
    send('pointermove', 110, 31);
    expect(progress(el)).toBeGreaterThan(0.4);
    fixture.destroy();
  });

  it('on pointercancel past 50 % (locked) tears it, as a release would', async () => {
    const { fixture, el, send, tears } = await ready(true);
    drag(send, 10, 30, 180);
    const locked = progress(el);
    expect(locked).toBeGreaterThan(0.5);
    send('pointercancel', 190, 31);
    send('pointerup', 190, 31);
    expect(tears()).toBe(1);
    expect(progress(el)).toBe(locked);
    fixture.destroy();
  });

  it('takes no new press once the tear went out, before the parent opens it', async () => {
    const { fixture, el, send, tears } = await ready(true);
    drag(send, 10, 30, 180);
    send('pointerup', 190, 31);
    expect(tears()).toBe(1);
    drag(send, 10, 30, 300);
    send('pointerup', 310, 31);
    expect(tears()).toBe(1);
    expect(el.querySelector('.pack')!.classList).not.toContain('is-nudged');
    fixture.destroy();
  });

  it('tears on a new press even when the last one never got its pointerup', async () => {
    const { fixture, el, send } = await ready();
    // Pressed in the band, dragged sideways only 4 px (no tear yet), released somewhere else.
    send('pointerdown', 100, 40);
    send('pointermove', 104, 40);
    drag(send, 20, 40, 80);
    expect(progress(el)).toBeGreaterThan(0.2);
    fixture.destroy();
  });
});
