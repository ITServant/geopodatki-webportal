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
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gp-ny2027-title"
      aria-describedby="gp-ny2027-description"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Zapri obvestilo"
        onClick={dismiss}
        className={`fixed inset-0 bg-[var(--gp-bg)]/70 backdrop-blur-sm transition-opacity duration-200 motion-reduce:transition-none ${
          visible ? "opacity-100" : "opacity-0"
        }`}
      />

      {/* Modal card */}
      <div
        className={`relative z-10 w-full max-w-md rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)]/95 p-6 text-[var(--gp-ink)] shadow-2xl backdrop-blur-xl transition-all duration-200 ease-out motion-reduce:transform-none motion-reduce:transition-none sm:p-7 ${
          visible
            ? "translate-y-0 scale-100 opacity-100"
            : "translate-y-2 scale-[0.98] opacity-0"
        }`}
      >
        {/* Hairline terracotta accent glow at top */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[var(--gp-accent)] to-transparent opacity-70"
        />

        {/* Close button */}
        <button
          type="button"
          onClick={dismiss}
          aria-label="Zapri"
          className="absolute top-4 right-4 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[var(--gp-ink-muted)] transition hover:border-[var(--gp-line)] hover:bg-[var(--gp-surface-muted)] hover:text-[var(--gp-ink)] focus-visible:ring-2 focus-visible:ring-[var(--gp-accent)] focus-visible:outline-none"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* Kicker */}
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2.5 py-1">
          <Sparkles
            className="h-3.5 w-3.5 text-[var(--gp-accent)]"
            aria-hidden="true"
          />
          <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-[var(--gp-ink-muted)] uppercase">
            NOVO LETO 2027
          </span>
        </div>

        {/* Title */}
        <h2
          id="gp-ny2027-title"
          className="mt-4 text-xl font-bold tracking-[-0.02em] text-[var(--gp-ink)] sm:text-2xl"
        >
          Srečno novo leto 2027
        </h2>

        {/* Body */}
        <p
          id="gp-ny2027-description"
          className="mt-2.5 text-sm leading-relaxed text-[var(--gp-ink-muted)]"
        >
          Hvala, ker ste z nami. Od 1. 1. 2027 naprej bo geopodatki.si na voljo
          v polnem obsegu z vsemi paketi in storitvami.
        </p>

        {/* CTA */}
        <div className="mt-6">
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--gp-accent-strong)] px-4 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] focus-visible:ring-2 focus-visible:ring-[var(--gp-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--gp-surface)] focus-visible:outline-none"
          >
            Razumem
          </button>
        </div>

        {/* Muted disclaimer */}
        <p className="mt-4 border-t border-[var(--gp-line)] pt-3 text-[11px] leading-relaxed text-[var(--gp-ink-muted)]">
          Do 31. 12. 2026 portal deluje v testnem obdobju; s 1. 1. 2027
          prehajamo na redno plačljivo delovanje.
        </p>
      </div>
    </div>
  )
}
