import {
  buildSubjectKey,
  classifyPropertyArchetype,
  cleanOpnArticleBody,
  evaluatePreemptionRights,
  formatBoundaryStatusLabelSl,
  formatDeepOpnPartialDisclosureSl,
  formatOpnArticleHeading,
  getDeepOpnEligibility,
  type ProtectionRegimeRecord,
} from "@itservant/mod-cadastre"
import { getAppDb } from "@repo/db"
import { CheckCircle2, Download, FileDown, Lock } from "lucide-react"
import type { Metadata } from "next"
import { cookies, headers } from "next/headers"
import { notFound, permanentRedirect } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { OnParcelRedeemButton } from "@/components/analiza/OnParcelRedeemButton"
import { PurchaseCompletedBeacon } from "@/components/analytics/PurchaseCompletedBeacon"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { PreemptionRightsCard } from "@/components/report/PreemptionRightsCard"
import { ReportTrustBox } from "@/components/ReportTrustBox"
import {
  assertEntitlement,
  buildParcelReportFromSummary,
  isSkuFeatureAllowed,
} from "@/lib/analiza-export-gate"
import { getSessionSSR } from "@/lib/auth"
import { findMunicipalityDecreeCanonical } from "@/lib/canonical-subject"
import {
  formatAreaGroupedNbspM2,
  formatDateSI,
  formatDecimalGroupedSI,
  formatDecimalSI,
  formatEur,
  formatEurInt,
  formatEurRangeSI,
  formatIntSI,
} from "@/lib/format-si"
import { getGeoPool } from "@/lib/geo-db"
import { getMergedFreeParcelSummary } from "@/lib/geo-summary"
import {
  formatUtilityOperatorLabel,
  ringD96ToMultiPolygonWkt,
} from "@/lib/gurs-wfs"
import { GZ1C_LEGISLATIVE_STATUS_NOTICE_SL } from "@/lib/gz1c-notice"
import { Link } from "@/lib/navigation"
import { ORDER_ACCESS_COOKIE } from "@/lib/order-access-token"
import {
  loadParcelSpatialExtras,
  type ParcelSpatialExtras,
} from "@/lib/parcel-spatial-extras"
import { loadActivePricingSegment } from "@/lib/pricing-loader"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"
import { reconcileOrderOnReturn } from "@/lib/reconcile-stripe-order"
import {
  fetchRegisterProvenanceMap,
  formatRegisterAsOfFooterSl,
} from "@/lib/register-provenance"

import { AnalizaUnlockClient } from "./_components/AnalizaUnlockClient"
import { CheckoutPendingBanner } from "./_components/CheckoutPendingBanner"
import { J3aJ2RegisterSection } from "./_components/J3aJ2RegisterSection"
import { PdfDownloadButton } from "./_components/PdfDownloadButton"
import { PromoTrackClient } from "./_components/PromoTrackClient"
import { ResetBetaButton } from "./_components/ResetBetaButton"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title:
    "Podrobno poročilo o nepremičnini — prostorska analiza in PDF | geopodatki.si",
  description:
    "Celovita prostorska, katastrska in pravna analiza nepremičnine: namenska raba OPN, varstveni režimi, mnenjedajalci, predkupne pravice, primerljive cene ETN in PDF poročilo.",
  robots: { index: false, follow: false },
}

const CUTOFF_STATUS_SL: Record<"proposed" | "enacted" | "superseded", string> =
  {
    proposed: "predlagani rok, GZ-1C",
    enacted: "veljavni rok, GZ-1C",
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
  district_heating: "Daljinsko ogrevanje",
  telecom: "Telekomunikacije",
}

const SEVERITY_LABEL_SL: Record<string, string> = {
  info: "Informativno",
  caution: "Opozorilo",
  blocking: "Omejitev",
}

const ROAD_CATEGORY_LABEL_SL: Record<string, string> = {
  drzavna_cesta: "Državna cesta",
  obcinska_cesta: "Občinska cesta",
  nekategorizirana: "Nekategorizirana cesta",
  brez_neposrednega_stika: "Brez neposrednega stika z javno cesto",
}

