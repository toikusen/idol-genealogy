import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { CollectionCatalogService } from '../../core/collection-catalog.service';
import { CollectionStorageService } from '../../core/collection-storage.service';
import { GachaPackLog, GachaUsageService } from '../../core/gacha-usage.service';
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
        { provide: GachaUsageService, useValue: { logPack: () => {} } },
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
        { provide: GachaUsageService, useValue: { logPack: () => {} } },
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
        { provide: GachaUsageService, useValue: { logPack: () => {} } },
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
    c.catalog.set({ cards: new Map(ids.map(id => [id, card(id)])), pool: ids, groups: [], disbanded: [], source: 'rpc' });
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

describe('GachaComponent collection goals and badges (IDOL-040, IDOL-043)', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
  const own = (list: string[]) => Object.fromEntries(list.map(id => [id, { quantity: 1 }]));
  const setup = () => {
    const events: [string, unknown][] = [];
    const after = own(ids.slice(0, 25));
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: GachaUsageService, useValue: { logPack: () => {} } },
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: { load: () => new Promise(() => {}) } },
        {
          provide: CollectionStorageService,
          useValue: { doc: () => ({ entries: after, settings: { fast: false } }), issue: () => null, count: () => 25, persistent: () => true },
        },
        { provide: AnalyticsService, useValue: { trackEvent: (e: string, p: unknown) => events.push([e, p]) } },
      ],
    });
    const fixture = TestBed.createComponent(GachaComponent);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = fixture.componentInstance as any;
    c.catalog.set({
      cards: new Map(), pool: ids, allPool: ids, source: 'rpc',
      groups: [{ id: 'g', name: 'G', cardIds: ids.slice(0, 2) }, { id: 'h', name: 'H', cardIds: ids.slice(28) }], disbanded: [],
    });
    events.length = 0;
    return { fixture, c, events };
  };

  it('a pack that crosses a goal sends collection_goal_reached once per tier, threshold as a string', () => {
    const { c, events } = setup();
    const reached = c.goalsFor(own(ids.slice(2, 22)));
    expect(reached.map((r: { goal: string; threshold: unknown; badge: { name: string } }) => [r.goal, r.threshold, r.badge.name]))
      .toEqual([['members', 25, '初次相遇'], ['groups', 1, '第一團']]);
    expect(events).toEqual([
      ['collection_goal_reached', { goal: 'members', threshold: '25' }],
      ['collection_goal_reached', { goal: 'groups', threshold: '1' }],
    ]);
  });

  it('the unlock dialog shows the badges one after another and closes on the last', async () => {
    const { fixture, c } = setup();
    c.reachedGoals.set(c.goalsFor(own(ids.slice(2, 22))));
    c.flow.set({ phase: 'results', cards: [], revealed: [] });
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('dialog.cx-badge') as HTMLDialogElement;
    const shown = c.showBadge(0);
    fixture.detectChanges();
    await shown;
    expect(dialog.open).toBeTrue();
    expect(dialog.querySelector('h2')?.textContent).toBe('初次相遇');
    expect(dialog.querySelector('.cx-badge__eyebrow')?.textContent).toContain('1 / 2');
    expect(dialog.querySelector('img')?.getAttribute('src')).toBe('/collection/badges/collect-members-25-r1.png');
    expect(dialog.querySelector('.cx-badge__ok')?.textContent?.trim()).toBe('下一個徽章');
    c.nextBadge();
    fixture.detectChanges();
    expect(dialog.querySelector('h2')?.textContent).toBe('第一團');
    expect(dialog.querySelector('.cx-badge__ok')?.textContent?.trim()).toBe('收下');
    c.nextBadge();
    dialog.dispatchEvent(new Event('close')); // Chrome queues the event; fire it now
    fixture.detectChanges();
    expect(dialog.open).toBeFalse();
    expect(c.badgeIndex()).toBe(-1);
  });

  it('waits for another open dialog (a zoomed card) to close before showing a badge', async () => {
    const { fixture, c } = setup();
    c.reachedGoals.set(c.goalsFor(own(ids.slice(2, 22))));
    c.flow.set({ phase: 'results', cards: [], revealed: [] });
    fixture.detectChanges();
    const other = document.body.appendChild(document.createElement('dialog'));
    other.showModal();
    const badge = fixture.nativeElement.querySelector('dialog.cx-badge') as HTMLDialogElement;
    await c.showBadge(0);
    fixture.detectChanges();
    expect(badge.open).toBeFalse();
    expect(c.badgeIndex()).toBe(-1);
    other.close();
    // The close event, a frame, then the badge's own frame.
    for (let t = 0; t < 50 && !badge.open; t++) {
      await new Promise(r => setTimeout(r, 20));
      fixture.detectChanges();
    }
    expect(badge.open).toBeTrue();
    expect(c.badgeIndex()).toBe(0);
    badge.close();
    other.remove();
  });

  it('no dialog once the results are gone', async () => {
    const { fixture, c } = setup();
    c.reachedGoals.set(c.goalsFor(own(ids.slice(2, 22))));
    fixture.detectChanges();
    await c.showBadge(0);
    expect((fixture.nativeElement.querySelector('dialog.cx-badge') as HTMLDialogElement).open).toBeFalse();
    expect(c.badgeIndex()).toBe(-1);
  });
});

