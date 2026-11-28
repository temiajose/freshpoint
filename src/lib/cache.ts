const API_CACHE = 'freshpoint-public-api-v1'

/** Drop a stale public API response from the service worker cache after a save. */
export async function invalidateCachedApi(path: string) {
  if (typeof caches === 'undefined') return
  try {
    const cache = await caches.open(API_CACHE)
    await cache.delete(path)
  } catch {
    // Cache storage is optional.
  }
}
