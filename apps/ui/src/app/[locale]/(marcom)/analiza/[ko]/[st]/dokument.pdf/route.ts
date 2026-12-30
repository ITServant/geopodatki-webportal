import { createHash } from "node:crypto"

import {
  PROVENANCE_MISSING,
  d96tmToWgs84,
  fetchPvgisSolarYield,
} from "@itservant/mod-cadastre"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import {
  assertEntitlement,
  buildParcelReportFromSummary,
} from "@/lib/analiza-export-gate"
import { fetchAtlasLayerSnapshots } from "@/lib/atlas-snapshots"
import { getSessionSSR } from "@/lib/auth"
import { buildReportV4InputFromParcelSummary } from "@/lib/canonical-subject"
import { fetchDofParcelSnapshot } from "@/lib/dof-parcel-snapshot"
import { getGeoPool } from "@/lib/geo-db"
import { getMergedFreeParcelSummary } from "@/lib/geo-summary"
import { loadParcelSpatialExtras } from "@/lib/parcel-spatial-extras"
import {
  computePdfInvestorMetrics,
  resolveAllowedPartnerBrandMode,
} from "@/lib/pdf-v4/entitlement-helpers"
import {
  REPORT_V4_RENDERER_VERSION,
  computeReportPayloadKey,
} from "@/lib/pdf-v4/report-cache"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"
import { fetchRegisterProvenanceMap } from "@/lib/register-provenance"
import {
  getObjectBuffer,
  getObjectWithMetadata,
  putObjectBuffer,
  validatePdfBufferWithSha256,
} from "@/lib/s3-storage"
import {
  buildHonestS55Perks,
  loadS55DatasetAvailability,
} from "@/lib/s55-perks-guard"
import { fetchSubjectBundleSingleQuery } from "@/lib/subject-bundle"
import {
  buildReportPdfV4,
  type PartnerBrandPdfConfig,
  type ReportCacheSqlClient,
} from "@/lib/unicode-analiza-pdf"

const INLINE_RENDER_TIMEOUT_MS = 8000
const ASYNC_RETRY_AFTER_SECONDS = 3

class InlineRenderTimeoutError extends Error {
  constructor() {
    super(
      `Inline PDF render exceeded ${String(INLINE_RENDER_TIMEOUT_MS)} ms budget`
    )
    this.name = "InlineRenderTimeoutError"
  }
}

