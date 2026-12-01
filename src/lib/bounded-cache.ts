/**
 * Server-side caches in this app are plain Maps keyed by user input (coin, pool, wallet). Without a
 * cap they grow for as long as a serverless instance lives. This drops the oldest entries first.
 */
export function cacheSet<K, V>(cache: Map<K, V>, key: K, value: V, max = 500) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > max) {
    const oldest = cache.keys().next();
    if (oldest.done) break;
    cache.delete(oldest.value);
  }
}

/** Base58 / hex / alphanumeric ids only, so user input can't add path segments to upstream URLs. */
export const SAFE_ID = /^[A-Za-z0-9]{20,80}$/;