describe('GachaComponent way home (IDOL-041, IDOL-044)', () => {
  const setup = (count = 0) => {
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: GachaUsageService, useValue: { logPack: () => {} } },
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: { load: () => new Promise(() => {}) } },
        {
          provide: CollectionStorageService,
          useValue: { doc: () => ({ entries: {}, settings: { fast: false } }), issue: () => null, count: () => count, persistent: () => true },
        },
        { provide: AnalyticsService, useValue: { trackEvent: () => {} } },
      ],
    });
    const fixture = TestBed.createComponent(GachaComponent);
    fixture.detectChanges();
    return { fixture, head: (fixture.nativeElement as HTMLElement).querySelector('.cx-head')! };
  };

  it('links back to the Idol Maps home page from the header, ahead of the brand: an arrow and 回首頁', () => {
    const { fixture, head } = setup();
    const home = head.querySelector<HTMLAnchorElement>('a.cx-home')!;
    expect(home.getAttribute('href')).toBe('/');
    expect(home.getAttribute('aria-label')).toBe('回首頁（Idol Maps）');
    // WCAG 2.5.3 label in name: the accessible name starts with the visible words.
    expect(home.getAttribute('aria-label')!.startsWith(home.textContent!.trim())).toBeTrue();
    expect(home.textContent!.trim()).toBe('回首頁');
    expect(home.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(head.firstElementChild).toBe(home);
    fixture.destroy();
  });

  for (const [count, digits] of [[0, '1'], [128, '3'], [123456, '5']] as const) {
    it(`tells the header 收藏冊・${count} has ${digits} digit(s) (capped at 5), so phones can fold the brand`, () => {
      const { fixture, head } = setup(count);
      expect(head.getAttribute('data-digits')).toBe(digits);
      fixture.destroy();
    });
  }
});

