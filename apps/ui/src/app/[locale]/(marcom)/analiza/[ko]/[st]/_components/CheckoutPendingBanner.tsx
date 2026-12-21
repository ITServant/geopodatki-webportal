"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"

import { trackEvent } from "@/lib/analytics"

export function CheckoutPendingBanner({
  orderId,
  sessionId,
}: {
  readonly orderId: string | null
  readonly sessionId: string | null
}) {
  const router = useRouter()
  const [polling, setPolling] = useState(Boolean(orderId || sessionId))
  const [refreshing, setRefreshing] = useState(false)

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      if (orderId || sessionId) {
        const params = new URLSearchParams()
        if (orderId) params.set("order", orderId)
        if (sessionId) params.set("session_id", sessionId)
        const res = await fetch(`/api/checkout/status?${params.toString()}`, {
          cache: "no-store",
        })
        if (res.ok) {
          const data = (await res.json()) as { paid?: boolean }
          if (data.paid) {
            trackEvent({
              name: "payment_completed",
              props: { source: "checkout_manual_refresh" },
            })
            setPolling(false)
          }
        }
      }
    } catch {
      // Fall through to router.refresh() so the server component re-checks
    } finally {
      router.refresh()
      setRefreshing(false)
    }
  }

  useEffect(() => {
    if (!orderId && !sessionId) {
      return
    }

    let cancelled = false
    let attempts = 0
    const maxAttempts = 8 // 8 * 2.5s = 20s

    const checkStatus = async () => {
      attempts += 1
      try {
        const params = new URLSearchParams()
        if (orderId) params.set("order", orderId)
        if (sessionId) params.set("session_id", sessionId)
        const res = await fetch(`/api/checkout/status?${params.toString()}`, {
          cache: "no-store",
        })
        if (res.ok) {
          const data = (await res.json()) as { paid?: boolean }
          if (data.paid && !cancelled) {
            trackEvent({
              name: "payment_completed",
              props: { source: "checkout_poll" },
            })
            setPolling(false)
            router.refresh()

            return
          }
        }
      } catch {
        // Ignore transient network error; next interval will retry
      }
      if (attempts >= maxAttempts && !cancelled) {
        setPolling(false)
      }
    }

    const timer = setInterval(() => {
      if (attempts >= maxAttempts) {
        clearInterval(timer)
        if (!cancelled) setPolling(false)

        return
      }
      void checkStatus()
    }, 2500)

    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [orderId, sessionId, router])

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-semibold">
          {polling
            ? "Preverjamo potrditev plačila pri Stripe …"
            : "Čakamo na potrditev plačila …"}
        </p>
        <p className="mt-0.5 text-xs text-amber-900/90">
          Če se dostop ne odklene samodejno v nekaj sekundah, osvežite stran ali
          preverite e-poštni predal za povezavo do poročila.
        </p>
      </div>
      <button
        type="button"
        disabled={refreshing}
        onClick={() => void handleRefresh()}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100 disabled:opacity-60"
      >
        {refreshing ? "Osvežujem …" : "Osveži stran"}
      </button>
    </div>
  )
}
