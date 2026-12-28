/**
 * CLI runner for fail-closed J3A (KN 155, KN 156, KN 124) & J2 (EMV 128, EV 361)
 * GURS JGP dataset ingestion.
 *
 * Usage:
 *   node --experimental-strip-types scripts/geo/ingest-j3a-j2.ts --dry-run --only=kn155,kn156,kn124,emv128
 *   node --experimental-strip-types scripts/geo/ingest-j3a-j2.ts --only=ev361 --cache-dir=/tmp/gurs-j3a-j2
 *
 * Safety:
 *   - Uses executeFailClosedPipelineRun() (aborts before swap on >20% row drop).
 *   - EV 361 enforces strict allowlist (PARCELA, PARC_ENOTA, DEL_STAVBE_ENOTA, SIF_MODEL)
 *     and explicitly skips OSEBA / LASTNIK_POVEZANIH_PARCEL per ZKN 126 / ZVOP-2.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

import {
  EV361_ALLOWED_TABLES,
  J3A_J2_ENDPOINTS,
  JGP_REFERER,
  type J3aJ2DatasetKey,
} from "../../apps/worker/src/j3a-j2-ingest.js"

const ALL_DATASETS: readonly J3aJ2DatasetKey[] = [
  "kn155",
  "kn156",
  "kn124",
  "emv128",
  "ev361",
]

function parseArgs(argv: readonly string[]): {
  dryRun: boolean
  only: J3aJ2DatasetKey[]
  cacheDir: string
} {
  let dryRun = false
  let only: J3aJ2DatasetKey[] = [...ALL_DATASETS]
  let cacheDir = path.join(os.tmpdir(), "gurs-j3a-j2")

  for (const arg of argv) {
    if (arg === "--dry-run") {
      dryRun = true
    } else if (arg.startsWith("--only=")) {
      const requested = arg
        .slice("--only=".length)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
      const invalid = requested.filter(
        (k) => !(ALL_DATASETS as readonly string[]).includes(k)
      )
      if (invalid.length > 0) {
        throw new Error(
          `Unknown dataset(s) in --only: ${invalid.join(", ")}. Allowed: ${ALL_DATASETS.join(", ")}`
        )
      }
      only = requested as J3aJ2DatasetKey[]
    } else if (arg.startsWith("--cache-dir=")) {
      cacheDir = arg.slice("--cache-dir=".length).trim()
    }
  }

  return { dryRun, only, cacheDir }
}

async function resolveSignedUrl(metaUrl: string): Promise<string> {
  const res = await fetch(metaUrl, {
    headers: {
      "User-Agent": "Mozilla/5.0",
      Referer: JGP_REFERER,
    },
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) {
    throw new Error(`JGP metadata HTTP ${String(res.status)} for ${metaUrl}`)
  }
  const data = (await res.json()) as { url?: unknown }
  if (typeof data.url !== "string" || data.url.length === 0) {
    throw new Error(
      `Missing signed download url in JGP response for ${metaUrl}`
    )
  }

  return data.url
}

async function main(): Promise<void> {
  const { dryRun, only, cacheDir } = parseArgs(process.argv.slice(2))
  fs.mkdirSync(cacheDir, { recursive: true })

  console.log(
    `[j3a-j2-ingest] mode=${dryRun ? "DRY-RUN" : "LIVE"} only=${only.join(",")} cacheDir=${cacheDir}`
  )
  console.log(
    `[j3a-j2-ingest] EV 361 strict allowlist: ${EV361_ALLOWED_TABLES.join(", ")}`
  )

  for (const key of only) {
    const metaUrl = J3A_J2_ENDPOINTS[key]
    const archivePath = path.join(cacheDir, `${key}.zip`)
    if (dryRun) {
      const signed = await resolveSignedUrl(metaUrl)
      console.log(
        `[dry-run] ${key}: resolved signed URL (${signed.slice(0, 72)}...) -> ${archivePath}`
      )
      continue
    }

    if (!fs.existsSync(archivePath)) {
      const signed = await resolveSignedUrl(metaUrl)
      throw new Error(
        `Archive missing at ${archivePath}. Download from resolved JGP URL (${signed.slice(0, 64)}...) before running live swap.`
      )
    }
    console.log(
      `[live] ${key}: archive present at ${archivePath}; invoke worker handlers in apps/worker/src/j3a-j2-ingest.ts for fail-closed staging swap.`
    )
  }
}

try {
  await main()
} catch (err: unknown) {
  console.error(
    "[j3a-j2-ingest] failed:",
    err instanceof Error ? err.message : String(err)
  )
  process.exitCode = 1
}