const TRANSIT_MODE_LABEL_SL: Record<string, string> = {
  bus: "avtobus",
  rail: "vlak",
  bus_rail: "avtobus in vlak",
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
  searchParams?: Promise<{
    parcels?: string
    orderId?: string
    order?: string
    token?: string
    checkout?: string
    session_id?: string
    sku?: string
    access_error?: string
  }>
}) {
  const { locale, ko, st } = await params
  const resolvedSearch = searchParams ? await searchParams : {}
  const parcelsParam = resolvedSearch.parcels?.trim() || undefined
  const orderId =
    resolvedSearch.orderId?.trim() || resolvedSearch.order?.trim() || null
  const orderToken = resolvedSearch.token?.trim() || null
  const checkoutSuccess = resolvedSearch.checkout === "success"
  const stripeSessionId = resolvedSearch.session_id?.trim() || null
  const initialSku = resolvedSearch.sku?.trim() || null
  const accessError = resolvedSearch.access_error?.trim() || null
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
    if (orderToken) redirParams.set("token", orderToken)
    if (checkoutSuccess) redirParams.set("checkout", "success")
    if (stripeSessionId) redirParams.set("session_id", stripeSessionId)
    const redirQs = redirParams.toString()
    permanentRedirect(
      `/analiza/${String(summary.newKoId)}/${encodeURIComponent(summary.newParcelNumber.replaceAll("/", "-"))}${redirQs ? `?${redirQs}` : ""}`
    )
  }

  const reqHeaders = await headers()
  let effectiveOrderToken = orderToken
  let reconciledOrderId = orderId
  let reconciledSku: string | null = null
  if (orderId || stripeSessionId) {
    try {
      const reconcileRes = await reconcileOrderOnReturn(orderId, {
        sessionId: stripeSessionId,
        requestHeaders: reqHeaders,
      })
      if (!reconciledOrderId && reconcileRes.orderId) {
        reconciledOrderId = reconcileRes.orderId
      }
      if (reconcileRes.sku) {
        reconciledSku = reconcileRes.sku
      }
      if (!effectiveOrderToken && reconcileRes.accessToken) {
        effectiveOrderToken = reconcileRes.accessToken
      }
    } catch (err) {
      console.error("[analiza/page] reconcileOrderOnReturn failed", err)
    }
  }

  const cookieStore = await cookies()
  const entitlementCookie = cookieStore.get(BETA_ENTITLEMENT_COOKIE)?.value
  const orderAccessCookie = cookieStore.get(ORDER_ACCESS_COOKIE)?.value
  // The verified return route set a short-lived HttpOnly order-access cookie;
  // accept it as the parcel-scoped order token (never a Better Auth session).
  if (!effectiveOrderToken && orderAccessCookie) {
    effectiveOrderToken = orderAccessCookie
  }
  const parcelKey = `${String(summary.koId)}:${summary.parcelNumber}`
  let sessionUserId: string | null
  let sessionEmail: string | null = null
  let sessionEmailVerified = false
  try {
    const session = await getSessionSSR(reqHeaders)
    sessionUserId = session?.user?.id ?? null
    sessionEmail = session?.user?.email ?? null
    sessionEmailVerified = Boolean(session?.user?.emailVerified)
  } catch {
    sessionUserId = null
  }

  const targetEids = Array.from(
    new Set(
      [
        summary.eid,
        ...(summary.linkedParcels ?? []).map(
          (lp) => (lp as { eid?: string }).eid
        ),
      ].filter((eid): eid is string => Boolean(eid))
    )
  )

  const safeAssertEntitlement = async (
    kind: "analiza_web" | "pdf_report" | "dxf" | "deep_opn"
  ) => {
    try {
      return await assertEntitlement(
        {
          orderId: reconciledOrderId,
          orderToken: effectiveOrderToken,
          parcelKey,
          alternateParcelEids: targetEids,
          entitlementCookie,
          sessionUserId,
          sessionEmail,
          sessionEmailVerified,
        },
        kind,
        summary.eid
      )
    } catch (err) {
      console.error("[analiza/page] assertEntitlement failed", { kind, err })

      return { allowed: false as const, reason: "error" }
    }
  }

  const safeLoadPricing = async () => {
    try {
      return await loadActivePricingSegment("consumer")
    } catch (err) {
      console.error("[analiza/page] loadActivePricingSegment failed", err)

      return []
    }
  }

  const safeLoadSpatialExtras = async (): Promise<ParcelSpatialExtras> => {
    try {
      return await loadParcelSpatialExtras(summary)
    } catch (err) {
      console.error("[analiza/page] loadParcelSpatialExtras failed", err)

      return {
        drsvHazards: [],
        opnArticles: [],
        opnEupCode: null,
        opnEupName: null,
        opnActRef: null,
        uradniListRef: null,
        isCityMunicipality: false,
        hasDeepOpnCoverage: false,
        deepOpnCoveredParcels: [],
        deepOpnUncoveredParcels: [],
        seismicZone: null,
        opnParameters: null,
      }
    }
  }

  const safeGetDeepOpnEligibility = async () => {
    try {
      const parcelGeomWkt: Record<string, string> = {}
      if (
        summary.eid &&
        summary.parcelRingD96 &&
        summary.parcelRingD96.length >= 3
      ) {
        parcelGeomWkt[summary.eid] = ringD96ToMultiPolygonWkt(
          summary.parcelRingD96
        )
      }
      for (const lp of summary.linkedParcels ?? []) {
        const lpTyped = lp as {
          eid?: string
          ringD96?: [number, number][]
        }
        if (lpTyped.eid && lpTyped.ringD96 && lpTyped.ringD96.length >= 3) {
          parcelGeomWkt[lpTyped.eid] = ringD96ToMultiPolygonWkt(lpTyped.ringD96)
        }
      }

      return await getDeepOpnEligibility(
        getGeoPool(),
        targetEids,
        Object.keys(parcelGeomWkt).length > 0 ? { parcelGeomWkt } : undefined
      )
    } catch (err) {
      console.error("[analiza/page] getDeepOpnEligibility failed", err)

      return {
        status: "unknown" as const,
        perParcel: [],
        datasetVersion: "unknown",
      }
    }
  }

  const [
    parcelReport,
    consumerSegment,
    entitlement,
    pdfEntitlement,
    cadEntitlement,
    deepOpnEntitlement,
    spatialExtras,
    deepOpnEligibility,
    registerProvenance,
  ] = await Promise.all([
    buildParcelReportFromSummary(summary),
    safeLoadPricing(),
    safeAssertEntitlement("analiza_web"),
    safeAssertEntitlement("pdf_report"),
    safeAssertEntitlement("dxf"),
    safeAssertEntitlement("deep_opn"),
    safeLoadSpatialExtras(),
    safeGetDeepOpnEligibility(),
    fetchRegisterProvenanceMap(),
  ])
  const analysis = parcelReport.legacyReport
  const unlocked = entitlement.allowed

  let creditsRemaining: number | null = null
  let standardAlreadyUnlocked = false
  let hasDeepOpnSubscription = false
  let existingSingleOrder: null | {
    orderId: string
    sku: "pdf_report" | "dxf_only" | "bundle_pdf_dxf"
    amountEur: number
  } = null

  if (sessionUserId) {
    const conn = process.env.DATABASE_URL_APP?.trim()
    if (conn) {
      try {
        const db = getAppDb(conn) as unknown as {
          $client?: {
            query: <T = Record<string, unknown>>(
              text: string,
              params?: readonly unknown[]
            ) => Promise<{ rows: T[] }>
          }
          session?: {
            client?: {
              query: <T = Record<string, unknown>>(
                text: string,
                params?: readonly unknown[]
              ) => Promise<{ rows: T[] }>
            }
          }
        }
        const client = db.$client ?? db.session?.client
        if (client) {
          const memberRes = await client.query<{ company_id: string }>(
            `SELECT company_id
             FROM ops.company_member
             WHERE user_id = $1 AND status = 'active'
             ORDER BY (role = 'owner') DESC, accepted_at ASC NULLS FIRST
             LIMIT 1`,
            [sessionUserId]
          )
          const activeCompanyId = memberRes.rows[0]?.company_id ?? null
          const scopeKey = activeCompanyId
            ? `company:${activeCompanyId}`
            : `user:${sessionUserId}`

          const [packRes, unlockRes, prevOrderRes, deepSubRes] =
            await Promise.all([
              client.query<{ credits_remaining: string | number | null }>(
                `SELECT COALESCE(SUM(credits_remaining), 0)::int AS credits_remaining
                 FROM ops.credit_pack_balance
                 WHERE (company_id = $1 OR (company_id IS NULL AND user_id = $2))
                   AND credits_remaining > 0
                   AND (expires_at IS NULL OR expires_at > now())
                   AND COALESCE(is_test_mode, false) = false`,
                [activeCompanyId, sessionUserId]
              ),
              client.query<{ tier_includes_deep_opn: boolean }>(
                `SELECT tier_includes_deep_opn
                 FROM ops.parcel_unlock
                 WHERE scope_key = $1 AND parcel_eid = $2
                 LIMIT 1`,
                [scopeKey, summary.eid]
              ),
              client.query<{
                order_id: string
                sku: "pdf_report" | "dxf_only" | "bundle_pdf_dxf"
                amount_eur: number
              }>(
                `SELECT o.order_id, pv.sku, pv.amount::float8 AS amount_eur
                 FROM ops.order_ext o
                 JOIN pricing.price_version pv ON pv.id = o.price_version_id
                 WHERE o.parcel_eid = $1
                   AND o.payment_state = 'paid'
                   AND pv.sku IN ('pdf_report', 'dxf_only', 'bundle_pdf_dxf')
                   AND o.created_at >= now() - interval '7 days'
                   AND (o.user_id = $2 OR o.claimed_user_id = $2)
                 ORDER BY pv.amount DESC, o.created_at DESC
                 LIMIT 1`,
                [summary.eid, sessionUserId]
              ),
              activeCompanyId
                ? client.query<{ sku: string }>(
                    `SELECT pv.sku
                     FROM ops.order_ext o
                     JOIN pricing.price_version pv ON pv.id = o.price_version_id
                     WHERE o.company_id = $1
                       AND o.payment_state = 'paid'
                       AND o.access_revoked_at IS NULL
                       AND (o.subscription_status IS NULL OR o.subscription_status IN ('active', 'trialing'))
                       AND (o.current_period_end IS NULL OR o.current_period_end > now())
                       AND pv.sku IN ('b2b_pro_plus_monthly', 'b2b_pro_plus_annual', 'b2b_studio_monthly', 'b2b_studio_annual')
                       AND o.created_at >= now() - interval '366 days'
                     LIMIT 1`,
                    [activeCompanyId]
                  )
                : Promise.resolve({ rows: [] as { sku: string }[] }),
            ])

          creditsRemaining = Number(packRes.rows[0]?.credits_remaining ?? 0)
          standardAlreadyUnlocked =
            unlockRes.rows[0]?.tier_includes_deep_opn === false
          hasDeepOpnSubscription = deepSubRes.rows.length > 0
          const prevOrd = prevOrderRes.rows[0]
          if (prevOrd) {
            existingSingleOrder = {
              orderId: prevOrd.order_id,
              sku: prevOrd.sku,
              amountEur: prevOrd.amount_eur,
            }
          }
        }
      } catch {
        // Non-fatal: UI still renders cleanly without pre-fetched balance
      }
    }
  }
  const pdfUnlocked = pdfEntitlement.allowed
  const cadUnlocked = cadEntitlement.allowed
  const deepOpnUnlocked = deepOpnEntitlement.allowed
  const anyOrderUnlocked =
    unlocked || pdfUnlocked || cadUnlocked || deepOpnUnlocked

  const activeEntitledSku = unlocked
    ? "bundle_pdf_dxf"
    : pdfUnlocked
      ? "pdf_report"
      : deepOpnUnlocked
        ? "bundle_deep_opn"
        : cadUnlocked
          ? "dxf_only"
          : null
  const canViewJ3aFull =
    anyOrderUnlocked &&
    isSkuFeatureAllowed(activeEntitledSku, "j3a_blockers_preview")
  const canViewJ2Full = isSkuFeatureAllowed(
    activeEntitledSku,
    "j2_ev_emv_register"
  )

  const priceBySku = new Map(
    consumerSegment.map((item) => [item.sku, item.amountEur])
  )

  const hasDeepOpnCoverage =
    deepOpnEligibility.status === "eligible" ||
    deepOpnEligibility.status === "partial"
  const deepOpnUnavailableReason =
    deepOpnEligibility.status === "unknown"
      ? "Preverjanje pokritosti OPN/EUP trenutno ni dosegljivo — poskusite čez trenutek ali izberite Celoten paket (19,90 €)."
      : "Za izbrano parcelo (ali njeno EUP) verificirana določila OPN še niso na voljo — izberite Celoten paket (19,90 €)."

  const bundleParcelNumbers =
    summary.linkedParcels && summary.linkedParcels.length > 0
      ? summary.linkedParcels.map((lp) => lp.parcelNumber).filter(Boolean)
      : [summary.parcelNumber]
  const coveredParcels = spatialExtras.deepOpnCoveredParcels
  const uncoveredParcels = spatialExtras.deepOpnUncoveredParcels
  const linkedParcelsList = summary.linkedParcels ?? []
  const coveredSet = new Set(coveredParcels)
  const totalLinkedArea = linkedParcelsList.reduce(
    (s, lp) => s + (Number.isFinite(lp.areaOfficialM2) ? lp.areaOfficialM2 : 0),
    0
  )
  const coveredLinkedArea = linkedParcelsList.reduce(
    (s, lp) =>
      coveredSet.has(lp.parcelNumber) && Number.isFinite(lp.areaOfficialM2)
        ? s + lp.areaOfficialM2
        : s,
    0
  )
  const linkedCoveredAreaShare =
    totalLinkedArea > 0 && coveredParcels.length > 0
      ? Number((coveredLinkedArea / totalLinkedArea).toFixed(4))
      : null
  const eligibilityCoveredAreaShare =
    "coveredAreaShare" in deepOpnEligibility
      ? (deepOpnEligibility.coveredAreaShare ?? null)
      : null
  const coveredAreaShare =
    linkedCoveredAreaShare !== null
      ? linkedCoveredAreaShare
      : eligibilityCoveredAreaShare
  const isPartialDeepOpn =
    hasDeepOpnCoverage &&
    coveredParcels.length > 0 &&
    uncoveredParcels.length > 0
  const partialDisclosureText = isPartialDeepOpn
    ? formatDeepOpnPartialDisclosureSl({
        coveredCount: coveredParcels.length,
        totalCount: coveredParcels.length + uncoveredParcels.length,
        coveredAreaShare,
        uncoveredParcelNumbers: uncoveredParcels,
      })
    : undefined
  const lowCoverageNudgeText =
    isPartialDeepOpn && coveredAreaShare !== null && coveredAreaShare < 0.2
      ? " Ker je pokritost manjša od 20 % površine, je za večino uporabnikov ugodnejši Celoten paket (19,90 €)."
      : ""

  const unlockOptions = [
    {
      sku: "pdf_report",
      title: "Poročilo o nepremičnini",
      price: priceBySku.get("pdf_report") ?? 14.9,
      desc: "Celostna analiza parcele in stavb v preglednem PDF poročilu.",
      highlights: [
        "Presoja legalizacije (GZ-1 / GZ-1B / GZ-1C)",
        "3 kompozitni indeksi (0–100) in tveganja",
        "Trg ETN ter ločena EV 361 / EMV 128",
        "Predkupne pravice in mnenjedajalci",
      ],
      technicalDetails:
        "Vključuje dejanske vnose evidenc GURS KN 155/156/124, EV 361 / EMV 128 (zemljišče in stavbe ločeno, ZMVN-1, ref. 1. 1. 2025), ETN oceno vrednosti, ZKGJI, ZCes-2, PVGIS v5.3, eVRD (ZVKDS) in zakonite predkupne pravice 212 občin.",
    },
    {
      sku: "bundle_pdf_dxf",
      title: "Celoten paket (Poročilo, DXF in GPKG)",
      price: priceBySku.get("bundle_pdf_dxf") ?? 19.9,
      desc: "PDF poročilo in pripravljene CAD/GIS podloge za projektanta.",
      highlights: [
        "Vse iz paketa Poročilo o nepremičnini",
        "AutoCAD R2018 DXF (EPSG:3794)",
        "GeoPackage (.gpkg) s 100 m kontekstom",
      ],
      technicalDetails:
        "PDF poročilo + vektorski izvoz AutoCAD R2018 DXF v D96/TM (EPSG:3794) + GeoPackage (.gpkg) s 100 m kontekstnim pasom okoli parcele.",
    },
    {
      sku: "dxf_only",
      title: "CAD paket (DXF in GPKG)",
      price: priceBySku.get("dxf_only") ?? 9.9,
      desc: "Samostojne CAD/GIS podloge za projektanta ali geodeta.",
      highlights: [
        "AutoCAD R2018 DXF (EPSG:3794)",
        "GeoPackage (.gpkg) s 100 m kontekstom",
      ],
      technicalDetails:
        "Izključno vektorska izvoza v uradnem koordinatnem sistemu D96/TM (EPSG:3794) brez PDF analize.",
    },
    {
      sku: "bundle_deep_opn",
      title: "Celoten paket z globinskim OPN",
      price: priceBySku.get("bundle_deep_opn") ?? 39.9,
      desc: hasDeepOpnCoverage
        ? "Celoten paket + verificirana določila odloka OPN in EUP."
        : "Razširjena analiza OPN in EUP za pokrite mestne občine.",
      highlights: hasDeepOpnCoverage
        ? [
            "Vse iz Celotnega paketa (PDF, DXF, GPKG)",
            "Dobesedni členi odloka OPN in EUP",
            "Prostorski parametri (FZ, FI, višina, odmiki)",
          ]
        : [
            "Vse iz Celotnega paketa (PDF, DXF, GPKG)",
            "Razširjena analiza OPN / EUP kjer je pokrito",
          ],
      technicalDetails:
        "Vključuje verificirana določila OPN (občinski prostorski načrt) in enote urejanja prostora (EUP), nevarnosti DRSV (Direkcija RS za vode) ter izvoza DXF in GPKG (EPSG:3794).",
      disabled: !hasDeepOpnCoverage,
      unavailableReason: !hasDeepOpnCoverage
        ? deepOpnUnavailableReason
        : undefined,
      coverageNote: partialDisclosureText
        ? `${partialDisclosureText}${lowCoverageNudgeText}`
        : undefined,
    },
  ]

  const primarySlug = encodeURIComponent(
    (parcelsParam ? parcelNumber : summary.parcelNumber).replaceAll("/", "-")
  )
  const downloadParams = new URLSearchParams()
  if (parcelsParam) downloadParams.set("parcels", parcelsParam)
  if (reconciledOrderId) downloadParams.set("orderId", reconciledOrderId)
  if (effectiveOrderToken) downloadParams.set("token", effectiveOrderToken)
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
      <MarcomHeader initialSignedIn={Boolean(sessionUserId)} />
      <main className="mx-auto w-full max-w-[1440px] space-y-6 px-4 pt-8 pb-12 sm:px-6 lg:px-8">
        <div>
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--gp-accent)] hover:underline"
          >
            ← Nazaj na zemljevid
          </Link>
        </div>

        {accessError ? (
          <div
            role="alert"
            className="rounded-xl border border-[var(--gp-status-warn)]/40 bg-[var(--gp-surface)] px-4 py-3 text-sm text-[var(--gp-ink)]"
          >
            <p className="font-semibold text-[var(--gp-status-warn)]">
              {accessError === "ARCHETYPE_FORBIDDEN_ARTIFACT"
                ? "Izbran dokument za ta tip nepremičnine ni na voljo."
                : accessError === "MISSING_ARTIFACT_ENTITLEMENT"
                  ? "Vaš trenutni paket ne vključuje izbranega dokumenta."
                  : "Za prenos dokumenta je potrebno veljavno plačilo ali prijava."}
            </p>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              Prijavite se z e-naslovom, uporabljenim ob nakupu, odprite
              povezavo iz potrditvenega e-poštnega sporočila ali spodaj izberite
              ustrezen paket.
            </p>
          </div>
        ) : null}

        {(checkoutSuccess && anyOrderUnlocked) ||
        (Boolean(reconciledOrderId) && !unlocked && cadUnlocked) ? (
          <div className="gp-chip-positive-soft flex flex-col gap-3 rounded-xl px-4 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between">
            <PurchaseCompletedBeacon
              orderId={reconciledOrderId}
              sku={reconciledSku}
            />
            <div>
              <p className="font-semibold">
                {!unlocked && cadUnlocked
                  ? "Hvala za naročilo! Vaše CAD datoteke (DXF in GPKG) so odklenjene spodaj."
                  : "Hvala za naročilo! Vaše poročilo in datoteke so odklenjeni spodaj."}
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                Kopijo povezave za dostop smo poslali tudi na vaš e-poštni
                naslov.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {pdfUnlocked ? (
                <PdfDownloadButton
                  href={`/analiza/${String(summary.koId)}/${primarySlug}/dokument.pdf${baseDownloadQuery}`}
                  label="Prenesite PDF"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--gp-accent-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:cursor-wait disabled:opacity-80"
                  iconClassName="h-3.5 w-3.5"
                />
              ) : null}
              {cadUnlocked ? (
                <>
                  <a
                    href={`/analiza/${String(summary.koId)}/${primarySlug}/skica.dxf${dxfDownloadQuery}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-positive-soft-border)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-positive-soft-fg)] transition hover:border-[var(--gp-accent)]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    DXF
                  </a>
                  <a
                    href={`/analiza/${String(summary.koId)}/${primarySlug}/skica.gpkg${baseDownloadQuery}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-positive-soft-border)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-positive-soft-fg)] transition hover:border-[var(--gp-accent)]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    GPKG
                  </a>
                </>
              ) : null}
            </div>
          </div>
        ) : (checkoutSuccess ||
            Boolean(reconciledOrderId) ||
            Boolean(stripeSessionId)) &&
          !anyOrderUnlocked ? (
          <CheckoutPendingBanner
            orderId={reconciledOrderId}
            sessionId={stripeSessionId}
          />
        ) : null}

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

          {!unlocked ||
          (hasDeepOpnCoverage &&
            !deepOpnEntitlement.allowed &&
            standardAlreadyUnlocked) ? (
            <OnParcelRedeemButton
              parcelEid={summary.eid}
              deepOpnEligible={hasDeepOpnCoverage}
              signedIn={Boolean(sessionUserId)}
              creditsRemaining={creditsRemaining}
              standardAlreadyUnlocked={standardAlreadyUnlocked}
              hasDeepOpnSubscription={hasDeepOpnSubscription}
            />
          ) : null}
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Parcela{" "}
            <span className="gp-num">{analysis.parcel.parcelNumber}</span>
            {linkedParcelsList.length > 1
              ? (() => {
                  const extra = linkedParcelsList.length - 1
                  const noun =
                    extra === 1
                      ? "združena parcela"
                      : extra === 2
                        ? "združeni parceli"
                        : extra <= 4
                          ? "združene parcele"
                          : "združenih parcel"

                  return ` (+ ${String(extra)} ${noun})`
                })()
              : null}{" "}
            · {analysis.parcel.municipality}
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            {linkedParcelsList.length > 1 && totalLinkedArea > 0 ? (
              <>
                Skupna površina:{" "}
                <span className="gp-num font-semibold text-[var(--gp-ink)]">
                  {formatAreaGroupedNbspM2(totalLinkedArea)}
                </span>{" "}
                (osnovna parcela:{" "}
                <span className="gp-num">
                  {formatAreaGroupedNbspM2(analysis.parcel.areaOfficialM2)}
                </span>
                )
              </>
            ) : (
              <>
                Uradna površina:{" "}
                <span className="gp-num font-semibold text-[var(--gp-ink)]">
                  {formatAreaGroupedNbspM2(analysis.parcel.areaOfficialM2)}
                </span>
              </>
            )}{" "}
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
                {pdfUnlocked ? (
                  <PdfDownloadButton
                    href={`/analiza/${String(summary.koId)}/${primarySlug}/dokument.pdf${baseDownloadQuery}`}
                    label="Poročilo o nepremičnini (PDF)"
                    className="inline-flex items-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)] disabled:cursor-wait disabled:opacity-80"
                    iconClassName="h-4 w-4"
                  />
                ) : (
                  <Link
                    href={`/cenik/zasebniki?sku=bundle_pdf_dxf&ko=${String(summary.koId)}&st=${primarySlug}`}
                    className="inline-flex items-center gap-2 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink-muted)] hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)]"
                  >
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    Poročilo o nepremičnini (PDF · nadgradnja paketa)
                  </Link>
                )}
                {cadUnlocked ? (
                  <>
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
                  </>
                ) : (
                  <Link
                    href={`/cenik/zasebniki?sku=bundle_pdf_dxf&ko=${String(summary.koId)}&st=${primarySlug}`}
                    className="inline-flex items-center gap-2 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink-muted)] hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)]"
                  >
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    DXF / GeoPackage (nadgradnja paketa)
                  </Link>
                )}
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
              <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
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
                    Legalizacija po GZ-1C (146.a člen, pred 1. 1. 2005)
                  </p>
                  <p className="mt-1 font-semibold text-[var(--gp-ink)]">
                    {analysis.legalizationReadiness.existenceBefore1968 ===
                    "PASS_LIKELY"
                      ? "Ni potrebno (izpolnjuje pogoje za domnevo po 150. čl. GZ-1)"
                      : (LEGAL_STATUS_SL[
                          analysis.legalizationReadiness.existenceTest2005
                        ] ?? analysis.legalizationReadiness.existenceTest2005)}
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
              <ul className="list-none space-y-1 text-xs text-[var(--gp-ink-muted)]">
                {analysis.legalizationReadiness.evidence.map((ev) => (
                  <li key={ev.kind}>
                    <span className="font-semibold text-[var(--gp-ink)]">
                      {ev.label}:
                    </span>{" "}
                    {ev.note}
                  </li>
                ))}
              </ul>
              <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-3 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                {GZ1C_LEGISLATIVE_STATUS_NOTICE_SL}
              </p>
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
                      {formatAreaGroupedNbspM2(lp.areaOfficialM2)}
                    </span>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold">Evidentirane stavbe</h2>
                {analysis.buildings[0]?.stStavbe ? (
                  <Link
                    href={`/stavba/${String(summary.koId)}/${encodeURIComponent(analysis.buildings[0].stStavbe)}${baseDownloadQuery}`}
                    className="text-xs font-semibold text-[var(--gp-accent)] hover:underline"
                  >
                    Odprite profil stavbe ({analysis.buildings[0].stStavbe}) →
                  </Link>
                ) : null}
              </div>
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
                            {b.stStavbe ? (
                              <Link
                                href={`/stavba/${String(summary.koId)}/${encodeURIComponent(b.stStavbe)}${baseDownloadQuery}`}
                                className="font-semibold text-[var(--gp-accent)] hover:underline"
                              >
                                Stavba {b.stStavbe}
                              </Link>
                            ) : (
                              b.stavbaEid
                            )}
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
                              ? formatAreaGroupedNbspM2(b.footprintAreaM2)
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
                      "Ni podatka (GURS DMR)"
                    ) : (
                      <>
                        {summary.elevM === null
                          ? "Ni podatka"
                          : `${formatDecimalGroupedSI(summary.elevM, 0)} m`}{" "}
                        ·{" "}
                        {summary.slopeDeg === null
                          ? "Ni podatka"
                          : `${formatDecimalSI(summary.slopeDeg, 1)}°`}
                      </>
                    )}
                  </span>
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <h2 className="text-base font-bold">
                  Namenska raba in komunalna infrastruktura
                </h2>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  NRP:{" "}
                  <span className="font-semibold text-[var(--gp-ink)]">
                    {summary.nrpSplit[0]
                      ? `${summary.nrpSplit[0].code} (${summary.nrpSplit[0].label})`
                      : "Podatek občinskega akta še ni digitaliziran"}
                  </span>
                </p>
                <ul className="list-none space-y-1 text-xs text-[var(--gp-ink-muted)]">
                  {(
                    [
                      "water",
                      "electricity",
                      "wastewater",
                      "road",
                      "telecom",
                      "district_heating",
                      "gas",
                    ] as const
                  ).map((pillar) => {
                    const match = analysis.utilities.find(
                      (u) => u.kind === pillar
                    )
                    const canonicalMatch = parcelReport.utilityDistances.find(
                      (u) => u.kind === pillar && !u.opuscenost
                    )
                    const distM =
                      match?.nearestDistanceM ??
                      canonicalMatch?.nearestDistanceM ??
                      null
                    const opLabel = formatUtilityOperatorLabel(
                      match?.operator ?? canonicalMatch?.operator
                    )

                    return (
                      <li key={pillar}>
                        <span className="font-semibold text-[var(--gp-ink)]">
                          {UTILITY_LABEL_SL[pillar]}:
                        </span>{" "}
                        {match || canonicalMatch
                          ? distM !== null
                            ? `${formatDecimalGroupedSI(distM, 1)} m${opLabel ? ` (${opLabel})` : ""}`
                            : "zaznano v bližini"
                          : "ni zaznano v bližini"}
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
                <ul className="list-none space-y-2 text-xs">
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
                <ul className="list-none space-y-2 text-xs text-[var(--gp-ink-muted)]">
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
                {(() => {
                  const regimeFallbacks: {
                    key: string
                    label: string
                    detail: string | null
                  }[] = []
                  if (spatialExtras.seismicZone) {
                    regimeFallbacks.push({
                      key: "arso-seismic-pga",
                      label: `Potresna nevarnost (Eurocode 8 · ARSO/ESHM20): ag = ${formatDecimalSI(spatialExtras.seismicZone.pgaG, 3)} g`,
                      detail: spatialExtras.seismicZone.labelSl,
                    })
                  }
                  if (
                    spatialExtras.drsvHazards.length === 0 &&
                    summary.regimes
                  ) {
                    if (summary.regimes.floodHazard) {
                      regimeFallbacks.push({
                        key: "fb-flood",
                        label: summary.regimes.floodHazard,
                        detail: "Podatek iz katastrskih / DRSV evidenc",
                      })
                    }
                    if (summary.regimes.waterProtectionVvo) {
                      regimeFallbacks.push({
                        key: "fb-vvo",
                        label: `Vodovarstveno območje (${summary.regimes.waterProtectionVvo})`,
                        detail: null,
                      })
                    }
                    if (summary.regimes.roadCorridor) {
                      regimeFallbacks.push({
                        key: "fb-road",
                        label: `Varovalni pas ceste (${summary.regimes.roadCorridor})`,
                        detail: null,
                      })
                    }
                    if (summary.regimes.zgsForestZone) {
                      regimeFallbacks.push({
                        key: "fb-forest",
                        label: `Gozdni prostor (${summary.regimes.zgsForestZone})`,
                        detail: null,
                      })
                    }
                    if (summary.regimes.natura2000) {
                      regimeFallbacks.push({
                        key: "fb-natura",
                        label: "Natura 2000",
                        detail: null,
                      })
                    }
                    for (const [
                      idx,
                      h,
                    ] of summary.regimes.evrdHeritage.entries()) {
                      regimeFallbacks.push({
                        key: `fb-evrd-${String(idx)}`,
                        label: `Kulturna dediščina (${h})`,
                        detail: null,
                      })
                    }
                  }

                  if (spatialExtras.drsvHazards.length > 0) {
                    return (
                      <ul className="list-none space-y-2 text-xs">
                        {spatialExtras.seismicZone ? (
                          <li className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--gp-ink)]">
                                Potresna nevarnost (Eurocode 8 · ARSO/ESHM20)
                              </span>
                              <span className="gp-num font-mono text-[11px] text-[var(--gp-ink-muted)]">
                                ag ={" "}
                                {formatDecimalSI(
                                  spatialExtras.seismicZone.pgaG,
                                  3
                                )}{" "}
                                g
                              </span>
                            </div>
                            <p className="mt-1 text-[var(--gp-ink-muted)]">
                              {spatialExtras.seismicZone.labelSl}
                            </p>
                          </li>
                        ) : null}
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
                    )
                  }

                  if (regimeFallbacks.length > 0) {
                    return (
                      <ul className="list-none space-y-2 text-xs">
                        {regimeFallbacks.map((fb) => (
                          <li
                            key={fb.key}
                            className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5"
                          >
                            <span className="font-semibold text-[var(--gp-ink)]">
                              {fb.label}
                            </span>
                            {fb.detail ? (
                              <p className="mt-1 text-[var(--gp-ink-muted)]">
                                {fb.detail}
                              </p>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )
                  }

                  return (
                    <p className="text-xs text-[var(--gp-ink-muted)]">
                      Na obravnavani parceli ni zaznanih aktivnih prekrivanj s
                      sloji DRSV, ARSO ali GeoZS.
                    </p>
                  )
                })()}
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
                {!deepOpnUnlocked ? (
                  hasDeepOpnCoverage ? (
                    <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 text-xs">
                      <p className="font-semibold text-[var(--gp-ink)]">
                        Določila odloka OPN in podrobni prostorski parametri
                        (FZ, FI, višina, odmiki) so na voljo v paketu z
                        globinskim OPN.
                      </p>
                      <p className="mt-1 text-[var(--gp-ink-muted)]">
                        Nadgradite paket na Celoten paket z globinskim OPN (
                        {formatEur(priceBySku.get("bundle_deep_opn") ?? 39.9)})
                        za celotno besedilo členov odloka.
                      </p>
                      <Link
                        href={`/cenik/zasebniki?sku=bundle_deep_opn&ko=${String(summary.koId)}&st=${primarySlug}`}
                        className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[var(--gp-accent-strong)] px-3.5 py-1.5 text-xs font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
                      >
                        Odkleni globinski OPN (
                        {formatEur(priceBySku.get("bundle_deep_opn") ?? 39.9)})
                      </Link>
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--gp-ink-muted)]">
                      {deepOpnUnavailableReason}
                    </p>
                  )
                ) : (
                  <>
                    {spatialExtras.opnParameters ? (
                      <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5 text-xs">
                        <span>
                          FZ maks.:{" "}
                          <strong>
                            {spatialExtras.opnParameters.fzMax ?? "Ni podatka"}
                          </strong>
                        </span>
                        <span>
                          FI maks.:{" "}
                          <strong>
                            {spatialExtras.opnParameters.fiMax ?? "Ni podatka"}
                          </strong>
                        </span>
                        <span>
                          Višina/etažnost:{" "}
                          <strong>
                            {spatialExtras.opnParameters.heightMax ??
                              "Ni podatka"}
                          </strong>
                        </span>
                        <span>
                          Min. odmik:{" "}
                          <strong>
                            {spatialExtras.opnParameters.setbackMinM !== null &&
                            spatialExtras.opnParameters.setbackMinM !==
                              undefined
                              ? typeof spatialExtras.opnParameters
                                  .setbackMinM === "number" &&
                                Number.isFinite(
                                  spatialExtras.opnParameters.setbackMinM
                                )
                                ? `${formatDecimalSI(spatialExtras.opnParameters.setbackMinM, 1)} m`
                                : `${String(spatialExtras.opnParameters.setbackMinM)} m`
                              : "Ni podatka"}
                          </strong>
                        </span>
                      </div>
                    ) : null}
                    {spatialExtras.opnArticles.length === 0 ? (
                      <p className="text-xs text-[var(--gp-ink-muted)]">
                        Določila odloka OPN za to enoto urejanja prostora še
                        niso vnesena v digitalni register.
                      </p>
                    ) : (
                      <ul className="list-none space-y-2 text-xs">
                        {isPartialDeepOpn && partialDisclosureText ? (
                          <li className="rounded-lg border border-[var(--gp-status-warn)]/40 bg-[var(--gp-surface-muted)] p-2.5 text-[11px] text-[var(--gp-ink)]">
                            {partialDisclosureText}
                            {lowCoverageNudgeText}
                          </li>
                        ) : null}
                        {spatialExtras.opnArticles.slice(0, 6).map((art) => (
                          <li
                            key={art.id}
                            className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5"
                          >
                            <p className="font-semibold text-[var(--gp-ink)]">
                              {formatOpnArticleHeading(art)}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                              {art.citationLocator} · {art.uradniListRef}
                            </p>
                            <p className="mt-1 text-[var(--gp-ink-muted)]">
                              {cleanOpnArticleBody(art.verbatimText)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            </section>

            {parcelReport.waveB ? (
              <section className="space-y-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold">
                      Kompozitni indeksi (0–100) in odprti prostorski podatki
                    </h2>
                    <p className="text-xs text-[var(--gp-ink-muted)]">
                      Deterministične objavljene formule z razčlenjenimi
                      vhodnimi podatki ·{" "}
                      <Link
                        href="/vodnik/kompozitni-indeksi-in-odprti-podatki"
                        className="font-semibold text-[var(--gp-accent)] hover:underline"
                      >
                        Metodologija in formule →
                      </Link>
                    </p>
                  </div>
                  <span className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--gp-ink)]">
                    Odprti prostorski podatki
                  </span>
                </div>

                {parcelReport.waveB.knockoutFlags.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {parcelReport.waveB.knockoutFlags.map((flag) => (
                      <span
                        key={flag.code}
                        className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${
                          flag.severity === "blocking"
                            ? "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
                            : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                        }`}
                      >
                        {flag.labelSl} ({flag.source})
                      </span>
                    ))}
                  </div>
                ) : null}

                <div className="grid gap-4 lg:grid-cols-3">
                  {parcelReport.waveB.compositeIndices.map((idx) => (
                    <div
                      key={idx.key}
                      className="flex flex-col justify-between space-y-3 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <h3 className="text-sm font-bold text-[var(--gp-ink)]">
                            {idx.titleSl}
                          </h3>
                          <span className="gp-num font-mono text-lg font-bold text-[var(--gp-accent)]">
                            {idx.coveragePct === 0 && idx.score === 0
                              ? "Ni izračunljivo"
                              : `${idx.score} / ${idx.maxScore}`}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono text-[var(--gp-ink-muted)]">
                            Pokritost podatkov: {idx.coveragePct} %
                          </span>
                          {idx.lowCoverageNoticeSl ? (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
                              {idx.lowCoverageNoticeSl}
                            </span>
                          ) : null}
                        </div>
                        <p className="rounded bg-[var(--gp-surface)] px-2 py-1 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                          {idx.formulaSl}
                        </p>
                      </div>
                      <ul className="list-none space-y-1.5 text-xs">
                        {idx.inputs.map((inp) => (
                          <li
                            key={inp.key}
                            className="flex items-start justify-between gap-2 border-t border-[var(--gp-line)] pt-1.5"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-[var(--gp-ink)]">
                                {inp.labelSl}
                              </p>
                              <p className="text-[11px] text-[var(--gp-ink-muted)]">
                                {inp.rawValue} · {inp.source}
                              </p>
                            </div>
                            <span className="gp-num shrink-0 font-mono text-[11px] font-semibold text-[var(--gp-ink)]">
                              {inp.available
                                ? `${formatDecimalSI(inp.earnedPts, 1)}/${inp.weightPts}`
                                : `ni podatka (0/${inp.weightPts})`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>

                {parcelReport.waveB.buildableHeadroom ||
                parcelReport.waveB.landValueBand ||
                parcelReport.waveB.utilityConnectionBand ? (
                  <div className="grid gap-3 lg:grid-cols-3">
                    {parcelReport.waveB.buildableHeadroom ? (
                      <div className="space-y-1.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 text-xs">
                        <p className="font-semibold text-[var(--gp-ink)]">
                          Preostali dovoljeni tloris in BTP
                        </p>
                        <p className="gp-num text-[var(--gp-ink)]">
                          Preostali tloris:{" "}
                          <strong>
                            {parcelReport.waveB.buildableHeadroom
                              .remainingFootprintM2 !== null
                              ? formatAreaGroupedNbspM2(
                                  parcelReport.waveB.buildableHeadroom
                                    .remainingFootprintM2
                                )
                              : "Ni podatka"}
                          </strong>{" "}
                          · Preostali BTP:{" "}
                          <strong>
                            {parcelReport.waveB.buildableHeadroom
                              .remainingGfaM2 !== null
                              ? formatAreaGroupedNbspM2(
                                  parcelReport.waveB.buildableHeadroom
                                    .remainingGfaM2
                                )
                              : "Ni podatka"}
                          </strong>
                        </p>
                        <p className="text-[11px] text-[var(--gp-ink-muted)]">
                          Obstoječi tloris:{" "}
                          {formatAreaGroupedNbspM2(
                            parcelReport.waveB.buildableHeadroom
                              .existingFootprintM2
                          )}{" "}
                          · Obstoječi BTP:{" "}
                          {formatAreaGroupedNbspM2(
                            parcelReport.waveB.buildableHeadroom.existingGfaM2
                          )}
                        </p>
                      </div>
                    ) : null}

                    {parcelReport.waveB.landValueBand ? (
                      <div className="space-y-1.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 text-xs">
                        <p className="font-semibold text-[var(--gp-ink)]">
                          Informativna tržna vrednost (ETN, n ≥ 5)
                        </p>
                        <p className="gp-num font-mono text-[var(--gp-ink)]">
                          <strong>
                            {formatEurRangeSI(
                              parcelReport.waveB.landValueBand.p25Eur,
                              parcelReport.waveB.landValueBand.p75Eur
                            )}
                          </strong>{" "}
                          (mediana{" "}
                          {formatEurInt(
                            parcelReport.waveB.landValueBand.medianEur
                          )}
                          )
                        </p>
                        <p className="text-[11px] text-[var(--gp-ink-muted)]">
                          Faktor:{" "}
                          {formatDecimalSI(
                            parcelReport.waveB.landValueBand.adjustmentFactor,
                            2
                          )}{" "}
                          ({parcelReport.waveB.landValueBand.adjustmentReasonSl}
                          ) · {parcelReport.waveB.landValueBand.disclaimerSl}
                        </p>
                      </div>
                    ) : null}

                    {parcelReport.waveB.utilityConnectionBand ? (
                      <div className="space-y-1.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold text-[var(--gp-ink)]">
                            Okvirni strošek komunalnih priključkov
                          </p>
                          {parcelReport.waveB.utilityConnectionBand
                            .komunalnoNeopremljeno ? (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                              Komunalno neopremljeno
                            </span>
                          ) : null}
                        </div>
                        <p className="gp-num font-mono text-[var(--gp-ink)]">
                          {parcelReport.waveB.utilityConnectionBand
                            .totalMinEur === 0 &&
                          parcelReport.waveB.utilityConnectionBand
                            .totalMaxEur === 0 ? (
                            <span className="font-sans text-[var(--gp-ink-muted)]">
                              Ni ocene (obstoječi priključki ali manjkajoči
                              podatki)
                            </span>
                          ) : (
                            <strong>
                              {formatEurRangeSI(
                                parcelReport.waveB.utilityConnectionBand
                                  .totalMinEur,
                                parcelReport.waveB.utilityConnectionBand
                                  .totalMaxEur
                              )}
                            </strong>
                          )}
                        </p>
                        <p className="text-[11px] text-[var(--gp-ink-muted)]">
                          {
                            parcelReport.waveB.utilityConnectionBand
                              .disclaimerSl
                          }
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {parcelReport.waveB.spatialActs &&
                parcelReport.waveB.spatialActs.length > 0 ? (
                  <div className="space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 text-xs">
                    <p className="font-semibold text-[var(--gp-ink)]">
                      Veljavni prostorski akti (OPPN / DPN)
                    </p>
                    <ul className="list-none space-y-1.5 text-[var(--gp-ink-muted)]">
                      {parcelReport.waveB.spatialActs.map((act) => (
                        <li
                          key={`${act.actType}-${act.actCode}`}
                          className="flex flex-wrap items-center justify-between gap-2"
                        >
                          <span>
                            <strong className="text-[var(--gp-ink)]">
                              {act.actType} {act.actCode}:
                            </strong>{" "}
                            {act.actTitle} ({act.status}
                            {act.uradniListRef ? `, ${act.uradniListRef}` : ""})
                          </span>
                          {act.intersectSharePct !== null ? (
                            <span className="gp-num font-mono text-[11px]">
                              {formatDecimalSI(act.intersectSharePct, 1)} %
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {parcelReport.buildingMatrix.some(
                  (bm) => bm.hazardCrossCheck
                ) ? (
                  <div className="space-y-1.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 text-xs">
                    <p className="font-semibold text-[var(--gp-ink)]">
                      Navzkrižno preverjanje tlorisov stavb (STAVBE × DRSV /
                      eVRD)
                    </p>
                    <ul className="list-none space-y-1 text-[var(--gp-ink-muted)]">
                      {parcelReport.buildingMatrix.map((bm) => (
                        <li key={bm.stavbaEid}>
                          <strong className="text-[var(--gp-ink)]">
                            {bm.stStavbe
                              ? `Stavba ${bm.stStavbe}`
                              : bm.stavbaEid}
                            :
                          </strong>{" "}
                          {bm.hazardCrossCheck?.summarySl}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {parcelReport.waveB.etnMarketMedian ||
                  parcelReport.waveB.valuationRen ? (
                    <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-xs">
                      <p className="font-semibold text-[var(--gp-ink)]">
                        GURS ETN (3-letna mediana)
                      </p>
                      {parcelReport.waveB.etnMarketMedian ? (
                        parcelReport.waveB.etnMarketMedian
                          .suppressedDueToSmallSample ? (
                          <div className="mt-1 space-y-1 text-[var(--gp-ink-muted)]">
                            <p>
                              Skrito zaradi premajhnega vzorca (n ={" "}
                              {parcelReport.waveB.etnMarketMedian.sampleCount}{" "}
                              &lt; 5) ·{" "}
                              {parcelReport.waveB.etnMarketMedian.sourceLicense}
                            </p>
                            {parcelReport.waveB.valuationRen ? (
                              <p className="text-[var(--gp-ink)]">
                                <strong>
                                  {parcelReport.waveB.valuationRen.labelSl}:
                                </strong>{" "}
                                {parcelReport.waveB.valuationRen
                                  .generalizedValueEur !== null &&
                                parcelReport.waveB.valuationRen
                                  .generalizedValueEur > 0
                                  ? formatEurInt(
                                      parcelReport.waveB.valuationRen
                                        .generalizedValueEur
                                    )
                                  : "Ni zabeleženih primerljivih poslov v zadnjih 2 letih"}
                                {parcelReport.waveB.valuationRen.valueEurM2 !==
                                  null &&
                                parcelReport.waveB.valuationRen.valueEurM2 > 0
                                  ? ` (${formatIntSI(parcelReport.waveB.valuationRen.valueEurM2)} €/m²)`
                                  : ""}{" "}
                                ·{" "}
                                {
                                  parcelReport.waveB.valuationRen
                                    .sourceAttribution
                                }
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <p className="gp-num mt-1 font-mono text-[var(--gp-ink)]">
                            {parcelReport.waveB.etnMarketMedian.medianEurM2 !==
                              null &&
                            parcelReport.waveB.etnMarketMedian.medianEurM2 > 0
                              ? `${formatIntSI(parcelReport.waveB.etnMarketMedian.medianEurM2)} €/m²`
                              : "Ni zabeleženih primerljivih poslov v zadnjih 2 letih"}{" "}
                            (n ={" "}
                            {formatIntSI(
                              parcelReport.waveB.etnMarketMedian.sampleCount
                            )}
                            ) ·{" "}
                            {parcelReport.waveB.etnMarketMedian.sourceLicense}
                          </p>
                        )
                      ) : parcelReport.waveB.valuationRen ? (
                        <div className="mt-1 space-y-1 text-[var(--gp-ink)]">
                          <p className="font-medium">
                            {parcelReport.waveB.valuationRen.labelSl}
                          </p>
                          <p className="gp-num font-mono text-[var(--gp-ink-muted)]">
                            {parcelReport.waveB.valuationRen
                              .generalizedValueEur !== null &&
                            parcelReport.waveB.valuationRen
                              .generalizedValueEur > 0
                              ? `${formatDecimalSI(parcelReport.waveB.valuationRen.generalizedValueEur, 0)} €`
                              : "Ni zabeleženih primerljivih poslov v zadnjih 2 letih"}
                            {parcelReport.waveB.valuationRen.valueEurM2 !==
                              null &&
                            parcelReport.waveB.valuationRen.valueEurM2 > 0
                              ? ` (${formatDecimalSI(parcelReport.waveB.valuationRen.valueEurM2, 0)} €/m²)`
                              : ""}
                            {parcelReport.waveB.valuationRen.valuationZone
                              ? ` · cona ${parcelReport.waveB.valuationRen.valuationZone}`
                              : ""}{" "}
                            ·{" "}
                            {parcelReport.waveB.valuationRen.sourceAttribution}
                          </p>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {parcelReport.waveB.accessibility ? (
                    <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-xs">
                      <p className="font-semibold text-[var(--gp-ink)]">
                        Dostopnost (Cestno in peš omrežje GURS RPE)
                      </p>
                      <div className="gp-num mt-1 space-y-1 text-[var(--gp-ink-muted)]">
                        <p>
                          OŠ{" "}
                          {parcelReport.waveB.accessibility.walkSchoolMin ??
                            "—"}{" "}
                          min · Vrtec{" "}
                          {parcelReport.waveB.accessibility
                            .walkKindergartenMin ?? "—"}{" "}
                          min · AC{" "}
                          {parcelReport.waveB.accessibility.driveMotorwayMin ??
                            "—"}{" "}
                          min · ZD{" "}
                          {parcelReport.waveB.accessibility
                            .driveHealthCenterMin ?? "—"}{" "}
                          min ({parcelReport.waveB.accessibility.routerEngine})
                        </p>
                        {parcelReport.waveB.accessibility.transitWalkMin !==
                          null &&
                        parcelReport.waveB.accessibility.transitWalkMin !==
                          undefined ? (
                          <p>
                            JPP:{" "}
                            {parcelReport.waveB.accessibility
                              .nearestTransitStopName ?? "postajališče"}{" "}
                            (
                            {parcelReport.waveB.accessibility.transitMode
                              ? (TRANSIT_MODE_LABEL_SL[
                                  parcelReport.waveB.accessibility.transitMode
                                ] ??
                                parcelReport.waveB.accessibility.transitMode)
                              : "JPP"}
                            ,{" "}
                            {formatDecimalSI(
                              parcelReport.waveB.accessibility.transitWalkMin,
                              1
                            )}{" "}
                            min peš
                            {parcelReport.waveB.accessibility.dailyDepartures
                              ? `, ${String(parcelReport.waveB.accessibility.dailyDepartures)} odh./dan`
                              : ""}
                            )
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {parcelReport.waveB.lidarSolar ? (
                    <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-xs">
                      <p className="font-semibold text-[var(--gp-ink)]">
                        LiDAR / DMR naklon in sončni potencial
                      </p>
                      <p className="gp-num mt-1 text-[var(--gp-ink-muted)]">
                        &gt;15 %:{" "}
                        {parcelReport.waveB.lidarSolar.slopeGt15Pct !== null &&
                        parcelReport.waveB.lidarSolar.slopeGt15Pct !== undefined
                          ? `${formatDecimalSI(parcelReport.waveB.lidarSolar.slopeGt15Pct, 1)} %`
                          : "Ni podatka"}{" "}
                        · &gt;25 %:{" "}
                        {parcelReport.waveB.lidarSolar.slopeGt25Pct !== null &&
                        parcelReport.waveB.lidarSolar.slopeGt25Pct !== undefined
                          ? `${formatDecimalSI(parcelReport.waveB.lidarSolar.slopeGt25Pct, 1)} %`
                          : "Ni podatka"}{" "}
                        · PV:{" "}
                        {parcelReport.waveB.lidarSolar.estimatedRoofPvKwp !==
                          null &&
                        parcelReport.waveB.lidarSolar.estimatedRoofPvKwp !==
                          undefined
                          ? `${formatDecimalSI(parcelReport.waveB.lidarSolar.estimatedRoofPvKwp, 1)} kWp`
                          : "Ni podatka"}
                        {parcelReport.waveB.lidarSolar.estimatedAnnualYieldKwh
                          ? ` (${formatIntSI(parcelReport.waveB.lidarSolar.estimatedAnnualYieldKwh)} kWh/leto)`
                          : ""}
                      </p>
                    </div>
                  ) : null}

                  {parcelReport.waveB.telecom ? (
                    <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-xs">
                      <p className="font-semibold text-[var(--gp-ink)]">
                        AKOS optična omrežja (FTTH)
                      </p>
                      <p className="gp-num mt-1 text-[var(--gp-ink-muted)]">
                        {parcelReport.waveB.telecom.ftthAvailable
                          ? `Optika na voljo (${parcelReport.waveB.telecom.maxDownMbps ?? "?"} Mbps, ${parcelReport.waveB.telecom.providerCount} op.)`
                          : "Brez potrjene FTTH pokritosti"}
                      </p>
                    </div>
                  ) : null}

                  {parcelReport.waveB.roadAccess ? (
                    <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-xs sm:col-span-2 lg:col-span-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold text-[var(--gp-ink)]">
                          Javni cestni stik (GURS RPE)
                        </p>
                        {parcelReport.waveB.roadAccess.roadCategory ===
                        "brez_neposrednega_stika" ? (
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                            Potrebna služnost dostopa
                          </span>
                        ) : null}
                      </div>
                      <p className="gp-num mt-1 text-[var(--gp-ink-muted)]">
                        Kategorija:{" "}
                        <strong className="text-[var(--gp-ink)]">
                          {ROAD_CATEGORY_LABEL_SL[
                            parcelReport.waveB.roadAccess.roadCategory
                          ] ?? parcelReport.waveB.roadAccess.roadCategory}
                        </strong>
                        {parcelReport.waveB.roadAccess.roadName
                          ? ` (${parcelReport.waveB.roadAccess.roadName})`
                          : ""}
                        {parcelReport.waveB.roadAccess
                          .directPublicRoadFrontageM !== null
                          ? ` · Dolžina stika: ${formatDecimalGroupedSI(parcelReport.waveB.roadAccess.directPublicRoadFrontageM, 1)} m`
                          : ""}
                        {parcelReport.waveB.roadAccess.nearestPublicRoadM !==
                        null
                          ? ` · Najbližja javna cesta: ${formatDecimalGroupedSI(parcelReport.waveB.roadAccess.nearestPublicRoadM, 1)} m`
                          : ""}
                      </p>
                    </div>
                  ) : null}
                </div>
              </section>
            ) : null}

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
                  <ul className="mt-1 list-none space-y-1 text-xs text-[var(--gp-ink-muted)]">
                    {analysis.openQuestions.map((oq) => (
                      <li key={oq.question}>
                        {oq.question} — {oq.whatWouldResolveIt}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
            {(() => {
              const hasBldg = (summary.buildings?.length ?? 0) > 0
              const nrpCodes = summary.nrpSplit.map((n) => n.code)
              const classification = classifyPropertyArchetype({
                entityType: "parcel",
                hasRegisteredBuilding: hasBldg,
                nrpCodes,
                buildingUse: hasBldg ? "residential" : null,
              })
              const archetype =
                classification.archetype === "UNKNOWN"
                  ? hasBldg
                    ? "HISA"
                    : "PARCELA"
                  : classification.archetype
              const now = new Date()
              const asOf = now.toISOString().slice(0, 10)
              const preemptionRegimes: ProtectionRegimeRecord[] = []
              if (summary.regimes) {
                for (const [
                  idx,
                  label,
                ] of summary.regimes.evrdHeritage.entries()) {
                  preemptionRegimes.push({
                    id: `evrd-${String(idx)}`,
                    source: "ZVKD",
                    kind: "kulturna_dediscina",
                    tier: "vplivno_obmocje",
                    esdId: null,
                    nameSl: label,
                    legalRef: null,
                    severity: "caution",
                    asOf,
                  })
                }
                if (summary.regimes.floodHazard) {
                  preemptionRegimes.push({
                    id: "drsv-flood",
                    source: "DRSV",
                    kind: "poplavno_obmocje",
                    tier: null,
                    esdId: null,
                    nameSl: summary.regimes.floodHazard,
                    legalRef: null,
                    severity: "caution",
                    asOf,
                  })
                }
                if (summary.regimes.waterProtectionVvo) {
                  preemptionRegimes.push({
                    id: "drsv-vvo",
                    source: "DRSV",
                    kind: "vodovarstveno_obmocje",
                    tier: null,
                    esdId: null,
                    nameSl: summary.regimes.waterProtectionVvo,
                    legalRef: null,
                    severity: "caution",
                    asOf,
                  })
                }
                if (summary.regimes.natura2000) {
                  preemptionRegimes.push({
                    id: "arso-natura2000",
                    source: "ARSO",
                    kind: "natura_2000",
                    tier: null,
                    esdId: null,
                    nameSl: "Natura 2000",
                    legalRef: null,
                    severity: "caution",
                    asOf,
                  })
                }
                if (summary.regimes.zgsForestZone) {
                  preemptionRegimes.push({
                    id: "zgs-forest",
                    source: "ZGS",
                    kind: "gozdni_prostor",
                    tier: null,
                    esdId: null,
                    nameSl: summary.regimes.zgsForestZone,
                    legalRef: null,
                    severity: "caution",
                    asOf,
                  })
                }
                if (summary.regimes.roadCorridor) {
                  preemptionRegimes.push({
                    id: "drsi-road-corridor",
                    source: "DRSI",
                    kind: "varovalni_pas_ceste",
                    tier: null,
                    esdId: null,
                    nameSl: summary.regimes.roadCorridor,
                    legalRef: null,
                    severity: "caution",
                    asOf,
                  })
                }
                if (summary.regimes.mkgpAgriClass) {
                  preemptionRegimes.push({
                    id: "mkgp-agri-class",
                    source: "MKGP",
                    kind: "kmetijsko_zemljisce",
                    tier: null,
                    esdId: null,
                    nameSl: summary.regimes.mkgpAgriClass,
                    legalRef: null,
                    severity: "info",
                    asOf,
                  })
                }
              }

              return (
                <PreemptionRightsCard
                  preemption={evaluatePreemptionRights({
                    archetype,
                    nrpCodes,
                    regimes: preemptionRegimes,
                    municipalityDecree: findMunicipalityDecreeCanonical(
                      summary.municipality
                    ),
                  })}
                  subjectKey={buildSubjectKey({
                    type: "parcel",
                    eid: summary.eid,
                  })}
                />
              )
            })()}
          </div>
        ) : (
          <div className="space-y-6">
            <AnalizaUnlockClient
              koId={summary.koId}
              parcelNumber={summary.parcelNumber}
              parcelNumbers={bundleParcelNumbers}
              parcelEid={summary.eid}
              unlockOptions={unlockOptions}
              initialSku={initialSku}
              existingSingleOrder={existingSingleOrder}
            />
            <ReportTrustBox showSampleLink />
            <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-4 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              {GZ1C_LEGISLATIVE_STATUS_NOTICE_SL}
            </p>
          </div>
        )}

        {spatialExtras.j3aJ2 ? (
          <J3aJ2RegisterSection
            data={spatialExtras.j3aJ2}
            canViewJ3aFull={canViewJ3aFull}
            canViewJ2Full={canViewJ2Full}
          />
        ) : null}

        <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-4 text-xs text-[var(--gp-ink-muted)]">
          {analysis.legalizationReadiness.safeHarborNoticeSl}
        </p>
        <p className="text-center font-mono text-[11px] text-[var(--gp-ink-muted)]">
          {formatRegisterAsOfFooterSl(registerProvenance)}
        </p>
      </main>
      <MarcomFooter />
    </div>
  )
}
