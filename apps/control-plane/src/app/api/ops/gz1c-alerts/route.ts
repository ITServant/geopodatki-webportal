import { NextResponse, type NextRequest } from "next/server"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse } from "@/lib/ops-request"

const BRAND_ID = "geopodatki"
const GZ1C_TAG_NAME = "GZ-1C Obvestila"

export interface Gz1cAlertSubscriberRow {
  contact_id: string
  email: string
  full_name: string
  consent_audit_id: string | null
  created_at: string
  ko_id: number | null
  parcel_number: string | null
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw

  return `"${neutralized.replaceAll('"', '""')}"`
}

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({
      totalOptedIn: 0,
      subscribers: [],
    })
  }

  const format = req.nextUrl.searchParams.get("format")?.trim().toLowerCase()
  const limit = format === "csv" ? 10000 : 100

  const [countRes, rowsRes] = await Promise.all([
    sql.query<{ total_opted_in: string | number }>(
      `SELECT COUNT(DISTINCT c.id)::int AS total_opted_in
       FROM mod_crm.contacts c
       INNER JOIN mod_crm.contact_tags ct
         ON ct.brand_id = c.brand_id AND ct.contact_id = c.id
       INNER JOIN mod_crm.tags t
         ON t.id = ct.tag_id AND t.brand_id = c.brand_id
       WHERE c.brand_id = $1
         AND t.name = $2
         AND c.primary_email IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM ops.email_suppressions es
           WHERE lower(es.email) = lower(c.primary_email)
         )`,
      [BRAND_ID, GZ1C_TAG_NAME]
    ),
    sql.query<{
      contact_id: string
      email: string
      full_name: string
      consent_audit_id: string | null
      created_at: string
      latest_summary: string | null
    }>(
      `SELECT c.id AS contact_id,
              c.primary_email AS email,
              c.full_name,
              c.consent_audit_id,
              ct.created_at::text AS created_at,
              (
                SELECT a.summary
                FROM mod_crm.activities a
                WHERE a.brand_id = c.brand_id
                  AND a.contact_id = c.id
                  AND a.summary LIKE '%gz1c_decree_alert%'
                ORDER BY a.occurred_at DESC
                LIMIT 1
              ) AS latest_summary
       FROM mod_crm.contacts c
       INNER JOIN mod_crm.contact_tags ct
         ON ct.brand_id = c.brand_id AND ct.contact_id = c.id
       INNER JOIN mod_crm.tags t
         ON t.id = ct.tag_id AND t.brand_id = c.brand_id
       WHERE c.brand_id = $1
         AND t.name = $2
         AND c.primary_email IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM ops.email_suppressions es
           WHERE lower(es.email) = lower(c.primary_email)
         )
       ORDER BY ct.created_at DESC
       LIMIT $3`,
      [BRAND_ID, GZ1C_TAG_NAME, limit]
    ),
  ])

  const subscribers: Gz1cAlertSubscriberRow[] = rowsRes.rows.map((row) => {
    let koId: number | null = null
    let parcelNumber: string | null = null
    if (row.latest_summary) {
      try {
        const parsed = JSON.parse(row.latest_summary) as {
          parcelRef?: null | {
            koId?: number | null
            parcelNumber?: string | null
          }
        }
        if (parsed.parcelRef) {
          koId =
            typeof parsed.parcelRef.koId === "number"
              ? parsed.parcelRef.koId
              : null
          parcelNumber =
            typeof parsed.parcelRef.parcelNumber === "string"
              ? parsed.parcelRef.parcelNumber
              : null
        }
      } catch {
        // Ignore malformed legacy summary JSON
      }
    }

    return {
      contact_id: row.contact_id,
      email: row.email,
      full_name: row.full_name,
      consent_audit_id: row.consent_audit_id,
      created_at: row.created_at,
      ko_id: koId,
      parcel_number: parcelNumber,
    }
  })

  if (format === "csv") {
    const header = [
      "email",
      "full_name",
      "ko_id",
      "parcel_number",
      "consent_audit_id",
      "subscribed_at",
    ].join(",")
    const lines = subscribers.map((s) =>
      [
        escapeCsvCell(s.email),
        escapeCsvCell(s.full_name),
        escapeCsvCell(s.ko_id),
        escapeCsvCell(s.parcel_number),
        escapeCsvCell(s.consent_audit_id),
        escapeCsvCell(s.created_at),
      ].join(",")
    )

    return new NextResponse([header, ...lines].join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="gz1c-obvestila.csv"',
        "Cache-Control": "no-store",
      },
    })
  }

  return NextResponse.json({
    totalOptedIn: Number(countRes.rows[0]?.total_opted_in ?? 0),
    subscribers,
  })
}
