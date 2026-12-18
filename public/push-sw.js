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
    // The app is open in front: it shows the message (or rings) itself. (Safari needs every push shown, so not there.)
    if (focused && !apple) return
    const base = self.registration.scope
    // One-to-one (d.call) and group calls (d.gcall) ring the same way.
    d.call = d.call || d.gcall
    await self.registration.showNotification(d.title || 'Nuronchat', {
      body: d.body || '',
      icon: d.icon || base + 'icons/icon-192.png',
      badge: base + 'icons/icon-192.png',
      tag: d.call ? 'call-' + d.call : d.chat || 'nuronchat',
      renotify: true,
      // A call keeps ringing on screen until it is tapped or dismissed.
      requireInteraction: !!d.call,
      vibrate: d.call ? [400, 200, 400, 200, 400] : undefined,
      data: { chat: d.chat, call: d.call },
    })
    // A call is only worth answering for 45 seconds.
    if (d.call) setTimeout(async () => {
      for (const n of await self.registration.getNotifications({ tag: 'call-' + d.call })) n.close()
    }, 45000)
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
