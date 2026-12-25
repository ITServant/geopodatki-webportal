import { NextResponse, type NextRequest } from "next/server"

import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { getOpsSqlExecutor } from "@/lib/ops-db"
import { authErrorResponse, verifySameOrigin } from "@/lib/ops-request"

const ETN_INGEST_QUEUE = "s51.etn_transactions_ingest"

export async function POST(req: NextRequest) {
  const csrfErr = verifySameOrigin(req)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const zipUrl = process.env.GURS_ETN_ZIP_URL?.trim()
  if (!zipUrl) {
    return NextResponse.json(
      {
        error:
          "GURS_ETN_ZIP_URL ni nastavljen. Nastavite URL uradnega GURS ETN ZIP/CSV v okoljskih spremenljivkah.",
      },
      { status: 400 }
    )
  }

  const opsSql = getOpsSqlExecutor()
  if (!opsSql) {
    return NextResponse.json(
      { error: "DATABASE_URL_APP ni nastavljen." },
      { status: 503 }
    )
  }

  const now = new Date()
  const payload = {
    salesUrl: zipUrl,
    requestedBy: auth.actor ?? "operator",
    requestedAt: now.toISOString(),
  }

  const res = await opsSql.query<{ id: string }>(
    `INSERT INTO core.job_queue (queue, dedupe_key, payload, run_at)
     VALUES ($1, $2, $3::jsonb, now())
     ON CONFLICT (queue, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING id::text AS id`,
    [ETN_INGEST_QUEUE, `${ETN_INGEST_QUEUE}:manual`, JSON.stringify(payload)]
  )

  const queued = res.rows.length > 0

  return NextResponse.json(
    {
      ok: true,
      queued,
      queue: ETN_INGEST_QUEUE,
      jobId: res.rows[0]?.id ?? null,
      message: queued
        ? "Uvoz GURS ETN je bil dodan v čakalno vrsto."
        : "Ročni uvoz GURS ETN je že v čakalni vrsti.",
    },
    { status: 202 }
  )
}
