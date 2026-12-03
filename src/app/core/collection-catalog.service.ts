import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { TtlCache } from './ttl-cache';
import {
  buildCatalog, CandidateRow, CardRow, Catalog, cardsFromFallback, cardsFromRpc,
} from './collection-catalog';

/**
 * Loads the COLLECTION card catalogue, read-only.
 *
 *   1. /api/collection-cards   edge-cached get_collection_cards() (migration 122)
 *   2. get_collection_cards()  directly (ng serve, or the edge is down)
 *   3. get_sukigao_candidates() + groups + member colour names, every card active
 *
 * Step 3 is what runs until migration 122 is applied.
 */
// ponytail: flip to true in the same deploy that follows migration 122 (docs/collection/launch.md).
// Left true without the migration it still works, via step 3, but every visit logs two failed requests.
export const COLLECTION_RPC_LIVE = false;

@Injectable({ providedIn: 'root' })
export class CollectionCatalogService {
  private readonly supabase = inject(SupabaseService);
  private readonly cache = new TtlCache<Catalog>(5 * 60_000);

  load(): Promise<Catalog> {
    return this.cache.get('catalog', async () => {
      if (COLLECTION_RPC_LIVE) {
        const rows = (await fetchEdge<CardRow[]>('/api/collection-cards')) ?? (await this.rpcRows());
        if (rows) return buildCatalog(cardsFromRpc(rows), 'rpc');
      }
      return buildCatalog(await this.fallbackCards(), 'fallback');
    });
  }

  private async rpcRows(): Promise<CardRow[] | null> {
    const { data, error } = await this.supabase.client.rpc('get_collection_cards');
    return !error && Array.isArray(data) ? (data as CardRow[]) : null;
  }

  private async fallbackCards() {
    const db = this.supabase.client;
    const [candidates, groups, colors] = await Promise.all([
      fetchEdge<CandidateRow[]>('/api/sukigao-candidates').then(rows => rows ?? db.rpc('get_sukigao_candidates').then(r => {
        if (r.error) throw r.error;
        return (r.data ?? []) as CandidateRow[];
      })),
      db.from('groups').select('id,name'),
      db.from('members').select('id,color_name'),
    ]);
    if (groups.error) throw groups.error;
    const groupIdByName = new Map(((groups.data ?? []) as { id: string; name: string }[]).map(g => [g.name, g.id]));
    // Colour names are a nicety: without them the card prints the colour dot alone.
    const colorNames = new Map(((colors.data ?? []) as { id: string; color_name: string | null }[]).map(m => [m.id, m.color_name]));
    return cardsFromFallback(candidates, groupIdByName, colorNames);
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
