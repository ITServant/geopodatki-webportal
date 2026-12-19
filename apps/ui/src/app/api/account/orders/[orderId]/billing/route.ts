import { normalizeSiTaxNumber } from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { normalizeCompanyName } from "@/lib/company-lookup"

interface DrizzleSessionClient {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>
}

const UpdateOrderBillingSchema = z.object({
  billingMode: z.enum(["personal", "company"]),
  legalName: z.string().trim().max(180).optional(),
  taxNumber: z.string().trim().max(20).optional(),
  address: z.string().trim().max(240).optional().nullable(),
  postalCode: z.string().trim().max(20).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
})

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  let session: Awaited<ReturnType<typeof getSessionSSR>>
  try {
    session = await getSessionSSR(req.headers)
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  const { orderId } = await context.params
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON." }, { status: 400 })
  }
  const parsed = UpdateOrderBillingSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki plačnika." },
      { status: 400 }
    )
  }

  const conn = process.env.DATABASE_URL_APP?.trim()
  if (!conn) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const db = getAppDb(conn) as unknown as {
    $client?: DrizzleSessionClient
    session?: { client?: DrizzleSessionClient }
  }
  const client = db.$client ?? db.session?.client
  if (!client) {
    return NextResponse.json(
      { error: "Podatkovna baza trenutno ni na voljo." },
      { status: 503 }
    )
  }

  const orderRes = await client.query(
    `SELECT order_id, user_id, payment_state
     FROM ops.order_ext
     WHERE order_id = $1
     LIMIT 1`,
    [orderId]
  )
  const order = orderRes.rows[0] as
    | undefined
    | { order_id: string; user_id: string | null; payment_state: string }
  if (!order || order.user_id !== session.user.id) {
    return NextResponse.json(
      { error: "Naročilo ni bilo najdeno." },
      { status: 404 }
    )
  }

  if (
    order.payment_state !== "pending" &&
    order.payment_state !== "awaiting_bank_transfer"
  ) {
    return NextResponse.json(
      {
        error:
          "Izdanega ali plačanega računa po ZDDV-1 in ZDavPR ni dovoljeno spreminjati.",
        code: "INVOICE_IMMUTABLE",
      },
      { status: 409 }
    )
  }

  let billingCompanyId: string | null = null
  let billingSnapshot: Record<string, unknown>

  if (parsed.data.billingMode === "company") {
    if (!parsed.data.legalName || !parsed.data.taxNumber) {
      return NextResponse.json(
        { error: "Za račun na podjetje vnesite naziv in davčno številko." },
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

    const existing = await client.query(
      `SELECT id FROM ops.company WHERE tax_number = $1 LIMIT 1`,
      [normalizedTax]
    )
    billingCompanyId =
      (existing.rows[0] as undefined | { id: string })?.id ?? null
    if (!billingCompanyId) {
      const ins = await client.query(
        `INSERT INTO ops.company (
           legal_name, normalized_name, country_code, tax_number, address, postal_code, city, status, source
         ) VALUES ($1, $2, 'SI', $3, $4, $5, $6, 'pending', 'customer_self')
         RETURNING id`,
        [
          parsed.data.legalName,
          normalizeCompanyName(parsed.data.legalName),
          normalizedTax,
          parsed.data.address ?? null,
          parsed.data.postalCode ?? null,
          parsed.data.city ?? null,
        ]
      )
      billingCompanyId = (ins.rows[0] as { id: string }).id
    }

    billingSnapshot = {
      billingMode: "company",
      companyId: billingCompanyId,
      legalName: parsed.data.legalName,
      taxNumber: normalizedTax,
      address: parsed.data.address ?? null,
      postalCode: parsed.data.postalCode ?? null,
      city: parsed.data.city ?? null,
    }
  } else {
    billingSnapshot = {
      billingMode: "personal",
    }
  }

  await client.query(
    `UPDATE ops.order_ext
     SET billing_company_id = $2,
         company_id = $2,
         billing_snapshot_json = $3::jsonb
     WHERE order_id = $1`,
    [orderId, billingCompanyId, JSON.stringify(billingSnapshot)]
  )

  return NextResponse.json({
    ok: true,
    orderId,
    billingCompanyId,
    billingSnapshot,
  })
}
