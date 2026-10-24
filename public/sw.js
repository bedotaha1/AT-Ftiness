const DEFAULT_URL = '/?tab=daily#daily-checkin'
const CACHE_NAME = 'at-fitness-shell-v1'
const APP_SHELL = ['/', '/index.html', '/favicon.png', '/manifest.json']

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

// ─── Offline app shell ─────────────────────────────────────────
// Never intercept Supabase/API traffic — only same-origin static assets.
self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return

  let url
  try {
    url = new URL(req.url)
  } catch (error) {
    return
  }
  if (url.origin !== self.location.origin) return

  // Navigations: network first so deploys show up immediately, cached
  // shell as fallback so the app still opens offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone()
          caches.open(CACHE_NAME).then(cache => cache.put('/index.html', copy))
          return res
        })
        .catch(() => caches.match('/index.html'))
    )
    return
  }

  // Static assets (hashed filenames): cache first, then network
  const isAsset =
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/favicon.png' ||
    url.pathname === '/manifest.json'

  if (isAsset) {
    event.respondWith(
      caches.match(req).then(
        cached =>
          cached ||
          fetch(req).then(res => {
            const copy = res.clone()
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy))
            return res
          })
      )
    )
  }
})

// ─── Push notifications ────────────────────────────────────────
self.addEventListener('push', event => {
  let data = {}

  try {
    data = event.data ? event.data.json() : {}
  } catch (error) {
    data = { body: event.data ? event.data.text() : '' }
  }

  const title = data.title || 'AT Fitness'
  const url =
    typeof data.url === 'string' &&
    data.url.startsWith('/') &&
    !data.url.startsWith('//')
      ? data.url
      : DEFAULT_URL

  const options = {
    body: data.body || '',
    icon: data.icon || '/favicon.png',
    badge: data.badge || '/favicon.png',
    data: { url },
  }

  if (data.tag) {
    options.tag = data.tag
    options.renotify = true
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()

  const targetUrl = new URL(
    event.notification.data?.url || DEFAULT_URL,
    self.location.origin
  ).href

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })

      const exact = windows.find(client => client.url === targetUrl)
      if (exact && 'focus' in exact) {
        await exact.focus()
        return
      }

      const sameOrigin = windows.find(client => {
        try {
          return new URL(client.url).origin === self.location.origin
        } catch (error) {
          return false
        }
      })

      if (sameOrigin) {
        await sameOrigin.focus()
        if ('navigate' in sameOrigin) {
          await sameOrigin.navigate(targetUrl)
        }
        return
      }

      await self.clients.openWindow(targetUrl)
    })()
  )
})
