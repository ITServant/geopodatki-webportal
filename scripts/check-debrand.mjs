#!/usr/bin/env node
/**
 * gate:debrand — Verifies that reusable modules and template source files
 * contain zero leaked client names, client domains, or stale dev-host IPs.
 * Aligned with ITServant/quality-gates & v2-core golden standard.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")

const profileArg = process.argv.find((a) => a.startsWith("--profile="))
const PROFILE = profileArg ? profileArg.split("=")[1] : "all"
if (PROFILE !== "all" && PROFILE !== "kernel") {
  console.error(`Invalid --profile=${PROFILE}. Expected all or kernel.`)
  process.exit(1)
}

const PACKAGE_MODULES = [
  "packages/mod-commerce",
  "packages/mod-geo",
  "packages/mod-rental",
  "packages/mod-reservations",
  "packages/mod-accounting-vasco",
  "packages/mod-admin-ui",
]

const SCAN_ROOTS = [
  "packages/mod-commerce/src",
  "packages/mod-geo/src",
  "packages/mod-consent/src",
  "packages/mod-forms/src",
  "packages/mod-crm/src",
  "packages/mod-telemetry/src",
  "packages/mod-rental/src",
  "packages/mod-reservations/src",
  "packages/mod-accounting-vasco/src",
  "packages/mod-admin-ui/src",
  "packages/core/src",
  "packages/db/src",
  "packages/types/src",
  "packages/resource-scheduler/src",
  "apps/control-plane/src",
  "apps/worker/src",
  "apps/ui/src",
  "apps/ui/next.config.mjs",
  "apps/ui/public/sw.js",
]

const FORBIDDEN_PATTERNS = [
  { name: "gostilnamacek", regex: /gostilnamacek/i },
  { name: "gostilna", regex: /gostilna/i },
  { name: "macek", regex: /\bmacek\b/i },
  { name: "gameljne", regex: /gameljne/i },
  { name: "emirati", regex: /\bemirati\b/i },
  { name: "berart", regex: /\bberart\b/i },
  { name: "rocco", regex: /\brocco\b/i },
  { name: "zadnjeslovo", regex: /zadnjeslovo/i },
  { name: "auk-", regex: /\bauk-/i },
  { name: "readyonset", regex: /readyonset/i },
  { name: "ucranerentals", regex: /ucranerentals/i },
  { name: "itservant.si", regex: /itservant\.si/i },
  { name: "stale dev VM IP 192.168.200.221", regex: /192\.168\.200\.221/ },
]

const PACKAGE_ISOLATION_PATTERNS = [
  { name: "@repo/ import", regex: /@repo\//i },
  { name: "RFC1918 192.168.x.x", regex: /192\.168\.\d{1,3}\.\d{1,3}/ },
  { name: "RFC1918 10.x.x.x", regex: /\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/ },
]

function walk(targetPath) {
  if (!fs.existsSync(targetPath)) return []
  const stat = fs.statSync(targetPath)
  if (stat.isFile()) return [targetPath]
  const out = []
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const full = path.join(targetPath, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".next") continue
      out.push(...walk(full))
    } else if (/\.(ts|tsx|js|mjs|sql)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

const violations = []

for (const mod of PACKAGE_MODULES) {
  const modRoot = path.join(ROOT, mod)
  if (!fs.existsSync(modRoot)) continue

  const pkgPath = path.join(modRoot, "package.json")
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"))
    if (pkg.sideEffects !== false) {
      violations.push(`${mod}/package.json: must set "sideEffects": false`)
    }
    if (!pkg.scripts?.prepack) {
      violations.push(`${mod}/package.json: must define "prepack" script`)
    }
    if (mod === "packages/mod-commerce" || mod === "packages/mod-geo") {
      for (const depMapName of ["dependencies", "peerDependencies"]) {
        const deps = pkg[depMapName] ?? {}
        for (const depName of Object.keys(deps)) {
          if (depName.startsWith("@repo/")) {
            violations.push(
              `${mod}/package.json: forbidden host dependency "${depName}" in ${depMapName}`
            )
          }
        }
      }
    }
  }
}

for (const relRoot of SCAN_ROOTS) {
  const isKernelReusable =
    relRoot.startsWith("packages/mod-") || relRoot.startsWith("packages/core")
  if (PROFILE === "kernel" && !isKernelReusable) {
    continue
  }

  const isIsolatedMod =
    relRoot.startsWith("packages/mod-commerce") ||
    relRoot.startsWith("packages/mod-geo")

  for (const file of walk(path.join(ROOT, relRoot))) {
    const rel = path.relative(ROOT, file).replace(/\\/g, "/")
    const lines = fs.readFileSync(file, "utf8").split("\n")
    const patterns = isIsolatedMod
      ? [...FORBIDDEN_PATTERNS, ...PACKAGE_ISOLATION_PATTERNS]
      : FORBIDDEN_PATTERNS

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      for (const { name, regex } of patterns) {
        if (regex.test(line)) {
          violations.push(`${rel}:${i + 1}: forbidden ${name} -> ${line.trim()}`)
        }
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`gate:debrand FAILED (profile=${PROFILE}):`)
  for (const v of violations) {
    console.error(`  - ${v}`)
  }
  process.exit(1)
}

console.log(`gate:debrand PASSED (profile=${PROFILE}, ${SCAN_ROOTS.length} scan roots verified)`)
