import { Info } from "lucide-react"
import Link from "next/link"

export const VERIFIED_REGISTER_PROVENANCE_COPY_SL =
  "Neposredno iz 8+ uradnih registrov (GURS — Splošni pogoji / ZMVN-1, MNVP, DRSV, GeoZS, eVRD, PISRS) — preverjeni citati in datumi stanja brez AI ugibanja. GURS ETN = dejanski potrjeni tržni pravni posli (novejši posli v preverjanju so izločeni); GURS EV = modelna posplošena vrednost po ZMVN-1."

export function buildVerifiedRegisterMetaLabel(opts?: {
  etnAsOf?: string | null
  etnIsFull?: boolean
}): string | null {
  if (!opts) return null
  if (opts.etnIsFull && opts.etnAsOf) {
    return `GURS ETN stanje: ${opts.etnAsOf}`
  }

  return null
}

export function VerifiedRegisterProvenanceStrip({
  etnAsOf,
  etnIsFull,
  variant = "inline",
}: {
  etnAsOf?: string | null
  etnIsFull?: boolean
  variant?: "inline" | "floating"
}) {
  const metaLabel = buildVerifiedRegisterMetaLabel({ etnAsOf, etnIsFull })

  if (variant === "floating") {
    return (
      <div
        role="note"
        aria-label="Vir uradnih registrov"
        className="pointer-events-none fixed right-3 bottom-3 z-20 flex justify-end md:right-4 md:bottom-4"
      >
        <details className="group pointer-events-auto relative">
          <summary
            aria-label="Prikaži vire uradnih registrov"
            className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-map-overlay-bg)] text-[var(--gp-ink)] shadow-sm backdrop-blur-md transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
          >
            <Info className="h-4 w-4" aria-hidden="true" />
          </summary>
          <div className="absolute right-0 bottom-10 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-3 text-xs leading-relaxed text-[var(--gp-ink-muted)] shadow-lg">
            <p className="font-semibold text-[var(--gp-ink)]">
              Vir uradnih registrov
            </p>
            <p className="mt-1">{VERIFIED_REGISTER_PROVENANCE_COPY_SL}</p>
            {metaLabel ? (
              <p className="mt-1.5 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                {metaLabel}
              </p>
            ) : null}
          </div>
        </details>
      </div>
    )
  }

  return (
    <div
      role="note"
      aria-label="Vir uradnih registrov"
      className="relative flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl border border-l-2 border-[var(--gp-line)] border-l-[var(--gp-accent)] bg-[var(--gp-surface-muted)] px-3.5 py-2 text-xs text-[var(--gp-ink-muted)] xl:flex-nowrap"
    >
      <p
        title="Viri: GURS (Splošni pogoji / ZMVN-1), MNVP, DRSV, GeoZS, eVRD, PISRS"
        className="min-w-0 text-[var(--gp-ink)] xl:truncate"
      >
        <span>Viri: </span>
        <Link
          href="/pravno/viri"
          className="font-medium underline decoration-[var(--gp-line-control)] underline-offset-2 transition hover:text-[var(--gp-accent)] hover:decoration-[var(--gp-accent)] focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-[var(--gp-accent)] focus-visible:outline-none"
        >
          GURS (Splošni pogoji / ZMVN-1), MNVP, DRSV, GeoZS, eVRD, PISRS
        </Link>
      </p>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {metaLabel ? (
          <span className="rounded-md border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2 py-0.5 font-mono text-[11px] whitespace-nowrap text-[var(--gp-ink-muted)]">
            {metaLabel}
          </span>
        ) : null}

        <details className="group">
          <summary
            aria-label="Podrobnosti o virih in metodologiji (GURS ETN, EV, ZMVN-1)"
            className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)] focus-visible:ring-2 focus-visible:ring-[var(--gp-accent)] focus-visible:outline-none [&::-webkit-details-marker]:hidden"
          >
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Podrobnosti</span>
          </summary>
          <div className="absolute right-0 bottom-full z-30 mb-2 w-full max-w-[32rem] rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-3 text-xs leading-relaxed text-[var(--gp-ink-muted)] shadow-lg">
            <p className="font-semibold text-[var(--gp-ink)]">
              Vir uradnih registrov in metodologija
            </p>
            <p className="mt-1">{VERIFIED_REGISTER_PROVENANCE_COPY_SL}</p>
            {metaLabel ? (
              <p className="mt-1.5 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                {metaLabel}
              </p>
            ) : null}
          </div>
        </details>
      </div>
    </div>
  )
}
