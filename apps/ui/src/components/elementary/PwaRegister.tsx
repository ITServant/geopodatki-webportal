"use client"

import { useEffect } from "react"

/**
 * Registers the service worker for offline/PWA support.
 * Only runs in the browser when the app is served over HTTPS or localhost.
 */
export function PwaRegister() {
  useEffect(() => {
    async function registerSw() {
      if (
        typeof window !== "undefined" &&
        "serviceWorker" in navigator &&
        (window.location.protocol === "https:" ||
          window.location.hostname === "localhost" ||
          window.location.hostname === "127.0.0.1")
      ) {
        try {
          await navigator.serviceWorker.register("/sw.js", { scope: "/" })
        } catch {
          // Service worker registration failed — non-critical
        }
      }
    }

    registerSw()
  }, [])

  return null
}
