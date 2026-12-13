"use client"

import { useEffect } from "react"

/**
 * Registers the service worker for offline/PWA support.
 * Only runs in the browser when the app is served over HTTPS or localhost.
 */
export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return
    }

    if (process.env.NODE_ENV !== "production") {
      void (async () => {
        try {
          const registrations = await navigator.serviceWorker.getRegistrations()
          await Promise.all(registrations.map((r) => r.unregister()))
          if ("caches" in window) {
            const keys = await caches.keys()
            await Promise.all(keys.map((k) => caches.delete(k)))
          }
        } catch {
          // Non-critical cleanup in development
        }
      })()

      return
    }

    async function registerSw() {
      if (
        window.location.protocol === "https:" ||
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1"
      ) {
        try {
          await navigator.serviceWorker.register("/sw.js", { scope: "/" })
        } catch {
          // Service worker registration failed — non-critical
        }
      }
    }

    void registerSw()
  }, [])

  return null
}
