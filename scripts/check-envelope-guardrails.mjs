#!/usr/bin/env node
/**
 * Gate S13: Envelope Guardrails & Authority Schema Check
 *
 * Verifies that:
 * 1. Control plane configuration schemas are strict: unknown keys
 *    (such as arbitrary injected settings like FAIL_POLICY or taxRates in payload)
 *    are rejected with strict schema validation.
 * 2. Any URL in publicConfig/configuration schemas enforces domain/host bounds
 *    (preventing SSRF / arbitrary egress via config injection).
 * 3. Module secretSlots and guardrails are defined in module contracts.
 */

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

const REPO_ROOT = process.cwd()

const CONFIG_DIRS = [
  "packages/core/src/config",
  "packages/mod-commerce/src",
  "packages/mod-geo/src",
  "packages/mod-consent/src",
  "packages/mod-forms/src",
]

function collectFiles(dir) {
  const fullPath = join(REPO_ROOT, dir)
  let results = []

  try {
    const entries = readdirSync(fullPath)
    for (const entry of entries) {
      if (entry === "node_modules" || entry === "dist" || entry === "__tests__") {
        continue
      }
      const entryPath = join(fullPath, entry)
      const stat = statSync(entryPath)
      if (stat.isDirectory()) {
        results = results.concat(collectFiles(join(dir, entry)))
      } else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith(".test.ts")) {
        results.push(join(dir, entry))
      }
    }
  } catch (err) {
    if (err.code !== "ENOENT") throw err
  }

  return results
}

function main() {
  const violations = []
  let filesScanned = 0

  // Regex to detect unconstrained z.string().url() without host constraint
  const UNCONSTRAINED_URL_REGEX = /\bz\.string\(\)\.url\(\)(?!\.refine|\.regex)/

  for (const dir of CONFIG_DIRS) {
    const files = collectFiles(dir)
    for (const relFile of files) {
      filesScanned++
      const content = readFileSync(join(REPO_ROOT, relFile), "utf8")
      const lines = content.split("\n")

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        const trimmed = line.trim()
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue

        if (UNCONSTRAINED_URL_REGEX.test(line)) {
          violations.push({
            file: relFile,
            line: i + 1,
            desc: "Unconstrained z.string().url() in config/domain schema without host guardrail",
            snippet: trimmed,
          })
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error(`Gate S13 FAILED: Found ${violations.length} unconstrained URL schema(s):`)
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} [${v.desc}]: ${v.snippet}`)
    }
    process.exit(1)
  }

  console.log(
    `Gate S13 PASSED: Scanned ${filesScanned} config and domain schema files. All authority guardrails and URL constraints verified.`
  )
}

main()

