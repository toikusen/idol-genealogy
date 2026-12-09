import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { TtlCache } from './ttl-cache';
import {
  buildCatalog, CandidateRow, CardRow, Catalog, cardsFromFallback, cardsFromRpc, DisbandedRow, groupColorMap, GroupColorRow, overseasGroups,
  OverseasRow, taipeiToday,
} from './collection-catalog';

/**
 * Loads the COLLECTION card catalogue, read-only.
 *
 *   1. /api/collection-cards   edge-cached get_collection_cards() (migration 122)
 *   2. get_collection_cards()  directly (ng serve, or the edge is down)
 *   3. get_sukigao_candidates() + groups + member colour names, every card active
 *
 * Step 3 is what runs until migration 122 is applied. Once live, step 3 is never used: it would treat
 * every card as active and bring disabled cards back, so a failed RPC is a failed load instead.
 */
// ponytail: flip to true in the same deploy that follows migration 122 (docs/collection/launch.md).
// Left true without the migration the pages show the load error, so flip it only after the RPC answers.
export const COLLECTION_RPC_LIVE = false;

@Injectable({ providedIn: 'root' })
export class CollectionCatalogService {
  private readonly supabase = inject(SupabaseService);
  private readonly cache = new TtlCache<Catalog>(5 * 60_000);
  /** Overridable in tests only. */
  live = COLLECTION_RPC_LIVE;

  load(): Promise<Catalog> {
    return this.cache.get('catalog', async () => {
      const disbanded = this.disbandedRows();
      const groupColors = this.groupColorRows().then(groupColorMap);
      if (!this.live) return { ...buildCatalog(await this.fallbackCards(), 'fallback', await disbanded), groupColors: await groupColors };
      const rows = (await fetchEdge<CardRow[]>('/api/collection-cards')) ?? (await this.rpcRows());
      if (!rows) throw new Error('get_collection_cards failed');
      return { ...buildCatalog(cardsFromRpc(rows), 'rpc', await disbanded), groupColors: await groupColors };
    });
  }

  /** Per-group colour exceptions (migration 128). A nicety: before 128 is applied the table is missing and packs use members.color. */
  private groupColorRows(): Promise<GroupColorRow[]> {
    return fetchAllPages<GroupColorRow>((from, to) => this.supabase.client.from('member_group_colors')
      .select('member_id,group_id,color,color_name').order('member_id').order('group_id').range(from, to)).catch(() => []);
  }

  /** History rows in disbanded groups (IDOL-050). A nicety: without them there are no disbanded packs. */
  private disbandedRows(): Promise<DisbandedRow[]> {
    return fetchAllPages<DisbandedRow>((from, to) => this.supabase.client.from('history')
      .select('member_id,group_id,is_approved,groups!inner(name,disbanded_at)')
      .not('groups.disbanded_at', 'is', null).order('id').range(from, to)).catch(() => []);
  }

  private async rpcRows(): Promise<CardRow[] | null> {
    const { data, error } = await this.supabase.client.rpc('get_collection_cards');
    return !error && Array.isArray(data) ? (data as CardRow[]) : null;
  }

  private async fallbackCards() {
    const db = this.supabase.client;
    const [candidates, groups, colors, overseas] = await Promise.all([
      fetchEdge<CandidateRow[]>('/api/sukigao-candidates').then(rows => rows ?? db.rpc('get_sukigao_candidates').then(r => {
        if (r.error) throw r.error;
        return (r.data ?? []) as CandidateRow[];
      })),
      fetchAllPages<{ id: string; name: string }>((from, to) => db.from('groups').select('id,name').order('id').range(from, to)),
      // Colour names are a nicety: without them the card prints the colour dot alone.
      fetchAllPages<{ id: string; color_name: string | null }>((from, to) =>
        db.from('members').select('id,color_name').order('id').range(from, to)).catch(() => []),
      // Without it an overseas member who is still active reads 已畢業 instead of 海外活動中.
      fetchAllPages<OverseasRow>((from, to) => db.from('history')
        .select('member_id,external_group_name,status,left_at,joined_at,is_approved')
        .is('group_id', null).not('external_country', 'is', null).order('id').range(from, to)).catch(() => []),
    ]);
    const groupIdByName = new Map(groups.map(g => [g.name, g.id]));
    const colorNames = new Map(colors.map(m => [m.id, m.color_name]));
    return cardsFromFallback(candidates, groupIdByName, colorNames, overseasGroups(overseas, taipeiToday()));
  }
}

/**
 * Reads every row past PostgREST's max-rows cap one page at a time. It advances by the rows actually
 * returned and stops on an empty page, so a server cap smaller than `size` cannot cut the list short.
 */
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  size = 1000,
): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const { data, error } = await page(all.length, all.length + size - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    if (!rows.length) return all;
    all.push(...rows);
  }
}

/** Edge endpoint, or null when it is missing (ng serve), errors or returns something else. Never throws. */
async function fetchEdge<T>(path: string): Promise<T | null> {
  if (typeof fetch !== 'function' || typeof window === 'undefined') return null;
  try {
    const res = await fetch(path, { headers: { Accept: 'application/json' } });
    if (!res.ok || !(res.headers.get('Content-Type') ?? '').includes('application/json')) return null;
    const body: unknown = await res.json();
    return Array.isArray(body) ? (body as T) : null;
  } catch {
    return null;
  }
}