describe('GachaComponent 現役／包含畢業 scope (IDOL-046)', () => {
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const current = [uuid(1), uuid(2)];
  const all = [...current, uuid(3), uuid(4), uuid(5)];
  const catalog = {
    cards: new Map(), pool: current, allPool: all, groups: [{ id: uuid(900), name: 'G', cardIds: [uuid(1)] }],
    disbanded: [{ id: uuid(950), name: 'Gone', cardIds: [uuid(1), uuid(3), uuid(4), uuid(5), uuid(6)] }], source: 'rpc',
  };
  const setup = async (entries: Record<string, unknown> = {}) => {
    const events: [string, Record<string, unknown>][] = [];
    const commits: { packId: string; cardIds: string[] }[] = [];
    const logs: GachaPackLog[] = [];
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: GachaUsageService, useValue: { logPack: (l: GachaPackLog) => logs.push(l) } },
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: { load: () => Promise.resolve(catalog) } },
        {
          provide: CollectionStorageService,
          useValue: {
            doc: () => ({ entries, settings: { fast: true } }), issue: () => null, count: () => 0, persistent: () => true,
            commit: (r: { packId: string; cardIds: string[] }) => { commits.push(r); return { saved: true, newIds: r.cardIds, before: entries }; },
          },
        },
        { provide: AnalyticsService, useValue: { trackEvent: (e: string, p: Record<string, unknown>) => events.push([e, p]) } },
      ],
    });
    const fixture = TestBed.createComponent(GachaComponent);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = fixture.componentInstance as any;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, c, events, commits, logs, el: fixture.nativeElement as HTMLElement };
  };
  const opts = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.cx-seg [role=radio]')];

  it('starts at 現役成員 with both counts; 包含畢業 widens ALL IDOLS and shows the goals note', async () => {
    const { fixture, c, el } = await setup();
    expect(opts(el).map(b => b.textContent!.replace(/\s+/g, ''))).toEqual(['現役成員2位', '包含畢業5位']);
    expect(opts(el).map(b => b.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(c.activePool()).toEqual(current);
    expect(el.querySelector('.cx-scope__note')).toBeNull();
    opts(el)[1].click();
    fixture.detectChanges();
    expect(c.scope()).toBe('all');
    expect(c.activePool()).toEqual(all);
    expect(opts(el).map(b => b.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(el.querySelector('.cx-scope__note')?.textContent).toBe('畢業、海外活動中成員不算徽章進度，徽章會集得較慢。');
    expect(el.querySelector('.cx-pool')?.textContent).toContain('5 位成員');
    fixture.destroy();
  });

  it('the progress line counts current members in both scopes, graduated cards collected or not', async () => {
    // Owns one current card and two graduated ones.
    const { fixture, c, el } = await setup({ [uuid(1)]: { quantity: 1 }, [uuid(3)]: { quantity: 1 }, [uuid(4)]: { quantity: 2 } });
    const line = () => el.querySelector('.cx-pool')!.textContent!.replace(/\s+/g, ' ');
    expect(c.packProgress()).toEqual({ have: 1, total: 2 });
    expect(line()).toContain('1 / 2');
    opts(el)[1].click();
    fixture.detectChanges();
    expect(c.activePool()).toEqual(all);
    expect(c.packProgress()).toEqual({ have: 1, total: 2 });
    expect(line()).toContain('5 位成員');
    expect(line()).toContain('1 / 2');
    opts(el)[0].click();
    fixture.detectChanges();
    expect(c.packProgress()).toEqual({ have: 1, total: 2 });
    fixture.destroy();
  });

  it('the badge hint shows with 包含畢業 only, and goes when 現役 is picked again (IDOL-048)', async () => {
    const { fixture, el } = await setup();
    const hint = () => el.querySelector('.cx-scope__note')?.textContent ?? null;
    expect(hint()).toBeNull();
    opts(el)[1].click();
    fixture.detectChanges();
    expect(hint()).toContain('不算徽章進度');
    opts(el)[0].click();
    fixture.detectChanges();
    expect(hint()).toBeNull();
    fixture.destroy();
  });

  it('a group pack ignores the scope and hides the switch', async () => {
    const { fixture, c, el } = await setup();
    c.scope.set('all');
    c.groupId.set(uuid(900));
    c.packKind.set('group');
    fixture.detectChanges();
    expect(c.activePool()).toEqual([uuid(1)]);
    expect(el.querySelector('.cx-seg')).toBeNull();
    fixture.destroy();
  });

  it('pack_open and pack_open_success carry the scope; a group pack reports current', async () => {
    const { fixture, c, events, commits } = await setup();
    c.scope.set('all');
    void c.open(5);
    expect(commits[0].packId).toBe('all');
    expect(commits[0].cardIds.every((id: string) => all.includes(id))).toBeTrue();
    const opened = events.filter(([e]) => e === 'pack_open' || e === 'pack_open_success').map(([e, p]) => [e, p['scope'], p['pack_type']]);
    expect(opened).toEqual([['pack_open', 'all', 'all'], ['pack_open_success', 'all', 'all']]);
    c.run?.abort();
    c.flow.set({ phase: 'idle', cards: [], revealed: [] });
    events.length = 0;
    c.groupId.set(uuid(900));
    c.packKind.set('group');
    void c.open(1);
    expect(events.filter(([e]) => e === 'pack_open').map(([, p]) => p['scope'])).toEqual(['current']);
    c.run?.abort();
    fixture.destroy();
  });
  it('logs each opened pack once for the 後台 stats (IDOL-396): type, group, cards, new cards, saved', async () => {
    const { fixture, c, logs, commits } = await setup();
    void c.open(5);
    expect(logs.length).toBe(1);
    expect(logs[0]).toEqual(jasmine.objectContaining({
      drawId: (commits[0] as unknown as { drawId: string }).drawId, packType: 'all', groupId: null,
      memberIds: commits[0].cardIds, newCards: commits[0].cardIds.length, saved: true,
    }));
    void c.open(5); // mid-flow double tap: no second pack, no second log
    expect(logs.length).toBe(1);
    c.run?.abort();
    c.flow.set({ phase: 'idle', cards: [], revealed: [] });
    c.groupId.set(uuid(900));
    c.packKind.set('group');
    void c.open(1);
    expect([logs[1].packType, logs[1].groupId]).toEqual(['group', uuid(900)]);
    c.run?.abort();
    c.flow.set({ phase: 'idle', cards: [], revealed: [] });
    c.pickGroup(uuid(950));
    void c.open(1);
    expect([logs[2].packType, logs[2].groupId]).toEqual(['disbanded', uuid(950)]);
    c.run?.abort();
    fixture.destroy();
  });
  it('a disbanded group (IDOL-050): its own picker section, everyone who was in it, the badge note, scope all', async () => {
    const { fixture, c, el, events, commits } = await setup({ [uuid(3)]: { quantity: 1 } });
    c.openGroupPicker = () => {};
    const items = [...el.querySelectorAll('.cx-picker__list li')].map(li => li.textContent!.replace(/\s+/g, ''));
    expect(items).toEqual(['G1位', '已解散收錄曾在團內的成員', 'Gone5位']);
    c.pickGroup(uuid(950));
    fixture.detectChanges();
    expect(c.disbandedPack()).toBeTrue();
    expect(c.activePool()).toEqual([uuid(1), uuid(3), uuid(4), uuid(5), uuid(6)]);
    expect(c.packProgress()).toEqual({ have: 1, total: 5 });
    expect(el.querySelector('.cx-seg')).toBeNull();
    expect(el.querySelector('.cx-disbanded__note')?.textContent).toContain('徽章只算現役成員');
    void c.open(5);
    expect(commits[0].packId).toBe(uuid(950));
    expect(events.filter(([e]) => e === 'pack_open').map(([, p]) => [p['pack_type'], p['scope']])).toEqual([['group', 'all']]);
    c.run?.abort();
    fixture.destroy();
  });

  it('searching the picker filters both sections; no match in either shows the empty line', async () => {
    const { fixture, c, el } = await setup();
    c.groupQuery.set('gone');
    fixture.detectChanges();
    expect([...el.querySelectorAll('.cx-picker__list button span')].map(s => s.textContent)).toEqual(['Gone']);
    c.groupQuery.set('zzz');
    fixture.detectChanges();
    expect(el.querySelector('.cx-picker__section')).toBeNull();
    expect(el.querySelector('.cx-picker__empty')).not.toBeNull();
    fixture.destroy();
  });
});

describe('GachaComponent badges only for a saved pack (IDOL-049)', () => {
  const ids = Array.from({ length: 25 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
  const own = (list: string[]) => Object.fromEntries(list.map(id => [id, { quantity: 1 }]));
  /** 24 owned elsewhere; a one-card pool, so its pack reaches both "all" goals and completes group G. `store` decides how the save goes. */
  const card = {
    id: ids[24], memberId: ids[24], name: 'Y', roman: null, groups: [{ id: 'g', name: 'G' }], color: null, colorName: null,
    photo: null, isCurrent: true, active: true, shareEligible: true,
  };
  const catalog = { cards: new Map([[ids[24], card]]), pool: [ids[24]], allPool: [ids[24]], groups: [{ id: 'g', name: 'G', cardIds: [ids[24]] }], disbanded: [], source: 'rpc' };
  const setup = async (store: () => boolean) => {
    const events: string[] = [];
    const logs: GachaPackLog[] = [];
    let entries = own(ids.slice(0, 24));
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: GachaUsageService, useValue: { logPack: (l: GachaPackLog) => logs.push(l) } },
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: { load: () => Promise.resolve(catalog) } },
        {
          provide: CollectionStorageService,
          useValue: {
            doc: () => ({ entries, settings: { fast: true } }), issue: () => 'quota', count: () => 24, persistent: () => false,
            commit: (r: { cardIds: string[] }) => {
              // Like the real store: the screen always gets the pack, storage may not.
              const before = entries;
              entries = { ...entries, ...own(r.cardIds) };
              return { saved: store(), newIds: r.cardIds, before };
            },
          },
        },
        { provide: AnalyticsService, useValue: { trackEvent: (e: string) => events.push(e) } },
      ],
    });
    const fixture = TestBed.createComponent(GachaComponent);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = fixture.componentInstance as any;
    fixture.detectChanges();
    await fixture.whenStable();
    void c.open(1);
    c.run?.abort();
    return { fixture, c, events, logs };
  };

  it('a saved pack that crosses a goal earns its badge', async () => {
    const { fixture, c, events, logs } = await setup(() => true);
    expect(c.saved()).toBeTrue();
    expect([logs[0].saved, logs[0].goals]).toEqual([true, ['members:all', 'groups:all']]);
    expect(c.reachedGoals().map((r: { threshold: unknown }) => r.threshold)).toEqual(['all', 'all']);
    expect(events).toContain('collection_goal_reached');
    expect(events).toContain('group_collection_complete');
    fixture.destroy();
  });

  it('an unsaved pack shows no badge and sends no goal, only the failure', async () => {
    const { fixture, c, events, logs } = await setup(() => false);
    expect(c.saved()).toBeFalse();
    expect([logs[0].saved, logs[0].goals]).toEqual([false, []]);
    expect(c.reachedGoals()).toEqual([]);
    expect(events).not.toContain('collection_goal_reached');
    expect(events).not.toContain('group_collection_complete');
    expect(events).toContain('pack_open_failure');
    // The group's progress still shows (the screen has the pack); only the event waits for a save.
    expect(c.touchedGroups().length).toBe(1);
    fixture.destroy();
  });

  it('a store that throws counts as unsaved: the pack still opens, no badge', async () => {
    const { fixture, c, events } = await setup(() => { throw new Error('storage blew up'); });
    expect(c.flow().cards.length).toBe(1);
    expect(c.saved()).toBeFalse();
    expect(c.reachedGoals()).toEqual([]);
    expect(events).toContain('pack_open_failure');
    fixture.destroy();
  });
});

