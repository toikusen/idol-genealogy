import { Injectable, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';

/**
 * Unread review results (approved / rejected) of the signed-in user's proposals,
 * shown as the bell above the 我的最愛 pill. Backed by migration 126's RPCs.
 */
@Injectable({ providedIn: 'root' })
export class ProposalNoticeService {
  readonly count = signal(0);
  /** Bumped by every call; a reply from an older call must not overwrite a newer one. */
  private seq = 0;
  /** In-flight mark: a count read the server answers before the mark lands would be stale. */
  private marking: Promise<unknown> | null = null;

  constructor(private supabase: SupabaseService) {}

  /** Re-reads the unread count; keeps the last value if the call fails. */
  async refresh(): Promise<void> {
    const mine = ++this.seq;
    if (this.marking) await this.marking.catch(() => {});
    const { data, error } = await this.supabase.client.rpc('get_proposal_notice_count');
    if (error || mine !== this.seq) return;
    this.count.set(typeof data === 'number' ? data : 0);
  }

  /**
   * Marks every result seen and zeroes the bell.
   * Resolves to the previous seen time (null = never seen; every review is new).
   */
  async markSeen(): Promise<Date | null> {
    ++this.seq;
    const call = Promise.resolve(this.supabase.client.rpc('mark_proposal_notices_seen'));
    this.marking = call;
    const { data, error } = await call.finally(() => {
      if (this.marking === call) this.marking = null;
    });
    if (error) throw error;
    this.count.set(0);
    return typeof data === 'string' ? new Date(data) : null;
  }

  reset(): void {
    ++this.seq;
    this.count.set(0);
  }
}
