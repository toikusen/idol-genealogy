import { AnalyticsParams } from './analytics.service';

/**
 * The pack-opening funnel (IDOL-031), as GA4 events. Step 1 is the existing `gacha_view`.
 *   pack_tear_start    the player starts tearing (first drag past the intent, or "tear it for me")
 *   pack_torn          the pack tore open
 *   pack_skip          the pack was not torn: fast mode, "skip the pack", or "skip" straight to the results
 *   pack_all_revealed  every card of the pack is face up
 *   pack_next_click    the way out after the reveal (IDOL-029): destination = collection | open_again | share | close
 */
export type FunnelEvent = 'pack_tear_start' | 'pack_torn' | 'pack_skip' | 'pack_all_revealed' | 'pack_next_click';
export type NextDestination = 'collection' | 'open_again' | 'share' | 'close';

/** Sends each funnel event at most once per pack; a new pack (`start`) opens a fresh set. */
export class PackFunnel {
  private drawId: string | null = null;
  private readonly sent = new Set<FunnelEvent>();

  constructor(private readonly send: (event: FunnelEvent, params: AnalyticsParams) => void) {}

  start(drawId: string): void {
    if (drawId === this.drawId) return;
    this.drawId = drawId;
    this.sent.clear();
  }

  has(event: FunnelEvent): boolean {
    return this.sent.has(event);
  }

  /** False when there is no pack yet or this pack already sent it. */
  track(event: FunnelEvent, params: AnalyticsParams = {}): boolean {
    if (!this.drawId || this.sent.has(event)) return false;
    this.sent.add(event);
    this.send(event, params);
    return true;
  }
}
