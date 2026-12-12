"use client"

import { AlertTriangle } from "lucide-react"
import { useEffect, useState } from "react"

import { MarcomBreadcrumbs } from "@/components/elementary/MarcomBreadcrumbs"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { TermHint } from "@/components/ui/TermHint"
import { formatDecimalSI, formatEur } from "@/lib/format-si"
import {
  calculateIzracun,
  computeMaxPermissibleBtpM2,
  DEFAULT_NET_TO_GROSS_FACTOR_PCT,
  type VatRateOption,
} from "@/lib/izracun-math"

export function IzracunClient() {
  const [parcelLabel, setParcelLabel] = useState<string | null>(null)
  const [landPriceEur, setLandPriceEur] = useState(120_000)
  const [areaM2, setAreaM2] = useState(600)
  const [fiInput, setFiInput] = useState("0.40")
  const [btpM2, setBtpM2] = useState(220)
  const [netFactorPct, setNetFactorPct] = useState(
    DEFAULT_NET_TO_GROSS_FACTOR_PCT
  )
  const [buildCostPerM2, setBuildCostPerM2] = useState(1850)
  const [utilityContributionEur, setUtilityContributionEur] = useState(14_000)
  const [designSupervisionEur, setDesignSupervisionEur] = useState(18_000)
  const [salePricePerM2, setSalePricePerM2] = useState(3200)
  const [vatRatePct, setVatRatePct] = useState<VatRateOption>(9.5)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const rawArea = params.get("areaM2")
    const rawFi = params.get("fi")
    const rawLabel = params.get("parcelLabel")

    if (!rawArea && !rawFi && !rawLabel) return

    const parsedArea = rawArea ? Number(rawArea) : NaN
    const parsedFi = rawFi ? Number(rawFi.replace(",", ".")) : NaN

    const rafId = requestAnimationFrame(() => {
      const nextArea =
        Number.isFinite(parsedArea) && parsedArea > 0
          ? Math.round(parsedArea)
          : 600
      if (Number.isFinite(parsedArea) && parsedArea > 0) {
        setAreaM2(nextArea)
      }
      if (Number.isFinite(parsedFi) && parsedFi > 0) {
        setFiInput(String(parsedFi))
        const maxBtp = computeMaxPermissibleBtpM2(nextArea, parsedFi)
        if (maxBtp !== null) {
          setBtpM2(maxBtp)
        }
      }
      if (rawLabel?.trim()) {
        setParcelLabel(rawLabel.trim())
      }
    })

    return () => {
      cancelAnimationFrame(rafId)
    }
  }, [])

  const parsedFi = Number(fiInput.replace(",", "."))
  const effectiveFi =
    Number.isFinite(parsedFi) && parsedFi > 0 ? parsedFi : null

  const result = calculateIzracun({
    landPriceEur,
    areaM2,
    fi: effectiveFi,
    btpM2,
    netFactorPct,
    buildCostPerM2,
    utilityContributionEur,
    designSupervisionEur,
    salePricePerM2,
    vatRatePct,
  })

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <MarcomBreadcrumbs
          items={[
            { label: "Zemljevid", href: "/" },
            { label: "Izračun donosnosti" },
          ]}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="space-y-1.5">
            <span className="inline-block rounded-full bg-[var(--gp-surface-muted)] px-3 py-1 font-mono text-xs font-semibold text-[var(--gp-accent)]">
              Vaše predpostavke
            </span>
            <h1 className="text-[clamp(1.75rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.02em]">
              Informativni izračun donosnosti investicije
            </h1>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Vsi vnosi predstavljajo vaše predpostavke za orientacijsko oceno
              stroškov gradnje, davčne obremenitve in pričakovane donosnosti.
            </p>
          </div>
        </div>

        {parcelLabel || result.maxPermissibleBtpM2 !== null ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[var(--gp-ink-muted)]">
              {parcelLabel ? (
                <span className="font-semibold text-[var(--gp-ink)]">
                  Parcela: {parcelLabel}
                </span>
              ) : null}
              <span>Površina: {formatDecimalSI(areaM2, 0)} m²</span>
              {effectiveFi !== null && result.maxPermissibleBtpM2 !== null ? (
                <span>
                  · FI {formatDecimalSI(effectiveFi, 2)} → maks. dopustna BTP:{" "}
                  <strong className="text-[var(--gp-ink)]">
                    {formatDecimalSI(result.maxPermissibleBtpM2, 0)} m²
                  </strong>
                </span>
              ) : null}
            </div>
            {result.exceedsMaxBtp && result.maxPermissibleBtpM2 !== null ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--gp-status-warn)] px-2.5 py-0.5 font-semibold text-[var(--gp-status-contrast)]">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Načrtovana BTP presega mejo FI (
                {formatDecimalSI(result.maxPermissibleBtpM2, 0)} m²)
              </span>
            ) : null}
          </div>
        ) : null}

        <section className="grid gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Cena zemljišča (EUR)
            </span>
            <input
              type="number"
              min={0}
              value={landPriceEur}
              onChange={(e) => {
                setLandPriceEur(Number(e.target.value) || 0)
              }}
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
            <span className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
              {formatEur(landPriceEur)}
            </span>
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Površina parcele (m²)
            </span>
            <input
              type="number"
              min={1}
              value={areaM2}
              onChange={(e) => {
                setAreaM2(Number(e.target.value) || 1)
              }}
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
            <span className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
              {formatDecimalSI(areaM2, 0)} m²
            </span>
          </label>

          <div className="space-y-1 text-sm">
            <span className="inline-flex items-center gap-1 text-[var(--gp-ink-muted)]">
              <TermHint term="FI">Faktor izrabe (FI)</TermHint>
            </span>
            <input
              type="text"
              inputMode="decimal"
              aria-label="Faktor izrabe (FI)"
              value={fiInput}
              onChange={(e) => {
                setFiInput(e.target.value)
              }}
              placeholder="Npr. 0,40"
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
            <span className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
              {result.maxPermissibleBtpM2 !== null
                ? `Maks. dopustna BTP: ${formatDecimalSI(result.maxPermissibleBtpM2, 0)} m²`
                : "Vnesite FI za izračun maks. BTP"}
            </span>
          </div>

          <div className="space-y-1 text-sm">
            <span className="inline-flex items-center gap-1 text-[var(--gp-ink-muted)]">
              <TermHint term="BTP">Načrtovana BTP (m²)</TermHint>
            </span>
            <input
              type="number"
              min={0}
              aria-label="Načrtovana BTP (m²)"
              value={btpM2}
              onChange={(e) => {
                setBtpM2(Number(e.target.value) || 0)
              }}
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
            <span className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
              Osnova za strošek gradnje ({formatDecimalSI(btpM2, 0)} m²)
            </span>
          </div>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Delež neto prodajne površine (%)
            </span>
            <input
              type="number"
              min={10}
              max={100}
              value={netFactorPct}
              onChange={(e) => {
                const raw = Number(e.target.value) || 82
                setNetFactorPct(Math.min(100, Math.max(10, raw)))
              }}
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
            <span className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
              Neto prodajna površina: {formatDecimalSI(result.netSellableM2, 1)}{" "}
              m²
            </span>
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Gradbeni strošek (EUR/m² BTP)
            </span>
            <input
              type="number"
              min={0}
              value={buildCostPerM2}
              onChange={(e) => {
                setBuildCostPerM2(Number(e.target.value) || 0)
              }}
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
            <span className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
              Gradnja skupaj: {formatEur(result.constructionCostEur)}
            </span>
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Komunalni prispevek in dajatve (EUR)
            </span>
            <input
              type="number"
              min={0}
              value={utilityContributionEur}
              onChange={(e) => {
                setUtilityContributionEur(Number(e.target.value) || 0)
              }}
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
            <span className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
              {formatEur(utilityContributionEur)}
            </span>
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Projektna dokumentacija in nadzor (DGD/PZI/nadzor, EUR)
            </span>
            <input
              type="number"
              min={0}
              value={designSupervisionEur}
              onChange={(e) => {
                setDesignSupervisionEur(Number(e.target.value) || 0)
              }}
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
            <span className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
              {formatEur(designSupervisionEur)}
            </span>
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Pričakovana prodajna cena (EUR/m² neto, brez DDV)
            </span>
            <input
              type="number"
              min={0}
              value={salePricePerM2}
              onChange={(e) => {
                setSalePricePerM2(Number(e.target.value) || 0)
              }}
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
            <span className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
              {formatEur(salePricePerM2)} / m²
            </span>
          </label>

          <label className="space-y-1 text-sm sm:col-span-2 lg:col-span-3">
            <span className="text-[var(--gp-ink-muted)]">
              Stopnja DDV pri prodaji
            </span>
            <select
              aria-label="Stopnja DDV pri prodaji"
              value={String(vatRatePct)}
              onChange={(e) => {
                const parsed = Number(e.target.value)
                if ([0, 9.5, 22].includes(parsed)) {
                  setVatRatePct(parsed as VatRateOption)
                }
              }}
              className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)] sm:max-w-sm"
            >
              <option value="9.5">9,5 % — stanovanjska gradnja</option>
              <option value="22">22 % — poslovna / ostala gradnja</option>
              <option value="0">0 % — brez DDV</option>
            </select>
          </label>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-xs text-[var(--gp-ink-muted)]">
              Skupni vložek (brez DDV)
            </p>
            <p className="gp-num mt-1 text-2xl font-bold">
              {formatEur(result.totalCostEur)}
            </p>
            <p className="mt-1 text-[11px] text-[var(--gp-ink-muted)]">
              Zemljišče + BTP gradnja + dajatve + DGD/PZI/nadzor
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-xs text-[var(--gp-ink-muted)]">
              Neto prihodek ({formatDecimalSI(result.netSellableM2, 1)} m² neto)
            </p>
            <p className="gp-num mt-1 text-2xl font-bold">
              {formatEur(result.netRevenueEur)}
            </p>
            <p className="mt-1 text-[11px] text-[var(--gp-ink-muted)]">
              Bruto z DDV (
              {formatDecimalSI(vatRatePct, vatRatePct === 9.5 ? 1 : 0)} %):{" "}
              {formatEur(result.grossRevenueWithVatEur)}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-xs text-[var(--gp-ink-muted)]">
              Ocenjena neto marža
            </p>
            <p className="gp-num mt-1 text-2xl font-bold">
              {formatEur(result.netMarginEur)}
            </p>
            <p className="mt-1 text-[11px] text-[var(--gp-ink-muted)]">
              Obračunani DDV: {formatEur(result.vatAmountEur)}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-xs text-[var(--gp-ink-muted)]">
              Ocenjena donosnost (ROI)
            </p>
            <p className="gp-num mt-1 text-2xl font-bold text-[var(--gp-accent)]">
              {formatDecimalSI(result.roiPct, 1)} %
            </p>
            <p className="mt-1 text-[11px] text-[var(--gp-ink-muted)]">
              Parcela {formatDecimalSI(areaM2, 0)} m² · BTP{" "}
              {formatDecimalSI(btpM2, 0)} m²
            </p>
          </div>
        </section>

        <p className="text-xs text-[var(--gp-ink-muted)]">
          Vsi izračuni so informativni in temeljijo izključno na vaših
          predpostavkah. Ne predstavljajo finančnega, davčnega ali gradbenega
          svetovanja.
        </p>
      </div>
      <MarcomFooter />
    </div>
  )
}
