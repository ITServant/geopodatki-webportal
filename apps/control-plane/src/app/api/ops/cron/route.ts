import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

export interface AllowlistedJobDef {
  key: string
  queue: string
  label: string
  description: string
  category: "cron" | "etl"
  envHint?: string
}

export const ALLOWLISTED_CRON_JOBS: AllowlistedJobDef[] = [
  {
    key: "minimax.sync_outbox",
    queue: "minimax.sync_outbox",
    label: "Minimax sinhronizacija",
    description: "Pošlje čakajoče račune iz ops.accounting_outbox v Minimax.",
    category: "cron",
  },
  {
    key: "revolut.sepa_reconcile",
    queue: "revolut.reconcile_sepa",
    label: "Revolut SEPA uskladitev",
    description:
      "Preveri prispele bančne prilive in uskladi čakajoča SEPA naročila.",
    category: "cron",
  },
  {
    key: "sepa.proforma_lifecycle",
    queue: "sepa.proforma_lifecycle",
    label: "SEPA predračuni (življenjski cikel)",
    description: "Pošlje opomnike in označi potekle neplačane predračune.",
    category: "cron",
  },
  {
    key: "ops.paid_artifact_sla_check",
    queue: "ops.paid_artifact_sla_check",
    label: "SLA nadzor plačanih poročil",
    description:
      "Preveri, ali imajo plačana naročila pripravljene PDF/DXF artefakte.",
    category: "cron",
  },
  {
    key: "billing.dunning_tick",
    queue: "billing.dunning_tick",
    label: "Opomini za neplačane naročnine",
    description:
      "Preveri zapadle naročnine in pošlje opomnike za neplačane račune.",
    category: "cron",
  },
]

export const ALLOWLISTED_ETL_JOBS: AllowlistedJobDef[] = [
  {
    key: "s51.etn_transactions_ingest",
    queue: "s51.etn_transactions_ingest",
    label: "GURS ETN transakcije",
    description:
      "Uvozi uradne tržne transakcije nepremičnin (cadastre.etn_sales).",
    category: "etl",
    envHint: "GURS_ETN_ZIP_URL",
  },
  {
    key: "s51.opn_eup_hash_guard",
    queue: "s51.opn_eup_hash_guard",
    label: "OPN EUP hash preverjanje",
    description: "Preveri spremembe poligonov OPN EUP in označi needs_review.",
    category: "etl",
  },
  {
    key: "s51.evrd_rnpd_ingest",
    queue: "s51.evrd_rnpd_ingest",
    label: "EVRD / RNPD varstveni režimi",
    description: "Osveži varstvene režime kulturne dediščine in narave.",
    category: "etl",
  },
  {
    key: "s51.deli_stavb_prostori_ingest",
    queue: "s51.deli_stavb_prostori_ingest",
    label: "Deli stavb in prostori",
    description: "Osveži podatke o delih stavb in prostorih iz GURS WFS.",
    category: "etl",
  },
  {
    key: "s51.dmr_urban_terrain",
    queue: "s51.dmr_urban_terrain",
    label: "DMR urbani teren",
    description: "Predizračuna naklon in reliefne parametre iz GURS DMR.",
    category: "etl",
  },
  {
    key: "gurs.incremental_sync",
    queue: "gurs.incremental_sync",
    label: "GURS inkrementalna sinhronizacija",
    description: "Sproži inkrementalno posodobitev katastrskih podatkov.",
    category: "etl",
  },
  {
    key: "gurs.monthly_reconcile",
    queue: "gurs.monthly_reconcile",
    label: "GURS mesečna uskladitev",
    description: "Sproži mesečno uskladitev števila vrstic in snapshota.",
    category: "etl",
  },
]

const ALL_ALLOWLISTED = new Map<string, AllowlistedJobDef>(
  [...ALLOWLISTED_CRON_JOBS, ...ALLOWLISTED_ETL_JOBS].map((j) => [j.key, j])
)

const TriggerSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["trigger_cron", "trigger_etl"]),
    jobKey: z.string().min(1).max(120),
  }),
  z.object({
    action: z.literal("retry_job"),
    jobId: z.string().min(1).max(120),
  }),
])

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json({
      cronState: [],
      jobs: [],
      summary: { pending: 0, processing: 0, retrying: 0, deadLetter: 0 },
      allowlistedCron: ALLOWLISTED_CRON_JOBS,
      allowlistedEtl: ALLOWLISTED_ETL_JOBS,
    })
  }

  const statusFilter = req.nextUrl.searchParams.get("status")?.trim() ?? "all"

  let cronRows: {
    job_key: string
    last_run_at: string | null
    next_run_at: string | null
  }[]
  let jobRows: {
    id: string
    queue: string
    dedupe_key: string | null
    attempts: number
    max_attempts: number
    last_error: string | null
    run_at: string
    locked_until: string | null
    created_at: string
    job_status: string
  }[]
  let summary = { pending: 0, processing: 0, retrying: 0, deadLetter: 0 }

  try {
    const cronRes = await sql.query<{
      job_key: string
      last_run_at: string | null
      next_run_at: string | null
    }>(
      `SELECT
         name AS job_key,
         last_run_at::text AS last_run_at,
         next_run_at::text AS next_run_at
       FROM core.cron_state
       ORDER BY name ASC
       LIMIT 50`
    )
    cronRows = cronRes.rows
  } catch (err) {
    console.error("[ops/cron] core.cron_state query failed:", err)
    cronRows = []
  }

  try {
    const [jobsRes, sumRes] = await Promise.all([
      sql.query<{
        id: string
        queue: string
        dedupe_key: string | null
        attempts: number
        max_attempts: number
        last_error: string | null
        run_at: string
        locked_until: string | null
        created_at: string
        job_status: string
      }>(
        `SELECT * FROM (
           SELECT
             id::text AS id,
             queue,
             dedupe_key,
             attempts,
             max_attempts,
             last_error,
             run_at::text AS run_at,
             locked_until::text AS locked_until,
             created_at::text AS created_at,
             CASE
               WHEN locked_until IS NOT NULL AND locked_until > now() THEN 'processing'
               WHEN attempts >= max_attempts THEN 'dead_letter'
               WHEN last_error IS NOT NULL THEN 'retrying'
               ELSE 'pending'
             END AS job_status
           FROM core.job_queue
         ) q
         WHERE ($1 = 'all' OR q.job_status = $1)
         ORDER BY
           CASE q.job_status
             WHEN 'dead_letter' THEN 0
             WHEN 'retrying' THEN 1
             WHEN 'processing' THEN 2
             ELSE 3
           END,
           q.created_at DESC
         LIMIT 60`,
        [statusFilter]
      ),
      sql.query<{
        pending: string | number
        processing: string | number
        retrying: string | number
        dead_letter: string | number
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE (locked_until IS NULL OR locked_until <= now()) AND attempts < max_attempts AND last_error IS NULL)::int AS pending,
           COUNT(*) FILTER (WHERE locked_until IS NOT NULL AND locked_until > now())::int AS processing,
           COUNT(*) FILTER (WHERE (locked_until IS NULL OR locked_until <= now()) AND attempts < max_attempts AND last_error IS NOT NULL)::int AS retrying,
           COUNT(*) FILTER (WHERE (locked_until IS NULL OR locked_until <= now()) AND attempts >= max_attempts)::int AS dead_letter
         FROM core.job_queue`
      ),
    ])
    jobRows = jobsRes.rows
    const sr = sumRes.rows[0]
    summary = {
      pending: Number(sr?.pending ?? 0),
      processing: Number(sr?.processing ?? 0),
      retrying: Number(sr?.retrying ?? 0),
      deadLetter: Number(sr?.dead_letter ?? 0),
    }
  } catch (err) {
    console.error("[ops/cron] core.job_queue query failed:", err)
    jobRows = []
  }

  return NextResponse.json({
    cronState: cronRows,
    jobs: jobRows,
    summary,
    allowlistedCron: ALLOWLISTED_CRON_JOBS,
    allowlistedEtl: ALLOWLISTED_ETL_JOBS,
    ingestConfigured: Boolean(process.env.GURS_ETN_ZIP_URL?.trim()),
  })
}

export async function POST(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const sql = getOpsSqlExecutor()
  if (!sql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP ni nastavljen." },
      { status: 503 }
    )
  }

  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return NextResponse.json({ error: "Neveljaven JSON." }, { status: 400 })
  }

  const parsed = TriggerSchema.safeParse(rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Neveljavna zahteva za zagon.", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  if (parsed.data.action === "retry_job") {
    const res = await sql.query<{ id: string; queue: string }>(
      `UPDATE core.job_queue
       SET attempts = 0,
           last_error = NULL,
           locked_until = NULL,
           run_at = now()
       WHERE id::text = $1
       RETURNING id::text AS id, queue`,
      [parsed.data.jobId]
    )
    if (res.rows.length === 0) {
      return NextResponse.json(
        { error: "Naloga ni najdena v čakalni vrsti." },
        { status: 404 }
      )
    }

    return NextResponse.json({
      ok: true,
      message: `Naloga ${res.rows[0]?.queue ?? ""} je bila ponovno dodana v vrsto.`,
    })
  }

  const actor = auth.actor ?? "operator"
  const now = new Date()
  const nowIso = now.toISOString()

  const def = ALL_ALLOWLISTED.get(parsed.data.jobKey)
  if (!def) {
    return NextResponse.json(
      { error: "Naloga ni na seznamu dovoljenih (allowlist)." },
      { status: 400 }
    )
  }

  if (def.key === "s51.etn_transactions_ingest") {
    const zipUrl = process.env.GURS_ETN_ZIP_URL?.trim()
    if (!zipUrl) {
      return NextResponse.json(
        {
          error:
            "GURS_ETN_ZIP_URL ni nastavljen. Nastavite URL v okoljskih spremenljivkah.",
        },
        { status: 400 }
      )
    }
  }

  const payload =
    def.key === "s51.etn_transactions_ingest"
      ? {
          salesUrl: process.env.GURS_ETN_ZIP_URL?.trim(),
          requestedBy: actor,
          requestedAt: nowIso,
        }
      : {
          triggeredBy: actor,
          triggeredAt: nowIso,
          source: "control-plane",
        }

  const dedupeKey = `${def.queue}:manual`
  const insertRes = await sql.query<{ id: string }>(
    `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at)
     VALUES ($1, $2, $3::jsonb, now())
     ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING id::text AS id`,
    [def.queue, dedupeKey, JSON.stringify(payload)]
  )

  const queued = insertRes.rows.length > 0

  try {
    await sql.query(
      `INSERT INTO ops.command (command_name, idempotency_key, actor_id, actor_role, payload, status, executed_at)
       VALUES ('job.trigger', $1, $2, 'Operator', $3::jsonb, 'executed', now())
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        `job-trigger:${def.key}:${String(Date.now())}`,
        actor,
        JSON.stringify({ jobKey: def.key, queue: def.queue, queued }),
      ]
    )
  } catch (err) {
    console.error("[ops/cron] audit command insert failed:", err)
  }

  return NextResponse.json(
    {
      ok: true,
      queued,
      jobKey: def.key,
      queue: def.queue,
      jobId: insertRes.rows[0]?.id ?? null,
      message: queued
        ? `Naloga »${def.label}« je bila dodana v čakalno vrsto.`
        : `Naloga »${def.label}« je že v čakalni vrsti (dedupe).`,
    },
    { status: 202 }
  )
}
