import { TestBed } from '@angular/core/testing';
import { SupabaseService } from './supabase.service';
import { CollectionCatalogService, fetchAllPages } from './collection-catalog.service';

describe('CollectionCatalogService', () => {
  const setup = (rpc: jasmine.Spy, from: jasmine.Spy = jasmine.createSpy('from')) => {
    TestBed.configureTestingModule({
      providers: [CollectionCatalogService, { provide: SupabaseService, useValue: { client: { rpc, from } } }],
    });
    return TestBed.inject(CollectionCatalogService);
  };

  it('in RPC mode, a failed edge and a failed RPC fail the load instead of falling back to all-active', async () => {
    spyOn(window, 'fetch').and.resolveTo(new Response('nope', { status: 502 }));
    const rpc = jasmine.createSpy('rpc').and.resolveTo({ data: null, error: { message: 'boom' } });
    const from = jasmine.createSpy('from');
    const service = setup(rpc, from);
    service.live = true;

    await expectAsync(service.load()).toBeRejected();
    expect(rpc).toHaveBeenCalledOnceWith('get_collection_cards');
    expect(rpc).not.toHaveBeenCalledWith('get_sukigao_candidates');
    // Only the disbanded-group history read (IDOL-050), never the fallback's tables.
    expect(from.calls.allArgs()).toEqual([['history']]);
  });
});

describe('fetchAllPages', () => {
  const pager = (total: number, cap: number) => jasmine.createSpy('page').and.callFake(async (from: number, to: number) => {
    const end = Math.min(total, to + 1, from + cap);
    return { data: Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i), error: null };
  });

  it('reads past the 1000-row cap', async () => {
    const page = pager(2345, 1000);
    const rows = await fetchAllPages<number>(page);
    expect(rows.length).toBe(2345);
    expect(new Set(rows).size).toBe(2345);
  });

  it('is not cut short when the server cap is smaller than the page size', async () => {
    const rows = await fetchAllPages<number>(pager(1234, 500), 1000);
    expect(rows.length).toBe(1234);
  });

  it('throws on a page error', async () => {
    const page = jasmine.createSpy('page').and.resolveTo({ data: null, error: new Error('x') });
    await expectAsync(fetchAllPages(page)).toBeRejected();
  });
});
