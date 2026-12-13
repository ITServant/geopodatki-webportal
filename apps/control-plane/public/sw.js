const STATIC_CACHE = "gp-admin-static-v1"
const STATIC_ASSETS = [
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
]
const IS_LOCAL_DEV =
  self.location.hostname === "localhost" ||
  self.location.hostname === "127.0.0.1"

self.addEventListener("install", (event) => {
  if (IS_LOCAL_DEV) {
    self.skipWaiting()

    return
  }
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE)
      await cache.addAll(STATIC_ASSETS)
    })()
  )
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  if (IS_LOCAL_DEV) {
    event.waitUntil(
      (async () => {
        const keys = await caches.keys()
        await Promise.all(keys.map((key) => caches.delete(key)))
        await self.registration.unregister()
      })()
    )
    self.clients.claim()

    return
  }
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE)
          .map((key) => caches.delete(key))
      )
    })()
  )
  self.clients.claim()
})

self.addEventListener("fetch", (event) => {
  if (IS_LOCAL_DEV) return
  const req = event.request
  if (req.method !== "GET") return

  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Strictly NEVER cache /API/*, /login, or authenticated HTML pages
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/login") ||
    req.mode === "navigate" ||
    (req.headers.get("accept") || "").includes("text/html")
  ) {
    event.respondWith(
      (async () => {
        try {
          return await fetch(req)
        } catch {
          if (req.mode === "navigate") {
            return new Response(
              '<!doctype html><html lang="sl"><meta charset="utf-8"><title>Brez povezave</title><body style="font-family:sans-serif;background:#F7F5F0;color:#111;padding:32px;"><h1>Povezava ni na voljo</h1><p>Nadzorna plošča zahteva aktivno internetno povezavo.</p></body></html>',
              {
                status: 503,
                headers: {
                  "Content-Type": "text/html; charset=utf-8",
                  "Cache-Control": "private, no-store",
                },
              }
            )
          }

          return new Response("Offline", { status: 503 })
        }
      })()
    )

    return
  }

  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(req)

        return cached || fetch(req)
      })()
    )
  }
})
