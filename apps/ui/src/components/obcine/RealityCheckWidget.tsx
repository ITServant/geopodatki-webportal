"use client"

import { useMemo, useState } from "react"

export interface RealityCheckWidgetProps {
  municipalityName: string
  p25EurM2: number | null
  medianEurM2: number | null
  p75EurM2: number | null
  sampleCount: number
  asOf: string | null
  periodLabel?: string | null
}

function formatEur(n: number): string {
  const formatter = new Intl.NumberFormat("sl-SI", {
    maximumFractionDigits: 0,
  })

  return formatter.format(n)
}

export function RealityCheckWidget(props: RealityCheckWidgetProps) {
  // Never render fabricated benchmarks when n < 5
  if (props.sampleCount < 5 || props.medianEurM2 === null) {
    return null
  }

  return (
    <RealityCheckWidgetContent {...props} medianEurM2={props.medianEurM2} />
  )
}

function RealityCheckWidgetContent({
  municipalityName,
  p25EurM2,
  medianEurM2,
  p75EurM2,
  sampleCount,
  asOf,
  periodLabel,
}: RealityCheckWidgetProps & { medianEurM2: number }) {
  const [askingPrice, setAskingPrice] = useState("")
  const [areaM2, setAreaM2] = useState("")

  const result = useMemo(() => {
    const price = Number(askingPrice.replace(",", "."))
    const area = Number(areaM2.replace(",", "."))
    if (
      !Number.isFinite(price) ||
      !Number.isFinite(area) ||
      price <= 0 ||
      area <= 0
    ) {
      return null
    }
    const unitPrice = Math.round(price / area)
    const diffPct = Math.round(((unitPrice - medianEurM2) / medianEurM2) * 100)
    let band: "below" | "within" | "above" = "within"
    if (p25EurM2 !== null && unitPrice < p25EurM2) band = "below"
    else if (p75EurM2 !== null && unitPrice > p75EurM2) band = "above"

    return { unitPrice, diffPct, band }
  }, [askingPrice, areaM2, p25EurM2, medianEurM2, p75EurM2])

  return (
    <section
      aria-labelledby="reality-check-heading"
      className="rounded-2xl border border-l-2 border-[var(--gp-line)] border-l-[var(--gp-accent)] bg-[var(--gp-surface)] p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2
            id="reality-check-heading"
            className="text-base font-semibold tracking-tight"
          >
            Preveri realno ceno — {municipalityName}
          </h2>
          <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
            Primerjava oglaševane cene s potrjenimi tržnimi posli GURS ETN (
            <span className="gp-num">n = {sampleCount}</span>
            {periodLabel
              ? ` · zadnjih 24 mesecev preverjenih poslov: ${periodLabel}`
              : asOf
                ? ` · stanje ${asOf} · zadnjih 24 mesecev`
                : " · zadnjih 24 mesecev"}
            ).
          </p>
        </div>
        <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-bg)] px-2.5 py-1 font-mono text-[11px] text-[var(--gp-ink-muted)]">
          P25 {p25EurM2 !== null ? `${formatEur(p25EurM2)} €` : "—"} · Mediana{" "}
          {formatEur(medianEurM2)} € · P75{" "}
          {p75EurM2 !== null ? `${formatEur(p75EurM2)} €` : "—"}
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium text-[var(--gp-ink-muted)]">
          Oglaševana cena (€)
          <input
            type="number"
            min="1"
            inputMode="decimal"
            value={askingPrice}
            onChange={(e) => setAskingPrice(e.target.value)}
            placeholder="npr. 250000"
            className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
          />
        </label>
        <label className="block text-xs font-medium text-[var(--gp-ink-muted)]">
          Uporabna površina (m²)
          <input
            type="number"
            min="1"
            inputMode="decimal"
            value={areaM2}
            onChange={(e) => setAreaM2(e.target.value)}
            placeholder="npr. 75"
            className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
          />
        </label>
      </div>

      {result ? (
        <div className="mt-4 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="gp-num text-sm font-bold">
              {formatEur(result.unitPrice)} €/m²
              <span className="ml-2 font-normal text-[var(--gp-ink-muted)]">
                ({result.diffPct >= 0 ? "+" : ""}
                {result.diffPct} % glede na mediano ETN)
              </span>
            </p>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                result.band === "below"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : result.band === "above"
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : "bg-sky-500/15 text-sky-700 dark:text-sky-300"
              }`}
            >
              {result.band === "below"
                ? "Pod P25 (nižji razpon)"
                : result.band === "above"
                  ? "Nad P75 (višji razpon)"
                  : "Znotraj tržnega razpona (P25–P75)"}
            </span>
          </div>
        </div>
      ) : null}

      <p className="mt-3 text-[11px] leading-relaxed text-[var(--gp-ink-muted)]">
        Neposredni uradni državni podatki brez AI ugibanja — informativni
        pregled preteklih potrjenih pogodb GURS ETN (neposodobljene pogodbe
        2025/2026 s statusom »V preverjanju«, <code>TRZNOST_POSLA = 5</code>, so
        izločene). Ni uradna individualna cenitev ali pravno mnenje.
      </p>
    </section>
  )
}
