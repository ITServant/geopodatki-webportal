#!/usr/bin/env node
/**
 * Gate S3: No Environment in Packages
 *
 * Verifies that domain packages (packages/mod-*) and packages/core
 * do not directly read environment variables (process.env, import.meta.env, etc.),
 * enforcing dependency inversion and configuration resolution through
 * the signed envelope and core config resolver.
 *
 * Allow-listed exceptions:
 *  - packages/core/src/secrets/resolver.ts
 *  - packages/core/src/config/loader.ts
 */

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"

const REPO_ROOT = process.cwd()

const TARGET_DIRS = [
  "packages/core/src",
  "packages/mod-commerce/src",
  "packages/mod-geo/src",
  "packages/mod-consent/src",
  "packages/mod-forms/src",
]

const ALLOW_LIST = new Set([
  "packages/core/src/secrets/resolver.ts",
  "packages/core/src/config/loader.ts",
])

// Disallowed patterns:
// 1. process.env or process["env"] or process['env']
// 2. import.meta.env
// 3. Deno.env
// 4. globalThis.process
// 5. Destructuring: const { env } = process
const FORBIDDEN_PATTERNS = [
  { pattern: /\bprocess\.env\b/, desc: "Direct process.env access" },
  { pattern: /\bprocess\[["']env["']\]/, desc: "Computed process['env'] access" },
  { pattern: /\bimport\.meta\.env\b/, desc: "import.meta.env access" },
  { pattern: /\bDeno\.env\b/, desc: "Deno.env access" },
  { pattern: /\bglobalThis\.process\b/, desc: "globalThis.process escape" },
  { pattern: /\{\s*env\s*\}\s*=\s*process\b/, desc: "Destructuring process.env" },
]

function collectFiles(dir) {
  const fullPath = join(REPO_ROOT, dir)
  let results = []

  try {
    const entries = readdirSync(fullPath)
    for (const entry of entries) {
      if (entry === "node_modules" || entry === "dist" || entry.startsWith(".")) {
        continue
      }
      const entryPath = join(fullPath, entry)
      const stat = statSync(entryPath)
      if (stat.isDirectory()) {
        results = results.concat(collectFiles(join(dir, entry)))
      } else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry)) {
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
  let scannedCount = 0

  for (const targetDir of TARGET_DIRS) {
    const files = collectFiles(targetDir)
    for (const relFile of files) {
      if (ALLOW_LIST.has(relFile)) {
        continue
      }

      scannedCount++
      const content = readFileSync(join(REPO_ROOT, relFile), "utf8")
      const lines = content.split("\n")

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        // Skip comment lines
        const trimmed = line.trim()
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) {
          continue
        }

        for (const { pattern, desc } of FORBIDDEN_PATTERNS) {
          if (pattern.test(line)) {
            violations.push({
              file: relFile,
              line: i + 1,
              desc,
              snippet: trimmed,
            })
          }
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error(`Gate S3 FAILED: Found ${violations.length} environment access violation(s) in packages:`)
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} [${v.desc}]: ${v.snippet}`)
    }
    process.exit(1)
  }

  console.log(`Gate S3 PASSED: Scanned ${scannedCount} files across core and modules. Zero environment leaks detected.`)
}

main()

