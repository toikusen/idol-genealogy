import { Injectable, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';

/**
 * Unread review results (approved / rejected) of the signed-in user's proposals,
 * shown as the bell above the 我的最愛 pill. Backed by migration 125's RPCs.
 */
@Injectable({ providedIn: 'root' })
export class ProposalNoticeService {
  readonly count = signal(0);

  constructor(private supabase: SupabaseService) {}

  /** Re-reads the unread count; keeps the last value if the call fails. */
  async refresh(): Promise<void> {
    const { data, error } = await this.supabase.client.rpc('get_proposal_notice_count');
    if (error) return;
    this.count.set(typeof data === 'number' ? data : 0);
  }

  /**
   * Marks every result seen and zeroes the bell.
   * Resolves to the previous seen time (null = never seen; every review is new).
   */
  async markSeen(): Promise<Date | null> {
    const { data, error } = await this.supabase.client.rpc('mark_proposal_notices_seen');
    if (error) throw error;
    this.count.set(0);
    return typeof data === 'string' ? new Date(data) : null;
  }

  reset(): void {
    this.count.set(0);
  }
}
