// Web Push handlers, imported into the generated service worker (vite.config.ts → workbox.importScripts).
function safePath(raw) {
  return typeof raw === 'string' && /^\/(?!\/)/.test(raw) ? raw : '/'
}

self.addEventListener('push', (event) => {
  const d = event.data ? event.data.json() : {}
  event.waitUntil(self.registration.showNotification(d.title || 'Bloomery', {
    body: d.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: typeof d.tag === 'string' && d.tag ? d.tag : 'bloomery-daily',
    data: { url: safePath(d.url) },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = safePath(event.notification.data && event.notification.data.url)
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    const w = wins.find((c) => 'focus' in c)
    if (w) {
      if (target !== '/' && 'navigate' in w) return w.navigate(target).then((next) => (next || w).focus())
      return w.focus()
    }
    return self.clients.openWindow(target)
  }))
})
