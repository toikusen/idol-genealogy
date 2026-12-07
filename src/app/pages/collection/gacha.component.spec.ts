import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { CollectionCatalogService } from '../../core/collection-catalog.service';
import { CollectionStorageService } from '../../core/collection-storage.service';
import { SeoService } from '../../core/seo.service';
import { GachaComponent, sharePathFor } from './gacha.component';

describe('sharePathFor', () => {
  it('links the pack that was opened, not whatever the address bar says later', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(sharePathFor('all')).toBe('/gacha');
    expect(sharePathFor(id)).toBe(`/gacha?group=${id}`);
  });
});

describe('GachaComponent SEO', () => {
  it('keeps /gacha out of search: noindex set after setPage', () => {
    const calls: string[] = [];
    const seo = {
      setPage: (_t: string, _d: string, path: string) => calls.push(`setPage ${path}`),
      setRobotsNoIndex: (noIndex: boolean) => calls.push(`noindex ${noIndex}`),
    };
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: SeoService, useValue: seo },
        { provide: CollectionCatalogService, useValue: {} },
        { provide: CollectionStorageService, useValue: {} },
        { provide: AnalyticsService, useValue: { trackEvent: () => {} } },
      ],
    });
    TestBed.createComponent(GachaComponent);
    expect(calls).toEqual(['setPage /gacha', 'noindex true']);
  });
});

describe('GachaComponent funnel exit (IDOL-029)', () => {
  it('✕ on the results is pack_next_click destination close, still once per pack', () => {
    const events: [string, unknown][] = [];
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: {} },
        { provide: CollectionStorageService, useValue: {} },
        { provide: AnalyticsService, useValue: { trackEvent: (e: string, p: unknown) => events.push([e, p]) } },
      ],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = TestBed.createComponent(GachaComponent).componentInstance as any;
    c.funnel.start('d1');
    c.flow.set({ phase: 'results', cards: ['a'], revealed: [true] });
    c.close();
    c.flow.set({ phase: 'results', cards: ['a'], revealed: [true] });
    c.trackNext('collection');
    expect(events).toEqual([['pack_next_click', { destination: 'close', pack_type: 'all' }]]);
  });
});
