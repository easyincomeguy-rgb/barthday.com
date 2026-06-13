// sw.js — オフライン動作のための控えめなキャッシュ
// 方針: HTMLは network-first（更新を取りこぼさない）、
//        ハッシュ付きアセット/同一オリジンGETは cache-first（即表示・オフライン可）。
const CACHE = 'hiroeru-v1'

self.addEventListener('install', (e) => {
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  const isDoc = req.mode === 'navigate' || req.destination === 'document'
  if (isDoc) {
    // network-first
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone()
        caches.open(CACHE).then((c) => c.put(req, copy))
        return res
      }).catch(() => caches.match(req).then((m) => m || caches.match('./index.html'))),
    )
    return
  }
  // cache-first（同一オリジンの静的アセット）
  e.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).then((res) => {
      const copy = res.clone()
      caches.open(CACHE).then((c) => c.put(req, copy))
      return res
    })),
  )
})
