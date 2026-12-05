"use client"

import { useEffect } from "react"

export interface PwaRegisterProps {
  readonly swUrl?: string
  readonly scope?: string
  readonly enabled?: boolean
}

/**
 * Registers the service worker for offline/PWA support over HTTPS or localhost.
 */
export function PwaRegister({
  swUrl = "/sw.js",
  scope = "/",
  enabled = true,
}: PwaRegisterProps) {
  useEffect(() => {
    if (!enabled) {
      return
    }

    async function registerSw() {
      if (
        typeof window !== "undefined" &&
        "serviceWorker" in navigator &&
        (window.location.protocol === "https:" ||
          window.location.hostname === "localhost" ||
          window.location.hostname === "127.0.0.1")
      ) {
        try {
          await navigator.serviceWorker.register(swUrl, { scope })
        } catch {
          // Service worker registration failed — non-critical
        }
      }
    }

    void registerSw()
  }, [enabled, scope, swUrl])

  return null
}
