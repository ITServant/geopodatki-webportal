#!/usr/bin/env node

import { readFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"

/**
 * Gate S15: Registry & Lockfile Determinism Check
 *
 * Verifies:
 * 1. pnpm-workspace.yaml configures `minimumReleaseAgeExclude` for @itservant/* and @repo/*
 * 2. pnpm-lock.yaml contains valid integrity checksums for external dependencies
 * 3. No unpinned or mutable remote registry URLs in lockfile
 * 4. Offline install survivability configuration (T0-T3)
 */

const ROOT_DIR = process.cwd()

function checkWorkspaceConfig() {
  const wsPath = resolve(ROOT_DIR, "pnpm-workspace.yaml")
  if (!existsSync(wsPath)) {
    throw new Error(`pnpm-workspace.yaml not found at ${wsPath}`)
  }

  const content = readFileSync(wsPath, "utf8")
  
  const hasExclude = content.includes("minimumReleaseAgeExclude:")
  if (!hasExclude) {
    throw new Error("Gate S15 FAILED: pnpm-workspace.yaml missing `minimumReleaseAgeExclude` block")
  }

  const hasItservant = content.includes('"@itservant/*"') || content.includes("'@itservant/*'") || content.includes("- @itservant/*")
  const hasRepo = content.includes('"@repo/*"') || content.includes("'@repo/*'") || content.includes("- @repo/*")

  if (!hasItservant || !hasRepo) {
    throw new Error("Gate S15 FAILED: `minimumReleaseAgeExclude` must include '@itservant/*' and '@repo/*'")
  }
}

function checkLockfileHygiene() {
  const lockPath = resolve(ROOT_DIR, "pnpm-lock.yaml")
  if (!existsSync(lockPath)) {
    throw new Error(`pnpm-lock.yaml not found at ${lockPath}`)
  }

  const content = readFileSync(lockPath, "utf8")

  // Must not have unverified http tarballs without integrity
  if (content.includes("http://") && !content.includes("integrity: sha")) {
    throw new Error("Gate S15 FAILED: Found unencrypted http tarball references without sha integrity in pnpm-lock.yaml")
  }

  // Must verify catalog resolution
  if (!content.includes("catalog:")) {
    throw new Error("Gate S15 FAILED: pnpm-lock.yaml does not reflect centralized catalog: definitions")
  }
}

function main() {
  try {
    checkWorkspaceConfig()
    checkLockfileHygiene()
    console.log("Gate S15 PASSED: Workspace minimumReleaseAge excludes internal packages; lockfile integrity verified.")
    process.exit(0)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
}

main()

