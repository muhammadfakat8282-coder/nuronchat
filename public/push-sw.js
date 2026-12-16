// Loaded into the generated service worker (workbox importScripts). Shows message notifications.

// Apple's push (Safari, and every browser on iPhone) drops a subscription whose pushes show nothing.
const ua = self.navigator.userAgent
const apple = /iPhone|iPad|iPod|Macintosh/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua)

self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { body: e.data && e.data.text() } }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const focused = wins.find((w) => w.focused && w.visibilityState === 'visible')
    // The app is open in front: it shows the message itself. (Safari needs every push shown, so not there.)
    if (focused && !apple) return
    const base = self.registration.scope
    await self.registration.showNotification(d.title || 'Nuronchat', {
      body: d.body || '',
      icon: d.icon || base + 'icons/icon-192.png',
      badge: base + 'icons/icon-192.png',
      tag: d.chat || 'nuronchat',
      renotify: true,
      data: { chat: d.chat },
    })
  })())
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const chat = e.notification.data && e.notification.data.chat
  const url = self.registration.scope + (chat ? '?chat=' + chat : '')
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const w = wins.find((x) => x.url.startsWith(self.registration.scope))
    if (w) { await w.focus(); if (chat) w.postMessage({ chat }); return }
    await self.clients.openWindow(url)
  })())
})
