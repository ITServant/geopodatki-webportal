import {
  buildSubjectKey,
  d96tmToWgs84,
  evaluatePreemptionRights,
  findMunicipalityBySlugOrName,
  formatBoundaryStatusLabelSl,
} from "@itservant/mod-cadastre"
import { CheckCircle2, AlertTriangle, Lock, FileDown } from "lucide-react"
import type { Metadata } from "next"
import { notFound, permanentRedirect } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { PreemptionRightsCard } from "@/components/report/PreemptionRightsCard"
import { ReportTrustBox } from "@/components/ReportTrustBox"
import { TermHint } from "@/components/ui/TermHint"
import { buildParcelReportFromSummary } from "@/lib/analiza-export-gate"
import { resolveMunicipalityPreemptionDecree } from "@/lib/canonical-subject"
import {
  formatAreaM2,
  formatDecimalSI,
  formatFloorsCountSl,
} from "@/lib/format-si"
import {
  getFreeParcelSummary,
  getMergedFreeParcelSummary,
} from "@/lib/geo-summary"
import { formatUtilityOperatorLabel } from "@/lib/gurs-wfs"
import { GZ1C_LEGISLATIVE_STATUS_BULLETS_SL } from "@/lib/gz1c-notice"
import { Link } from "@/lib/navigation"
import {
  KRSKO_PENDING_VERIFICATION_NOTICE_SL,
  UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL,
} from "@/lib/obcine-stats"
import { loadParcelSpatialExtras } from "@/lib/parcel-spatial-extras"
import { signSummaryPdfToken } from "@/lib/pdf-token"
import { safeJsonLd } from "@/lib/safe-json-ld"

export const revalidate = 600

interface PageProps {
  params: Promise<{ locale: Locale; ko: string; st: string }>
  searchParams?: Promise<{ parcels?: string }>
}

