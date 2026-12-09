import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { SupabaseService } from './supabase.service';

/** This browser's anonymous player id. Only its sha256 is stored (migration 124). */
export const PLAYER_TOKEN_KEY = 'idolmaps.collection.player';

export type GachaPackType = 'all' | 'group' | 'disbanded';

export interface GachaPackLog {
  drawId: string;
  packType: GachaPackType;
  /** Null for the all-idols pack. */
  groupId: string | null;
  memberIds: readonly string[];
  newCards: number;
  saved: boolean;
  /** Tiers this pack reached, e.g. 'members:25', 'groups:all'. */
  goals: readonly string[];
}

export interface GachaCount { players: number; packs: number; cards: number }

/** get_gacha_admin_stats() (migration 124, admin only): aggregates, never per-browser rows. */
export interface GachaAdminStats {
  today: string;
  totals: GachaCount & { new_cards: number; unsaved_packs: number; returning_players: number };
  /** Last 1 / 7 / 30 Taipei calendar days (1 = today). */
  windows: (GachaCount & { days: number; new_players: number })[];
  /** Oldest first, ending today. */
  daily: (GachaCount & { day: string; new_players: number })[];
  pack_types: { pack_type: GachaPackType; packs: number; players: number }[];
  top_groups: { group_id: string; name: string; pack_type: GachaPackType; packs: number; players: number }[];
  top_members: { member_id: string; name: string; draws: number }[];
  goals: { goal: string; players: number }[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Writes one row per opened pack, and reads the 後台 aggregates. */
@Injectable({ providedIn: 'root' })
export class GachaUsageService {
  private readonly supabase = inject(SupabaseService);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private token: string | null = null;

  /** Fire and forget: a failed log, sync or async, must never get in the way of the pack. */
  logPack(pack: GachaPackLog): void {
    if (!this.browser) return;
    try {
      const ids = pack.memberIds.filter(id => UUID.test(id));
      if (ids.length === 0) return;
      void Promise.resolve(this.supabase.client.rpc('log_gacha_pack', {
        p_browser_token: this.playerToken(),
        p_draw_id: pack.drawId,
        p_pack_type: pack.packType,
        p_group_id: pack.packType === 'all' ? null : pack.groupId,
        p_member_ids: ids,
        p_new_cards: Math.min(pack.newCards, ids.length),
        p_saved: pack.saved,
        p_goals: pack.goals,
      })).catch(() => undefined);
    } catch {
      // No crypto.randomUUID (very old browser), a client that throws…: the pack is just not counted.
    }
  }

  async getAdminStats(days = 30): Promise<GachaAdminStats> {
    const { data, error } = await this.supabase.client.rpc('get_gacha_admin_stats', { p_days: days });
    if (error) throw error;
    return data as GachaAdminStats;
  }

  /** Kept in localStorage; without storage, one id per page load (counts as a new player each time). */
  private playerToken(): string {
    if (this.token) return this.token;
    let token: string | null = null;
    try {
      token = localStorage.getItem(PLAYER_TOKEN_KEY);
    } catch { /* storage blocked */ }
    if (!token || !UUID.test(token)) {
      token = crypto.randomUUID();
      try {
        localStorage.setItem(PLAYER_TOKEN_KEY, token);
      } catch { /* storage blocked or full */ }
    }
    return (this.token = token);
  }
}
