import { TestBed } from '@angular/core/testing';
import { AnalyticsService } from '../../core/analytics.service';
import { CollectionCard } from '../../core/collection-catalog';
import { By } from '@angular/platform-browser';
import { CollectionShareComponent } from './collection-share.component';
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
    /** Waits (up to 5 s) for the share sheet's image so its buttons are live. */
    const untilImage = async () => {
      const deadline = Date.now() + 5000;
      while (!el.querySelector('.sh__preview img') && Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 50));
        fixture.detectChanges();
      }
    };
    return { fixture, el, dialog, opener, text, key, events, untilImage };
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

  const button = (el: HTMLElement, label: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('.sh__btn')].find(b => b.textContent?.trim() === label)!;

  it('"share this card" opens the sheet with download and copy; the copied link opens that card (IDOL-042)', async () => {
    const { fixture, el, opener, text, events, untilImage } = setup();
    let shared = 0;
    fixture.componentInstance.shared.subscribe(() => shared++);
    fixture.componentInstance.show(1, opener);
    fixture.detectChanges();
    (el.querySelector('.zm__share') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(shared).toBe(1);
    expect((el.querySelector('dialog.sh') as HTMLDialogElement).open).toBeTrue();
    el.querySelector('.sh textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(text('.zm__name')).toBe('名2'); // typing in the sheet doesn't flip the card underneath
    await untilImage();

    const copy = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    button(el, '複製連結').click();
    await new Promise(r => setTimeout(r));
    fixture.detectChanges();
    expect(copy).toHaveBeenCalledOnceWith('https://idolmaps.com/collection?card=m2');
    expect(text('.sh__status')).toBe('已複製連結');

    const click = spyOn(HTMLAnchorElement.prototype, 'click');
    button(el, '下載圖片').click();
    const a = click.calls.mostRecent().object as HTMLAnchorElement;
    expect(a.download).toBe('idolmaps-card-m2-x.png');
    expect(a.href).toMatch(/^blob:/);
    // Opening the sheet is not a share; each share action inside it is, attributed to the pack zoom.
    const seen = events.filter(([e]) => e !== 'share_image_generate')
      .map(([e, p]) => [e, (p as { share_method?: string }).share_method, (p as { from?: string }).from]);
    expect(seen).toEqual([
      ['share_sheet_open', undefined, 'pack_zoom'],
      ['share_click', 'copy_link', 'pack_zoom'],
      ['share_click', 'save_image', 'pack_zoom'],
    ]);
    expect(events.find(([e]) => e === 'share_image_generate')?.[1]).toEqual(jasmine.objectContaining({ from: 'pack_zoom' }));
    fixture.destroy();
  });

  it('the share sheet gets the card image alone, so macOS 「拷貝」 pastes one picture (IDOL-042)', async () => {
    const { fixture, el, opener, untilImage } = setup();
    const nav = navigator as Navigator & { share?: unknown; canShare?: unknown };
    const original = { share: nav.share, canShare: nav.canShare };
    const share = jasmine.createSpy('share').and.resolveTo();
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    try {
      fixture.componentInstance.show(0, opener);
      fixture.detectChanges();
      (el.querySelector('.zm__share') as HTMLButtonElement).click();
      fixture.detectChanges();
      await untilImage();
      button(el, '分享圖片').click();
      await new Promise(r => setTimeout(r));
      expect(share).toHaveBeenCalledTimes(1);
      const data = share.calls.mostRecent().args[0] as ShareData;
      expect(Object.keys(data)).toEqual(['files']);
      expect(data.files!.length).toBe(1);
      expect(data.files![0].type).toBe('image/png');
    } finally {
      Object.defineProperty(navigator, 'share', { configurable: true, value: original.share });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: original.canShare });
    }
    fixture.destroy();
  });
});

describe('CollectionZoomComponent share card (migration 128)', () => {
  it("the share sheet gets shareCard(card): the pack's group colour never reaches the share image", () => {
    TestBed.configureTestingModule({ providers: [{ provide: AnalyticsService, useValue: { trackEvent: () => {} } }] });
    const fixture = TestBed.createComponent(CollectionZoomComponent);
    const shown = { ...card(1), color: '#33aa55', colorName: '緑' } as CollectionCard;
    const book = { ...card(1), color: '#dc6390', colorName: '梅粉' } as CollectionCard;
    fixture.componentRef.setInput('cards', [shown]);
    fixture.componentRef.setInput('shareCard', () => book);
    fixture.detectChanges();
    const sheet = fixture.debugElement.query(By.directive(CollectionShareComponent)).componentInstance as CollectionShareComponent;
    expect(sheet.cards()).toEqual([book]);
  });
});
