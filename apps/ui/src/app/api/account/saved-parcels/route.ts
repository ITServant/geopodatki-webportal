import { getAppDb, sql } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { getEnvVar } from "@/lib/env-vars"

const SavedParcelItemSchema = z.object({
  parcelEid: z.string().trim().min(1).max(64),
  koId: z.number().int().positive(),
  koName: z.string().trim().max(160).optional().nullable(),
  parcelNumber: z.string().trim().min(1).max(40),
  municipality: z.string().trim().max(160).optional().nullable(),
  areaM2: z.number().nonnegative().optional().nullable(),
  label: z.string().trim().max(160).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  mergedGroupId: z.string().trim().max(80).optional().nullable(),
  watchAlerts: z.boolean().optional(),
})

const PostBodySchema = z.union([
  SavedParcelItemSchema,
  z.object({
    items: z.array(SavedParcelItemSchema).min(1).max(100),
  }),
])

const DeleteBodySchema = z.object({
  koId: z.number().int().positive(),
  parcelNumber: z.string().trim().min(1).max(40),
})

async function requireUserId(req: NextRequest): Promise<string | null> {
  try {
    const session = await getSessionSSR(req.headers)

    return session?.user?.id ?? null
  } catch {
    return null
  }
}

export async function GET(req: NextRequest) {
  const userId = await requireUserId(req)
  if (!userId) {
    return NextResponse.json({ error: "Potrebna je prijava." }, { status: 401 })
  }

  const dbUrl = getEnvVar("DATABASE_URL_APP")
  if (!dbUrl) {
    return NextResponse.json({ items: [] })
  }

  try {
    const db = getAppDb(dbUrl)
    const res = await db.execute<{
      id: string
      parcel_eid: string
      ko_id: number
      ko_name: string | null
      parcel_number: string
      municipality: string | null
      area_m2: string | number | null
      label: string | null
      notes: string | null
      merged_group_id: string | null
      watch_alerts: boolean
      created_at: string
      updated_at: string
    }>(sql`
      SELECT id, parcel_eid, ko_id, ko_name, parcel_number, municipality,
             area_m2, label, notes, merged_group_id, watch_alerts,
             created_at, updated_at
      FROM ops.saved_parcel
      WHERE user_id = ${userId}
         OR company_id IN (
           SELECT cm.company_id
           FROM ops.company_member cm
           WHERE cm.user_id = ${userId}
             AND cm.status = 'active'
         )
      ORDER BY updated_at DESC
      LIMIT 200
    `)

    return NextResponse.json({
      items: res.rows.map((r) => ({
        id: r.id,
        parcelEid: r.parcel_eid,
        koId: r.ko_id,
        koName: r.ko_name,
        parcelNumber: r.parcel_number,
        municipality: r.municipality,
        areaM2: r.area_m2 !== null ? Number(r.area_m2) : null,
        label: r.label,
        notes: r.notes,
        mergedGroupId: r.merged_group_id,
        watchAlerts: r.watch_alerts,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    })
  } catch (error) {
    console.error("Failed to load saved parcels", error)

    return NextResponse.json(
      { error: "Shranjenih parcel ni bilo mogoče naložiti." },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  const userId = await requireUserId(req)
  if (!userId) {
    return NextResponse.json({ error: "Potrebna je prijava." }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON" }, { status: 400 })
  }

  const parsed = PostBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavni podatki parcele", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const dbUrl = getEnvVar("DATABASE_URL_APP")
  if (!dbUrl) {
    return NextResponse.json(
      { error: "Podatkovna baza ni nastavljena." },
      { status: 500 }
    )
  }

  const items = "items" in parsed.data ? parsed.data.items : [parsed.data]

  try {
    const db = getAppDb(dbUrl)
    const saved: { koId: number; parcelNumber: string }[] = []

    await db.transaction(async (tx) => {
      for (const item of items) {
        await tx.execute(sql`
          INSERT INTO ops.saved_parcel (
            user_id,
            parcel_eid,
            ko_id,
            ko_name,
            parcel_number,
            municipality,
            area_m2,
            label,
            notes,
            merged_group_id,
            watch_alerts
          )
          VALUES (
            ${userId},
            ${item.parcelEid},
            ${item.koId},
            ${item.koName ?? null},
            ${item.parcelNumber},
            ${item.municipality ?? null},
            ${item.areaM2 ?? null},
            ${item.label ?? null},
            ${item.notes ?? null},
            ${item.mergedGroupId ?? null},
            ${item.watchAlerts ?? false}
          )
          ON CONFLICT (user_id, ko_id, parcel_number)
          DO UPDATE SET
            parcel_eid = EXCLUDED.parcel_eid,
            ko_name = COALESCE(EXCLUDED.ko_name, ops.saved_parcel.ko_name),
            municipality = COALESCE(EXCLUDED.municipality, ops.saved_parcel.municipality),
            area_m2 = COALESCE(EXCLUDED.area_m2, ops.saved_parcel.area_m2),
            label = COALESCE(EXCLUDED.label, ops.saved_parcel.label),
            notes = COALESCE(EXCLUDED.notes, ops.saved_parcel.notes),
            merged_group_id = COALESCE(EXCLUDED.merged_group_id, ops.saved_parcel.merged_group_id),
            watch_alerts = COALESCE(EXCLUDED.watch_alerts, ops.saved_parcel.watch_alerts),
            updated_at = now()
        `)
        saved.push({ koId: item.koId, parcelNumber: item.parcelNumber })
      }
    })

    return NextResponse.json({ ok: true, count: saved.length, saved })
  } catch (error) {
    console.error("Failed to save parcel", error)

    return NextResponse.json(
      { error: "Parcele ni bilo mogoče shraniti." },
      { status: 500 }
    )
  }
}

export async function DELETE(req: NextRequest) {
  const userId = await requireUserId(req)
  if (!userId) {
    return NextResponse.json({ error: "Potrebna je prijava." }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON" }, { status: 400 })
  }

  const parsed = DeleteBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavna zahteva za brisanje", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const dbUrl = getEnvVar("DATABASE_URL_APP")
  if (!dbUrl) {
    return NextResponse.json(
      { error: "Podatkovna baza ni nastavljena." },
      { status: 500 }
    )
  }

  try {
    const db = getAppDb(dbUrl)
    await db.execute(sql`
      DELETE FROM ops.saved_parcel
      WHERE user_id = ${userId}
        AND ko_id = ${parsed.data.koId}
        AND parcel_number = ${parsed.data.parcelNumber}
    `)

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("Failed to delete saved parcel", error)

    return NextResponse.json(
      { error: "Parcele ni bilo mogoče odstraniti." },
      { status: 500 }
    )
  }
}
