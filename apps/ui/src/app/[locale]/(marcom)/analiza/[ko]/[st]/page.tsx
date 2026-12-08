import {
  formatBoundaryStatusLabelSl,
  isCityMunicipalityName,
} from "@itservant/mod-cadastre"
import { CheckCircle2, FileDown, Lock } from "lucide-react"
import type { Metadata } from "next"
import { cookies, headers } from "next/headers"
import { notFound, permanentRedirect } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import {
  buildAnalizaFromSummary,
  checkAnalizaEntitlement,
} from "@/lib/analiza-export-gate"
import { getSessionSSR } from "@/lib/auth"
import { formatAreaM2, formatDateSI, formatDecimalSI } from "@/lib/format-si"
import { getMergedFreeParcelSummary } from "@/lib/geo-summary"
import { Link } from "@/lib/navigation"
import { loadParcelSpatialExtras } from "@/lib/parcel-spatial-extras"
import { loadActivePricingSegment } from "@/lib/pricing-loader"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"

import { AnalizaUnlockClient } from "./_components/AnalizaUnlockClient"
import { PromoTrackClient } from "./_components/PromoTrackClient"
import { ResetBetaButton } from "./_components/ResetBetaButton"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Poročilo o nepremičnini | geopodatki.si",
  robots: { index: false, follow: false },
}

const CUTOFF_STATUS_SL: Record<"proposed" | "enacted" | "superseded", string> =
  {
    proposed: "predlagani rok (GZ-1C EPA 0256-X)",
    enacted: "veljavni rok (GZ-1C)",
    superseded: "nadomeščeni rok",
  }

const LEGAL_STATUS_SL: Record<string, string> = {
  PASS_LIKELY: "verjetno izpolnjen",
  UNCERTAIN: "negotov — zahteva preveritev",
  FAIL_LIKELY: "verjetno ni izpolnjen",
  NOT_APPLICABLE: "ni relevantno (brez stavb)",
}

const REG_STATUS_SL: Record<string, string> = {
  REGISTERED: "Vpisana z deli stavbe",
  REGISTERED_NO_PARTS: "Vpisana brez evidentiranih delov",
  UNREGISTERED_LIKELY: "Ni vpisana v KN",
}

const UTILITY_LABEL_SL: Record<string, string> = {
  water: "Vodovod",
  electricity: "Elektroenergetsko omrežje",
  wastewater: "Kanalizacija",
  road: "Javni cestni dostop",
  gas: "Plinovod",
  district_heating: "Vročevod ali toplovod",
  telecom: "Elektronske komunikacije",
}

const SEVERITY_LABEL_SL: Record<string, string> = {
  info: "Informativno",
  caution: "Opozorilo",
  blocking: "Omejitev",
}

