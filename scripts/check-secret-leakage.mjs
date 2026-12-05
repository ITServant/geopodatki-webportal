#!/usr/bin/env node
/**
 * Gate P2-002: Secret Leakage & Client-Bundle Scan
 *
 * Scans build output (.next/static or client bundles) asserting that zero
 * secret patterns, API secrets, private keys, or secret slot values are leaked
 * into client-side code (RFC §4.3, F16).
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

const REPO_ROOT = process.cwd()
const STATIC_DIRS = [
  "apps/ui/.next/static",
  "apps/ui/public",
]

const FORBIDDEN_SECRET_PATTERNS = [
  { pattern: /-----BEGIN\s+(RSA\s+)?PRIVATE\s+KEY-----/, name: "Private Key PEM" },
  { pattern: /\bsk_live_[0-9a-zA-Z]{24,}\b/, name: "Stripe Live Secret Key" },
  { pattern: /\brk_live_[0-9a-zA-Z]{24,}\b/, name: "Stripe Live Restricted Key" },
  { pattern: /\bpostgres(ql)?:\/\/[^:]+:[^@]+@/, name: "Database Connection URI with credentials" },
  { pattern: /\bSTRIPE_SECRET_KEY\s*=\s*['"][^'"]+['"]/, name: "Hardcoded STRIPE_SECRET_KEY" },
  { pattern: /\bMETA_CAPI_TOKEN\s*=\s*['"][^'"]+['"]/, name: "Hardcoded META_CAPI_TOKEN" },
  { pattern: /\bSTRAPI_ADMIN_JWT_SECRET\s*=\s*['"][^'"]+['"]/, name: "Hardcoded STRAPI_ADMIN_JWT_SECRET" },
]

function collectFiles(dir) {
  const fullPath = join(REPO_ROOT, dir)
  if (!existsSync(fullPath)) return []

  let results = []
  const entries = readdirSync(fullPath)
  for (const entry of entries) {
    const entryPath = join(fullPath, entry)
    const stat = statSync(entryPath)
    if (stat.isDirectory()) {
      results = results.concat(collectFiles(join(dir, entry)))
    } else if (/\.(js|json|html|txt)$/.test(entry) && !entry.endsWith(".map")) {
      results.push(join(dir, entry))
    }
  }

  return results
}

function main() {
  const leaks = []
  let filesScanned = 0

  for (const dir of STATIC_DIRS) {
    const files = collectFiles(dir)
    for (const relPath of files) {
      filesScanned++
      const content = readFileSync(join(REPO_ROOT, relPath), "utf8")
      for (const { pattern, name } of FORBIDDEN_SECRET_PATTERNS) {
        if (pattern.test(content)) {
          leaks.push({ file: relPath, violation: name })
        }
      }
    }
  }

  if (leaks.length > 0) {
    console.error("FAILED Gate P2-002: Secret leakage detected in client static assets!")
    for (const leak of leaks) {
      console.error(` - [${leak.violation}] in ${leak.file}`)
    }
    process.exit(1)
  }

  console.log(`Gate P2-002 PASSED: Scanned ${filesScanned} static assets/chunks. Zero secret leaks detected.`)
}

main()