async function enqueueAsyncPdfExport(params: {
  payloadKey: string
  s3CacheKey: string
  rendererVersion: string
  koId: number
  parcelNumber: string
  parcelsParam: string | null
  subjectKey: string
  elaborate: unknown
}): Promise<boolean> {
  const appDbUrl = process.env.DATABASE_URL_APP?.trim()
  if (!appDbUrl) return false

  try {
    const db = getAppDb(appDbUrl) as unknown as {
      $client?: {
        query: (sql: string, values?: unknown[]) => Promise<unknown>
      }
    }
    const pgClient = db.$client
    if (!pgClient) return false

    await pgClient.query(
      `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at, max_attempts)
       VALUES ('export-pdf', $1, $2::jsonb, now(), 5)
       ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      [
        params.payloadKey,
        JSON.stringify({
          jobId: params.payloadKey,
          payloadKey: params.payloadKey,
          s3CacheKey: params.s3CacheKey,
          rendererVersion: params.rendererVersion,
          koId: params.koId,
          parcelNumber: params.parcelNumber,
          parcelsParam: params.parcelsParam,
          subjectKey: params.subjectKey,
          elaborate: params.elaborate,
        }),
      ]
    )

    return true
  } catch {
    return false
  }
}

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

async function loadPartnerBrand(
  userId: string | null
): Promise<{ brand: PartnerBrandPdfConfig; brandHash: string }> {
  const fallback = {
    brand: { mode: "standard" as const },
    brandHash: "standard",
  }
  const appDbUrl = process.env.DATABASE_URL_APP?.trim()
  if (!userId || !appDbUrl) return fallback

  try {
    const db = getAppDb(appDbUrl) as unknown as {
      $client?: {
        query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
      }
    }
    const client = db.$client
    if (!client) return fallback

    // Match write gate in /API/account/brand: only active Pro+ or Studio plans
    // may render co_brand / white_label branding into generated PDFs.
    const tierRes = await client.query(
      `SELECT pv.sku
       FROM ops.order_ext o
       JOIN pricing.price_version pv ON pv.id = o.price_version_id
       WHERE (
           o.user_id = $1
           OR o.claimed_user_id = $1
           OR o.company_id IN (
             SELECT cm.company_id
             FROM ops.company_member cm
             WHERE cm.user_id = $1
               AND cm.status = 'active'
           )
         )
         AND o.payment_state = 'paid'
         AND COALESCE(o.subscription_status, 'active') IN ('active', 'trialing')
         AND pv.sku IN (
           'b2b_pro_plus_monthly', 'b2b_pro_plus_annual',
           'b2b_studio_monthly', 'b2b_studio_annual'
         )
         AND o.created_at >= now() - interval '366 days'
       ORDER BY o.created_at DESC
       LIMIT 1`,
      [userId]
    )
    if (tierRes.rows.length === 0) return fallback
    const activeSku =
      (tierRes.rows[0] as undefined | { sku?: string | null })?.sku ?? null

    const res = await client.query(
      `SELECT mode, display_name, subtitle, footer_contact, accent_hex, logo_s3_key, updated_at
       FROM ops.partner_brand
       WHERE user_id = $1
          OR company_id IN (
            SELECT cm.company_id
            FROM ops.company_member cm
            WHERE cm.user_id = $1
              AND cm.status = 'active'
          )
       ORDER BY (user_id = $1) DESC, updated_at DESC
       LIMIT 1`,
      [userId]
    )
    const row = res.rows[0] as
      | undefined
      | {
          mode?: string
          display_name?: string | null
          subtitle?: string | null
          footer_contact?: string | null
          accent_hex?: string | null
          logo_s3_key?: string | null
          updated_at?: string | null
        }
    const effectiveMode = resolveAllowedPartnerBrandMode(activeSku, row?.mode)
    if (!row || effectiveMode === "standard") {
      return fallback
    }

    const logoBytes = row.logo_s3_key
      ? await getObjectBuffer(row.logo_s3_key)
      : null

    const brand: PartnerBrandPdfConfig = {
      mode: effectiveMode,
      displayName: row.display_name ?? null,
      subtitle: row.subtitle ?? null,
      footerContact: row.footer_contact ?? null,
      accentHex: row.accent_hex ?? null,
      logoBytes,
      updatedAt: row.updated_at ?? null,
    }
    const brandHash = createHash("sha256")
      .update(
        JSON.stringify({
          mode: effectiveMode,
          displayName: row.display_name ?? "",
          subtitle: row.subtitle ?? "",
          footerContact: row.footer_contact ?? "",
          accentHex: row.accent_hex ?? "",
          logoKey: row.logo_s3_key ?? "",
          updatedAt: row.updated_at ?? "",
        })
      )
      .digest("hex")

    return { brand, brandHash }
  } catch {
    return fallback
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ko: string; st: string }> }
) {
  const { ko, st } = await context.params
  const koId = Number(ko)
  const parcelNumber = safeDecode(st)
  const parcelsParam = req.nextUrl.searchParams.get("parcels")
  const summary =
    Number.isSafeInteger(koId) && koId > 0
      ? await getMergedFreeParcelSummary(koId, parcelNumber, parcelsParam)
      : null

  if (!summary || summary.kind !== "found") {
    return NextResponse.json({ error: "Parcela ni najdena." }, { status: 404 })
  }

  let sessionUserId: string | null
  let sessionEmail: string | null = null
  let sessionEmailVerified = false
  try {
    const session = await getSessionSSR(req.headers)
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
        ...(summary.linkedParcels ?? []).map((lp) => lp.eid),
      ].filter((eid): eid is string => Boolean(eid))
    )
  )

  const orderId =
    req.nextUrl.searchParams.get("orderId") ||
    req.nextUrl.searchParams.get("order")
  const orderToken =
    req.nextUrl.searchParams.get("token") ??
    req.cookies.get("gp_order_access")?.value ??
    null
  const entitlement = await assertEntitlement(
    {
      orderId,
      orderToken,
      parcelKey: `${String(summary.koId)}:${summary.parcelNumber}`,
      alternateParcelEids: targetEids,
      entitlementCookie: req.cookies.get(BETA_ENTITLEMENT_COOKIE)?.value,
      sessionUserId,
      sessionEmail,
      sessionEmailVerified,
      consumeQuota: true,
    },
    "pdf_report",
    summary.eid
  )

  if (!entitlement.allowed) {
    if ((req.headers.get("accept") ?? "").includes("text/html")) {
      const redirParams = new URLSearchParams()
      redirParams.set("access_error", entitlement.reason ?? "PAYMENT_REQUIRED")
      if (orderId) redirParams.set("order", orderId)
      if (parcelsParam) redirParams.set("parcels", parcelsParam)
      const dest = new URL(
        `/sl/analiza/${encodeURIComponent(ko)}/${encodeURIComponent(st)}?${redirParams.toString()}`,
        req.nextUrl.origin
      )

      return NextResponse.redirect(dest, 303)
    }

    return NextResponse.json(
      {
        error:
          entitlement.upgradePromptSl ??
          "Plačilo je potrebno za prenos poročila (PDF).",
        code: entitlement.reason,
        checkoutUrl: `/cenik/zasebniki?sku=pdf_report&ko=${encodeURIComponent(ko)}&st=${encodeURIComponent(st)}`,
        redirectFrom: req.nextUrl.pathname,
      },
      { status: entitlement.status }
    )
  }

  const [
    partnerInfo,
    deepOpnEntitlement,
    investorEntitlement,
    dofSnapshot,
    atlasSnapshots,
    spatialExtras,
    registerProvenance,
  ] = await Promise.all([
    loadPartnerBrand(sessionUserId),
    assertEntitlement(
      {
        orderId,
        orderToken,
        parcelKey: `${String(summary.koId)}:${summary.parcelNumber}`,
        alternateParcelEids: targetEids,
        entitlementCookie: req.cookies.get(BETA_ENTITLEMENT_COOKIE)?.value,
        sessionUserId,
        sessionEmail,
        sessionEmailVerified,
        consumeQuota: false,
      },
      "deep_opn",
      summary.eid
    ),
    assertEntitlement(
      {
        orderId,
        orderToken,
        parcelKey: `${String(summary.koId)}:${summary.parcelNumber}`,
        alternateParcelEids: targetEids,
        entitlementCookie: req.cookies.get(BETA_ENTITLEMENT_COOKIE)?.value,
        sessionUserId,
        sessionEmail,
        sessionEmailVerified,
        consumeQuota: false,
      },
      "pdf_report_investor",
      summary.eid,
      "STANOVANJE"
    ),
    fetchDofParcelSnapshot(summary),
    fetchAtlasLayerSnapshots(summary),
    loadParcelSpatialExtras(summary),
    fetchRegisterProvenanceMap(),
  ])
  const deepOpnUnlocked = deepOpnEntitlement.allowed
  const investorUnlocked = investorEntitlement.allowed
  const parcelReport = await buildParcelReportFromSummary(summary, {
    zkgjiFeatures: atlasSnapshots.zkgjiFeatures,
  })
  const elaborate = parcelReport.legacyReport

  const routeFeatureSetHash = createHash("sha256")
    .update(
      JSON.stringify({
        deepOpnUnlocked,
        investorUnlocked,
        brandMode: partnerInfo.brand.mode,
      })
    )
    .digest("hex")
    .slice(0, 16)

  const routeRegimeIds = [
    ...spatialExtras.drsvHazards.map(
      (h) => `drsv:${h.serviceLayerKey}:${h.domain}:${h.severityRank}`
    ),
    ...spatialExtras.opnArticles.map(
      (a) => `opn:${a.articleNo}:${a.paragraphNo}:${a.topic}`
    ),
  ]

  const routeMapHashes = [
    dofSnapshot ? `dof:${dofSnapshot.pngBytes.byteLength}` : null,
    atlasSnapshots.nrpPngBytes
      ? `nrp:${atlasSnapshots.nrpPngBytes.byteLength}`
      : null,
    atlasSnapshots.drsvPngBytes
      ? `drsv:${atlasSnapshots.drsvPngBytes.byteLength}`
      : null,
    atlasSnapshots.regimesPngBytes
      ? `regimes:${atlasSnapshots.regimesPngBytes.byteLength}`
      : null,
    atlasSnapshots.zkgjiPngBytes
      ? `zkgji:${atlasSnapshots.zkgjiPngBytes.byteLength}`
      : null,
  ].filter((h): h is string => Boolean(h))

  const knDatumStanja =
    registerProvenance.GURS_KN_PARCELE?.as_of ?? PROVENANCE_MISSING

  const j3aExtras = spatialExtras.j3aJ2?.j3a ?? null
  const j2Extras = spatialExtras.j3aJ2?.j2 ?? null

  const cacheKey = computeReportPayloadKey({
    subjectKey: `parcel:${summary.eid}`,
    parcelBundleHash: `${summary.eid}:${summary.parcelNumber}:${String(summary.areaOfficialM2)}`,
    sectionPayloads: {
      parcelNumber: summary.parcelNumber,
      area: summary.areaOfficialM2,
      datumStanja: knDatumStanja,
      zkgjiCount: atlasSnapshots.zkgjiFeatures?.length ?? 0,
      opnParameters: spatialExtras.opnParameters ?? null,
      j3a: j3aExtras
        ? {
            consentIds: j3aExtras.consentZones
              .map((z) => z.eidOmejit)
              .sort((a, b) => a.localeCompare(b)),
            regimeIds: j3aExtras.regimeZones
              .map((z) => z.posebniReId)
              .sort((a, b) => a.localeCompare(b)),
            bonitetaIds: j3aExtras.bonitete
              .map((b) => `${b.eidBonite}:${String(b.boniteta)}`)
              .sort((a, b) => a.localeCompare(b)),
            provenance: j3aExtras.provenance,
          }
        : null,
      j2: j2Extras
        ? {
            matchMethod: j2Extras.ev.matchMethod,
            eid: j2Extras.ev.eid,
            modelCode: j2Extras.ev.modelCode,
            generalizedValueEur: j2Extras.ev.generalizedValueEur,
            refDate: j2Extras.ev.refDate,
            emvZoneIds: j2Extras.emvZones
              .map((z) => `${z.modelCode}:${z.zoneId}:${z.refDate}`)
              .sort((a, b) => a.localeCompare(b)),
            provenance: j2Extras.provenance,
          }
        : null,
    },
    regimeIds: routeRegimeIds,
    provenance: {
      GURS_KN_PARCELE: {
        source_register: "GURS KN",
        datum_stanja: knDatumStanja,
        pipeline_run_id: null,
      },
      ...(j3aExtras
        ? {
            GURS_KN_155: {
              source_register: j3aExtras.provenance.kn155.sourceRegister,
              datum_stanja: j3aExtras.provenance.kn155.datumStanja,
              pipeline_run_id: j3aExtras.provenance.kn155.pipelineRunId,
            },
            GURS_KN_156: {
              source_register: j3aExtras.provenance.kn156.sourceRegister,
              datum_stanja: j3aExtras.provenance.kn156.datumStanja,
              pipeline_run_id: j3aExtras.provenance.kn156.pipelineRunId,
            },
            GURS_KN_124: {
              source_register: j3aExtras.provenance.kn124.sourceRegister,
              datum_stanja: j3aExtras.provenance.kn124.datumStanja,
              pipeline_run_id: j3aExtras.provenance.kn124.pipelineRunId,
            },
          }
        : undefined),
      ...(j2Extras
        ? {
            GURS_EV_361: {
              source_register: j2Extras.ev.provenance.sourceRegister,
              datum_stanja: j2Extras.ev.provenance.datumStanja,
              pipeline_run_id: j2Extras.ev.provenance.pipelineRunId,
            },
            GURS_EMV_128: {
              source_register: j2Extras.provenance.sourceRegister,
              datum_stanja: j2Extras.provenance.datumStanja,
              pipeline_run_id: j2Extras.provenance.pipelineRunId,
            },
          }
        : undefined),
    },
    mapHashes: routeMapHashes,
    branding: {
      mode: partnerInfo.brand.mode,
      brandHash: partnerInfo.brandHash,
    },
    featureSetHash: routeFeatureSetHash,
    rendererVersion: REPORT_V4_RENDERER_VERSION,
  })
  const s3CacheKey = `pdf/v4/${REPORT_V4_RENDERER_VERSION}/${cacheKey}.pdf`

  let pdfBytes: Uint8Array | null = null
  try {
    const cached = await getObjectWithMetadata(s3CacheKey)
    if (cached) {
      const validation = validatePdfBufferWithSha256(
        cached.bytes,
        cached.metadata.sha256 ?? null
      )
      if (validation.valid) {
        pdfBytes = cached.bytes
      }
    }
  } catch {
    pdfBytes = null
  }

  if (!pdfBytes) {
    const rawGeoPool = getGeoPool()
    const geoPool = rawGeoPool as unknown as ReportCacheSqlClient | null
    let bundle: Awaited<
      ReturnType<typeof fetchSubjectBundleSingleQuery>
    > | null = null
    if (rawGeoPool) {
      try {
        bundle = await fetchSubjectBundleSingleQuery(
          rawGeoPool,
          "parcel",
          summary.eid
        )
      } catch {
        bundle = null
      }
    }
    const availability = await loadS55DatasetAvailability(rawGeoPool)
    const perks = bundle?.perks
    let livePvgisFallback: null | {
      annualKwhPerKwp: number
      optimalSlopeDeg: number | null
      optimalAzimuthDeg: number | null
      horizonUsed: boolean
    } = null
    if (!perks?.pvgis) {
      try {
        const [pvgisLon, pvgisLat] = d96tmToWgs84(
          summary.centroidD96X,
          summary.centroidD96Y
        )
        const pv = await fetchPvgisSolarYield({
          lat: pvgisLat,
          lon: pvgisLon,
          sql: rawGeoPool ?? undefined,
          timeoutMs: 3000,
        })
        if (
          !pv.fallbackUsed &&
          pv.annualKwhPerKwp !== null &&
          pv.annualKwhPerKwp > 0
        ) {
          livePvgisFallback = {
            annualKwhPerKwp: pv.annualKwhPerKwp,
            optimalSlopeDeg: pv.optimalSlopeDeg,
            optimalAzimuthDeg: pv.optimalAzimuthDeg,
            horizonUsed: pv.horizonUsed,
          }
        }
      } catch {
        livePvgisFallback = null
      }
    }
    const lidarFallbackPvgis =
      !livePvgisFallback &&
      parcelReport.waveB?.lidarSolar?.estimatedAnnualYieldKwh != null &&
      parcelReport.waveB?.lidarSolar?.estimatedRoofPvKwp &&
      parcelReport.waveB.lidarSolar.estimatedRoofPvKwp > 0
        ? {
            annualKwhPerKwp: Math.round(
              parcelReport.waveB.lidarSolar.estimatedAnnualYieldKwh /
                parcelReport.waveB.lidarSolar.estimatedRoofPvKwp
            ),
            optimalSlopeDeg: 35,
            optimalAzimuthDeg: 0,
            horizonUsed: true,
          }
        : null
    const s55Perks = buildHonestS55Perks({
      perks,
      availability,
      roadCorridorFallback: summary.regimes?.roadCorridor ?? null,
      pvgisFallback: livePvgisFallback ?? lidarFallbackPvgis,
    })

    const renVal = parcelReport.waveB?.valuationRen
    const renValuation =
      renVal && renVal.valueEurM2 != null
        ? {
            valueEurM2: renVal.valueEurM2,
            modelDate:
              renVal.referenceYear != null
                ? String(renVal.referenceYear)
                : null,
            labelSl: renVal.labelSl ?? null,
          }
        : null
    const etnWave = parcelReport.waveB?.etnMarketMedian
    const etnDisclaimer =
      "Informativni podatek iz Evidence trga nepremičnin (GURS ETN — potrjeni tržni posli, TRZNOST_POSLA = 1; Splošni pogoji uporabe geodetskih podatkov). GURS najnovejše posle (2025/2026) najprej označi kot 'V preverjanju' (TRZNOST_POSLA = 5). Ne predstavlja uradne cenitve po ZUPPS."
    const etnSales = etnWave
      ? {
          pipeline: "sales" as const,
          suppressed: etnWave.suppressedDueToSmallSample,
          suppressionReasonSl: etnWave.suppressedDueToSmallSample
            ? `Premajhen vzorec realiziranih poslov (n = ${String(etnWave.sampleCount)} < 5)`
            : null,
          medianEurM2: etnWave.medianEurM2,
          p25EurM2: etnWave.p25EurM2,
          p75EurM2: etnWave.p75EurM2,
          sampleCount: etnWave.sampleCount,
          excludedCount: 0,
          radiusUsedM: 500 as const,
          windowMonths: 36 as const,
          confidence: (etnWave.suppressedDueToSmallSample ? "low" : "high") as
            | "low"
            | "high",
          badgeSl: etnWave.suppressedDueToSmallSample
            ? "Skrito (n < 5)"
            : `ETN (${String(etnWave.sampleCount)} poslov)`,
          disclaimerSl: etnDisclaimer,
          renFallback: renValuation
            ? {
                renValueEurM2: renValuation.valueEurM2,
                renModelDate: renValuation.modelDate ?? "2026",
                labelSl: renValuation.labelSl ?? "GURS REN",
              }
            : null,
          claim: {
            basis: "GURS ETN (3-letno okno)",
            confidence: (etnWave.suppressedDueToSmallSample
              ? "low"
              : "high") as "low" | "high",
            sourceAttribution: etnWave.sourceLicense,
            disclaimer: etnDisclaimer,
          },
        }
      : null
    const whiteLabelBranding =
      partnerInfo.brand.mode !== "standard" && partnerInfo.brand.displayName
        ? {
            mode: partnerInfo.brand.mode,
            companyName: partnerInfo.brand.displayName,
            subtitle: partnerInfo.brand.subtitle ?? null,
            logoBytes: partnerInfo.brand.logoBytes ?? null,
            contactLine: partnerInfo.brand.footerContact ?? null,
            accentHex: partnerInfo.brand.accentHex ?? null,
            updatedAt: partnerInfo.brand.updatedAt ?? partnerInfo.brandHash,
          }
        : null

    const totalLinkedParcels = Math.max(1, summary.linkedParcels?.length ?? 1)
    const coveredCount = spatialExtras.deepOpnCoveredParcels.length
    const linkedParcelsList = summary.linkedParcels ?? []
    const coveredSet = new Set(spatialExtras.deepOpnCoveredParcels)
    const totalLinkedArea = linkedParcelsList.reduce(
      (s, lp) =>
        s + (Number.isFinite(lp.areaOfficialM2) ? lp.areaOfficialM2 : 0),
      0
    )
    const coveredLinkedArea = linkedParcelsList.reduce(
      (s, lp) =>
        coveredSet.has(lp.parcelNumber) && Number.isFinite(lp.areaOfficialM2)
          ? s + lp.areaOfficialM2
          : s,
      0
    )
    const coveredAreaShare =
      totalLinkedArea > 0
        ? Number((coveredLinkedArea / totalLinkedArea).toFixed(4))
        : null
    const deepOpnForPdf =
      deepOpnUnlocked && spatialExtras.opnArticles.length > 0
        ? {
            eupCode: spatialExtras.opnEupCode,
            eupName: spatialExtras.opnEupName,
            opnActRef: spatialExtras.opnActRef,
            uradniListRef: spatialExtras.uradniListRef,
            coveredParcelCount: coveredCount > 0 ? coveredCount : undefined,
            totalParcelCount: coveredCount > 0 ? totalLinkedParcels : undefined,
            coveredAreaShare,
            uncoveredParcelNumbers:
              spatialExtras.deepOpnUncoveredParcels.length > 0
                ? spatialExtras.deepOpnUncoveredParcels
                : undefined,
            articles: spatialExtras.opnArticles.map((art) => ({
              articleNo: art.articleNo,
              paragraphNo: art.paragraphNo,
              topic: art.topic,
              titleSl: art.titleSl,
              verbatimText: art.verbatimText,
              citationLocator: art.citationLocator,
            })),
          }
        : null

    const hazardCrossChecks = parcelReport.buildingMatrix
      .filter((bm) => bm.hazardCrossCheck?.summarySl)
      .map((bm) => ({
        buildingLabelSl: bm.stStavbe ? `Stavba ${bm.stStavbe}` : bm.stavbaEid,
        summarySl: bm.hazardCrossCheck!.summarySl,
      }))

    const v4Input = buildReportV4InputFromParcelSummary(summary, elaborate, {
      dofPngBytes: dofSnapshot?.pngBytes ?? null,
      dofBbox: dofSnapshot?.bbox ?? null,
      atlasBbox: atlasSnapshots.bbox,
      nrpPngBytes: atlasSnapshots.nrpPngBytes,
      drsvPngBytes: atlasSnapshots.drsvPngBytes,
      drsvExtraPngBytes: atlasSnapshots.drsvExtraPngBytes,
      regimesPngBytes: atlasSnapshots.regimesPngBytes,
      regimesExtraPngBytes: atlasSnapshots.regimesExtraPngBytes,
      zkgjiPngBytes: atlasSnapshots.zkgjiPngBytes,
      zkgjiFeatures: atlasSnapshots.zkgjiFeatures,
      hazardPolygons: atlasSnapshots.hazardPolygons,
      utilityDistances: parcelReport.utilityDistances,
      s55Perks,
      renValuation,
      etnSales,
      branding: whiteLabelBranding,
      deepOpn: deepOpnForPdf,
      opnParameters: spatialExtras.opnParameters,
      drsvHazards: spatialExtras.drsvHazards,
      seismicZone: spatialExtras.seismicZone
        ? {
            pgaG: spatialExtras.seismicZone.pgaG,
            labelSl: spatialExtras.seismicZone.labelSl,
          }
        : null,
      buildableHeadroom: parcelReport.waveB?.buildableHeadroom ?? null,
      hazardCrossChecks,
      knockoutFlags: parcelReport.waveB?.knockoutFlags?.map((f) => ({
        labelSl: f.labelSl,
        severity: f.severity,
        source: f.source,
      })),
      utilityConnectionBand: parcelReport.waveB?.utilityConnectionBand
        ? {
            totalMinEur: parcelReport.waveB.utilityConnectionBand.totalMinEur,
            totalMaxEur: parcelReport.waveB.utilityConnectionBand.totalMaxEur,
            disclaimerSl: parcelReport.waveB.utilityConnectionBand.disclaimerSl,
          }
        : null,
      compositeIndices: parcelReport.waveB?.compositeIndices?.map((idx) => ({
        key: idx.key,
        titleSl: idx.titleSl,
        score: idx.score,
        coveragePct: idx.coveragePct,
        formulaSl: idx.formulaSl,
        inputs: idx.inputs.map((inp) => ({
          labelSl: inp.labelSl,
          rawValue: inp.rawValue,
          earnedPts: inp.earnedPts,
          weightPts: inp.weightPts,
          available: inp.available,
        })),
      })),
      j3a: j3aExtras
        ? {
            consentZones: j3aExtras.consentZones.map((z) => ({
              eidOmejit: z.eidOmejit,
              stAkta: z.stAkta,
              statementSl: z.statementSl,
            })),
            regimeZones: j3aExtras.regimeZones.map((z) => ({
              posebniReId: z.posebniReId,
              maskaOom: z.maskaOom,
              statementSl: z.statementSl,
            })),
            bonitete: j3aExtras.bonitete.map((b) => ({
              eidBonite: b.eidBonite,
              boniteta: b.boniteta,
              povrsinaM2: b.povrsinaM2,
              statementSl: b.statementSl,
            })),
            provenance: j3aExtras.provenance,
          }
        : null,
      j2: j2Extras
        ? {
            ev: {
              matchMethod: j2Extras.ev.matchMethod,
              eid: j2Extras.ev.eid,
              koId: j2Extras.ev.koId,
              parcelNo: j2Extras.ev.parcelNo,
              modelCode: j2Extras.ev.modelCode,
              valueLevel: j2Extras.ev.valueLevel,
              generalizedValueEur: j2Extras.ev.generalizedValueEur,
              valueEurM2: j2Extras.ev.valueEurM2,
              refDate: j2Extras.ev.refDate,
              subjectType: j2Extras.ev.subjectType,
              provenance: j2Extras.ev.provenance,
            },
            emvZones: j2Extras.emvZones,
            provenance: j2Extras.provenance,
          }
        : null,
      registerProvenance,
    })
    v4Input.investorMetrics = computePdfInvestorMetrics({
      investorUnlocked,
      archetype: v4Input.archetype,
      etnSales: v4Input.etnSales,
      etnRentals: v4Input.etnRentals,
    })

    let timer: ReturnType<typeof setTimeout> | null = null
    let built: Awaited<ReturnType<typeof buildReportPdfV4>>
    try {
      const renderPromise = buildReportPdfV4(v4Input, { cacheDb: geoPool })
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new InlineRenderTimeoutError())
        }, INLINE_RENDER_TIMEOUT_MS)
      })
      built = await Promise.race([renderPromise, timeoutPromise])
    } catch (err) {
      if (err instanceof InlineRenderTimeoutError) {
        await enqueueAsyncPdfExport({
          payloadKey: cacheKey,
          s3CacheKey,
          rendererVersion: REPORT_V4_RENDERER_VERSION,
          koId,
          parcelNumber: summary.parcelNumber,
          parcelsParam,
          subjectKey: v4Input.subjectKey,
          elaborate,
        })
        const statusUrl = `/analiza/${encodeURIComponent(ko)}/${encodeURIComponent(st)}/dokument.pdf/status?k=${encodeURIComponent(cacheKey)}`

        return NextResponse.json(
          {
            status: "pending",
            payloadKey: cacheKey,
            rendererVersion: REPORT_V4_RENDERER_VERSION,
            statusUrl,
            retryAfterSeconds: ASYNC_RETRY_AFTER_SECONDS,
          },
          {
            status: 202,
            headers: {
              Location: statusUrl,
              "Retry-After": String(ASYNC_RETRY_AFTER_SECONDS),
              "Cache-Control": "private, no-store",
            },
          }
        )
      }
      throw err
    } finally {
      if (timer) clearTimeout(timer)
    }

    pdfBytes = built.pdfBytes
    const pdfSha256 = createHash("sha256").update(pdfBytes).digest("hex")
    try {
      await putObjectBuffer(s3CacheKey, pdfBytes, "application/pdf", {
        sha256: pdfSha256,
        renderer_version: REPORT_V4_RENDERER_VERSION,
      })
    } catch {
      // S3 cache write failure is non-fatal
    }
  }

  const safeFileParcel = summary.parcelNumber.replaceAll(/[^a-zA-Z0-9_-]/g, "_")

  const response = new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="porocilo-${String(koId)}-${safeFileParcel}.pdf"`,
      ETag: `"${cacheKey}"`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  })
  if (entitlement.updatedPromoCookie) {
    response.cookies.set(
      BETA_ENTITLEMENT_COOKIE,
      entitlement.updatedPromoCookie,
      {
        httpOnly: true,
        secure:
          process.env.NODE_ENV === "production" &&
          process.env.DISABLE_HTTPS_REDIRECT !== "true",
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 24 * 60 * 60,
      }
    )
  }

  return response
}
