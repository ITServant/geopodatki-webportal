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

  return "GURS ETN: v pripravi"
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
        className="pointer-events-none fixed right-3 bottom-3 left-3 z-10 flex justify-center md:right-auto md:bottom-4 md:left-4 md:justify-start"
      >
        <div className="pointer-events-auto inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)]/92 px-3.5 py-1.5 text-[11px] leading-snug text-[var(--gp-ink-muted)] shadow-sm backdrop-blur-md">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-accent)]"
          />
          <span className="font-medium text-[var(--gp-ink)]">
            {VERIFIED_REGISTER_PROVENANCE_COPY_SL}
          </span>
          {metaLabel ? (
            <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
              · {metaLabel}
            </span>
          ) : null}
        </div>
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
