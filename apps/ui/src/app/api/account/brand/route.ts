import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import {
  deleteObjectKey,
  getObjectBuffer,
  putObjectBuffer,
  validatePartnerLogoBuffer,
} from "@/lib/s3-storage"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/

const BrandMetaSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  subtitle: z.string().trim().max(160).optional().nullable(),
  footerContact: z.string().trim().max(200).optional().nullable(),
  accentHex: z.string().regex(HEX_COLOR_RE).default("#B4532A"),
  mode: z.enum(["co_brand", "white_label"]).default("co_brand"),
})

function getAppClient(): DrizzleSessionClient | null {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return null
  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }

  return db.$client ?? db.session?.client ?? null
}

async function resolveBrandTier(
  client: DrizzleSessionClient,
  userId: string
): Promise<"free" | "pro" | "pro_plus" | "studio"> {
  const res = await client.query(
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
         'b2b_pro_monthly', 'b2b_pro_annual', 'b2b_pro_prepaid_6m',
         'b2b_pro_plus_monthly', 'b2b_pro_plus_annual',
         'b2b_studio_monthly', 'b2b_studio_annual'
       )
       AND o.created_at >= now() - interval '366 days'
     ORDER BY o.created_at DESC
     LIMIT 1`,
    [userId]
  )
  const sku = (res.rows[0] as undefined | { sku?: string })?.sku
  if (!sku) return "free"
  if (sku.startsWith("b2b_studio")) return "studio"
  if (sku.startsWith("b2b_pro_plus")) return "pro_plus"

  return "pro"
}

async function canWriteCompanyBrand(
  client: DrizzleSessionClient,
  userId: string
): Promise<boolean> {
  const res = await client.query(
    `SELECT role
     FROM ops.company_member
     WHERE user_id = $1 AND status = 'active'
     ORDER BY (role = 'owner') DESC
     LIMIT 1`,
    [userId]
  )
  const role = (res.rows[0] as undefined | { role?: string })?.role
  if (!role) return true

  return ["owner", "admin", "manager"].includes(role)
}

export async function GET(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Potrebna je prijava." }, { status: 401 })
  }

  const client = getAppClient()
  if (!client) {
    return NextResponse.json({ brand: null, tier: "free" })
  }

  const [tier, brandRes] = await Promise.all([
    resolveBrandTier(client, session.user.id),
    client.query(
      `SELECT id, mode, display_name, subtitle, footer_contact, accent_hex,
              logo_s3_key, logo_mime, logo_bytes, updated_at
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
      [session.user.id]
    ),
  ])

  const row = brandRes.rows[0] as
    | undefined
    | {
        id: string
        mode: "co_brand" | "white_label"
        display_name: string
        subtitle: string | null
        footer_contact: string | null
        accent_hex: string
        logo_s3_key: string | null
        logo_mime: string | null
        logo_bytes: number | null
        updated_at: string
      }

  if (req.nextUrl.searchParams.get("logo") === "1") {
    if (!row?.logo_s3_key) {
      return NextResponse.json(
        { error: "Logotip ni naložen." },
        { status: 404 }
      )
    }
    const bytes = await getObjectBuffer(row.logo_s3_key)
    if (!bytes) {
      return NextResponse.json(
        { error: "Logotip ni dosegljiv v shrambi." },
        { status: 404 }
      )
    }

    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": row.logo_mime || "image/png",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    })
  }

  return NextResponse.json({
    tier,
    brand: row
      ? {
          id: row.id,
          mode: row.mode,
          displayName: row.display_name,
          subtitle: row.subtitle,
          footerContact: row.footer_contact,
          accentHex: row.accent_hex,
          hasLogo: Boolean(row.logo_s3_key),
          logoPreviewUrl: row.logo_s3_key
            ? `/api/account/brand?logo=1&v=${encodeURIComponent(row.updated_at)}`
            : null,
          logoMime: row.logo_mime,
          logoBytes: row.logo_bytes,
          updatedAt: row.updated_at,
        }
      : null,
  })
}

