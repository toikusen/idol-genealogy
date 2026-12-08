import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { buildCatalog, Catalog, CollectionCard } from '../../core/collection-catalog';
import { CollectionCatalogService } from '../../core/collection-catalog.service';
import { COLLECTION_ENTRY_ENABLED, CollectionEntryComponent, trackGachaEntry } from './collection-entry.component';

const G1 = '00000000-0000-4000-8000-0000000000a1';
const G2 = '00000000-0000-4000-8000-0000000000a2';
const card = (id: string, groupId: string, photo: string | null): CollectionCard => ({
  id, memberId: id, name: id, roman: null, groups: [{ id: groupId, name: groupId }], color: null, colorName: null,
  photo, isCurrent: true, active: true, shareEligible: true,
});
// G1 has someone to draw; G2's only member has no photo, so its pack is empty.
const CATALOG = buildCatalog([
  card('00000000-0000-4000-8000-000000000001', G1, 'https://x/1.jpg'),
  card('00000000-0000-4000-8000-000000000002', G2, null),
], 'rpc');

@Component({ standalone: true, template: '' })
class BlankComponent {}

describe('CollectionEntryComponent (IDOL-041)', () => {
  const setup = (load: () => Promise<Catalog>) => {
    const events: [string, unknown][] = [];
    TestBed.configureTestingModule({
      imports: [CollectionEntryComponent],
      providers: [
        provideRouter([{ path: '**', component: BlankComponent }]),
        { provide: AnalyticsService, useValue: { trackEvent: (e: string, p: unknown) => events.push([e, p]) } },
        { provide: CollectionCatalogService, useValue: { load } },
      ],
    });
    const render = async (page: 'member' | 'group', groupId: string | null, enabled = true) => {
      const fixture = await mount(page, groupId, enabled);
      return fixture.nativeElement as HTMLElement;
    };
    const mount = async (page: 'member' | 'group', groupId: string | null, enabled = true) => {
      const fixture = TestBed.createComponent(CollectionEntryComponent);
      (fixture.componentInstance as unknown as { enabled: boolean }).enabled = enabled;
      fixture.componentRef.setInput('page', page);
      fixture.componentRef.setInput('groupId', groupId);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture;
    };
    return { events, render, mount };
  };

  it('is switched off: the owner closed every entry into COLLECTION (IDOL-047)', () => {
    expect(COLLECTION_ENTRY_ENABLED).toBeFalse();
  });

  it('group page: links that group\'s pack once the catalogue says it has someone to draw', async () => {
    const { render } = setup(() => Promise.resolve(CATALOG));
    expect((await render('group', G1)).querySelector('a')?.getAttribute('href')).toBe(`/gacha?group=${G1}`);
  });

  it('group page: no entry when nobody in the group can be drawn, or the catalogue fails', async () => {
    expect((await setup(() => Promise.resolve(CATALOG)).render('group', G2)).querySelector('a')).toBeNull();
    TestBed.resetTestingModule();
    expect((await setup(() => Promise.reject(new Error('down'))).render('group', G1)).querySelector('a')).toBeNull();
  });

  it('member page: the current group\'s pack, ALL IDOLS for a solo member, without loading the catalogue', async () => {
    const load = jasmine.createSpy('load').and.returnValue(Promise.resolve(CATALOG));
    const { render } = setup(load);
    const inGroup = await render('member', G1);
    expect(inGroup.querySelector('a')?.getAttribute('href')).toBe(`/gacha?group=${G1}`);
    expect(inGroup.textContent).toContain('開偶像卡包');
    expect(inGroup.textContent).not.toContain('Group');
    const solo = await render('member', null);
    expect(solo.querySelector('a')?.getAttribute('href')).toBe('/gacha');
    expect(solo.textContent).toContain('開全偶像卡包');
    expect(load).not.toHaveBeenCalled();
  });

  it('group page: a late failure for the previous group does not hide the new group\'s entry', async () => {
    let failOld!: (e: Error) => void;
    const loads = [new Promise<Catalog>((_, reject) => (failOld = reject)), Promise.resolve(CATALOG)];
    const { mount } = setup(() => loads.shift()!);
    const fixture = await mount('group', G2);
    fixture.componentRef.setInput('groupId', G1);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    failOld(new Error('stale'));
    await new Promise(r => setTimeout(r));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('a')?.getAttribute('href')).toBe(`/gacha?group=${G1}`);
  });

  it('renders nothing while the switch is off', async () => {
    const { render } = setup(() => Promise.resolve(CATALOG));
    expect((await render('member', G1, false)).querySelector('a')).toBeNull();
  });

  it('a tap sends gacha_entry_click with the page as source, no ids', async () => {
    const { render, events } = setup(() => Promise.resolve(CATALOG));
    (await render('group', G1)).querySelector('a')!.dispatchEvent(new MouseEvent('click', { cancelable: true }));
    (await render('member', null)).querySelector('a')!.dispatchEvent(new MouseEvent('click', { cancelable: true }));
    expect(events).toEqual([['gacha_entry_click', { source: 'group' }], ['gacha_entry_click', { source: 'member' }]]);
  });

  it('trackGachaEntry sends only the source', () => {
    const events: unknown[][] = [];
    trackGachaEntry({ trackEvent: (...a: unknown[]) => events.push(a) }, 'home_banner');
    expect(events).toEqual([['gacha_entry_click', { source: 'home_banner' }]]);
  });
});
