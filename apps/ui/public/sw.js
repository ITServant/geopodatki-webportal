// ═══════════════════════════════════════════════════════════════════════════
// PWA Service Worker — Offline-first caching with Workbox-style strategies
// ═══════════════════════════════════════════════════════════════════════════

const APP_SLUG =
  new URL(self.location.href).searchParams
    .get("slug")
    ?.toLowerCase()
    .replaceAll(/[^a-z0-9-]/g, "-") || "app"
const CACHE_PREFIX = `${APP_SLUG}-`
const CACHE_VERSION = "v2"
const STATIC_CACHE = `${CACHE_PREFIX}static-${CACHE_VERSION}`
const PAGE_CACHE = `${CACHE_PREFIX}pages-${CACHE_VERSION}`
const API_CACHE = `${CACHE_PREFIX}api-${CACHE_VERSION}`
const FONT_CACHE = `${CACHE_PREFIX}fonts-${CACHE_VERSION}`

// ─── Install: pre-cache critical assets ───
self.addEventListener("install", (event) => {
  self.skipWaiting()
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      return cache.addAll([
        "/",
        "/favicon.ico",
        "/favicon.svg",
        "/manifest.json",
      ])
    })
  )
})

// ─── Activate: clean up old caches ───
self.addEventListener("activate", (event) => {
  const expectedCaches = new Set([
    STATIC_CACHE,
    PAGE_CACHE,
    API_CACHE,
    FONT_CACHE,
  ])
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter(
            (name) => name.startsWith(CACHE_PREFIX) && !expectedCaches.has(name)
          )
          .map((name) => caches.delete(name))
      )
    })
  )
})

// ─── Fetch: runtime caching strategies ───
self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)

  // Skip non-GET requests and browser extensions
  if (request.method !== "GET") return
  if (!url.protocol.startsWith("http")) return

  // Never intercept Next.js dev/HMR/RSC streams or auth session endpoints
  if (
    url.pathname.startsWith("/_next/") ||
    url.pathname.startsWith("/api/auth/") ||
    url.searchParams.has("_rsc") ||
    request.headers.get("RSC") === "1" ||
    request.headers.get("Accept")?.includes("text/event-stream")
  ) {
    return
  }

  // ── Static assets (JS, CSS, images, fonts) ──
  if (
    request.destination === "script" ||
    request.destination === "style" ||
    request.destination === "image" ||
    request.destination === "font"
  ) {
    event.respondWith(cacheFirst(request, STATIC_CACHE))

    return
  }

  // ── Font files from Google Fonts or self-hosted ──
  if (
    url.hostname === "fonts.googleapis.com" ||
    url.hostname === "fonts.gstatic.com" ||
    request.destination === "font"
  ) {
    event.respondWith(cacheFirst(request, FONT_CACHE))

    return
  }

  // ── Navigation requests (HTML pages) ──
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, PAGE_CACHE))

    return
  }

  // ── API requests (Strapi content) ──
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/strapi/")) {
    event.respondWith(networkFirst(request, API_CACHE))

    return
  }

  // ── Everything else: stale-while-revalidate ──
  event.respondWith(staleWhileRevalidate(request, STATIC_CACHE))
})

// ─── Caching Strategies ───

/**
 * Cache-first: serve from cache, fall back to network.
 * Best for immutable assets (JS, CSS, fonts, images).
 */
async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request)
  if (cached) return cached

  try {
    const response = await fetch(request)
    if (response.ok) {
      const cache = await caches.open(cacheName)
      cache.put(request, response.clone())
    }

    return response
  } catch {
    // If both cache and network fail, return offline fallback for navigations
    if (request.mode === "navigate") {
      return caches.match("/offline")
    }

    return new Response("Offline", { status: 503 })
  }
}

/**
 * Network-first: try network, fall back to cache.
 * Best for HTML pages and API responses that change frequently.
 */
async function networkFirst(request, cacheName) {
  try {
    const response = await fetch(request)
    if (response.ok) {
      const cache = await caches.open(cacheName)
      cache.put(request, response.clone())
    }

    return response
  } catch {
    const cached = await caches.match(request)
    if (cached) return cached

    // Return offline fallback for navigations
    if (request.mode === "navigate") {
      return caches.match("/offline")
    }

    return new Response("Offline", { status: 503 })
  }
}

/**
 * Stale-while-revalidate: serve cached, update in background.
 * Best for assets that change occasionally.
 */
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request)

  const fetchPromise = fetch(request)
    .then((response) => {
      if (response.ok) {
        cache.put(request, response.clone())
      }

      return response
    })
    .catch(() => cached)

  return cached || fetchPromise
}
