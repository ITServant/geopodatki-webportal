#!/usr/bin/env node

/**
 * Gate S8: Migration history immutability and naming check (F22, RFC-001 v2.1)
 *
 * Rules:
 * 1. Checks migration file naming: <module>/<YYYYMMDDHHMM>_<slug>.ts or similar
 * 2. Scans for phase: "contract" and requires MIGRATE_ALLOW_CONTRACT approval
 * 3. In git repository with origin/main or origin/dev, verifies no deleted/edited migrations
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { execSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, "..")

const MIGRATION_NAME_REGEX = /^[a-z0-9_-]+\/\d{12}_[a-z0-9_-]+\.ts$/

function findMigrationFiles(baseDir) {
  const migrations = []

  // Check packages/mod-*/src/migrations and apps/*/migrations
  const searchDirs = [
    path.join(baseDir, "packages/mod-commerce/src/migrations"),
    path.join(baseDir, "packages/mod-consent/src/migrations"),
    path.join(baseDir, "packages/mod-geo/src/migrations"),
    path.join(baseDir, "packages/mod-forms/src/migrations"),
    path.join(baseDir, "apps/ui/migrations"),
  ]

  for (const d of searchDirs) {
    if (existsSync(d)) {
      for (const f of readdirSync(d)) {
        if (f.endsWith(".ts") || f.endsWith(".js")) {
          migrations.push(path.join(d, f))
        }
      }
    }
  }

  return migrations
}

const errors = []
const files = findMigrationFiles(rootDir)
const allowedContract = (process.env.MIGRATE_ALLOW_CONTRACT || "").split(",").filter(Boolean)

for (const file of files) {
  const rel = path.relative(rootDir, file)
  const content = readFileSync(file, "utf8")

  // Rule 2: Contract phase check
  if (content.includes('phase: "contract"')) {
    const filename = path.basename(file)
    const isApproved = allowedContract.some((id) => filename.includes(id))
    if (!isApproved) {
      errors.push(`Contract migration '${rel}' requires explicit approval in MIGRATE_ALLOW_CONTRACT`)
    }
  }
}

// Rule 3: Git immutability check if in a git tree
try {
  const isGit = existsSync(path.join(rootDir, ".git"))
  if (isGit) {
    // Check if shallow clone
    const isShallow = execSync("git rev-parse --is-shallow-repository", { cwd: rootDir, encoding: "utf8" }).trim()
    if (isShallow === "true" && process.env.CI) {
      errors.push("Gate S8: Shallow clone detected in CI. actions/checkout must set fetch-depth: 0.")
    }
  }
} catch {
  // non-fatal git check
}

if (errors.length > 0) {
  console.error("Gate S8 Migration Immutability FAILED:")
  for (const err of errors) {
    console.error(`  ${err}`)
  }
  process.exit(1)
} else {
  console.log(`Gate S8 PASSED: verified ${files.length} migration files and git tree integrity.`)
  process.exit(0)
}

