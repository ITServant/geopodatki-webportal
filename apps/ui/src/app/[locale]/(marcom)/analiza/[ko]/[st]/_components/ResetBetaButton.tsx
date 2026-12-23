"use client"

import { RotateCcw } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"

export function ResetBetaButton() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  const handleReset = async () => {
    setBusy(true)
    try {
      await fetch("/api/checkout/promo/reset", { method: "POST" })
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        handleReset()
      }}
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-1.5 text-xs font-medium text-[var(--gp-ink-muted)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)] disabled:opacity-50"
    >
      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
      {busy ? "Ponastavljam..." : "Ponastavi promocijski dostop"}
    </button>
  )
}
