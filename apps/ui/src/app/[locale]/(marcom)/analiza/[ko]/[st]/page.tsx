import { CheckCircle2, FileDown, Lock } from "lucide-react"
import type { Metadata } from "next"
import { cookies } from "next/headers"
import { notFound, permanentRedirect } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import {
  buildAnalizaFromSummary,
  verifyPaidParcelEntitlement,
} from "@/lib/analiza-export-gate"
import { formatAreaM2, formatDecimalSI } from "@/lib/format-si"
import { getMergedFreeParcelSummary } from "@/lib/geo-summary"
import { Link } from "@/lib/navigation"
import { loadActivePricingSegment } from "@/lib/pricing-loader"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"

import { AnalizaUnlockClient } from "./_components/AnalizaUnlockClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Poročilo o nepremičnini | geopodatki.si",
  robots: { index: false, follow: false },
}

const CUTOFF_STATUS_SL: Record<"proposed" | "enacted" | "superseded", string> =
  {
    proposed: "predlagani rok",
    enacted: "veljavni rok",
    superseded: "nadomeščeni rok",
  }

export default async function AnalizaPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale; ko: string; st: string }>
  searchParams?: Promise<{ parcels?: string; orderId?: string }>
}) {
  const { locale, ko, st } = await params
  const resolvedSearch = searchParams ? await searchParams : {}
  const parcelsParam = resolvedSearch.parcels?.trim() || undefined
  const orderId = resolvedSearch.orderId?.trim() || null
  setRequestLocale(locale)

  const koId = Number(ko)
  if (!Number.isSafeInteger(koId) || koId <= 0) {
    notFound()
  }

  const parcelNumber = decodeURIComponent(st)
  const summary = await getMergedFreeParcelSummary(
    koId,
    parcelNumber,
    parcelsParam
  )
  if (!summary) {
    notFound()
  }
  if (summary.kind === "redirect") {
    permanentRedirect(
      `/analiza/${String(summary.newKoId)}/${encodeURIComponent(summary.newParcelNumber.replaceAll("/", "-"))}`
    )
  }

  const cookieStore = await cookies()
  const entitlementCookie = cookieStore.get(BETA_ENTITLEMENT_COOKIE)?.value

  const [analysis, consumerSegment, unlocked] = await Promise.all([
    buildAnalizaFromSummary(summary),
    loadActivePricingSegment("consumer"),
    verifyPaidParcelEntitlement({
      orderId,
      parcelEid: summary.eid,
      entitlementCookie,
      allowedSkus: [
        "pdf_report",
        "dxf_only",
        "bundle_pdf_dxf",
        "b2b_pro_monthly",
        "b2b_pro_plus_monthly",
        "b2b_studio_monthly",
      ],
    }),
  ])

  const priceBySku = new Map(
    consumerSegment.map((item) => [item.sku, item.amountEur])
  )

  const unlockOptions = [
    {
      sku: "pdf_report",
      title: "Poročilo o nepremičnini (PDF)",
      price: priceBySku.get("pdf_report") ?? 14.9,
      desc: "GZ-1C preverjanje legalizacije, OPN pravila, mnenjedajalci in varna opozorila.",
    },
    {
      sku: "dxf_only",
      title: "DXF (EPSG:3794) + GPKG",
      price: priceBySku.get("dxf_only") ?? 9.9,
      desc: "AutoCAD R2018 DXF v D96/TM in GPKG s 100 m kontekstnim pasom.",
    },
    {
      sku: "bundle_pdf_dxf",
      title: "Paket poročilo + DXF + GPKG",
      price: priceBySku.get("bundle_pdf_dxf") ?? 19.9,
      desc: "Celotno poročilo in geodetski izvoz DXF/GPKG v enem paketu.",
    },
  ]

  const primarySlug = encodeURIComponent(
    (parcelsParam ? parcelNumber : summary.parcelNumber).replaceAll("/", "-")
  )
  const parcelsQuery = parcelsParam
    ? `?parcels=${encodeURIComponent(parcelsParam)}`
    : ""
  const backHref = `/?ko=${String(summary.koId)}&st=${primarySlug}${
    parcelsParam ? `&parcels=${encodeURIComponent(parcelsParam)}` : ""
  }`

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div>
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gp-accent)] hover:underline"
          >
            ← Nazaj na zemljevid
          </Link>
        </div>

        <div className="space-y-1 pt-1">
          <p className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--gp-accent)] uppercase">
            {unlocked ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Odklenjena analiza · k.o. {analysis.parcel.koName} (
                {analysis.parcel.koId})
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Plačljiva analiza · k.o. {analysis.parcel.koName} (
                {analysis.parcel.koId})
              </>
            )}
          </p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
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
            ({CUTOFF_STATUS_SL[analysis.legalizationReadiness.cutoffStatus]})
          </p>
        </div>

        {unlocked ? (
          <div className="space-y-6">
            <section className="rounded-2xl border border-[var(--gp-accent)] bg-[var(--gp-surface)] p-5">
              <h2 className="text-base font-bold text-[var(--gp-ink)]">
                Prenosi poročila in CAD/GIS datotek
              </h2>
              <div className="mt-3 flex flex-wrap gap-3">
                <a
                  href={`/analiza/${String(summary.koId)}/${primarySlug}/dokument.pdf${parcelsQuery}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  Poročilo o nepremičnini (PDF)
                </a>
                <a
                  href={`/analiza/${String(summary.koId)}/${primarySlug}/skica.dxf${parcelsQuery}${parcelsQuery ? "&" : "?"}buffer=100`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  DXF (EPSG:3794 · 100 m pas)
                </a>
                <a
                  href={`/analiza/${String(summary.koId)}/${primarySlug}/skica.gpkg${parcelsQuery}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  GeoPackage (.gpkg)
                </a>
              </div>
            </section>

            <section className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <h2 className="text-base font-bold">Geometrija, FZ in teren</h2>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Obstoječi FZ:{" "}
                  <span className="gp-num font-semibold text-[var(--gp-ink)]">
                    {summary.existingFz === null
                      ? "ni podatka"
                      : `${formatDecimalSI(summary.existingFz * 100, 1)} %`}
                  </span>
                </p>
                {summary.inscribedRect ? (
                  <p className="text-sm text-[var(--gp-ink-muted)]">
                    Največji včrtani pravokotnik:{" "}
                    <span className="gp-num font-semibold text-[var(--gp-ink)]">
                      {formatDecimalSI(summary.inscribedRect.widthM, 1)} m ×{" "}
                      {formatDecimalSI(summary.inscribedRect.heightM, 1)} m (
                      {formatDecimalSI(summary.inscribedRect.areaM2, 1)} m²)
                    </span>
                  </p>
                ) : null}
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Višina / naklon:{" "}
                  <span className="gp-num font-semibold text-[var(--gp-ink)]">
                    {summary.elevM === null
                      ? "ni podatka"
                      : `${formatDecimalSI(summary.elevM, 0)} m`}{" "}
                    ·{" "}
                    {summary.slopeDeg === null
                      ? "ni podatka"
                      : `${formatDecimalSI(summary.slopeDeg, 1)}°`}
                  </span>
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <h2 className="text-base font-bold">
                  Namenska raba in komunalni vodi
                </h2>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  NRP:{" "}
                  <span className="font-semibold text-[var(--gp-ink)]">
                    {summary.nrpSplit[0]
                      ? `${summary.nrpSplit[0].code} (${summary.nrpSplit[0].label})`
                      : "Podatek občinskega akta še ni digitaliziran"}
                  </span>
                </p>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Aktivni vodi ZKGJI:{" "}
                  <span className="font-semibold text-[var(--gp-ink)]">
                    {summary.utilities.length > 0
                      ? summary.utilities
                          .slice(0, 4)
                          .map((u) => u.kind)
                          .join(", ")
                      : "ni podatka"}
                  </span>
                </p>
                <p className="text-xs text-[var(--gp-ink-muted)]">
                  Uradno lastništvo preverite v{" "}
                  <Link
                    href="/vodnik/zakaj-ne-prikazujemo-lastnikov-ezk"
                    className="font-semibold text-[var(--gp-accent)] hover:underline"
                  >
                    Elektronski zemljiški knjigi (eZK)
                  </Link>
                  .
                </p>
              </div>
            </section>
          </div>
        ) : (
          <AnalizaUnlockClient
            koId={summary.koId}
            parcelNumber={summary.parcelNumber}
            parcelEid={summary.eid}
            unlockOptions={unlockOptions}
          />
        )}

        <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-4 text-xs text-[var(--gp-ink-muted)]">
          {analysis.legalizationReadiness.safeHarborNoticeSl}
        </p>

        <MarcomFooter />
      </div>
    </div>
  )
}
