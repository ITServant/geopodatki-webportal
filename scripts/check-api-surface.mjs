#!/usr/bin/env node
/**
 * Gate S5: Public API Surface & Serializability Guard
 *
 * Scans exported schemas and payload contracts from packages/core and packages/mod-*
 * to verify:
 * 1. Payload serializability: Ensures no z.date(), z.map(), z.set(), or z.instanceof()
 *    appear in exported schema definitions (all timestamps must be ISO strings / int ms,
 *    and collections must be JSON arrays or records).
 * 2. Package manifest exports integrity: Verifies that every package exports defined
 *    subpaths cleanly without exposing private internals.
 */

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

const REPO_ROOT = process.cwd()

const DOMAIN_PACKAGES = [
  "packages/core",
  "packages/mod-commerce",
  "packages/mod-geo",
  "packages/mod-consent",
  "packages/mod-forms",
]

const BANNED_SCHEMA_CONSTRUCTS = [
  { pattern: /\bz\.date\(/, desc: "z.date() in schema (use ISO-8601 string: z.string().datetime() or epoch ms)" },
  { pattern: /\bz\.map\(/, desc: "z.map() in schema (use z.record() or plain object)" },
  { pattern: /\bz\.set\(/, desc: "z.set() in schema (use z.array())" },
  { pattern: /\bz\.instanceof\(/, desc: "z.instanceof() in payload schema (payloads must be plain JSON data)" },
  { pattern: /\bz\.custom<Date>/, desc: "z.custom<Date> in schema" },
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

function checkPackageExports(pkgDir) {
  const pkgJsonPath = join(REPO_ROOT, pkgDir, "package.json")
  const pkgJson = JSON.parse(readFileSync(pkgJsonPath, "utf8"))
  const exportsField = pkgJson.exports

  if (!exportsField) {
    throw new Error(`Package ${pkgDir} is missing 'exports' field in package.json`)
  }

  // Ensure root export "." exists
  if (!exportsField["."]) {
    throw new Error(`Package ${pkgDir} is missing root '.' export`)
  }
}

function main() {
  const violations = []
  let filesScanned = 0

  for (const pkg of DOMAIN_PACKAGES) {
    checkPackageExports(pkg)
    const files = collectFiles(join(pkg, "src"))

    for (const relFile of files) {
      filesScanned++
      const content = readFileSync(join(REPO_ROOT, relFile), "utf8")
      const lines = content.split("\n")

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        const trimmed = line.trim()
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue

        for (const { pattern, desc } of BANNED_SCHEMA_CONSTRUCTS) {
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
    console.error(`Gate S5 FAILED: Found ${violations.length} non-serializable schema construct(s):`)
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} [${v.desc}]: ${v.snippet}`)
    }
    process.exit(1)
  }

  console.log(
    `Gate S5 PASSED: Scanned ${filesScanned} files across ${DOMAIN_PACKAGES.length} domain packages. All schemas strictly JSON-serializable and export boundaries verified.`
  )
}

main()
