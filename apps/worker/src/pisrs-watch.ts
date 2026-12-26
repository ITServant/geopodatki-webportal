import { createHash } from "node:crypto"

import type { SqlExecutor } from "@itservant/core/worker"

const DEFAULT_PISRS_API_URL =
  "https://pisrs.si/extapi/predpis/register-predpisov/seznam"

export interface PisrsWatchResult {
  rulesSha256: string
  pisrsCheckedAt: string
  diffDetected: boolean
  diffSummary: string
}

interface RegimeDigestRow {
  id: string
  act: string
  article: string
  status: string
  cutoff_date: string
  effective_from: string | null
  repealed_at: string | null
  reviewed_by: string | null
}

interface VerificationLogRow {
  pisrs_diff_summary: string | null
  pisrs_checked_at: string | null
}

export async function runPisrsWatchdog(input: {
  geoSql: SqlExecutor
  pisrsApiUrl?: string
  fetchFn?: typeof fetch
  now?: Date
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void
    warn: (msg: string, meta?: Record<string, unknown>) => void
  }
}): Promise<PisrsWatchResult> {
  const now = input.now ?? new Date()
  const fetchImpl = input.fetchFn ?? fetch
  const apiUrl =
    input.pisrsApiUrl?.trim() ||
    process.env.PISRS_API_URL?.trim() ||
    DEFAULT_PISRS_API_URL

  const regimeRows = await input.geoSql<RegimeDigestRow>(
    `SELECT id, act, article, status, cutoff_date::text AS cutoff_date,
            effective_from::text AS effective_from,
            repealed_at::text AS repealed_at,
            reviewed_by
     FROM cadastre_meta.legalization_regime
     ORDER BY id ASC`
  )

  const rulesSha256 = createHash("sha256")
    .update(JSON.stringify(regimeRows), "utf8")
    .digest("hex")

  const apiToken = process.env.PISRS_API_TOKEN?.trim() || ""

  let remoteVersionTag = "unknown"
  let remoteTitle = "Gradbeni zakon (GZ-1)"
  let fetchError: string | null = null
  let skippedNoToken = false

  if (!apiToken && !input.fetchFn) {
    skippedNoToken = true
  } else {
    try {
      const headers: Record<string, string> = {
        accept: "application/json",
        "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
      }
      if (apiToken) {
        headers.authorization = `Bearer ${apiToken}`
      }
      const res = await fetchImpl(apiUrl, {
        headers,
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) {
        fetchError = `PISRS HTTP ${String(res.status)}`
      } else {
        const payload = (await res.json()) as {
          id?: string
          naziv?: string
          datumSpremembe?: string
          datumZadnjeSpremembe?: string
          veljavnost?: string
          status?: string
        }
        remoteTitle = payload.naziv?.trim() || remoteTitle
        const remoteUpdatedAt =
          payload.datumZadnjeSpremembe?.trim() ||
          payload.datumSpremembe?.trim() ||
          ""
        remoteVersionTag = `${payload.id ?? "ZAKO8244"}:${remoteUpdatedAt || "none"}:${payload.veljavnost ?? payload.status ?? "active"}`
      }
    } catch (err) {
      fetchError = err instanceof Error ? err.message : String(err)
    }
  }

  const prevLogs = await input.geoSql<VerificationLogRow>(
    `SELECT pisrs_diff_summary, pisrs_checked_at::text AS pisrs_checked_at
     FROM cadastre_meta.legalization_verification_log
     WHERE pisrs_checked_at IS NOT NULL
     ORDER BY pisrs_checked_at DESC
     LIMIT 1`
  )

  const prevSummary = prevLogs[0]?.pisrs_diff_summary ?? ""
  let diffDetected = false
  let diffSummary: string

  if (skippedNoToken) {
    diffSummary =
      "PISRS extapi preskočen: PISRS_API_TOKEN še ni nastavljen (zahtevek pri SVZ: https://pisrs.si/swagger)"
  } else if (fetchError) {
    diffSummary = `PISRS check failed: ${fetchError}`
  } else if (
    prevSummary &&
    !prevSummary.includes(remoteVersionTag) &&
    !prevSummary.startsWith("PISRS check failed") &&
    !prevSummary.startsWith("PISRS extapi preskočen")
  ) {
    diffDetected = true
    diffSummary = `SPREMEMBA ZAKONODAJE: ${remoteTitle} (${remoteVersionTag})`
  } else {
    diffSummary = `Brez sprememb: ${remoteTitle} (${remoteVersionTag})`
  }

  await input.geoSql(
    `INSERT INTO cadastre_meta.legalization_verification_log (
       rules_sha256, pisrs_checked_at, pisrs_diff_summary
     )
     VALUES ($1, $2::timestamptz, $3)`,
    [rulesSha256, now.toISOString(), diffSummary]
  )

  if (diffDetected) {
    input.logger?.warn("PISRS legislative update detected", {
      rulesSha256,
      diffSummary,
    })
  } else {
    input.logger?.info("Completed weekly PISRS legislative watch", {
      rulesSha256,
      diffSummary,
    })
  }

  return {
    rulesSha256,
    pisrsCheckedAt: now.toISOString(),
    diffDetected,
    diffSummary,
  }
}
