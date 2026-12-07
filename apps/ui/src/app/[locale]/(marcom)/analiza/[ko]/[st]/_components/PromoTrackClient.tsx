"use client"

import { useEffect } from "react"

export function PromoTrackClient({
  parcelKey,
}: {
  readonly parcelKey: string
}) {
  useEffect(() => {
    async function track() {
      try {
        await fetch("/api/checkout/promo/track", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ parcelKey }),
        })
      } catch {
        // Ignore network errors during promo tracking
      }
    }
    track()
  }, [parcelKey])

  return null
}
