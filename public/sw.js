const CACHE_NAME = 'sbs-pwa-v1'

// Beim Install: App-Shell cachen
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll([
        '/',
        '/index.html',
        '/manifest.json',
        '/icon-192.png',
        '/icon-512.png',
      ])
    })
  )
  self.skipWaiting()
})

// Beim Activate: alten Cache löschen
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  )
  self.clients.claim()
})

// Fetch: Cache-first für alle Requests
self.addEventListener('fetch', event => {
  // Nur GET-Requests cachen
  if (event.request.method !== 'GET') return

  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached

      return fetch(event.request)
        .then(response => {
          // Nur valide Responses cachen
          if (!response || response.status !== 200 || response.type === 'opaque') {
            return response
          }
          const toCache = response.clone()
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, toCache))
          return response
        })
        .catch(() => caches.match('/index.html')) // Offline-Fallback
    })
  )
})
