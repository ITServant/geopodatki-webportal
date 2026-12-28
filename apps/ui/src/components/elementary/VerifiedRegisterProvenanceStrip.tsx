import { Info } from "lucide-react"

export const VERIFIED_REGISTER_PROVENANCE_COPY_SL =
  "Neposredno iz 8+ uradnih registrov (GURS — Splošni pogoji / ZMVN-1, MNVP, DRSV, GeoZS, eVRD, PISRS) — preverjeni citati in datumi stanja brez AI ugibanja. GURS ETN = dejanski potrjeni tržni posli (TRZNOST_POSLA = 1; novejši posli 'V preverjanju' = 5 so izločeni); GURS EV = modelna posplošena vrednost po ZMVN-1."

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
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-l-2 border-[var(--gp-line)] border-l-[var(--gp-accent)] bg-[var(--gp-surface-muted)] px-4 py-2.5 text-xs text-[var(--gp-ink-muted)]"
    >
      <span className="text-[var(--gp-ink)]">
        {VERIFIED_REGISTER_PROVENANCE_COPY_SL}
      </span>
      {metaLabel ? (
        <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
          {metaLabel}
        </span>
      ) : null}
    </div>
  )
}
