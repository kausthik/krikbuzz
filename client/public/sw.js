// Keeps the app itself available offline, and shows wicket alerts.
// The last score is saved by the page (src/saved.ts), not here.
const CACHE = 'krikbuzz-shell'

/** Saves the page and every file it links to, and drops files from older versions. */
async function saveShell(response) {
  const html = await response.clone().text()
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1])
  const cache = await caches.open(CACHE)
  const missing = []
  for (const file of files) if (!(await cache.match(file))) missing.push(file)
  await cache.addAll(missing)
  // Last, so the saved page never points at files we do not have
  await cache.put('/', response)
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url)
    if (pathname !== '/' && !files.includes(pathname)) await cache.delete(request)
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(fetch('/').then(saveShell))
})
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (!response.ok) throw new Error(`Status ${response.status}`)
          event.waitUntil(saveShell(response.clone()).catch(() => {}))
          return response
        })
        .catch(async () => (await caches.match('/')) ?? Response.error()),
    )
  } else {
    // Built files have a hash in their name, so a saved copy is never out of date
    event.respondWith(caches.match(request).then((saved) => saved ?? fetch(request)))
  }
})

self.addEventListener('push', (event) => {
  const { title, body } = event.data.json()
  // One tag, so a new wicket replaces the last alert instead of piling up
  event.waitUntil(
    self.registration.showNotification(title, { body, icon: '/icon-192.png', tag: 'wicket', renotify: true }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(([open]) => (open ? open.focus() : self.clients.openWindow('/'))),
  )
})
