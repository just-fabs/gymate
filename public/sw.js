const CACHE_NAME = 'sbs-pwa-v1.11.0'
const SHELL = ['/', '/index.html', '/manifest.json', '/icon-192.png', '/icon-512.png', '/icon-reha-96.png']

// Beim Install: App-Shell cachen
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL))
  )
  self.skipWaiting()
})

// Beim Activate: alte Caches löschen
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  )
  self.clients.claim()
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== location.origin) return

  // Navigation: network-first, damit neue Deploys sofort ankommen.
  // Offline fällt die App auf die gecachte Shell zurück.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          // Nur echte Erfolge cachen — sonst landet eine 404/500/Wartungsseite
          // dauerhaft als Offline-Shell im Cache.
          if (response.ok) {
            const toCache = response.clone()
            caches.open(CACHE_NAME).then(cache => cache.put('/index.html', toCache))
          }
          return response
        })
        .catch(() => caches.match('/index.html'))
    )
    return
  }

  // Gehashte Build-Assets und Shell-Dateien: cache-first
  // (Dateinamen unter /assets/ ändern sich bei jedem Build)
  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached
        return fetch(request).then(response => {
          if (response && response.status === 200 && response.type !== 'opaque') {
            const toCache = response.clone()
            caches.open(CACHE_NAME).then(cache => cache.put(request, toCache))
          }
          return response
        })
      })
    )
  }
  // Alles andere (z.B. Vite-Dev-Module) geht direkt ans Netz.
})
