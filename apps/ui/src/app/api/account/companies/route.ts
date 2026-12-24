import { normalizeSiTaxNumber } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { normalizeCompanyName } from "@/lib/company-lookup"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const UpsertCompanySchema = z.object({
  legalName: z.string().trim().min(2).max(180),
  taxNumber: z.string().trim().min(8).max(20),
  registrationNumber: z.string().trim().max(20).optional().nullable(),
  address: z.string().trim().max(240).optional().nullable(),
  postalCode: z.string().trim().max(20).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  isVatPayer: z.boolean().optional(),
  isDefault: z.boolean().optional(),
})

function getClient() {
  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) return null
  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }

  return db.$client ?? db.session?.client ?? null
}

export async function GET(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  const client = getClient()
  if (!client) {
    return NextResponse.json({ companies: [] })
  }

  try {
    const res = await client.query(
      `SELECT uc.id AS link_id,
              uc.is_default,
              c.id AS company_id,
              c.legal_name,
              c.tax_number,
              c.registration_number,
              c.address,
              c.postal_code,
              c.city,
              c.is_vat_payer
       FROM ops.user_company uc
       JOIN ops.company c ON c.id = uc.company_id
       WHERE uc.user_id = $1
       ORDER BY uc.is_default DESC, uc.created_at DESC`,
      [session.user.id]
    )

    const companies = (
      res.rows as {
        link_id: string
        is_default: boolean
        company_id: string
        legal_name: string
        tax_number: string | null
        registration_number: string | null
        address: string | null
        postal_code: string | null
        city: string | null
        is_vat_payer: boolean
      }[]
    ).map((r) => ({
      linkId: r.link_id,
      companyId: r.company_id,
      isDefault: r.is_default,
      legalName: r.legal_name,
      taxNumber: r.tax_number ?? "",
      registrationNumber: r.registration_number,
      address: r.address,
      postalCode: r.postal_code,
      city: r.city,
      isVatPayer: Boolean(r.is_vat_payer),
    }))

    return NextResponse.json({ companies })
  } catch {
    return NextResponse.json({ companies: [] })
  }
}

export async function POST(req: NextRequest) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON." }, { status: 400 })
  }

  const parsed = UpsertCompanySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki podjetja." },
      { status: 400 }
    )
  }

  let normalizedTax: string | null
  try {
    normalizedTax = normalizeSiTaxNumber(parsed.data.taxNumber, "SI")
  } catch {
    return NextResponse.json(
      { error: "Davčna številka mora vsebovati natanko 8 števk." },
      { status: 400 }
    )
  }
  if (!normalizedTax) {
    return NextResponse.json(
      { error: "Davčna številka mora vsebovati natanko 8 števk." },
      { status: 400 }
    )
  }

  const client = getClient()
  if (!client) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const normalizedName = normalizeCompanyName(parsed.data.legalName)
  const existingRes = await client.query(
    `SELECT id, legal_name FROM ops.company WHERE tax_number = $1 LIMIT 1`,
    [normalizedTax]
  )
  const existingRow = existingRes.rows[0] as
    | undefined
    | { id: string; legal_name: string }
  let companyId = existingRow?.id

  if (!companyId) {
    const insRes = await client.query(
      `INSERT INTO ops.company (
         legal_name, normalized_name, country_code, tax_number, registration_number,
         address, postal_code, city, is_vat_payer, status, source
       ) VALUES ($1, $2, 'SI', $3, $4, $5, $6, $7, $8, 'pending', 'customer_self')
       RETURNING id`,
      [
        parsed.data.legalName,
        normalizedName,
        normalizedTax,
        parsed.data.registrationNumber ?? null,
        parsed.data.address ?? null,
        parsed.data.postalCode ?? null,
        parsed.data.city ?? null,
        parsed.data.isVatPayer ?? false,
      ]
    )
    companyId = (insRes.rows[0] as { id: string }).id
  } else {
    const alreadyLinked = await client.query(
      `SELECT 1 FROM ops.user_company WHERE user_id = $1 AND company_id = $2 LIMIT 1`,
      [session.user.id, companyId]
    )
    if (alreadyLinked.rows.length > 0) {
      return NextResponse.json(
        {
          error: `Podjetje z davčno številko ${normalizedTax} (${existingRow?.legal_name ?? ""}) je že shranjeno v vašem računu.`,
        },
        { status: 409 }
      )
    }
    // Existing company in ops.company: never overwrite its legal_name or metadata
    // on tax_number collision; link it to the current user as-is.
  }

  if (parsed.data.isDefault) {
    await client.query(
      `UPDATE ops.user_company SET is_default = false WHERE user_id = $1`,
      [session.user.id]
    )
  }

  await client.query(
    `INSERT INTO ops.user_company (user_id, company_id, is_default)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, company_id) DO UPDATE
       SET is_default = CASE WHEN $3 THEN true ELSE ops.user_company.is_default END`,
    [session.user.id, companyId, Boolean(parsed.data.isDefault)]
  )

  return NextResponse.json({
    ok: true,
    companyId,
    taxNumber: normalizedTax,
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
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  const companyId = req.nextUrl.searchParams.get("companyId")?.trim()
  if (!companyId) {
    return NextResponse.json(
      { error: "Manjka parameter companyId." },
      { status: 400 }
    )
  }

  const client = getClient()
  if (!client) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const countRes = await client.query(
    `SELECT COUNT(*)::int AS cnt FROM ops.user_company WHERE user_id = $1`,
    [session.user.id]
  )
  const totalCount = Number(
    (countRes.rows[0] as undefined | { cnt?: number })?.cnt ?? 0
  )
  if (totalCount <= 1) {
    return NextResponse.json(
      {
        error:
          "Zadnjega shranjenega podjetja ni mogoče izbrisati. Pred brisanjem dodajte drugo podjetje.",
      },
      { status: 409 }
    )
  }

  const activeSubRes = await client.query(
    `SELECT 1
     FROM ops.subscription
     WHERE billing_company_id = $1
       AND status IN ('active', 'trialing', 'past_due')
     LIMIT 1`,
    [companyId]
  )
  if (activeSubRes.rows.length > 0) {
    return NextResponse.json(
      {
        error:
          "Podjetja ni mogoče izbrisati, ker je nastavljeno kot plačnik aktivne naročnine. Najprej spremenite plačnika naročnine.",
      },
      { status: 409 }
    )
  }

  await client.query(
    `DELETE FROM ops.user_company WHERE user_id = $1 AND company_id = $2`,
    [session.user.id, companyId]
  )

  return NextResponse.json({ ok: true })
}
