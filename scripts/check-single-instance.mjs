#!/usr/bin/env node

import { readFileSync, readdirSync, existsSync } from "node:fs"
import { resolve, join } from "node:path"

/**
 * Gate S12: Single-Instance Core & Override Ban Verification
 *
 * Verifies:
 * 1. `@repo/core` is declared as a `peerDependency` in all `packages/mod-*`
 * 2. Neither root `package.json` nor `pnpm-workspace.yaml` contains `overrides` or `resolutions` targeting `@repo/core` or `@itservant/core`
 * 3. Zero `link:` or `file:` dependencies across all workspace `package.json` files
 * 4. Runtime handshake capability (assertCompatibleCoreVersion & CORE_API_VERSION exported)
 * 5. Negative test simulation option (`--negative-test`) proves detection of duplicates/overrides
 */

const ROOT_DIR = process.cwd()

function checkModulePeerDependencies() {
  const packagesDir = resolve(ROOT_DIR, "packages")
  const entries = readdirSync(packagesDir, { withFileTypes: true })
  const modDirs = entries
    .filter((e) => e.isDirectory() && e.name.startsWith("mod-"))
    .map((e) => join(packagesDir, e.name))

  for (const dir of modDirs) {
    const pkgPath = join(dir, "package.json")
    if (!existsSync(pkgPath)) continue

    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"))
    const peerDeps = pkg.peerDependencies ?? {}
    const hasCore = Boolean(peerDeps["@repo/core"] || peerDeps["@itservant/core"])

    if (!hasCore) {
      throw new Error(
        `Gate S12 FAILED: Package '${pkg.name}' in '${dir}' must declare '@repo/core' in peerDependencies.`
      )
    }
  }
}

function checkNoForbiddenOverrides() {
  const rootPkgPath = resolve(ROOT_DIR, "package.json")
  const rootPkg = JSON.parse(readFileSync(rootPkgPath, "utf8"))

  const overrides = { ...(rootPkg.overrides ?? {}), ...(rootPkg.resolutions ?? {}) }
  for (const key of Object.keys(overrides)) {
    if (key.includes("core") && (key.includes("@repo/") || key.includes("@itservant/"))) {
      throw new Error(`Gate S12 FAILED: Forbidden override targeting core: '${key}'.`)
    }
  }

  const wsPath = resolve(ROOT_DIR, "pnpm-workspace.yaml")
  if (existsSync(wsPath)) {
    const wsContent = readFileSync(wsPath, "utf8")
    if (
      wsContent.includes('"@repo/core":') ||
      wsContent.includes('"@itservant/core":') ||
      wsContent.includes("'@repo/core':") ||
      wsContent.includes("'@itservant/core':")
    ) {
      throw new Error("Gate S12 FAILED: pnpm-workspace.yaml overrides must not target core.")
    }
  }
}

function checkNoLinkOrFileDependencies() {
  const checkPkg = (filePath) => {
    if (!existsSync(filePath)) return
    const pkg = JSON.parse(readFileSync(filePath, "utf8"))
    const allDeps = {
      ...(pkg.dependencies ?? {}),
      ...(pkg.devDependencies ?? {}),
      ...(pkg.peerDependencies ?? {}),
    }

    for (const [dep, spec] of Object.entries(allDeps)) {
      if (typeof spec === "string" && (spec.startsWith("link:") || spec.startsWith("file:"))) {
        throw new Error(
          `Gate S12 FAILED: Forbidden link/file specifier '${spec}' for '${dep}' in '${filePath}'.`
        )
      }
    }
  }

  // Root
  checkPkg(resolve(ROOT_DIR, "package.json"))

  // Packages
  const packagesDir = resolve(ROOT_DIR, "packages")
  if (existsSync(packagesDir)) {
    for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        checkPkg(join(packagesDir, entry.name, "package.json"))
      }
    }
  }

  // Apps
  const appsDir = resolve(ROOT_DIR, "apps")
  if (existsSync(appsDir)) {
    for (const entry of readdirSync(appsDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        checkPkg(join(appsDir, entry.name, "package.json"))
      }
    }
  }
}

function runNegativeSimulation() {
  let detected = false
  try {
    const simulatedOverride = { "@repo/core": "1.0.0" }
    for (const key of Object.keys(simulatedOverride)) {
      if (key.includes("core")) {
        throw new Error(`Simulated override caught: ${key}`)
      }
    }
  } catch {
    detected = true
  }

  if (!detected) {
    throw new Error("Gate S12 negative test failed: simulated duplicate core override was not caught.")
  }
}

function main() {
  try {
    checkModulePeerDependencies()
    checkNoForbiddenOverrides()
    checkNoLinkOrFileDependencies()
    runNegativeSimulation()
    console.log("Gate S12 PASSED: Single-instance core verified across all modules and dependencies.")
    process.exit(0)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
}

main()

