import { TestBed } from '@angular/core/testing';
import { AnalyticsService } from '../../core/analytics.service';
import { CollectionCard } from '../../core/collection-catalog';
import { CollectionZoomComponent, wrapIndex } from './collection-zoom.component';

const card = (i: number) => ({
  id: `m${i}`, memberId: `m${i}`, name: `名${i}`, roman: null, groups: [], color: null, colorName: null,
  photo: null, isCurrent: true, active: true, shareEligible: true,
}) as CollectionCard;

describe('wrapIndex (IDOL-029)', () => {
  it('wraps both ways around the pack', () => {
    expect(wrapIndex(0, -1, 5)).toBe(4);
    expect(wrapIndex(4, 1, 5)).toBe(0);
    expect(wrapIndex(2, 1, 5)).toBe(3);
    expect(wrapIndex(0, 1, 0)).toBe(0);
  });
});

describe('CollectionZoomComponent (IDOL-029)', () => {
  const setup = () => {
    const events: [string, unknown][] = [];
    TestBed.configureTestingModule({
      providers: [{ provide: AnalyticsService, useValue: { trackEvent: (e: string, p: unknown) => events.push([e, p]) } }],
    });
    const fixture = TestBed.createComponent(CollectionZoomComponent);
    fixture.componentRef.setInput('cards', [1, 2, 3, 4, 5].map(card));
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const el = fixture.nativeElement as HTMLElement;
    const opener = document.body.appendChild(document.createElement('button'));
    const dialog = el.querySelector('dialog')!;
    const text = (sel: string) => el.querySelector(sel)?.textContent?.trim();
    const key = (k: string) => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); fixture.detectChanges(); };
    return { fixture, el, dialog, opener, text, key, events };
  };

  it('opens on the tapped card, cycles with the arrow keys, says where it is once', async () => {
    const { fixture, dialog, opener, text, key } = setup();
    fixture.componentInstance.show(2, opener);
    fixture.detectChanges();
    await Promise.resolve();
    expect(dialog.open).toBeTrue();
    expect(text('.zm__where')).toContain('3 / 5');
    expect(text('.zm__name')).toBe('名3');
    expect(document.activeElement?.classList).toContain('zm__close');
    key('ArrowRight'); key('ArrowRight'); key('ArrowRight');
    expect(text('.zm__name')).toBe('名1');
    expect(text('.cx-sr')).toBe('第 1 張，共 5 張，名1');
    key('ArrowLeft');
    expect(text('.zm__name')).toBe('名5');
    fixture.destroy();
  });

  it('closes back to the card that opened it', async () => {
    const { fixture, dialog, opener } = setup();
    fixture.componentInstance.show(0, opener);
    fixture.detectChanges();
    fixture.componentInstance.close();
    await new Promise(r => setTimeout(r, 200));
    expect(dialog.open).toBeFalse();
    expect(document.activeElement).toBe(opener);
    fixture.destroy();
  });

  it('a cancelled share sheet keeps the same card; no share sheet copies the link', async () => {
    const { fixture, el, opener, text, events } = setup();
    const nav = navigator as Navigator & { share?: unknown };
    const original = nav.share;
    let shared = 0;
    fixture.componentInstance.shared.subscribe(() => shared++);
    fixture.componentInstance.show(1, opener);
    fixture.detectChanges();
    try {
      Object.defineProperty(navigator, 'share', { configurable: true, value: () => Promise.reject(new DOMException('x', 'AbortError')) });
      (el.querySelector('.zm__share') as HTMLButtonElement).click();
      await new Promise(r => setTimeout(r));
      fixture.detectChanges();
      expect(text('.zm__name')).toBe('名2');
      expect(text('.zm__status')).toBe('');

      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      const copy = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
      (el.querySelector('.zm__share') as HTMLButtonElement).click();
      await new Promise(r => setTimeout(r));
      fixture.detectChanges();
      expect(copy).toHaveBeenCalledWith('https://idolmaps.com/gacha');
      expect(text('.zm__status')).toBe('已複製連結');
      expect(shared).toBe(2);
      expect(events.map(([, p]) => (p as { share_method: string }).share_method)).toEqual(['web_share_link', 'copy_link']);
    } finally {
      Object.defineProperty(navigator, 'share', { configurable: true, value: original });
    }
    fixture.destroy();
  });
});
