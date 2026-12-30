"use client"

import { RefreshCw } from "lucide-react"

export function OfflineReloadButton() {
  return (
    <button
      type="button"
      onClick={() => {
        window.location.reload()
      }}
      className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-6 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] shadow-sm transition hover:bg-[var(--gp-accent)]"
    >
      <RefreshCw className="h-4 w-4" aria-hidden="true" />
      Poskusi znova
    </button>
  )
}

OfflineReloadButton.displayName = "OfflineReloadButton"
