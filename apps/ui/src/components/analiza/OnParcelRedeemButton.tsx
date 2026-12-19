"use client"

import { useState } from "react"

/**
 * On-parcel `vpogled` redemption (blueprint §3.3): atomic POST to
 * /API/analiza/redeem, then full reload so the server-rendered entitlements
 * pick up the new permanent `ops.parcel_unlock` row.
 */
export function OnParcelRedeemButton({
  parcelEid,
  deepOpnEligible,
  signedIn,
}: {
  parcelEid: string
  deepOpnEligible: boolean
  signedIn: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  if (!signedIn) return null

  const redeem = async (deepOpn: boolean) => {
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch("/api/analiza/redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ parcelEid, deepOpn }),
      })
      const data = (await res.json()) as { unlocked?: boolean; error?: string }
      if (res.ok && data.unlocked) {
        window.location.reload()

        return
      }
      setMessage(data.error ?? "Odklepanje ni uspelo.")
    } catch {
      setMessage("Omrežna napaka. Poskusite znova.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {deepOpnEligible ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            void redeem(true)
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--gp-accent)] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
        >
          Odkleni z globinskim OPN (2 vpogleda)
        </button>
      ) : null}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void redeem(false)
        }}
        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-accent)] bg-[var(--gp-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--gp-accent)] transition hover:bg-[var(--gp-accent)] hover:text-white disabled:opacity-50"
      >
        Odkleni s paketom (1 vpogled)
      </button>
      {message ? (
        <p className="text-xs font-medium text-[var(--gp-status-warn)]">
          {message}
        </p>
      ) : null}
    </div>
  )
}
