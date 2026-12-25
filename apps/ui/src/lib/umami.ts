"use client"

export type UmamiEventData = Record<string, string | number | boolean>

/**
 * Safely dispatches an event to Umami analytics.
 * No-op during SSR or when `window.umami` is unavailable.
 */
export function trackUmamiEvent(event: string, data?: UmamiEventData): void {
  if (typeof window === "undefined") return
  try {
    if (typeof window.umami?.track === "function") {
      window.umami.track(event, data)
    }
  } catch {
    // Never interrupt user flows on analytics failures.
  }
}