function safeDecodeParam(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export default async function AnalizaPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale; ko: string; st: string }>
  searchParams?: Promise<{ parcels?: string; orderId?: string; sku?: string }>
}) {
  const { locale, ko, st } = await params
  const resolvedSearch = searchParams ? await searchParams : {}
  const parcelsParam = resolvedSearch.parcels?.trim() || undefined
  const orderId = resolvedSearch.orderId?.trim() || null
  const initialSku = resolvedSearch.sku?.trim() || null
  setRequestLocale(locale)

  const koId = Number(ko)
  if (!Number.isSafeInteger(koId) || koId <= 0) {
    notFound()
  }

  const parcelNumber = safeDecodeParam(st)
  const summary = await getMergedFreeParcelSummary(
    koId,
    parcelNumber,
    parcelsParam
  )
  if (!summary) {
    notFound()
  }
  if (summary.kind === "redirect") {
    const redirParams = new URLSearchParams()
    if (parcelsParam) redirParams.set("parcels", parcelsParam)
    if (orderId) redirParams.set("orderId", orderId)
    const redirQs = redirParams.toString()
    permanentRedirect(
      `/analiza/${String(summary.newKoId)}/${encodeURIComponent(summary.newParcelNumber.replaceAll("/", "-"))}${redirQs ? `?${redirQs}` : ""}`
    )
  }

  const cookieStore = await cookies()
  const entitlementCookie = cookieStore.get(BETA_ENTITLEMENT_COOKIE)?.value
  const parcelKey = `${String(summary.koId)}:${summary.parcelNumber}`
  let sessionUserId: string | null
  try {
    const session = await getSessionSSR(await headers())
    sessionUserId = session?.user?.id ?? null
  } catch {
    sessionUserId = null
  }

  const [analysis, consumerSegment, entitlement, spatialExtras] =
    await Promise.all([
      buildAnalizaFromSummary(summary),
      loadActivePricingSegment("consumer"),
      checkAnalizaEntitlement({
        orderId,
        parcelEid: summary.eid,
        parcelKey,
        entitlementCookie,
        sessionUserId,
        allowedSkus: [
          "pdf_report",
          "dxf_only",
          "bundle_pdf_dxf",
          "bundle_deep_opn",
          "b2b_pro_monthly",
          "b2b_pro_plus_monthly",
          "b2b_studio_monthly",
          "b2b_pro_annual",
          "b2b_pro_plus_annual",
          "b2b_studio_annual",
          "b2b_pro_prepaid_6m",
          "topup_pro_single",
          "topup_pro_plus_single",
          "topup_studio_single",
        ],
      }),
      loadParcelSpatialExtras(summary),
    ])
  const unlocked = entitlement.unlocked

  const priceBySku = new Map(
    consumerSegment.map((item) => [item.sku, item.amountEur])
  )

  const hasDeepOpnCoverage =
    spatialExtras.hasDeepOpnCoverage ||
    (isCityMunicipalityName(summary.municipality) &&
      Boolean(analysis.zoning.eupCode) &&
      analysis.zoning.opnRules.length > 0)

  const unlockOptions = [
    {
      sku: "dxf_only",
      title: "CAD paket (DXF in GPKG)",
      price: priceBySku.get("dxf_only") ?? 9.9,
      desc: "AutoCAD R2018 DXF v EPSG:3794 (D96/TM) in GPKG s 100 m kontekstnim pasom.",
    },
    {
      sku: "pdf_report",
      title: "Poročilo o nepremičnini",
      price: priceBySku.get("pdf_report") ?? 14.9,
      desc: "GZ-1C analiza legalizacije, OPN pravila s citati, mnenjedajalci in varna opozorila.",
    },
    hasDeepOpnCoverage
      ? {
          sku: "bundle_deep_opn",
          title: "Celoten paket z globinskim OPN (mestna občina)",
          price: priceBySku.get("bundle_deep_opn") ?? 39,
          desc: "Vključuje verificirana določila odloka OPN in EUP, DRSV nevarnosti ter DXF in GPKG.",
        }
      : {
          sku: "bundle_pdf_dxf",
          title: "Celoten paket (Poročilo, DXF in GPKG)",
          price: priceBySku.get("bundle_pdf_dxf") ?? 19.9,
          desc: "Prihranek 4,90 €. Velja tudi za združeno gradbeno parcelo do 5 parcel.",
        },
  ]

  const primarySlug = encodeURIComponent(
    (parcelsParam ? parcelNumber : summary.parcelNumber).replaceAll("/", "-")
  )
  const downloadParams = new URLSearchParams()
  if (parcelsParam) downloadParams.set("parcels", parcelsParam)
  if (orderId) downloadParams.set("orderId", orderId)
  const baseDownloadQs = downloadParams.toString()
  const baseDownloadQuery = baseDownloadQs ? `?${baseDownloadQs}` : ""
  const dxfParams = new URLSearchParams(downloadParams)
  dxfParams.set("buffer", "100")
  const dxfDownloadQuery = `?${dxfParams.toString()}`
  const backHref = `/?ko=${String(summary.koId)}&st=${primarySlug}${
    parcelsParam ? `&parcels=${encodeURIComponent(parcelsParam)}` : ""
  }`

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <main className="mx-auto w-full max-w-[1440px] space-y-6 px-4 pt-8 pb-12 sm:px-6 lg:px-8">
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
            {entitlement.updatedPromoCookie ? (
              <PromoTrackClient parcelKey={parcelKey} />
            ) : null}
            <section className="rounded-2xl border border-[var(--gp-accent)] bg-[var(--gp-surface)] p-5">
              <h2 className="text-base font-bold text-[var(--gp-ink)]">
                Prenosi poročila in CAD/GIS datotek
              </h2>
              <div className="mt-3 flex flex-wrap gap-3">
                <a
                  href={`/analiza/${String(summary.koId)}/${primarySlug}/dokument.pdf${baseDownloadQuery}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  Poročilo o nepremičnini (PDF)
                </a>
                <a
                  href={`/analiza/${String(summary.koId)}/${primarySlug}/skica.dxf${dxfDownloadQuery}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  DXF (EPSG:3794 · 100 m pas)
                </a>
                <a
                  href={`/analiza/${String(summary.koId)}/${primarySlug}/skica.gpkg${baseDownloadQuery}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  GeoPackage (.gpkg)
                </a>
                {entitlementCookie ? <ResetBetaButton /> : null}
              </div>
            </section>

            <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold">
                  GZ-1C presoja legalizacije in status meje
                </h2>
                <span className="rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-1 font-mono text-xs font-semibold">
                  Razred {analysis.legalizationReadiness.evidenceClass} · Rok{" "}
                  {formatDateSI(analysis.legalizationReadiness.filingHorizon)}
                </span>
              </div>
              <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                  <p className="text-xs text-[var(--gp-ink-muted)]">
                    Objekt daljšega obstoja pred 31. 12. 1967 (GZ-1, 150. člen)
                  </p>
                  <p className="mt-1 font-semibold text-[var(--gp-ink)]">
                    {analysis.legalizationReadiness.existenceBefore1968 ===
                    "PASS_LIKELY"
                      ? "izpolnjeno (zakonska domneva gradbenega in uporabnega dovoljenja glede na leto izgradnje v GURS KN)"
                      : (LEGAL_STATUS_SL[
                          analysis.legalizationReadiness.existenceBefore1968 ??
                            "UNCERTAIN"
                        ] ?? "ni podatka")}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                  <p className="text-xs text-[var(--gp-ink-muted)]">
                    Test obstoja pred 1. 1. 2005
                  </p>
                  <p className="mt-1 font-semibold text-[var(--gp-ink)]">
                    {LEGAL_STATUS_SL[
                      analysis.legalizationReadiness.existenceTest2005
                    ] ?? analysis.legalizationReadiness.existenceTest2005}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                  <p className="text-xs text-[var(--gp-ink-muted)]">
                    Domneva gradbenega dovoljenja (2006)
                  </p>
                  <p className="mt-1 font-semibold text-[var(--gp-ink)]">
                    {LEGAL_STATUS_SL[
                      analysis.legalizationReadiness.permitPresumption2006
                    ] ?? analysis.legalizationReadiness.permitPresumption2006}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                  <p className="text-xs text-[var(--gp-ink-muted)]">
                    Status meje v katastru nepremičnin
                  </p>
                  <p className="mt-1 font-semibold text-[var(--gp-ink)]">
                    {formatBoundaryStatusLabelSl(
                      analysis.parcel.boundaryStatus
                    )}
                  </p>
                </div>
              </div>
              <ul className="space-y-1 text-xs text-[var(--gp-ink-muted)]">
                {analysis.legalizationReadiness.evidence.map((ev) => (
                  <li key={ev.kind}>
                    <span className="font-semibold text-[var(--gp-ink)]">
                      {ev.label}:
                    </span>{" "}
                    {ev.note}
                  </li>
                ))}
              </ul>
            </section>

            {analysis.linkedParcels && analysis.linkedParcels.length > 1 ? (
              <section className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <h2 className="text-base font-bold">
                  Združene parcele v gradbenem sklopu
                </h2>
                <div className="flex flex-wrap gap-2">
                  {analysis.linkedParcels.map((lp) => (
                    <span
                      key={lp.parcelNumber}
                      className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-1 text-xs font-medium"
                    >
                      Parcela {lp.parcelNumber} ·{" "}
                      {formatAreaM2(lp.areaOfficialM2)}
                    </span>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
              <h2 className="text-base font-bold">
                Evidentirane stavbe (STAVBE in DELI_STAVB)
              </h2>
              {analysis.buildings.length === 0 ? (
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Na obravnavani parceli v katastru stavb ni evidentiranih
                  stavb.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--gp-line)] text-[var(--gp-ink-muted)]">
                        <th className="py-2 pr-3 font-semibold">Stavba</th>
                        <th className="py-2 pr-3 font-semibold">
                          Leto izgradnje
                        </th>
                        <th className="py-2 pr-3 font-semibold">Deli stavbe</th>
                        <th className="py-2 pr-3 font-semibold">Tloris</th>
                        <th className="py-2 font-semibold">Status vpisa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--gp-line)]">
                      {analysis.buildings.map((b) => (
                        <tr key={b.stavbaEid}>
                          <td className="py-2 pr-3 font-medium">
                            {b.stStavbe ? `Stavba ${b.stStavbe}` : b.stavbaEid}
                            {b.typeLabel ? (
                              <span className="block text-[11px] text-[var(--gp-ink-muted)]">
                                {b.typeLabel}
                              </span>
                            ) : null}
                          </td>
                          <td className="gp-num py-2 pr-3">
                            {b.yearBuilt !== null && b.yearBuilt !== undefined
                              ? String(b.yearBuilt)
                              : "ni podatka"}
                          </td>
                          <td className="gp-num py-2 pr-3">
                            {String(b.partsCount)}
                          </td>
                          <td className="gp-num py-2 pr-3">
                            {b.footprintAreaM2 !== null
                              ? formatAreaM2(b.footprintAreaM2)
                              : "ni podatka"}
                          </td>
                          <td className="py-2">
                            {REG_STATUS_SL[b.registrationStatus] ??
                              b.registrationStatus}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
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
                    {summary.elevM === null && summary.slopeDeg === null ? (
                      "Urbanizirano območje (podatek GERK ni na voljo)"
                    ) : (
                      <>
                        {summary.elevM === null
                          ? "ni podatka"
                          : `${formatDecimalSI(summary.elevM, 0)} m`}{" "}
                        ·{" "}
                        {summary.slopeDeg === null
                          ? "ni podatka"
                          : `${formatDecimalSI(summary.slopeDeg, 1)}°`}
                      </>
                    )}
                  </span>
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <h2 className="text-base font-bold">
                  Namenska raba in stebri ZKGJI
                </h2>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  NRP:{" "}
                  <span className="font-semibold text-[var(--gp-ink)]">
                    {summary.nrpSplit[0]
                      ? `${summary.nrpSplit[0].code} (${summary.nrpSplit[0].label})`
                      : "Podatek občinskega akta še ni digitaliziran"}
                  </span>
                </p>
                <ul className="space-y-1 text-xs text-[var(--gp-ink-muted)]">
                  {(
                    ["water", "electricity", "wastewater", "road"] as const
                  ).map((pillar) => {
                    const match = analysis.utilities.find(
                      (u) => u.kind === pillar
                    )

                    return (
                      <li key={pillar}>
                        <span className="font-semibold text-[var(--gp-ink)]">
                          {UTILITY_LABEL_SL[pillar]}:
                        </span>{" "}
                        {match
                          ? match.nearestDistanceM !== null
                            ? `${formatDecimalSI(match.nearestDistanceM, 1)} m${match.operator ? ` (${match.operator})` : ""}`
                            : "zaznano v bližini"
                          : "ni zaznano v ZKGJI"}
                      </li>
                    )
                  })}
                </ul>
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

            <section className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <h2 className="text-base font-bold">
                  Mnenjedajalci in varstveni režimi
                </h2>
                <ul className="space-y-2 text-xs">
                  {analysis.legalizationReadiness.mnenjedajalci.map((m) => (
                    <li
                      key={`${m.agency}-${m.basis}`}
                      className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5"
                    >
                      <span className="font-semibold text-[var(--gp-ink)]">
                        {m.agency} (
                        {SEVERITY_LABEL_SL[m.severity] ?? m.severity}
                        ):
                      </span>{" "}
                      <span className="text-[var(--gp-ink-muted)]">
                        {m.basis}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <h2 className="text-base font-bold">
                  Ovire in stroškovna opozorila
                </h2>
                <ul className="space-y-2 text-xs text-[var(--gp-ink-muted)]">
                  {analysis.legalizationReadiness.potentialBlockers.map(
                    (pb) => (
                      <li
                        key={pb.blocker}
                        className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5"
                      >
                        <span className="font-semibold text-[var(--gp-ink)]">
                          Komunalna oskrba:
                        </span>{" "}
                        {pb.evidence}
                      </li>
                    )
                  )}
                  {analysis.legalizationReadiness.costWarnings.map((cw) => (
                    <li
                      key={cw}
                      className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5"
                    >
                      {cw}
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            <section className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <h2 className="text-base font-bold">
                  Naravne nevarnosti in DRSV / GeoZS
                </h2>
                {spatialExtras.drsvHazards.length === 0 ? (
                  <p className="text-xs text-[var(--gp-ink-muted)]">
                    Na obravnavani parceli ni zaznanih aktivnih prekrivanj s
                    sloji DRSV, ARSO ali GeoZS.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {spatialExtras.drsvHazards.map((h) => (
                      <li
                        key={`${h.serviceLayerKey}-${h.sourceObjectId}`}
                        className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--gp-ink)]">
                            {h.labelSl}
                          </span>
                          <span className="gp-num font-mono text-[11px] text-[var(--gp-ink-muted)]">
                            {h.intersectAreaM2 !== null
                              ? `${formatDecimalSI(h.intersectAreaM2, 1)} m² (${formatDecimalSI(h.intersectSharePct ?? 0, 1)} %)`
                              : h.nearestDistanceM !== null
                                ? `oddaljenost ${formatDecimalSI(h.nearestDistanceM, 1)} m`
                                : `stopnja ${String(h.severityRank)}`}
                          </span>
                        </div>
                        {h.detailSl ? (
                          <p className="mt-1 text-[var(--gp-ink-muted)]">
                            {h.detailSl}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold">
                    Občinski prostorski akt (OPN / EUP)
                  </h2>
                  {spatialExtras.opnEupCode ? (
                    <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--gp-ink)]">
                      EUP {spatialExtras.opnEupCode}
                    </span>
                  ) : null}
                </div>
                {spatialExtras.opnParameters ? (
                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5 text-xs">
                    <span>
                      FZ maks.:{" "}
                      <strong>
                        {spatialExtras.opnParameters.fzMax ?? "—"}
                      </strong>
                    </span>
                    <span>
                      FI maks.:{" "}
                      <strong>
                        {spatialExtras.opnParameters.fiMax ?? "—"}
                      </strong>
                    </span>
                    <span>
                      Višina/etažnost:{" "}
                      <strong>
                        {spatialExtras.opnParameters.heightMax ?? "—"}
                      </strong>
                    </span>
                    <span>
                      Min. odmik:{" "}
                      <strong>
                        {spatialExtras.opnParameters.setbackMinM !== null &&
                        spatialExtras.opnParameters.setbackMinM !== undefined
                          ? `${String(spatialExtras.opnParameters.setbackMinM)} m`
                          : "—"}
                      </strong>
                    </span>
                  </div>
                ) : null}
                {spatialExtras.opnArticles.length === 0 ? (
                  <p className="text-xs text-[var(--gp-ink-muted)]">
                    Določila odloka OPN za to enoto urejanja prostora še niso
                    vnesena v digitalni register.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {spatialExtras.opnArticles.slice(0, 6).map((art) => (
                      <li
                        key={art.id}
                        className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5"
                      >
                        <p className="font-semibold text-[var(--gp-ink)]">
                          {art.articleNo}
                          {art.paragraphNo
                            ? `, ${art.paragraphNo}. odst.`
                            : ""}{" "}
                          — {art.titleSl}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                          {art.citationLocator} · {art.uradniListRef}
                        </p>
                        <p className="mt-1 text-[var(--gp-ink-muted)]">
                          {art.verbatimText}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
              <h2 className="text-base font-bold">
                Priporočeni naslednji koraki
              </h2>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-[var(--gp-ink-muted)]">
                {analysis.legalizationReadiness.recommendedNextSteps.map(
                  (ns) => (
                    <li key={ns.leadHook}>
                      <span className="font-medium text-[var(--gp-ink)]">
                        {ns.step}
                      </span>{" "}
                      <span className="font-mono text-xs">
                        ({ns.legalBasis})
                      </span>
                    </li>
                  )
                )}
              </ol>
              {analysis.openQuestions.length > 0 ? (
                <div className="mt-3 border-t border-[var(--gp-line)] pt-3">
                  <p className="text-xs font-semibold text-[var(--gp-ink)]">
                    Odprta vprašanja za preveritev
                  </p>
                  <ul className="mt-1 space-y-1 text-xs text-[var(--gp-ink-muted)]">
                    {analysis.openQuestions.map((oq) => (
                      <li key={oq.question}>
                        {oq.question} — {oq.whatWouldResolveIt}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          </div>
        ) : (
          <AnalizaUnlockClient
            koId={summary.koId}
            parcelNumber={summary.parcelNumber}
            parcelEid={summary.eid}
            unlockOptions={unlockOptions}
            initialSku={initialSku}
          />
        )}

        <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-4 text-xs text-[var(--gp-ink-muted)]">
          {analysis.legalizationReadiness.safeHarborNoticeSl}
        </p>
      </main>
      <MarcomFooter />
    </div>
  )
}
