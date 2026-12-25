"use client"

import { useEffect } from "react"

import { trackUmamiEvent } from "@/lib/umami"

export function getPurchaseBeaconStorageKey(orderId: string): string {
  return `gp_umami_purchase_${orderId}`
}

export function firePurchaseCompletedOnce(
  orderId: string | null | undefined,
  sku: string | null | undefined
): boolean {
  if (!orderId || !sku || typeof window === "undefined") return false
  const storageKey = getPurchaseBeaconStorageKey(orderId)
  try {
    if (window.sessionStorage.getItem(storageKey)) {
      return false
    }
    trackUmamiEvent("purchase_completed", { sku })
    window.sessionStorage.setItem(storageKey, "1")

    return true
  } catch {
    return false
  }
}

export function PurchaseCompletedBeacon({
  orderId,
  sku,
}: {
  readonly orderId: string | null | undefined
  readonly sku: string | null | undefined
}) {
  useEffect(() => {
    firePurchaseCompletedOnce(orderId, sku)
  }, [orderId, sku])

  return null
}
