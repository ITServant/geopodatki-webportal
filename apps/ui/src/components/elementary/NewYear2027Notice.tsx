"use client"

import { Sparkles, X } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

const STORAGE_KEY = "gp_ny2027_notice_dismissed"
const CUTOFF_MS = Date.parse("2027-01-01T00:00:00+01:00")

export function NewYear2027Notice() {
  const [open, setOpen] = useState(false)
  const [visible, setVisible] = useState(false)

  const dismiss = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEY, "1")
    } catch {
      // Ignore storage errors (private mode / blocked storage)
    }
    setVisible(false)
    setOpen(false)
  }, [])

  useEffect(() => {
    if (Date.now() >= CUTOFF_MS) return

    let alreadyDismissed: boolean
    try {
      alreadyDismissed = localStorage.getItem(STORAGE_KEY) === "1"
    } catch {
      return
    }
    if (alreadyDismissed) return

    let innerRafId = 0
    const rafId = requestAnimationFrame(() => {
      setOpen(true)
      innerRafId = requestAnimationFrame(() => {
        setVisible(true)
      })
    })

    return () => {
      cancelAnimationFrame(rafId)
      cancelAnimationFrame(innerRafId)
    }
  }, [])

  useEffect(() => {
    if (!open) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss()
      }
    }

    document.addEventListener("keydown", onKeyDown)

    return () => {
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open, dismiss])

  if (!open) return null

  return (
    <aside
      role="region"
      aria-label="Obvestilo ob prehodu v leto 2027"
      aria-labelledby="gp-ny2027-title"
      aria-describedby="gp-ny2027-description"
      className={`fixed inset-x-3 bottom-3 z-[90] transition-all duration-200 ease-out motion-reduce:transform-none motion-reduce:transition-none sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[360px] ${
        visible
          ? "translate-y-0 opacity-100"
          : "pointer-events-none translate-y-2 opacity-0"
      }`}
    >
      {/* Non-blocking floating notice card */}
      <div className="relative rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-3 text-xs text-[var(--gp-ink)] shadow-lg sm:p-4 sm:text-sm">
        {/* Hairline terracotta accent glow at top */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-[var(--gp-accent)] to-transparent opacity-70"
        />

        {/* Close button */}
        <button
          type="button"
          onClick={dismiss}
          aria-label="Zapri obvestilo"
          className="absolute top-3 right-3 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[var(--gp-ink-muted)] transition hover:border-[var(--gp-line)] hover:bg-[var(--gp-surface-muted)] hover:text-[var(--gp-ink)] focus-visible:ring-2 focus-visible:ring-[var(--gp-accent)] focus-visible:outline-none motion-reduce:transition-none"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Kicker */}
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5">
          <Sparkles
            className="h-3 w-3 text-[var(--gp-accent)]"
            aria-hidden="true"
          />
          <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-[var(--gp-ink-muted)] uppercase">
            NOVO LETO 2027
          </span>
        </div>

        {/* Title */}
        <h2
          id="gp-ny2027-title"
          className="mt-2.5 pr-8 text-base font-bold tracking-[-0.015em] text-[var(--gp-ink)]"
        >
          Srečno novo leto 2027
        </h2>

        {/* Body */}
        <p
          id="gp-ny2027-description"
          className="mt-1.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]"
        >
          Hvala, ker ste z nami. Od 1. 1. 2027 naprej bo geopodatki.si na voljo
          v polnem obsegu z vsemi paketi in storitvami.
        </p>

        {/* Action + note */}
        <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-[var(--gp-line)] pt-3">
          <p className="text-[11px] leading-snug text-[var(--gp-ink-muted)]">
            Do 31. 12. 2026 delujemo v testnem obdobju.
          </p>
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-[var(--gp-accent-strong)] px-3.5 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] focus-visible:ring-2 focus-visible:ring-[var(--gp-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--gp-surface)] focus-visible:outline-none motion-reduce:transition-none"
          >
            Razumem
          </button>
        </div>
      </div>
    </aside>
  )
}
