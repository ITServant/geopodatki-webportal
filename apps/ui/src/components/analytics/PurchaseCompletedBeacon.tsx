"use client"

import { useEffect } from "react"

import { trackUmamiEvent } from "@/lib/umami"

export function getPurchaseBeaconStorageKey(orderId: string): string {
  return `gp_umami_purchase_${orderId}`
}

export function firePurchaseCompletedOnce(
  orderId: string | null | undefined,
  sku: string | null | undefined,
  method?: string | null
): boolean {
  if (!orderId || !sku || typeof window === "undefined") return false
  const storageKey = getPurchaseBeaconStorageKey(orderId)
  try {
    if (window.sessionStorage.getItem(storageKey)) {
      return false
    }
    // Intentionally omits revenue/currency so Umami Revenue is recorded ONLY
    // once by the authoritative server-side `order_paid_confirmed` event.
    const eventData: Record<string, string> = { sku, flow: "b2c" }
    if (method) eventData.method = method
    trackUmamiEvent("checkout_complete", eventData)
    window.sessionStorage.setItem(storageKey, "1")

    return true
  } catch {
    return false
  }
}

export function PurchaseCompletedBeacon({
  orderId,
  sku,
  method,
}: {
  readonly orderId: string | null | undefined
  readonly sku: string | null | undefined
  readonly method?: string | null
}) {
  useEffect(() => {
    firePurchaseCompletedOnce(orderId, sku, method)
  }, [orderId, sku, method])

  return null
}
