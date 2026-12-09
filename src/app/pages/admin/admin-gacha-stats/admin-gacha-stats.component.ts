import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { GOAL_BADGES, GoalKind } from '../../../core/collection-goals';
import { GachaAdminStats, GachaPackType, GachaUsageService } from '../../../core/gacha-usage.service';

export const PACK_TYPE_LABELS: Record<GachaPackType, string> = { all: '全偶像包', group: '團體包', disbanded: '解散團體包' };

export interface GoalRow { key: string; kind: string; name: string; threshold: string; players: number }

/** Every badge, in badge order, with how many players reached it (0 included). */
export function goalRows(goals: GachaAdminStats['goals']): GoalRow[] {
  const counts = new Map(goals.map(g => [g.goal, g.players]));
  return (Object.keys(GOAL_BADGES) as GoalKind[]).flatMap(kind => GOAL_BADGES[kind].map(b => {
    const key = `${kind}:${b.threshold}`;
    const threshold = b.threshold === 'all' ? '全部' : `${b.threshold} ${kind === 'members' ? '位' : '團'}`;
    return { key, kind: kind === 'members' ? '成員' : '團體', name: b.name, threshold, players: counts.get(key) ?? 0 };
  }));
}

/** Packs per player, one decimal; '—' with no players. */
export const perPlayer = (packs: number, players: number): string => (players > 0 ? (packs / players).toFixed(1) : '—');

/**
 * 後台 → 抽卡使用統計 (IDOL-396). get_gacha_admin_stats() refuses anyone but
 * admin / superadmin, so the route guard only hides the page; the RPC is what
 * protects the numbers. Only aggregates reach the browser.
 */
@Component({
  selector: 'app-admin-gacha-stats',
  standalone: true,
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './admin-gacha-stats.component.html',
})
export class AdminGachaStatsComponent implements OnInit {
  private readonly usage = inject(GachaUsageService);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly stats = signal<GachaAdminStats | null>(null);
  readonly days = signal(30);
  readonly ranges = [7, 30, 90];
  readonly typeLabels = PACK_TYPE_LABELS;
  readonly perPlayer = perPlayer;

  readonly goals = computed(() => goalRows(this.stats()?.goals ?? []));
  readonly dailyMax = computed(() => Math.max(1, ...(this.stats()?.daily ?? []).map(d => d.packs)));
  /** Show every nth day label so 90 days still fit a phone. */
  readonly labelEvery = computed(() => Math.max(1, Math.ceil((this.stats()?.daily.length ?? 0) / 15)));
  readonly recentDaily = computed(() => [...(this.stats()?.daily ?? [])].reverse().slice(0, 14));

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      this.stats.set(await this.usage.getAdminStats(this.days()));
    } catch (e: unknown) {
      this.stats.set(null);
      const msg = (e as { message?: string } | null)?.message;
      this.error.set(msg || '載入失敗');
    } finally {
      this.loading.set(false);
    }
  }

  setDays(days: number): void {
    if (days === this.days()) return;
    this.days.set(days);
    void this.load();
  }

  barHeight(n: number): number {
    return Math.round((n / this.dailyMax()) * 100);
  }

  windowLabel(days: number): string {
    return days === 1 ? '今天' : `近 ${days} 天`;
  }
}
