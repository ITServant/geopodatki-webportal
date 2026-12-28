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
  REPORT_V4_RENDERER_VERSION,
  computeReportPayloadKey,
} from "@/lib/pdf-v4/report-cache"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"
import { fetchRegisterProvenanceMap } from "@/lib/register-provenance"
import { getObjectBuffer, putObjectBuffer } from "@/lib/s3-storage"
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
    if (!row || (row.mode !== "co_brand" && row.mode !== "white_label")) {
      return fallback
    }

    const logoBytes = row.logo_s3_key
      ? await getObjectBuffer(row.logo_s3_key)
      : null

    const brand: PartnerBrandPdfConfig = {
      mode: row.mode,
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
          mode: row.mode,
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
    fetchDofParcelSnapshot(summary),
    fetchAtlasLayerSnapshots(summary),
    loadParcelSpatialExtras(summary),
    fetchRegisterProvenanceMap(),
  ])
  const deepOpnUnlocked = deepOpnEntitlement.allowed
  const parcelReport = await buildParcelReportFromSummary(summary, {
    zkgjiFeatures: atlasSnapshots.zkgjiFeatures,
  })
  const elaborate = parcelReport.legacyReport

  const routeFeatureSetHash = createHash("sha256")
    .update(
      JSON.stringify({
        deepOpnUnlocked,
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

  const cacheKey = computeReportPayloadKey({
    subjectKey: `parcel:${summary.eid}`,
    parcelBundleHash: `${summary.eid}:${summary.parcelNumber}:${String(summary.areaOfficialM2)}`,
    sectionPayloads: {
      parcelNumber: summary.parcelNumber,
      area: summary.areaOfficialM2,
      datumStanja: knDatumStanja,
      zkgjiCount: atlasSnapshots.zkgjiFeatures?.length ?? 0,
      opnParameters: spatialExtras.opnParameters ?? null,
    },
    regimeIds: routeRegimeIds,
    provenance: {
      GURS_KN_PARCELE: {
        source_register: "GURS KN",
        datum_stanja: knDatumStanja,
        pipeline_run_id: null,
      },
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
    const cached = await getObjectBuffer(s3CacheKey)
    if (cached && cached.byteLength > 100) {
      pdfBytes = cached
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
    })
    const built = await buildReportPdfV4(v4Input, { cacheDb: geoPool })
    pdfBytes = built.pdfBytes
    try {
      await putObjectBuffer(s3CacheKey, pdfBytes, "application/pdf")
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
