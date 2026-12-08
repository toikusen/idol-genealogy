import { SukigaoEnv, cachedRpc } from './_sukigao-supabase';

// idolmaps COLLECTION card catalogue (migration 122). Five minutes of
// staleness bounds how long a disabled card can still be drawn while Supabase
// is up. While Supabase is failing, the last good copy is served for up to
// STALE_SECONDS, so a takedown made just before an outage can come back for
// that long. Neither copy is reliably reached by a dashboard purge: an urgent
// takedown bumps CACHE_VERSION and redeploys (docs/collection/launch.md).
// Until the migration is applied the upstream 404s and nothing is cached.
const CACHE_SECONDS = 5 * 60;
// ponytail: one hour instead of the shared 24 h, since here a stale copy can resurface a takedown.
const STALE_SECONDS = 60 * 60;
// 2: migration 123 adds former_group.
const CACHE_VERSION = 2;

export const onRequestGet: PagesFunction<SukigaoEnv> = ({ request, env, waitUntil }) => {
  const origin = new URL(request.url).origin;
  return cachedRpc(
    { env, waitUntil }, `${origin}/api/collection-cards?v=${CACHE_VERSION}`, 'get_collection_cards', {}, CACHE_SECONDS, STALE_SECONDS,
  );
};