describe('GachaComponent goals after a failed save (IDOL-049 R1)', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
  const KEY = 'idolmaps.collection';
  const at = '2026-12-09T00:00:00.000Z';
  afterEach(() => localStorage.removeItem(KEY));

  it('a saved pack that crosses 25 only together with an unsaved one still unlocks the badge', async () => {
    // 24 stored. Pack A (card 25) does not fit; pack B (card 26) saves: storage now holds 25.
    const entries = Object.fromEntries(ids.slice(0, 24).map(id => [id, { quantity: 1, firstCollectedAt: at, lastCollectedAt: at }]));
    localStorage.setItem(KEY, JSON.stringify({ version: 1, entries, draws: [], settings: { fast: true } }));
    const events: [string, unknown][] = [];
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: GachaUsageService, useValue: { logPack: () => {} } },
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: { load: () => Promise.resolve({ cards: new Map(), pool: ids, allPool: ids, groups: [], disbanded: [], source: 'rpc' }) } },
        { provide: AnalyticsService, useValue: { trackEvent: (e: string, p: unknown) => events.push([e, p]) } },
      ],
    });
    const fixture = TestBed.createComponent(GachaComponent);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = fixture.componentInstance as any;
    fixture.detectChanges();
    await fixture.whenStable();
    /** Opens a one-card pack of ids[index]: drawPack's first pick is floor(rng × 30). */
    const rng = spyOn(Math, 'random').and.callThrough();
    const openCard = (index: number) => {
      rng.and.returnValue((index + 0.5) / ids.length);
      void c.open(1);
      rng.and.callThrough();
      expect(c.flow().cards).toEqual([ids[index]]);
      c.run?.abort();
      c.flow.set({ phase: 'idle', cards: [], revealed: [] });
    };

    const setItem = spyOn(Storage.prototype, 'setItem').and.throwError(new DOMException('full', 'QuotaExceededError'));
    openCard(24);
    expect(c.saved()).toBeFalse();
    expect(c.reachedGoals()).toEqual([]);

    setItem.and.callThrough();
    events.length = 0;
    openCard(25);
    expect(c.saved()).toBeTrue();
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY)!).entries).length).toBe(25);
    expect(c.reachedGoals().map((r: { goal: string; threshold: unknown }) => [r.goal, r.threshold])).toEqual([['members', 25]]);
    expect(events).toContain(['collection_goal_reached', { goal: 'members', threshold: '25' }]);
    fixture.destroy();
  });
});

