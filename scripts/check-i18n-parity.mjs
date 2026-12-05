#!/usr/bin/env node
/**
 * Gate S6: i18n Catalogue Parity Check
 *
 * Enforces strict key parity across the canonical supported locales:
 * Primary: sl (Slovenian, default root)
 * Secondary: en (English), de (German)
 *
 * Fails if any required locale is missing, any unapproved locale exists,
 * or if there are missing or orphan keys between the catalogues.
 */

import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const LOCALES_DIR = join(process.cwd(), "apps/ui/locales")
const REQUIRED_LOCALES = ["sl.json", "en.json", "de.json"]
const BASE_LOCALE = "sl.json"

function flattenKeys(obj, prefix = "") {
  let keys = []
  for (const [key, val] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key
    if (val !== null && typeof val === "object" && !Array.isArray(val)) {
      keys = keys.concat(flattenKeys(val, fullKey))
    } else {
      keys.push(fullKey)
    }
  }
  return keys
}

function main() {
  const existingFiles = readdirSync(LOCALES_DIR).filter((f) => f.endsWith(".json"))

  // Assert only allowed locales exist
  const extraFiles = existingFiles.filter((f) => !REQUIRED_LOCALES.includes(f))
  if (extraFiles.length > 0) {
    console.error(
      `Gate S6 FAILED: Found unapproved locale file(s) in locales directory: ${extraFiles.join(", ")}. Only ${REQUIRED_LOCALES.join(", ")} are permitted.`
    )
    process.exit(1)
  }

  // Assert all required locales exist
  const missingFiles = REQUIRED_LOCALES.filter((f) => !existingFiles.includes(f))
  if (missingFiles.length > 0) {
    console.error(
      `Gate S6 FAILED: Missing required locale file(s): ${missingFiles.join(", ")}.`
    )
    process.exit(1)
  }

  const baseFile = join(LOCALES_DIR, BASE_LOCALE)
  const baseContent = JSON.parse(readFileSync(baseFile, "utf8"))
  const baseKeys = new Set(flattenKeys(baseContent))

  const otherFiles = REQUIRED_LOCALES.filter((f) => f !== BASE_LOCALE)
  let hasError = false

  for (const file of otherFiles) {
    const fullPath = join(LOCALES_DIR, file)
    const content = JSON.parse(readFileSync(fullPath, "utf8"))
    const keys = new Set(flattenKeys(content))

    const missing = [...baseKeys].filter((k) => !keys.has(k))
    const orphan = [...keys].filter((k) => !baseKeys.has(k))

    if (missing.length > 0) {
      console.error(
        `Gate S6 FAILED: [${file}] missing ${missing.length} key(s) compared to ${BASE_LOCALE}:`
      )
      for (const k of missing.slice(0, 10)) {
        console.error(`  - missing: ${k}`)
      }
      if (missing.length > 10) console.error(`  ... and ${missing.length - 10} more`)
      hasError = true
    }

    if (orphan.length > 0) {
      console.error(
        `Gate S6 FAILED: [${file}] has ${orphan.length} orphan key(s) not in ${BASE_LOCALE}:`
      )
      for (const k of orphan.slice(0, 10)) {
        console.error(`  - orphan: ${k}`)
      }
      if (orphan.length > 10) console.error(`  ... and ${orphan.length - 10} more`)
      hasError = true
    }
  }

  if (hasError) {
    process.exit(1)
  }

  console.log(
    `Gate S6 PASSED: Verified 100% parity across supported locales ['sl', 'en', 'de'] (${baseKeys.size} keys).`
  )
}

main()
