import { TestBed } from '@angular/core/testing';
import { Route } from '@angular/router';
import { routes } from '../../../app.routes';
import { GachaAdminStats, GachaUsageService } from '../../../core/gacha-usage.service';
import { AdminGachaStatsComponent, goalRows, perPlayer } from './admin-gacha-stats.component';

const stats = (): GachaAdminStats => ({
  today: '2026-12-09',
  totals: { players: 40, packs: 130, cards: 600, new_cards: 420, unsaved_packs: 3, returning_players: 12 },
  windows: [
    { days: 1, players: 5, new_players: 2, packs: 11, cards: 50 },
    { days: 7, players: 20, new_players: 9, packs: 60, cards: 280 },
    { days: 30, players: 40, new_players: 40, packs: 130, cards: 600 },
  ],
  daily: [
    { day: '2026-12-08', players: 4, new_players: 1, packs: 9, cards: 40 },
    { day: '2026-12-09', players: 5, new_players: 2, packs: 11, cards: 50 },
  ],
  pack_types: [{ pack_type: 'all', packs: 100, players: 38 }, { pack_type: 'disbanded', packs: 30, players: 6 }],
  top_groups: [{ group_id: 'g1', name: 'Gone', pack_type: 'disbanded', packs: 30, players: 6 }],
  top_members: [{ member_id: 'm1', name: 'Aki', draws: 25 }],
  goals: [{ goal: 'members:25', players: 7 }, { goal: 'groups:all', players: 1 }],
});

describe('AdminGachaStatsComponent (IDOL-396)', () => {
  let getAdminStats: jasmine.Spy;

  const render = async () => {
    TestBed.configureTestingModule({
      imports: [AdminGachaStatsComponent],
      providers: [{ provide: GachaUsageService, useValue: { getAdminStats } }],
    });
    const fixture = TestBed.createComponent(AdminGachaStatsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  beforeEach(() => {
    getAdminStats = jasmine.createSpy('getAdminStats').and.callFake(() => Promise.resolve(stats()));
  });

  it('goalRows lists every badge in order, 0 for badges nobody reached', () => {
    const rows = goalRows(stats().goals);
    expect(rows.length).toBe(10);
    expect(rows[0]).toEqual({ key: 'members:25', kind: '成員', name: '初次相遇', threshold: '25 位', players: 7 });
    expect(rows.find(r => r.key === 'groups:all')).toEqual(jasmine.objectContaining({ name: '全團制霸', threshold: '全部', players: 1 }));
    expect(rows.find(r => r.key === 'groups:1')!.players).toBe(0);
  });

  it('perPlayer rounds to one decimal and avoids dividing by zero', () => {
    expect(perPlayer(130, 40)).toBe('3.3');
    expect(perPlayer(0, 0)).toBe('—');
  });

  it('shows totals, the 1/7/30 day windows, pack types and the per-member note', async () => {
    const { el } = await render();
    expect(getAdminStats).toHaveBeenCalledWith(30);
    expect(el.querySelector('[data-stat="players"]')!.textContent!.trim()).toBe('40');
    expect(el.querySelector('[data-stat="packs"]')!.textContent!.trim()).toBe('130');
    expect(el.querySelector('[data-stat="per-player"]')!.textContent!.trim()).toBe('3.3');
    expect(el.querySelector('[data-stat="returning"]')!.textContent!.trim()).toBe('12');
    const week = el.querySelector('[data-window="7"]')!.textContent!.replace(/\s+/g, ' ');
    expect(week).toContain('近 7 天');
    expect(week).toContain('20 9 60 280 3.0');
    expect(el.textContent).toContain('解散團體包');
    expect(el.textContent).toContain('Gone');
    expect(el.textContent).toContain('不是人氣');
    expect(el.querySelector('[data-goal="members:25"]')!.textContent).toContain('7');
  });

  it('switching the range reloads with that many days', async () => {
    const { fixture, el } = await render();
    const btn = [...el.querySelectorAll<HTMLButtonElement>('[aria-label="每日趨勢天數"] button')].find(b => b.textContent!.includes('90'))!;
    btn.click();
    await fixture.whenStable();
    expect(getAdminStats).toHaveBeenCalledWith(90);
  });

  it('a refused call (not an admin) shows the error and no numbers', async () => {
    getAdminStats.and.rejectWith({ message: 'get_gacha_admin_stats: admin only', code: '42501' });
    const { el } = await render();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('admin only');
    expect(el.querySelector('[data-stat="players"]')).toBeNull();
  });

  it('the route is behind adminGuard, like the other admin-only pages', () => {
    const admin = routes.find(r => r.path === 'admin')!;
    const page = admin.children!.find((r: Route) => r.path === 'gacha-stats')!;
    const plans = admin.children!.find((r: Route) => r.path === 'venue-plans')!;
    expect(page.canActivate?.length).toBe(1);
    expect(page.canActivate![0]).toBe(plans.canActivate![0]);
  });
});
