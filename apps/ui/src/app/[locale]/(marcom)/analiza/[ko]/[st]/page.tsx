import {
  buildElaborateV1,
  PartialHazardAdapter,
  FeatureFlaggedUrszrAdapter,
} from "@itservant/mod-cadastre"
import { NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import { Lock } from "lucide-react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { formatAreaM2, formatEur } from "@/lib/format-si"
import { getFreeParcelSummary } from "@/lib/geo-summary"
import { Link } from "@/lib/navigation"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Poročilo o nepremičnini | geopodatki.si",
  robots: { index: false, follow: false },
}

export default async function AnalizaPage({
  params,
}: {
  params: Promise<{ locale: Locale; ko: string; st: string }>
}) {
  const { locale, ko, st } = await params
  setRequestLocale(locale)

  const koId = Number(ko)
  if (!Number.isSafeInteger(koId) || koId <= 0) {
    notFound()
  }

  const parcelNumber = decodeURIComponent(st)
  const summary = await getFreeParcelSummary(koId, parcelNumber)
  if (!summary || summary.kind !== "found") {
    notFound()
  }

  const arsoAdapter = new PartialHazardAdapter()
  const urszrAdapter = new FeatureFlaggedUrszrAdapter({ enabled: false })
  const arso = await arsoAdapter.lookupByParcel(summary.eid)
  const urszr = await urszrAdapter.lookupByParcel(summary.eid)

  const analysis = buildElaborateV1({
    snapshotId: "gurs-kn-2026-12",
    eid: summary.eid,
    koId: summary.koId,
    koName: summary.koName,
    parcelNumber: summary.parcelNumber,
    municipality: summary.municipality,
    areaOfficialM2: summary.areaOfficialM2,
    areaGeomM2: summary.areaGeomM2,
    centroidD96TM: [summary.centroidD96X, summary.centroidD96Y],
    boundaryStatus: summary.boundaryStatus,
    geometry: {
      maxInscribedRectWM: null,
      maxInscribedRectHM: null,
      maxInscribedRectAreaM2: null,
      rectFillPct: null,
      elongation: null,
      orientationDeg: null,
      existingFz: summary.existingFz,
      obstojecFzPct:
        summary.existingFz !== null ? summary.existingFz * 100 : null,
    },
    terrain: {
      elevM: summary.elevM,
      slopeDeg: summary.slopeDeg,
      aspect: summary.aspect,
    },
    utilities: [],
    nrpCode: summary.nrpSplit[0]?.code ?? null,
    nrpLabel: summary.nrpSplit[0]?.label ?? null,
    eupCode: null,
    opnRules: [],
    buildings: [],
    arsoHazards: arso,
    urszrHazards: urszr,
    evrdHeritage: [],
    roadCorridor: null,
  })

  const unlockOptions = [
    {
      sku: "pdf_report",
      title: "Poročilo o nepremičnini (PDF)",
      price: 14.9,
      desc: "GZ-1C preverjanje legalizacije, OPN pravila, mnenjedajalci in varna opozorila.",
    },
    {
      sku: "dxf_only",
      title: "DXF (EPSG:3794) + GPKG",
      price: 9.9,
      desc: "AutoCAD R2018 DXF v D96/TM in GPKG s 100 m kontekstnim pasom.",
    },
    {
      sku: "bundle_pdf_dxf",
      title: "Paket Poročilo + DXF + GPKG",
      price: 19.9,
      desc: "Celotno poročilo in geodetski izvoz DXF/GPKG v enem paketu.",
    },
  ]

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
          <Link href="/" className="inline-flex items-center">
            <Logo wordmarkPx={27} />
          </Link>
          <ThemeToggle />
        </header>

        <div className="space-y-1 pt-2">
          <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--gp-accent)] uppercase">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Plačljiva analiza · k.o. {analysis.parcel.koName} (
            {analysis.parcel.koId})
          </p>
          <h1 className="text-[clamp(1.75rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.02em]">
            Parcela{" "}
            <span className="gp-num">{analysis.parcel.parcelNumber}</span> ·{" "}
            {analysis.parcel.municipality}
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            Uradna površina:{" "}
            <span className="gp-num font-semibold text-[var(--gp-ink)]">
              {formatAreaM2(analysis.parcel.areaOfficialM2)}
            </span>{" "}
            · GZ-1C razred dokazil:{" "}
            <span className="font-mono font-semibold text-[var(--gp-ink)]">
              {analysis.legalizationReadiness.evidenceClass}
            </span>{" "}
            ({analysis.legalizationReadiness.cutoffStatus})
          </p>
        </div>

        <section className="grid gap-4 sm:grid-cols-3">
          {unlockOptions.map((item) => (
            <div
              key={item.sku}
              className="gp-price flex flex-col justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5"
            >
              <div>
                <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                  {item.title}
                </h2>
                <p className="gp-num mt-2 text-3xl font-bold text-[var(--gp-ink)]">
                  {formatEur(item.price)}
                </p>
                <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                  {NON_VAT_PRICE_LABEL}
                </p>
                <p className="mt-3 text-sm text-[var(--gp-ink-muted)]">
                  {item.desc}
                </p>
              </div>
              <Link
                href={`/cenik/zasebniki?sku=${item.sku}`}
                className="mt-5 inline-flex justify-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
              >
                Odklenite zdaj
              </Link>
            </div>
          ))}
        </section>

        <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-4 text-xs text-[var(--gp-ink-muted)]">
          {analysis.legalizationReadiness.safeHarborNoticeSl}
        </p>
      </div>
    </div>
  )
}
