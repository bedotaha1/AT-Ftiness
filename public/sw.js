const DEFAULT_URL = '/?tab=daily#daily-checkin'

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim())
})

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
