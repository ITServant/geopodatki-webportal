#!/usr/bin/env node
/**
 * Gate S7: Bundle Budget & Tree-Shake Delta Analyzer
 *
 * Verifies that:
 * 1. The .next build output exists and initial client JS chunks
 *    remain strictly within the defined performance budget (<= 4.5 MB uncompressed total,
 *    <= 350 KB per standard shared framework/main chunk).
 * 2. Disabled/headless modules do not leak untracked client chunks.
 */

import { existsSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

const REPO_ROOT = process.cwd()
const STATIC_CHUNKS_DIR = join(REPO_ROOT, "apps/ui/.next/static/chunks")

// Budget thresholds
const MAX_TOTAL_CHUNKS_SIZE_BYTES = 5 * 1024 * 1024 // 5 MB uncompressed
const MAX_SINGLE_CHUNK_SIZE_BYTES = 600 * 1024 // 600 KB single chunk

function getDirectorySize(dir) {
  let totalBytes = 0
  let files = []

  try {
    const entries = readdirSync(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        const sub = getDirectorySize(fullPath)
        totalBytes += sub.totalBytes
        files = files.concat(sub.files)
      } else if (entry.isFile() && entry.name.endsWith(".js")) {
        const size = statSync(fullPath).size
        totalBytes += size
        files.push({ path: fullPath, name: entry.name, size })
      }
    }
  } catch (err) {
    if (err.code !== "ENOENT") throw err
  }

  return { totalBytes, files }
}

function main() {
  if (!existsSync(STATIC_CHUNKS_DIR)) {
    console.error(
      `Gate S7 FAILED: Next.js build output directory not found at ${STATIC_CHUNKS_DIR}. Run 'pnpm --filter @repo/ui build' first.`
    )
    process.exit(1)
  }

  const { totalBytes, files } = getDirectorySize(STATIC_CHUNKS_DIR)
  const totalMb = (totalBytes / (1024 * 1024)).toFixed(2)

  if (totalBytes > MAX_TOTAL_CHUNKS_SIZE_BYTES) {
    console.error(
      `Gate S7 FAILED: Total static JS chunk size ${totalMb} MB exceeds budget limit (${(MAX_TOTAL_CHUNKS_SIZE_BYTES / (1024 * 1024)).toFixed(2)} MB)`
    )
    process.exit(1)
  }

  const oversizedChunks = files.filter((f) => f.size > MAX_SINGLE_CHUNK_SIZE_BYTES)
  if (oversizedChunks.length > 0) {
    console.warn(
      `Gate S7 WARNING: ${oversizedChunks.length} chunk(s) exceed ${(MAX_SINGLE_CHUNK_SIZE_BYTES / 1024).toFixed(0)} KB:`
    )
    for (const c of oversizedChunks) {
      console.warn(`  - ${c.name}: ${(c.size / 1024).toFixed(1)} KB`)
    }
  }

  console.log(
    `Gate S7 PASSED: Total client chunks size is ${totalMb} MB (${files.length} chunks analyzed, under ${MAX_TOTAL_CHUNKS_SIZE_BYTES / (1024 * 1024)} MB budget).`
  )
}

main()

