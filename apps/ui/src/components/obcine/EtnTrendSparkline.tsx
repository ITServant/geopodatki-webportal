export interface EtnTrendPoint {
  year: number
  medianEurM2: number
  sampleCount: number
}

export interface EtnTrendSparklineProps {
  points: EtnTrendPoint[]
  municipalityName: string
}

function formatEur(n: number): string {
  const formatter = new Intl.NumberFormat("sl-SI", {
    maximumFractionDigits: 0,
  })

  return formatter.format(n)
}

export function EtnTrendSparkline({
  points,
  municipalityName,
}: EtnTrendSparklineProps) {
  const valid = points
    .filter((p) => p.sampleCount >= 5 && Number.isFinite(p.medianEurM2))
    .sort((a, b) => a.year - b.year)

  if (valid.length < 2) {
    return null
  }

  const width = 320
  const height = 84
  const padX = 16
  const padY = 12
  const values = valid.map((p) => p.medianEurM2)
  const minVal = Math.min(...values)
  const maxVal = Math.max(...values)
  const span = Math.max(1, maxVal - minVal)

  const coords = valid.map((p, i) => {
    const x = padX + (i / Math.max(1, valid.length - 1)) * (width - padX * 2)
    const y =
      height - padY - ((p.medianEurM2 - minVal) / span) * (height - padY * 2)

    return { ...p, x, y }
  })

  const polyline = coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ")
  const first = valid[0]!
  const last = valid.at(-1)!
  const pctChange = Math.round(
    ((last.medianEurM2 - first.medianEurM2) / first.medianEurM2) * 100
  )

  return (
    <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight">
          Trend cen ETN ({first.year}–{last.year}) — {municipalityName}
        </h2>
        <span className="gp-num font-mono text-xs font-semibold text-[var(--gp-accent-strong)]">
          {pctChange >= 0 ? "+" : ""}
          {pctChange} % ({first.year} → {last.year})
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-3 h-24 w-full max-w-md overflow-visible"
        role="img"
        aria-label={`Trend mediane cen GURS ETN za občino ${municipalityName} med ${first.year} in ${last.year}`}
      >
        <polyline
          fill="none"
          stroke="var(--gp-accent)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={polyline}
        />
        {coords.map((c) => (
          <circle
            key={c.year}
            cx={c.x}
            cy={c.y}
            r="3.5"
            fill="var(--gp-accent-strong)"
          />
        ))}
      </svg>

      <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
        {valid.map((p) => (
          <div
            key={p.year}
            className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-2.5 py-1.5"
          >
            <p className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
              {p.year} · n={p.sampleCount}
            </p>
            <p className="gp-num font-semibold">
              {formatEur(p.medianEurM2)} €/m²
            </p>
          </div>
        ))}
      </div>
    </section>
  )
}