function boundaryLabel(
  status: "UREJENA" | "NEUREJENA" | "DELNO_UREJENA" | "UNKNOWN"
) {
  return {
    text: formatBoundaryStatusLabelSl(status),
    ok: status === "UREJENA",
  }
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { ko, st } = await params
  const koId = Number(ko)

  if (!Number.isSafeInteger(koId) || koId <= 0) {
    return { title: "Povzetek parcele | geopodatki.si" }
  }

  let parcelNumber: string
  try {
    parcelNumber = decodeURIComponent(st)
  } catch {
    parcelNumber = st
  }

  const res = await getFreeParcelSummary(koId, parcelNumber)
  if (!res || res.kind !== "found") {
    return {
      title: `Parcela ${parcelNumber}, k.o. ${ko} — povzetek | geopodatki.si`,
    }
  }

  const title = `Parcela ${res.parcelNumber}, k.o. ${res.koName} — kataster, namenska raba in omejitve | geopodatki.si`
  const description = `Brezplačen katastrski in prostorski povzetek za parcelo ${res.parcelNumber} v k.o. ${res.koName} (občina ${res.municipality}): površina, urejenost meje, zazidljivost, namenska raba OPN, varovalni pasovi in predkupna pravica.`
  const canonicalUrl = `https://geopodatki.si/povzetek/${String(res.koId)}/${encodeURIComponent(res.parcelNumber.replaceAll("/", "-"))}`

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: "website",
      locale: "sl_SI",
      url: canonicalUrl,
      siteName: "geopodatki.si",
      title,
      description,
      images: [
        {
          url: `/api/og?title=${encodeURIComponent(`Parcela ${res.parcelNumber}, k.o. ${res.koName}`)}`,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  }
}

export default async function FreeParcelSummaryPage({
  params,
  searchParams,
}: PageProps) {
  const { locale, ko, st } = await params
  const resolvedSearch = searchParams ? await searchParams : {}
  const parcelsParam = resolvedSearch.parcels?.trim() || undefined
  setRequestLocale(locale)

  const koId = Number(ko)
  if (!Number.isSafeInteger(koId) || koId <= 0) {
    notFound()
  }

  let parcelNumber: string
  try {
    parcelNumber = decodeURIComponent(st)
  } catch {
    parcelNumber = st
  }
  const result = await getMergedFreeParcelSummary(
    koId,
    parcelNumber,
    parcelsParam
  )
  if (!result) {
    notFound()
  }

  if (result.kind === "redirect") {
    permanentRedirect(
      `/povzetek/${String(result.newKoId)}/${encodeURIComponent(result.newParcelNumber.replaceAll("/", "-"))}`
    )
  }

  const primarySlug = encodeURIComponent(
    (parcelsParam ? parcelNumber : result.parcelNumber).replaceAll("/", "-")
  )
  const parcelsQuery = parcelsParam
    ? `?parcels=${encodeURIComponent(parcelsParam)}`
    : ""

  const badge = boundaryLabel(result.boundaryStatus)
  const areaDeltaHighlight = Math.abs(result.areaDeltaPct) > 1
  const [spatialExtras, muniDecree] = await Promise.all([
    loadParcelSpatialExtras(result),
    resolveMunicipalityPreemptionDecree(result.municipality),
  ])
  let previewWaveB: Awaited<
    ReturnType<typeof buildParcelReportFromSummary>
  >["waveB"]
  let previewUtilityDistances: Awaited<
    ReturnType<typeof buildParcelReportFromSummary>
  >["utilityDistances"] = []
  try {
    const report = await buildParcelReportFromSummary(result)
    previewWaveB = report.waveB ?? null
    previewUtilityDistances = report.utilityDistances ?? []
  } catch {
    previewWaveB = null
  }

  const [geoLon, geoLat] = d96tmToWgs84(
    result.centroidD96X,
    result.centroidD96Y
  )
  const canonicalSummaryUrl = `https://geopodatki.si/povzetek/${String(result.koId)}/${encodeURIComponent(result.parcelNumber.replaceAll("/", "-"))}`
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Place",
        name: `Parcela ${result.parcelNumber}, k.o. ${result.koName}`,
        identifier: result.eid,
        geo: {
          "@type": "GeoCoordinates",
          latitude: geoLat,
          longitude: geoLon,
        },
        address: {
          "@type": "PostalAddress",
          addressLocality: result.municipality,
          addressCountry: "SI",
        },
      },
      {
        "@type": "Dataset",
        name: `Katastrski in prostorski povzetek parcele ${result.parcelNumber} (k.o. ${result.koId})`,
        description: `Uradna površina ${String(result.areaOfficialM2)} m², občina ${result.municipality}, viri GURS KN in MNVP PIS.`,
        license: "https://creativecommons.org/licenses/by/4.0/",
        creator: {
          "@type": "Organization",
          name: "ECO-VIVO d.o.o.",
          url: "https://geopodatki.si",
        },
        url: canonicalSummaryUrl,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Zemljevid",
            item: "https://geopodatki.si/",
          },
          {
            "@type": "ListItem",
            position: 2,
            name: `k.o. ${result.koName} (${String(result.koId)})`,
            item: `https://geopodatki.si/k.o./${String(result.koId)}`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: `Parcela ${result.parcelNumber}`,
            item: canonicalSummaryUrl,
          },
        ],
      },
    ],
  }

  return (
    <div
      data-cache-tag={result.cacheTag}
      className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(jsonLd),
        }}
      />
      <MarcomHeader />
      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div>
          <Link
            href={`/?ko=${String(result.koId)}&st=${primarySlug}${parcelsParam ? `&parcels=${encodeURIComponent(parcelsParam)}` : ""}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gp-accent)] hover:underline"
          >
            ← Nazaj na zemljevid
          </Link>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div>
            <p className="font-mono text-xs font-medium tracking-wide text-[var(--gp-ink-muted)] uppercase">
              Informativni povzetek · k.o. {result.koName} ({result.koId})
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--gp-ink)] sm:text-3xl">
              Parcela <span className="gp-num">{result.parcelNumber}</span> ·{" "}
              {(() => {
                const resolvedMuni = findMunicipalityBySlugOrName(
                  result.municipality
                )
                if (!resolvedMuni) return result.municipality

                return (
                  <Link
                    href={`/obcine/${resolvedMuni.slug}`}
                    className="underline-offset-4 hover:text-[var(--gp-accent)] hover:underline"
                  >
                    {result.municipality}
                  </Link>
                )
              })()}
            </h1>
          </div>

          <span
            className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold"
            style={{
              backgroundColor: badge.ok
                ? "var(--gp-status-ok)"
                : "var(--gp-status-warn)",
              color: "var(--gp-status-contrast)",
            }}
          >
            {badge.ok ? (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            )}
            {badge.text}
          </span>
        </div>

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Uradna površina (KN)
            </p>
            <p className="gp-num mt-1 text-2xl font-bold text-[var(--gp-ink)]">
              {formatAreaM2(result.areaOfficialM2)}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Geometrijska površina
            </p>
            <p className="gp-num mt-1 text-2xl font-bold text-[var(--gp-ink)]">
              {formatAreaM2(result.areaGeomM2)}
            </p>
            {areaDeltaHighlight ? (
              <p className="gp-num mt-1 text-xs font-semibold text-[var(--gp-status-warn)]">
                Odstopanje: {formatDecimalSI(result.areaDeltaPct, 2)} %
              </p>
            ) : null}
          </div>
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Obstoječi faktor zazidanosti (<TermHint term="FZ">FZ</TermHint>)
            </p>
            <p className="gp-num mt-1 text-2xl font-bold text-[var(--gp-ink)]">
              {result.existingFz === null
                ? "ni podatka"
                : formatDecimalSI(result.existingFz, 2)}
            </p>
          </div>
        </section>

        <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
          <h2 className="text-xl font-bold text-[var(--gp-ink)]">
            Namenska raba prostora (<TermHint term="NRP">NRP</TermHint>)
          </h2>
          {result.nrpSplit.length > 0 ? (
            <>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--gp-surface-muted)]">
                {result.nrpSplit.map((seg, idx) => (
                  <div
                    key={seg.code}
                    style={{
                      width: `${String(seg.pct)}%`,
                      backgroundColor:
                        idx === 0
                          ? "var(--gp-accent)"
                          : "var(--gp-line-control)",
                    }}
                    title={`${seg.code}: ${formatDecimalSI(seg.pct, Number.isSafeInteger(seg.pct) ? 0 : 1)} %`}
                  />
                ))}
              </div>
              <ul className="space-y-1.5 text-sm text-[var(--gp-ink-muted)]">
                {result.nrpSplit.map((seg) => (
                  <li key={seg.code} className="flex justify-between">
                    <span>
                      <strong className="font-mono text-[var(--gp-ink)]">
                        {seg.code}
                      </strong>{" "}
                      — {seg.label}
                    </span>
                    <span className="gp-num font-semibold text-[var(--gp-ink)]">
                      {formatDecimalSI(
                        seg.pct,
                        Number.isSafeInteger(seg.pct) ? 0 : 1
                      )}{" "}
                      %
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Podatek občinskega akta še ni digitaliziran
            </p>
          )}
        </section>

        {result.dejanskaRaba && result.dejanskaRaba.length > 0 ? (
          <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
            <h2 className="text-xl font-bold text-[var(--gp-ink)]">
              Dejanska raba zemljišča (GURS KN)
            </h2>
            <ul className="space-y-1.5 text-sm text-[var(--gp-ink-muted)]">
              {result.dejanskaRaba.map((dr) => {
                const rawLower = dr.label.toLowerCase()
                const clarifiedLabel =
                  rawLower === "pozidano zemljišče" ||
                  rawLower === "pozidano zemljisce"
                    ? "Pozidano zemljišče (tloris stavb)"
                    : rawLower === "stavbno zemljišče" ||
                        rawLower === "nepozidano stavbno zemljišče" ||
                        rawLower === "funkcionalno zemljišče" ||
                        rawLower.includes("posejena")
                      ? "Nepozidano stavbno / funkcionalno zemljišče"
                      : dr.label

                return (
                  <li
                    key={`${clarifiedLabel}-${String(dr.pct)}`}
                    className="flex justify-between gap-2"
                  >
                    <span>{clarifiedLabel}</span>
                    <span className="gp-num font-semibold text-[var(--gp-ink)]">
                      {formatDecimalSI(dr.pct, 1)} % ({formatAreaM2(dr.areaM2)})
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null}

        {result.inscribedRect ||
        (result.buildings && result.buildings.length > 0) ? (
          <section className="grid gap-4 sm:grid-cols-2">
            {result.inscribedRect ? (
              <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
                <h2 className="text-xl font-bold text-[var(--gp-ink)]">
                  Geometrija parcele
                </h2>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Največji včrtani pravokotnik:{" "}
                  <span className="gp-num font-semibold text-[var(--gp-ink)]">
                    {formatDecimalSI(result.inscribedRect.widthM, 1)} m ×{" "}
                    {formatDecimalSI(result.inscribedRect.heightM, 1)} m (
                    {formatDecimalSI(result.inscribedRect.areaM2, 1)} m²)
                  </span>
                </p>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Izkoristek:{" "}
                  <span className="gp-num font-semibold text-[var(--gp-ink)]">
                    {formatDecimalSI(result.inscribedRect.rectFillPct, 1)} %
                  </span>{" "}
                  · Podolgovatost:{" "}
                  <span className="gp-num font-semibold text-[var(--gp-ink)]">
                    {formatDecimalSI(result.inscribedRect.elongation, 2)}
                  </span>{" "}
                  · Orientacija:{" "}
                  <span className="gp-num font-semibold text-[var(--gp-ink)]">
                    {formatDecimalSI(result.inscribedRect.orientationDeg, 1)} °
                  </span>
                </p>
              </div>
            ) : null}

            {result.buildings && result.buildings.length > 0 ? (
              <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
                <h2 className="text-xl font-bold text-[var(--gp-ink)]">
                  Stavbe na parceli
                </h2>
                <ul className="space-y-1.5 text-sm text-[var(--gp-ink-muted)]">
                  {result.buildings.map((b) => (
                    <li key={b.stStavbe}>
                      <span className="font-semibold text-[var(--gp-ink)]">
                        Stavba {b.stStavbe}
                      </span>
                      {b.typeLabel ? ` · ${b.typeLabel}` : ""}
                      {b.yearBuilt ? ` · leto ${String(b.yearBuilt)}` : ""}
                      {b.floors ? ` · ${formatFloorsCountSl(b.floors)}` : ""}
                      {b.areaM2 ? ` · ${formatAreaM2(b.areaM2)}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        ) : null}

        {result.bonitete && result.bonitete.length > 0 ? (
          <section className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
            <h2 className="text-xl font-bold text-[var(--gp-ink)]">
              <TermHint term="Boniteta">Boniteta zemljišča</TermHint>
            </h2>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              {result.bonitete
                .map(
                  (b) =>
                    `Boniteta ${String(b.boniteta)} (${formatAreaM2(b.areaM2)})`
                )
                .join(" · ")}
            </p>
          </section>
        ) : null}

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
            <h2 className="text-xl font-bold text-[var(--gp-ink)]">Teren</h2>
            {result.elevM === null && result.slopeDeg === null ? (
              <p className="text-sm font-medium text-[var(--gp-ink)]">
                Urbanizirano območje (podatek GERK ni na voljo)
              </p>
            ) : (
              <>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Nadmorska višina:{" "}
                  <span className="gp-num font-semibold text-[var(--gp-ink)]">
                    {result.elevM === null
                      ? "ni podatka"
                      : `${formatDecimalSI(result.elevM, 0)} m`}
                  </span>
                </p>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Naklon:{" "}
                  <span className="gp-num font-semibold text-[var(--gp-ink)]">
                    {result.slopeDeg === null
                      ? "ni podatka"
                      : `${formatDecimalSI(result.slopeDeg, 1)} °`}
                  </span>
                </p>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Ekspozicija:{" "}
                  <span className="font-semibold text-[var(--gp-ink)]">
                    {result.aspect ?? "ni podatka"}
                  </span>
                </p>
              </>
            )}
            {previewWaveB?.lidarSolar &&
            (previewWaveB.lidarSolar.slopeGt15Pct !== null ||
              previewWaveB.lidarSolar.slopeGt25Pct !== null ||
              previewWaveB.lidarSolar.estimatedRoofPvKwp !== null) ? (
              <p className="gp-num border-t border-[var(--gp-line)] pt-2 text-xs text-[var(--gp-ink-muted)]">
                <span className="font-semibold text-[var(--gp-ink)]">
                  LiDAR:
                </span>{" "}
                {previewWaveB.lidarSolar.slopeGt15Pct !== null
                  ? `naklon >15 %: ${formatDecimalSI(previewWaveB.lidarSolar.slopeGt15Pct, 0)} %`
                  : null}
                {previewWaveB.lidarSolar.slopeGt15Pct !== null &&
                previewWaveB.lidarSolar.slopeGt25Pct !== null
                  ? " · "
                  : null}
                {previewWaveB.lidarSolar.slopeGt25Pct !== null
                  ? `>25 %: ${formatDecimalSI(previewWaveB.lidarSolar.slopeGt25Pct, 0)} %`
                  : null}
                {(previewWaveB.lidarSolar.slopeGt15Pct !== null ||
                  previewWaveB.lidarSolar.slopeGt25Pct !== null) &&
                previewWaveB.lidarSolar.estimatedRoofPvKwp !== null
                  ? " · "
                  : null}
                {previewWaveB.lidarSolar.estimatedRoofPvKwp !== null
                  ? `PV potencial: ~${formatDecimalSI(previewWaveB.lidarSolar.estimatedRoofPvKwp, 1)} kWp`
                  : null}
              </p>
            ) : null}
          </div>

          <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
            <h2 className="text-xl font-bold text-[var(--gp-ink)]">
              Bližina komunalne infrastrukture
            </h2>
            {result.utilities.length > 0 ? (
              <ul className="space-y-1 text-sm text-[var(--gp-ink-muted)]">
                {result.utilities.map((u) => {
                  const opLabel = formatUtilityOperatorLabel(u.operator)
                  const matchedDist =
                    u.nearestDistanceM ??
                    previewUtilityDistances.find(
                      (pu) =>
                        pu.kind === u.kind ||
                        u.kind.toLowerCase().includes(pu.kind)
                    )?.nearestDistanceM ??
                    null
                  const distLabel = u.opuscenost
                    ? "Ni zaznano v bližini"
                    : matchedDist === 0
                      ? "0 m (poteka po parceli)"
                      : matchedDist !== null
                        ? `${formatDecimalSI(matchedDist, 1)} m`
                        : "Zaznano v bližini"

                  return (
                    <li key={u.kind} className="flex justify-between gap-2">
                      <span>
                        {u.kind}
                        {opLabel ? ` (${opLabel})` : ""}
                      </span>
                      <span className="gp-num font-semibold text-[var(--gp-ink)]">
                        {distLabel}
                      </span>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="text-sm text-[var(--gp-ink-muted)]">ni podatka</p>
            )}
            {result.buildings?.[0]?.stStavbe ? (
              <div className="pt-2">
                <Link
                  href={`/stavba/${String(result.koId)}/${encodeURIComponent(result.buildings[0].stStavbe)}`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--gp-accent)] hover:underline"
                >
                  {(() => {
                    const n = result.buildings.length
                    if (n === 1) {
                      return `Odprite profil stavbe (${result.buildings[0].stStavbe}) →`
                    }
                    const mod100 = n % 100
                    const mod10 = n % 10
                    if (mod100 === 2 || (mod10 === 2 && mod100 !== 12)) {
                      return `Odprite profila stavb (${String(n)}) →`
                    }
                    if (
                      (mod100 === 3 ||
                        mod100 === 4 ||
                        mod10 === 3 ||
                        mod10 === 4) &&
                      mod100 !== 13 &&
                      mod100 !== 14
                    ) {
                      return `Odprite profile stavb (${String(n)}) →`
                    }

                    return `Odprite profilov stavb (${String(n)}) →`
                  })()}
                </Link>
              </div>
            ) : null}
          </div>
        </section>

        {result.regimes ? (
          <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-[var(--gp-ink)]">
                Zaznani varstveni režimi in omejitve
              </h2>
              <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5 text-xs font-semibold text-[var(--gp-ink-muted)]">
                Informativni pregled prisotnosti
              </span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              {[
                {
                  label: "Poplavna nevarnost",
                  active:
                    spatialExtras.drsvHazards.some(
                      (h) => h.domain === "flood" && h.severityRank >= 1
                    ) ||
                    (Boolean(result.regimes.floodHazard) &&
                      result.regimes.floodHazard !== "ni_poplav"),
                },
                {
                  label: "Vodovarstveno območje (VVO)",
                  active:
                    spatialExtras.drsvHazards.some(
                      (h) => h.domain === "water_protection"
                    ) || Boolean(result.regimes.waterProtectionVvo),
                },
                {
                  label: "Kulturna dediščina (eVRD)",
                  active:
                    spatialExtras.drsvHazards.some(
                      (h) => h.domain === "heritage"
                    ) ||
                    (Array.isArray(result.regimes.evrdHeritage)
                      ? result.regimes.evrdHeritage.length > 0
                      : Boolean(result.regimes.evrdHeritage)),
                },
                {
                  label: "Natura 2000",
                  active:
                    spatialExtras.drsvHazards.some(
                      (h) => h.serviceLayerKey === "drsv_natura2000_5667"
                    ) || Boolean(result.regimes.natura2000),
                },
                {
                  label: "Gozdno zemljišče",
                  active: Boolean(result.regimes.zgsForestZone),
                },
                {
                  label: "Kmetijsko varstvo",
                  active: Boolean(result.regimes.mkgpAgriClass),
                },
              ].map((item) => (
                <span
                  key={item.label}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium ${
                    item.active
                      ? "border-[var(--gp-status-warn)]/40 bg-[var(--gp-status-warn)]/10 text-[var(--gp-ink)]"
                      : "border-[var(--gp-line)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)]"
                  }`}
                >
                  {item.label}: {item.active ? "Zaznano" : "Ni zaznano"}
                </span>
              ))}
            </div>
            <p className="mt-3 text-xs text-[var(--gp-ink-muted)]">
              Natančni zakonski citati, deleži prekrivanja in seznam
              mnenjedajalcev so vključeni v celotni analizi in PDF poročilu.
            </p>
          </section>
        ) : null}

        <section className="grid gap-4 sm:grid-cols-2">
          {(() => {
            const hazardItems = [
              {
                label: "Poplavna nevarnost DRSV",
                active:
                  spatialExtras.drsvHazards.some(
                    (h) => h.domain === "flood" && h.severityRank >= 1
                  ) ||
                  (Boolean(result.regimes?.floodHazard) &&
                    result.regimes?.floodHazard !== "ni_poplav"),
              },
              {
                label: "Vodovarstvena območja (VVO)",
                active:
                  spatialExtras.drsvHazards.some(
                    (h) => h.domain === "water_protection"
                  ) || Boolean(result.regimes?.waterProtectionVvo),
              },
              {
                label: "Plazovitost GeoZS",
                active: spatialExtras.drsvHazards.some(
                  (h) => h.domain === "landslide" && h.severityRank >= 1
                ),
              },
            ]
            const activeHazardCount = hazardItems.filter((h) => h.active).length
            const badgeText =
              activeHazardCount === 0
                ? `${String(hazardItems.length)} sloji`
                : activeHazardCount === 1
                  ? `${String(hazardItems.length)} sloji · 1 zaznan`
                  : `${String(hazardItems.length)} sloji · ${String(activeHazardCount)} zaznani`

            return (
              <div className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                    Naravne nevarnosti (
                    <abbr title="Direkcija RS za vode">DRSV</abbr> / ARSO /
                    GeoZS)
                  </h2>
                  <p className="w-full text-xs text-[var(--gp-ink-muted)]">
                    DRSV = Direkcija RS za vode
                  </p>
                  <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5 text-xs font-semibold text-[var(--gp-ink-muted)]">
                    {badgeText}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  {hazardItems.map((item) => (
                    <span
                      key={item.label}
                      className={`inline-flex items-center rounded-full border px-3 py-1 font-medium ${
                        item.active
                          ? "border-[var(--gp-status-warn)]/40 bg-[var(--gp-status-warn)]/10 text-[var(--gp-ink)]"
                          : "border-[var(--gp-line)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)]"
                      }`}
                    >
                      {item.label}: {item.active ? "Zaznano" : "Ni zaznano"}
                    </span>
                  ))}
                </div>
              </div>
            )
          })()}

          <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
            <h2 className="text-lg font-bold text-[var(--gp-ink)]">
              Občinski prostorski akt (<TermHint term="OPN">OPN</TermHint> /{" "}
              <TermHint term="EUP">EUP</TermHint>)
            </h2>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Enota urejanja prostora (<TermHint term="EUP">EUP</TermHint>):{" "}
              <span className="font-semibold text-[var(--gp-ink)]">
                {spatialExtras.opnEupCode
                  ? `${spatialExtras.opnEupCode}${spatialExtras.opnEupName ? ` (${spatialExtras.opnEupName})` : ""}`
                  : "V preverjanju"}
              </span>
            </p>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Namenska raba (<TermHint term="NRP">NRP</TermHint>):{" "}
              <span className="font-semibold text-[var(--gp-ink)]">
                {result.nrpSplit[0]
                  ? `${result.nrpSplit[0].code} (${result.nrpSplit[0].label})`
                  : "Podatek ni digitaliziran"}
              </span>
            </p>
            {spatialExtras.opnActRef ? (
              <p className="text-xs text-[var(--gp-ink-muted)]">
                Akt: {spatialExtras.opnActRef}
              </p>
            ) : null}
            <p className="pt-1 text-xs text-[var(--gp-ink-muted)]">
              Dobesedni citati členov odloka OPN (
              <TermHint term="FZ">FZ</TermHint>,{" "}
              <TermHint term="FI">FI</TermHint>, etažnost, odmiki) so na voljo v{" "}
              <Link
                href={`/analiza/${String(result.koId)}/${primarySlug}${parcelsQuery}`}
                className="font-semibold text-[var(--gp-accent)] hover:underline"
              >
                celotnem poročilu o nepremičnini
              </Link>
              .
            </p>
          </div>
        </section>

        {previewWaveB ? (
          <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--gp-ink)]">
                Predogled prostorskih indeksov in vrednosti
              </h2>
              {previewWaveB.etnMarketMedian &&
              !previewWaveB.etnMarketMedian.suppressedDueToSmallSample &&
              previewWaveB.etnMarketMedian.medianEurM2 !== null ? (
                <span className="gp-num rounded-full border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-1 text-xs font-semibold text-[var(--gp-ink)]">
                  <abbr title="uradna evidenca prodajnih cen">ETN</abbr>{" "}
                  <span className="font-normal text-[var(--gp-ink-muted)]">
                    (uradna evidenca cen)
                  </span>{" "}
                  mediana:{" "}
                  {formatDecimalSI(previewWaveB.etnMarketMedian.medianEurM2, 0)}{" "}
                  €/m² (n = {previewWaveB.etnMarketMedian.sampleCount})
                </span>
              ) : previewWaveB.valuationRen &&
                previewWaveB.valuationRen.valueEurM2 !== null ? (
                <span className="gp-num rounded-full border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-1 text-xs font-semibold text-[var(--gp-ink)]">
                  GURS REN:{" "}
                  {formatDecimalSI(previewWaveB.valuationRen.valueEurM2, 0)}{" "}
                  €/m² (informativno)
                </span>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {previewWaveB.compositeIndices.map((idx) => (
                <div
                  key={idx.key}
                  className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3"
                >
                  <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                    {idx.titleSl}
                  </p>
                  <p className="gp-num mt-1 text-lg font-bold text-[var(--gp-ink)]">
                    {idx.coveragePct === 0 && idx.score === 0
                      ? "Ni izračunljivo"
                      : `${String(idx.score)} / 100`}
                  </p>
                </div>
              ))}
            </div>

            {previewWaveB.knockoutFlags.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {previewWaveB.knockoutFlags.map((flag) => (
                  <span
                    key={flag.code}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                      flag.severity === "blocking"
                        ? "bg-red-500/15 text-red-700 dark:text-red-300"
                        : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                    }`}
                  >
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    {flag.labelSl}
                  </span>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-6">
          <div className="max-w-2xl space-y-2">
            <p className="inline-flex items-center gap-2 text-base font-bold text-[var(--gp-ink)]">
              <Lock className="h-4 w-4 text-[var(--gp-accent)]" />
              Kaj vključuje polno poročilo in geodetski načrt (EPSG:3794)?
            </p>
            <ul className="grid list-disc gap-1.5 pl-5 text-sm text-[var(--gp-ink-muted)] sm:grid-cols-2">
              <li>
                Izračuni <TermHint term="FZ">FZ</TermHint>,{" "}
                <TermHint term="FI">FI</TermHint>{" "}
                <span className="text-xs text-[var(--gp-ink-muted)]">
                  (koliko površine smete pozidati)
                </span>
                , <TermHint term="BTP">BTP</TermHint> in največja zazidljiva
                površina
              </li>
              <li>
                Dobesedni citati <TermHint term="OPN">OPN</TermHint> za vašo{" "}
                <TermHint term="EUP">EUP</TermHint> in mnenjedajalci
              </li>
              <li>
                Preverjanje legalizacije po{" "}
                <TermHint term="GZ-1 / GZ-1C">GZ-1 / GZ-1C</TermHint> (150. čl.
                GZ-1 in 146.a čl. GZ-1C)
              </li>
              <li>
                Geodetski izvoz{" "}
                <abbr title="CAD datoteka za projektanta ali geodeta">DXF</abbr>{" "}
                <span className="text-xs text-[var(--gp-ink-muted)]">
                  (CAD datoteka za projektanta ali geodeta)
                </span>{" "}
                in GPKG v D96/TM (EPSG:3794)
              </li>
            </ul>
          </div>
          <div className="flex flex-wrap gap-3">
            <a
              href={`/povzetek/${String(result.koId)}/${primarySlug}/pdf?t=${encodeURIComponent(
                signSummaryPdfToken(result.koId, result.parcelNumber)
              )}${parcelsParam ? `&parcels=${encodeURIComponent(parcelsParam)}` : ""}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-4 py-2 text-sm font-semibold text-[var(--gp-ink)] hover:bg-[var(--gp-bg)]"
            >
              <FileDown className="h-4 w-4" aria-hidden="true" />
              Prenesite brezplačni PDF
            </a>
            <Link
              href={`/analiza/${String(result.koId)}/${primarySlug}${parcelsQuery}`}
              className="inline-flex items-center rounded-full bg-[var(--gp-accent)] px-5 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent-strong)]"
            >
              Odklenite poročilo o nepremičnini
            </Link>
          </div>
        </section>

        <ReportTrustBox />

        <div className="space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-4 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
          <p className="font-semibold text-[var(--gp-ink)]">
            Stanje zakonodaje (22. 12. 2026)
          </p>
          <ul className="list-disc space-y-1.5 pl-4">
            {GZ1C_LEGISLATIVE_STATUS_BULLETS_SL.map((item) => (
              <li key={item.label}>
                <strong className="text-[var(--gp-ink)]">{item.label}</strong>{" "}
                {item.text}
              </li>
            ))}
          </ul>
        </div>

        <PreemptionRightsCard
          preemption={evaluatePreemptionRights({
            archetype: (result.buildings?.length ?? 0) > 0 ? "HISA" : "PARCELA",
            nrpCodes: result.nrpSplit.map((n) => n.code),
            regimes: [],
            municipalityDecree: muniDecree,
          })}
          municipalityNoticeSl={
            muniDecree?.reviewedBy === "pending_verification"
              ? KRSKO_PENDING_VERIFICATION_NOTICE_SL
              : muniDecree && !muniDecree.hasDecree
                ? UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL
                : null
          }
          subjectKey={buildSubjectKey({ type: "parcel", eid: result.eid })}
        />
      </div>
      <MarcomFooter />
    </div>
  )
}
