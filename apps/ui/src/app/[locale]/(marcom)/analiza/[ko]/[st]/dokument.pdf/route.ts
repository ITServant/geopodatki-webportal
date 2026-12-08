import { createHash } from "node:crypto"

import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

import {
  buildAnalizaFromSummary,
  checkAnalizaEntitlement,
} from "@/lib/analiza-export-gate"
import { fetchAtlasLayerSnapshots } from "@/lib/atlas-snapshots"
import { getSessionSSR } from "@/lib/auth"
import { fetchDofParcelSnapshot } from "@/lib/dof-parcel-snapshot"
import { getMergedFreeParcelSummary } from "@/lib/geo-summary"
import { loadParcelSpatialExtras } from "@/lib/parcel-spatial-extras"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"
import { getObjectBuffer, putObjectBuffer } from "@/lib/s3-storage"
import {
  buildUnicodeAnalizaPdf,
  type PartnerBrandPdfConfig,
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

    const res = await client.query(
      `SELECT mode, display_name, subtitle, footer_contact, accent_hex, logo_s3_key, updated_at
       FROM ops.partner_brand
       WHERE user_id = $1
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
  try {
    const session = await getSessionSSR(req.headers)
    sessionUserId = session?.user?.id ?? null
  } catch {
    sessionUserId = null
  }

  const orderId = req.nextUrl.searchParams.get("orderId")
  const entitlement = await checkAnalizaEntitlement({
    orderId,
    parcelEid: summary.eid,
    parcelKey: `${String(summary.koId)}:${summary.parcelNumber}`,
    entitlementCookie: req.cookies.get(BETA_ENTITLEMENT_COOKIE)?.value,
    sessionUserId,
    consumeQuota: true,
    allowedSkus: [
      "pdf_report",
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
  })

  if (!entitlement.unlocked) {
    return NextResponse.json(
      {
        error: "Plačilo je potrebno za prenos poročila (PDF).",
        checkoutUrl: `/cenik/zasebniki?sku=pdf_report&ko=${encodeURIComponent(ko)}&st=${encodeURIComponent(st)}`,
        redirectFrom: req.nextUrl.pathname,
      },
      { status: 402 }
    )
  }

  const [elaborate, partnerInfo, dofSnapshot, atlasSnapshots, spatialExtras] =
    await Promise.all([
      buildAnalizaFromSummary(summary),
      loadPartnerBrand(sessionUserId),
      fetchDofParcelSnapshot(summary),
      fetchAtlasLayerSnapshots(summary),
      loadParcelSpatialExtras(summary),
    ])

  const contentSeed = createHash("sha256")
    .update(
      JSON.stringify({
        eid: summary.eid,
        parcelNumber: summary.parcelNumber,
        area: summary.areaOfficialM2,
        drsvCount: spatialExtras.drsvHazards.length,
        opnCount: spatialExtras.opnArticles.length,
        hasDof: Boolean(dofSnapshot),
      })
    )
    .digest("hex")

  const cacheKey = createHash("sha256")
    .update(`${contentSeed}:${partnerInfo.brandHash}:v2`)
    .digest("hex")
  const s3CacheKey = `pdf/v2/${cacheKey}.pdf`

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
    const built = await buildUnicodeAnalizaPdf(summary, elaborate, {
      brand: partnerInfo.brand,
      dofPngBytes: dofSnapshot?.pngBytes ?? null,
      dofBbox: dofSnapshot?.bbox ?? null,
      atlasSnapshots,
      drsvHazards: spatialExtras.drsvHazards,
      opnDecreeArticles: spatialExtras.opnArticles,
      opnEupCode: spatialExtras.opnEupCode,
      opnEupName: spatialExtras.opnEupName,
      opnParameters: spatialExtras.opnParameters,
    })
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
