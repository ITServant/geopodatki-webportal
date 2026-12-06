#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const KERNEL_SCHEMAS = [
  "mod_commerce",
  "mod_crm",
  "mod_consent",
  "mod_forms",
  "mod_geo",
  "mod_rental",
  "mod_reservations",
  "mod_telemetry",
]

const SCAN_ROOTS = [
  "apps",
  "packages/mod-ops",
  "packages/mod-cadastre",
  "packages/mod-accounting-minimax",
  "packages/db",
]
const KERNEL_DDL_RE = new RegExp(
  String.raw`\b(?:ALTER|DROP|CREATE|TRUNCATE)\s+(?:TABLE|INDEX|VIEW|TRIGGER|SCHEMA)\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?["']?(?:${KERNEL_SCHEMAS.join("|")})\b`,
  "i"
)

function walkSqlFiles(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const name of entries) {
    if (["node_modules", ".next", "dist"].includes(name)) continue
    const full = path.join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkSqlFiles(full, out)
    } else if (name.endsWith(".sql")) {
      out.push(full)
    }
  }

  return out
}

const violations: string[] = []
for (const rel of SCAN_ROOTS) {
  for (const file of walkSqlFiles(path.join(ROOT, rel))) {
    const content = readFileSync(file, "utf8")
    for (const [idx, line] of content.split("\n").entries()) {
      if (KERNEL_DDL_RE.test(line)) {
        violations.push(`${file}:${idx + 1}: ${line.trim()}`)
      }
    }
  }
}

if (violations.length > 0) {
  console.error("FAIL: Application SQL touches kernel-owned schemas/tables:")
  for (const v of violations) console.error(`  - ${v}`)
  process.exit(1)
}

process.stdout.write(
  "OK: No application SQL/DDL alters kernel-owned schemas.\n"
)
