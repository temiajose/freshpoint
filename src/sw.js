import { CacheableResponsePlugin } from 'workbox-cacheable-response'
import { ExpirationPlugin } from 'workbox-expiration'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies'
import { safeNotificationUrl } from './lib/safe-url'

const r2Base = (import.meta.env.VITE_R2_PUBLIC_BASE_URL ?? '').replace(/\/+$/, '')
const month = 30 * 24 * 60 * 60

cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

registerRoute(
  ({ url, request }) => request.method === 'GET'
    && (url.pathname === '/api/products' || url.pathname === '/api/site-settings'),
  new StaleWhileRevalidate({
    cacheName: 'freshpoint-public-api-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 5 * 60 }),
    ],
  }),
)

registerRoute(
  ({ url, request }) => request.method === 'GET' && url.pathname.startsWith('/assets/'),
  new CacheFirst({
    cacheName: 'freshpoint-assets-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: month }),
    ],
  }),
)

registerRoute(
  ({ url, request }) => request.method === 'GET' && request.destination === 'image'
    && (url.pathname.startsWith('/images/') || url.pathname.startsWith('/icons/')
      || url.pathname.startsWith('/logo') || (r2Base && url.href.startsWith(`${r2Base}/`))),
  new CacheFirst({
    cacheName: 'freshpoint-images-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 100, maxAgeSeconds: month }),
    ],
  }),
)

registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }

  const title = data.title || 'FreshPoint'
  const url = safeNotificationUrl(data.url)
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || 'freshpoint-order',
    data: { url },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = safeNotificationUrl(event.notification.data && event.notification.data.url)

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((client) => 'focus' in client)
      if (existing) {
        existing.navigate(url)
        return existing.focus()
      }
      return self.clients.openWindow(url)
    }),
  )
})