export async function POST(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Potrebna je prijava." }, { status: 401 })
  }

  const client = getAppClient()
  if (!client) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  if (!(await canWriteCompanyBrand(client, session.user.id))) {
    return NextResponse.json(
      {
        error:
          "Urejanje blagovne podobe je dovoljeno samo lastniku ali skrbniku podjetja.",
      },
      { status: 403 }
    )
  }

  const tier = await resolveBrandTier(client, session.user.id)
  if (tier === "free" || tier === "pro") {
    return NextResponse.json(
      {
        error:
          "Blagovna podoba poročil je na voljo samo za paketa Pro+ (so-blagovna) in Studio (bela oznaka).",
      },
      { status: 403 }
    )
  }

  let formData: FormData
  try {
    formData = await req.formData()
  } catch {
    return NextResponse.json(
      { error: "Pričakovan je obrazec multipart/form-data." },
      { status: 400 }
    )
  }

  const metaParsed = BrandMetaSchema.safeParse({
    displayName: String(formData.get("displayName") ?? ""),
    subtitle: formData.get("subtitle")
      ? String(formData.get("subtitle"))
      : null,
    footerContact: formData.get("footerContact")
      ? String(formData.get("footerContact"))
      : null,
    accentHex: formData.get("accentHex")
      ? String(formData.get("accentHex"))
      : "#B4532A",
    mode: formData.get("mode") ? String(formData.get("mode")) : "co_brand",
  })

  if (!metaParsed.success) {
    return NextResponse.json(
      {
        error: "Neveljavni podatki blagovne podobe.",
        issues: metaParsed.error.issues,
      },
      { status: 400 }
    )
  }

  const effectiveMode = tier === "pro_plus" ? "co_brand" : metaParsed.data.mode

  const logoField = formData.get("logo")
  let logoKey: string | null = null
  let logoMime: string | null = null
  let logoBytes: number | null = null

  if (
    logoField &&
    typeof logoField !== "string" &&
    "arrayBuffer" in logoField
  ) {
    const rawBuf = new Uint8Array(await logoField.arrayBuffer())
    const validation = validatePartnerLogoBuffer(rawBuf, logoField.type)
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 })
    }
    logoKey = `brands/${session.user.id}/logo.${validation.ext}`
    logoMime = validation.mime
    logoBytes = rawBuf.byteLength

    await putObjectBuffer(logoKey, rawBuf, validation.mime)
  }

  const saved = await client.query(
    `INSERT INTO ops.partner_brand (
       user_id, mode, display_name, subtitle, footer_contact, accent_hex,
       logo_s3_key, logo_mime, logo_bytes, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     ON CONFLICT (user_id) DO UPDATE SET
       mode = EXCLUDED.mode,
       display_name = EXCLUDED.display_name,
       subtitle = EXCLUDED.subtitle,
       footer_contact = EXCLUDED.footer_contact,
       accent_hex = EXCLUDED.accent_hex,
       logo_s3_key = COALESCE(EXCLUDED.logo_s3_key, ops.partner_brand.logo_s3_key),
       logo_mime = COALESCE(EXCLUDED.logo_mime, ops.partner_brand.logo_mime),
       logo_bytes = COALESCE(EXCLUDED.logo_bytes, ops.partner_brand.logo_bytes),
       updated_at = now()
     RETURNING id, mode, display_name, subtitle, footer_contact, accent_hex,
               logo_s3_key, logo_mime, logo_bytes, updated_at`,
    [
      session.user.id,
      effectiveMode,
      metaParsed.data.displayName,
      metaParsed.data.subtitle ?? null,
      metaParsed.data.footerContact ?? null,
      metaParsed.data.accentHex,
      logoKey,
      logoMime,
      logoBytes,
    ]
  )

  const row = saved.rows[0] as {
    id: string
    mode: "co_brand" | "white_label"
    display_name: string
    subtitle: string | null
    footer_contact: string | null
    accent_hex: string
    logo_s3_key: string | null
    logo_mime: string | null
    logo_bytes: number | null
    updated_at: string
  }

  return NextResponse.json({
    ok: true,
    brand: {
      id: row.id,
      mode: row.mode,
      displayName: row.display_name,
      subtitle: row.subtitle,
      footerContact: row.footer_contact,
      accentHex: row.accent_hex,
      hasLogo: Boolean(row.logo_s3_key),
      logoPreviewUrl: row.logo_s3_key
        ? `/api/account/brand?logo=1&v=${encodeURIComponent(row.updated_at)}`
        : null,
      logoMime: row.logo_mime,
      logoBytes: row.logo_bytes,
      updatedAt: row.updated_at,
    },
  })
}

export async function DELETE(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Potrebna je prijava." }, { status: 401 })
  }

  const client = getAppClient()
  if (!client) {
    return NextResponse.json({ ok: true })
  }

  if (!(await canWriteCompanyBrand(client, session.user.id))) {
    return NextResponse.json(
      {
        error:
          "Brisanje blagovne podobe je dovoljeno samo lastniku ali skrbniku podjetja.",
      },
      { status: 403 }
    )
  }

  const existing = await client.query(
    `DELETE FROM ops.partner_brand
     WHERE user_id = $1
     RETURNING logo_s3_key`,
    [session.user.id]
  )
  const logoKey = (existing.rows[0] as undefined | { logo_s3_key?: string })
    ?.logo_s3_key
  if (logoKey) {
    await deleteObjectKey(logoKey)
  }

  return NextResponse.json({ ok: true })
}
