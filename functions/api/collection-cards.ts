import { SukigaoEnv, cachedRpc } from './_sukigao-supabase';

// idolmaps COLLECTION card catalogue (migration 122). Five minutes of
// staleness also bounds how long a disabled card can still be drawn; a
// takedown that must be immediate needs a cache purge (docs/collection/launch.md).
// Until the migration is applied the upstream 404s, nothing is cached and the
// client falls back to the 顏控9選 candidates.
const CACHE_SECONDS = 5 * 60;

export const onRequestGet: PagesFunction<SukigaoEnv> = ({ request, env, waitUntil }) => {
  const origin = new URL(request.url).origin;
  return cachedRpc({ env, waitUntil }, `${origin}/api/collection-cards`, 'get_collection_cards', {}, CACHE_SECONDS);
};
