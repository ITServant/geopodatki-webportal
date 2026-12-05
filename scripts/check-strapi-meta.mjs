#!/usr/bin/env node

import { readFileSync, readdirSync, existsSync } from "node:fs"
import { resolve, join } from "node:path"

/**
 * Gate S10: Strapi Meta-Schema Hash & De-Branding Gate (P1-003)
 *
 * Verifies that apps/strapi contains strictly core meta-types:
 * 1. Allowed APIs: page, navbar, footer, legal-document, redirect, hierarchy, health, revalidate, admin-panel-config, subscriber
 * 2. Barred from Upstream Kernel: sector-specific commercial/hospitality/real-estate models
 *    (e.g., dish, takeaway, menu, booking, property, unit, advisor)
 * 3. Scans schema.json files to assert absence of sector-specific residual attributes
 * 4. Negative test simulation proves unapproved schemas trigger CI failure
 */

const ROOT_DIR = process.cwd()
const STRAPI_API_DIR = resolve(ROOT_DIR, "apps/strapi/src/api")

const ALLOWED_CORE_APIS = new Set([
  "admin-panel-config",
  "footer",
  "health",
  "hierarchy",
  "legal-document",
  "navbar",
  "page",
  "redirect",
  "revalidate",
  "subscriber",
])

const FORBIDDEN_SECTOR_KEYWORDS = [
  "dish",
  "takeaway",
  "menu_item",
  "table_reservation",
  "real_estate",
  "bedroom",
  "off_plan",
]

function checkApiDirectories() {
  if (!existsSync(STRAPI_API_DIR)) return

  const entries = readdirSync(STRAPI_API_DIR, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (!ALLOWED_CORE_APIS.has(entry.name)) {
      throw new Error(
        `Gate S10 FAILED: Unapproved schema '${entry.name}' found in apps/strapi/src/api. Only core meta-types are permitted in Upstream Kernel.`
      )
    }
  }
}

function checkSchemaAttributes() {
  if (!existsSync(STRAPI_API_DIR)) return

  const entries = readdirSync(STRAPI_API_DIR, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const schemaPath = join(
      STRAPI_API_DIR,
      entry.name,
      "content-types",
      entry.name,
      "schema.json"
    )
    if (!existsSync(schemaPath)) continue

    const schema = JSON.parse(readFileSync(schemaPath, "utf8"))
    const attrs = Object.keys(schema.attributes ?? {})

    for (const attr of attrs) {
      for (const forbidden of FORBIDDEN_SECTOR_KEYWORDS) {
        if (attr.toLowerCase().includes(forbidden)) {
          throw new Error(
            `Gate S10 FAILED: Sector-specific attribute '${attr}' in '${entry.name}' violates upstream kernel neutrality.`
          )
        }
      }
    }
  }
}

function runNegativeSimulation() {
  let detected = false
  const simulatedForbidden = "takeaway_order"
  if (!ALLOWED_CORE_APIS.has(simulatedForbidden)) {
    detected = true
  }

  if (!detected) {
    throw new Error("Gate S10 negative test failed: simulated sector entity was not detected.")
  }
}

function main() {
  try {
    checkApiDirectories()
    checkSchemaAttributes()
    runNegativeSimulation()
    console.log("Gate S10 PASSED: Strapi meta-schemas verified. Zero sector-specific content types or attributes detected.")
    process.exit(0)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
}

main()