describe('GachaComponent per-group colours (migration 128)', () => {
  const M = '00000000-0000-4000-8000-000000000001';
  const G = '00000000-0000-4000-8000-000000000900';
  const card = {
    id: M, memberId: M, name: 'Y', roman: null, groups: [{ id: G, name: 'G' }], color: '#dc6390', colorName: '梅粉',
    photo: null, isCurrent: true, active: true, shareEligible: true,
  };
  const setup = async (groupColors?: Map<string, { color: string; colorName: string | null }>) => {
    const catalog = { cards: new Map([[M, card]]), pool: [M], allPool: [M], groups: [{ id: G, name: 'G', cardIds: [M] }], disbanded: [], source: 'rpc', groupColors };
    TestBed.configureTestingModule({
      imports: [GachaComponent],
      providers: [
        provideRouter([]),
        { provide: GachaUsageService, useValue: { logPack: () => {} } },
        { provide: SeoService, useValue: { setPage: () => {}, setRobotsNoIndex: () => {} } },
        { provide: CollectionCatalogService, useValue: { load: () => Promise.resolve(catalog) } },
        {
          provide: CollectionStorageService,
          useValue: {
            doc: () => ({ entries: {}, settings: { fast: true } }), issue: () => null, count: () => 0, persistent: () => true,
            commit: (r: { cardIds: string[] }) => ({ saved: true, newIds: r.cardIds, before: {} }),
          },
        },
        { provide: AnalyticsService, useValue: { trackEvent: () => {} } },
      ],
    });
    const fixture = TestBed.createComponent(GachaComponent);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c = fixture.componentInstance as any;
    fixture.detectChanges();
    await fixture.whenStable();
    const open = (groupId: string | null) => {
      c.run?.abort();
      c.flow.set({ phase: 'idle', cards: [], revealed: [] });
      c.groupId.set(groupId);
      c.packKind.set(groupId ? 'group' : 'all');
      void c.open(1);
      c.run?.abort();
      return c.cards()[0];
    };
    return { fixture, c, open };
  };
  const override = new Map([[`${M}:${G}`, { color: '#33aa55', colorName: '緑' }]]);

  it("the group pack shows that group's colour; the share image keeps the card's own", async () => {
    const { fixture, c, open } = await setup(override);
    const shown = open(G);
    expect([shown.color, shown.colorName]).toEqual(['#33aa55', '緑']);
    expect(c.bookCard(shown)).toBe(card);
    fixture.destroy();
  });

  it('ALL IDOLS shows members.color', async () => {
    const { fixture, open } = await setup(override);
    expect(open(null).color).toBe('#dc6390');
    fixture.destroy();
  });

  it("a group pack keeps members.color when the exception is another group's", async () => {
    const { fixture, open } = await setup(new Map([[`${M}:00000000-0000-4000-8000-000000000901`, { color: '#33aa55', colorName: '緑' }]]));
    const shown = open(G);
    expect([shown.color, shown.colorName]).toEqual(['#dc6390', '梅粉']);
    fixture.destroy();
  });

  it('the pack zoom shares the book card ([shareCard]="bookCard")', async () => {
    const { fixture, c, open } = await setup(override);
    const shown = open(G);
    fixture.detectChanges();
    expect(c.zoom().shareCard()(shown)).toBe(card);
    fixture.destroy();
  });

  it('a catalogue without exceptions (128 not applied) shows members.color in the group pack', async () => {
    const { fixture, open } = await setup(undefined);
    expect([open(G).color, open(G).colorName]).toEqual(['#dc6390', '梅粉']);
    fixture.destroy();
  });
});
