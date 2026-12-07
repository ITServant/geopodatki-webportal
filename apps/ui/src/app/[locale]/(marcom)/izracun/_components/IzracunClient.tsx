"use client"

import { useEffect, useState } from "react"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { formatDecimalSI, formatEur } from "@/lib/format-si"

export function IzracunClient() {
  const [landPriceEur, setLandPriceEur] = useState(120_000)
  const [areaM2, setAreaM2] = useState(600)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const rawArea = params.get("areaM2")
    if (!rawArea) return
    const parsed = Number(rawArea)
    if (!Number.isFinite(parsed) || parsed <= 0) return
    const rafId = requestAnimationFrame(() => {
      setAreaM2(Math.round(parsed))
    })

    return () => {
      cancelAnimationFrame(rafId)
    }
  }, [])
  const [gfaM2, setGfaM2] = useState(220)
  const [buildCostPerM2, setBuildCostPerM2] = useState(1850)
  const [utilityContributionEur, setUtilityContributionEur] = useState(14_000)
  const [salePricePerM2, setSalePricePerM2] = useState(3200)

  const totalCost =
    landPriceEur + gfaM2 * buildCostPerM2 + utilityContributionEur
  const projectedRevenue = gfaM2 * salePricePerM2
  const netMargin = projectedRevenue - totalCost
  const roiPct = totalCost > 0 ? (netMargin / totalCost) * 100 : 0

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div>
            <span className="inline-block rounded-full bg-[var(--gp-surface-muted)] px-3 py-1 font-mono text-xs font-semibold text-[var(--gp-accent)]">
              Vaše predpostavke
            </span>
            <h1 className="mt-2 text-[clamp(1.75rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.02em]">
              Informativni izračun donosnosti investicije
            </h1>
          </div>
        </div>

        <section className="grid gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Cena zemljišča (EUR) — vaše predpostavke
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
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Površina parcele (m²) — vaše predpostavke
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
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Načrtovana BTP / NRP površina (m²) — vaše predpostavke
            </span>
            <input
              type="number"
              min={0}
              value={gfaM2}
              onChange={(e) => {
                setGfaM2(Number(e.target.value) || 0)
              }}
              className="gp-num w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-[var(--gp-ink)]"
            />
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Gradbeni strošek (EUR/m²) — vaše predpostavke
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
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Komunalni prispevek in dajatve (EUR) — vaše predpostavke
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
          </label>

          <label className="space-y-1 text-sm">
            <span className="text-[var(--gp-ink-muted)]">
              Pričakovana prodajna cena (EUR/m²) — vaše predpostavke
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
          </label>
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-xs text-[var(--gp-ink-muted)]">
              Skupni vložek (vaše predpostavke)
            </p>
            <p className="gp-num mt-1 text-2xl font-bold">
              {formatEur(totalCost)}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-xs text-[var(--gp-ink-muted)]">
              Pričakovani prihodek ({areaM2} m² parcela)
            </p>
            <p className="gp-num mt-1 text-2xl font-bold">
              {formatEur(projectedRevenue)}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-xs text-[var(--gp-ink-muted)]">
              Ocenjeni donos (ROI)
            </p>
            <p className="gp-num mt-1 text-2xl font-bold text-[var(--gp-accent)]">
              {formatEur(netMargin)} ({formatDecimalSI(roiPct, 1)} %)
            </p>
          </div>
        </section>
      </div>
      <MarcomFooter />
    </div>
  )
}
