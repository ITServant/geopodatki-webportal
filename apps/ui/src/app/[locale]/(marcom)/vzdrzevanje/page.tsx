import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"

import { MaintenanceRetryButton } from "./_components/MaintenanceRetryButton"

export const metadata: Metadata = {
  title: "Vzdrževanje sistema | geopodatki.si",
  description:
    "Načrtovano vzdrževanje portala geopodatki.si. Posodabljamo prostorske sloje in infrastrukturo.",
  robots: { index: false, follow: false },
}

export default async function MaintenancePage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <main
        className="mx-auto flex w-full flex-1 flex-col items-center justify-center px-4 py-16 text-center sm:px-6"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(148, 163, 184, 0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.16) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      >
        <div className="w-full max-w-2xl space-y-6 rounded-3xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-8 shadow-sm sm:p-10">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 font-mono text-xs font-semibold tracking-wide text-amber-700 dark:text-amber-300">
            <span
              className="h-2 w-2 animate-pulse rounded-full bg-amber-500"
              aria-hidden="true"
            />
            503 · NAČRTOVANO VZDRŽEVANJE
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Portal je začasno v vzdrževanju
            </h1>
            <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)] sm:text-base">
              Trenutno posodabljamo prostorske podatkovne sloje in strežniško
              infrastrukturo. Dela običajno trajajo le nekaj minut.
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-4 py-3 text-left text-xs leading-relaxed text-[var(--gp-ink-muted)]">
            <strong className="font-semibold text-[var(--gp-ink)]">
              Status:
            </strong>{" "}
            Vaši obstoječi podatki, izdelana poročila in naročila so varno
            shranjeni. Po zaključku posodobitve bo storitev samodejno znova na
            voljo.
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <MaintenanceRetryButton />
            <Link
              href="/zemljevid"
              className="inline-flex min-h-[44px] items-center rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-5 py-2.5 text-sm font-medium text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
            >
              Nazaj na zemljevid
            </Link>
          </div>

          <p className="text-xs text-[var(--gp-ink-muted)]">
            ECO-VIVO d.o.o. · Podpora:{" "}
            <a
              href="mailto:podpora@geopodatki.si"
              className="font-semibold text-[var(--gp-ink)] underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
            >
              podpora@geopodatki.si
            </a>
          </p>
        </div>
      </main>
      <MarcomFooter />
    </div>
  )
}
