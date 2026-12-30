import { WifiOff } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { Logo } from "@/components/brand/Logo"
import { OfflineReloadButton } from "@/components/elementary/OfflineReloadButton"

export const metadata: Metadata = {
  title: "Ni internetne povezave | geopodatki.si",
  description:
    "Povezava s spletom je začasno prekinjena. Ko bo povezava znova vzpostavljena, osvežite stran.",
  robots: { index: false, follow: false },
}

export default function OfflinePage() {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-[var(--gp-bg)] px-4 py-16 text-[var(--gp-ink)] sm:px-6"
      style={{
        backgroundImage:
          "linear-gradient(to right, rgba(148, 163, 184, 0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.16) 1px, transparent 1px)",
        backgroundSize: "40px 40px",
      }}
    >
      <div className="mx-auto w-full max-w-lg rounded-3xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-8 text-center shadow-sm sm:p-10">
        <div className="mb-6 flex justify-center">
          <Logo wordmarkPx={22} />
        </div>

        <div className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border border-[var(--gp-accent)]/30 bg-[var(--gp-accent)]/10 px-3.5 py-1 font-mono text-xs font-semibold tracking-wide text-[var(--gp-accent)]">
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          <span>BREZ POVEZAVE</span>
        </div>

        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Ni internetne povezave
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--gp-ink-muted)] sm:text-base">
          Trenutno ni povezave z omrežjem. Ko bo internetna povezava znova
          vzpostavljena, poskusite stran ponovno naložiti.
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <OfflineReloadButton />
          <Link
            href="/sl"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-5 py-2.5 text-sm font-medium text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
          >
            Domača stran
          </Link>
        </div>

        <p className="mt-6 text-xs text-[var(--gp-ink-muted)]">
          ECO-VIVO d.o.o. · Podpora:{" "}
          <a
            href="mailto:podpora@geopodatki.si"
            className="font-semibold text-[var(--gp-ink)] underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
          >
            podpora@geopodatki.si
          </a>
        </p>
      </div>
    </div>
  )
}
