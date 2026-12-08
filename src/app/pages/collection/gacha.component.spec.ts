import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { CollectionCatalogService } from '../../core/collection-catalog.service';
import { CollectionStorageService } from '../../core/collection-storage.service';
import { SeoService } from '../../core/seo.service';
import { fakeSoundEnv } from './collection-sound.spec';
import { MOTION } from './collection-motion';
import { PackSound } from './collection-sound';
import { GachaComponent, untilted } from './gacha.component';

describe('untilted (IDOL-035)', () => {
  it('keeps the centre of a tilted box and takes its layout size', () => {
    const el = document.createElement('div');
    el.style.cssText = 'position: fixed; left: 100px; top: 50px; width: 200px; height: 328px; transform: rotate(-3deg)';
    document.body.append(el);
    const tilted = el.getBoundingClientRect();
    const r = untilted(el);
    el.remove();
    expect(tilted.width).toBeGreaterThan(210);
    expect(r.width).toBe(200);
    expect(r.height).toBe(328);
    expect(r.x + r.width / 2).toBeCloseTo(200, 1);
    expect(r.y + r.height / 2).toBeCloseTo(214, 1);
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

describe('GachaComponent sounds (IDOL-032)', () => {
  const card = (id: string) => ({
    id, memberId: id, name: id, roman: null, groups: [], color: null, colorName: null,
    photo: null, isCurrent: true, active: true, shareEligible: true,
  });
  const setup = (stored?: string) => {
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: {} },
        { provide: CollectionStorageService, useValue: {} },
        { provide: AnalyticsService, useValue: { trackEvent: () => {} } },
      ],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = TestBed.createComponent(GachaComponent).componentInstance as any;
    const fake = fakeSoundEnv({ stored });
    c.sound = new PackSound(fake.env);
    const ids = ['a', 'b', 'c'];
    c.catalog.set({ cards: new Map(ids.map(id => [id, card(id)])), pool: ids, groups: [], source: 'rpc' });
    c.newIds.set(new Set(['b']));
    c.motion.set({ ...MOTION.full, flipStagger: 0 });
    c.flow.set({ phase: 'reveal', cards: ids, revealed: [false, false, false] });
    return { c, plays: fake.plays, primes: fake.primes };
  };

  it('a card turning flips; only a NEW card adds the shimmer', () => {
    const { c, plays } = setup();
    c.reveal(0);
    expect(plays).toEqual(['flip.m4a']);
    c.reveal(1);
    expect(plays).toEqual(['flip.m4a', 'flip.m4a', 'new-card.m4a']);
    c.reveal(1); // already up: nothing
    expect(plays.length).toBe(3);
  });

  it('"flip all" is one fan, no flip per card', async () => {
    const { c, plays } = setup();
    await c.revealEverything();
    expect(plays).toEqual(['reveal-all.m4a']);
  });

  it('fast mode: "flip all" staggers the cards but still plays one fan', async () => {
    const { c, plays } = setup();
    c.motion.set(MOTION.fast);
    c.run = new AbortController();
    await c.revealEverything();
    expect(c.flow().revealed).toEqual([true, true, true]);
    expect(plays).toEqual(['reveal-all.m4a']);
    c.run.abort();
  });

  it('turned off: no sound anywhere', async () => {
    const { c, plays } = setup('off');
    c.reveal(1);
    await c.revealEverything();
    c.onTear = () => {};
    c.tearNow('button');
    expect(plays).toEqual([]);
  });

  it('the open click primes the tear muted (iOS unlock); the tear itself is heard', async () => {
    const { c, plays, primes } = setup();
    c.ready = () => false; // stop right after the prime: the draw itself needs the real services
    await c.open(5);
    expect(primes).toEqual(['tear.m4a']);
    expect(plays).toEqual([]);
    c.onTear = () => {};
    c.tearNow('drag');
    expect(plays).toEqual(['tear.m4a']);
  });

  it('turned off: the open click primes nothing', async () => {
    const { c, primes } = setup('off');
    c.ready = () => false;
    await c.open(1);
    expect(primes).toEqual([]);
  });

  it('tearing the pack plays the tear', () => {
    const { c, plays } = setup();
    c.onTear = () => {};
    c.tearNow('drag');
    expect(plays).toEqual(['tear.m4a']);
  });
});

describe('GachaComponent collection goals (IDOL-040)', () => {
  it('a pack that crosses a goal sends collection_goal_reached once per tier and keeps it for the results', () => {
    const events: [string, unknown][] = [];
    const ids = Array.from({ length: 30 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
    const own = (list: string[]) => Object.fromEntries(list.map(id => [id, { quantity: 1 }]));
    const after = own(ids.slice(0, 25));
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: {} },
        { provide: CollectionStorageService, useValue: { doc: () => ({ entries: after }) } },
        { provide: AnalyticsService, useValue: { trackEvent: (e: string, p: unknown) => events.push([e, p]) } },
      ],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = TestBed.createComponent(GachaComponent).componentInstance as any;
    c.catalog.set({ cards: new Map(), pool: ids, groups: [{ id: 'g', name: 'G', cardIds: ids.slice(0, 2) }, { id: 'h', name: 'H', cardIds: ids.slice(28) }], source: 'rpc' });
    events.length = 0;
    const reached = c.goalsFor(own(ids.slice(2, 22)));
    expect(reached).toEqual([{ goal: 'members', threshold: 25 }, { goal: 'groups', threshold: 1 }]);
    expect(events).toEqual([
      ['collection_goal_reached', { goal: 'members', threshold: 25 }],
      ['collection_goal_reached', { goal: 'groups', threshold: 1 }],
    ]);
  });
});

describe('GachaComponent way home (IDOL-041)', () => {
  it('links back to the Idol Maps home page from the header, ahead of the brand', () => {
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: { load: () => new Promise(() => {}) } },
        { provide: AnalyticsService, useValue: { trackEvent: () => {} } },
      ],
    });
    const fixture = TestBed.createComponent(GachaComponent);
    fixture.detectChanges();
    const head = (fixture.nativeElement as HTMLElement).querySelector('.cx-head')!;
    const home = head.querySelector<HTMLAnchorElement>('a.cx-home')!;
    expect(home.getAttribute('href')).toBe('/');
    expect(home.getAttribute('aria-label')).toBe('回 Idol Maps 首頁');
    expect(head.firstElementChild).toBe(home);
    fixture.destroy();
  });
});
