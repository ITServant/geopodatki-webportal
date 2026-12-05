#!/usr/bin/env node

import { createHash } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"

const KERNEL_ROOTS = [
  "packages/core",
  "packages/mod-admin-ui",
  "packages/mod-commerce",
  "packages/mod-consent",
  "packages/mod-crm",
  "packages/mod-forms",
  "packages/mod-geo",
  "packages/mod-rental",
  "packages/mod-reservations",
  "packages/mod-telemetry",
  "scripts/sign-manifest.mjs",
  "scripts/coolify-pre-deploy-migrate.mjs",
]

const IGNORED_DIRS = new Set(["node_modules", "dist", ".turbo", ".next"])

function collectFiles(repoRoot) {
  const files = []

  function walk(absPath, relPath) {
    if (!existsSync(absPath)) {
      return
    }

    const st = statSync(absPath)

    if (st.isFile()) {
      files.push(relPath)

      return
    }

    if (!st.isDirectory()) {
      return
    }

    const entries = readdirSync(absPath).sort()

    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry)) {
        continue
      }

      walk(path.join(absPath, entry), path.posix.join(relPath, entry))
    }
  }

  for (const root of KERNEL_ROOTS) {
    walk(path.join(repoRoot, root), root)
  }

  return files.sort()
}

function sha256File(absPath) {
  const data = readFileSync(absPath)

  return createHash("sha256").update(data).digest("hex")
}

function buildManifest(repoRoot) {
  const files = collectFiles(repoRoot)
  const hashes = {}

  for (const relPath of files) {
    hashes[relPath] = sha256File(path.join(repoRoot, relPath))
  }

  return {
    schemaVersion: 1,
    roots: KERNEL_ROOTS,
    fileCount: files.length,
    files: hashes,
  }
}

function main() {
  const args = process.argv.slice(2)
  const repoRoot = process.cwd()
  const manifestPath = path.join(repoRoot, "kernel.manifest.json")

  if (args.includes("--write-manifest")) {
    const manifest = buildManifest(repoRoot)

    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8")
    console.info(
      `[sync-kernel] Wrote ${manifestPath} (${manifest.fileCount} files).`
    )

    return
  }

  if (args.includes("--check")) {
    if (!existsSync(manifestPath)) {
      console.error(
        `[sync-kernel] Missing ${manifestPath}. Run with --write-manifest first.`
      )
      process.exit(1)
    }

    const expected = JSON.parse(readFileSync(manifestPath, "utf8"))
    const current = buildManifest(repoRoot)
    const drifted = []

    const allKeys = new Set([
      ...Object.keys(expected.files ?? {}),
      ...Object.keys(current.files ?? {}),
    ])

    for (const k of [...allKeys].sort()) {
      if (expected.files?.[k] !== current.files?.[k]) {
        drifted.push(k)
      }
    }

    if (drifted.length > 0) {
      console.error(
        `[sync-kernel] Kernel drift detected in ${drifted.length} file(s):`
      )
      for (const file of drifted.slice(0, 20)) {
        console.error(`  - ${file}`)
      }
      process.exit(1)
    }

    console.info(
      `[sync-kernel] Kernel manifest verified (${current.fileCount} files match).`
    )

    return
  }

  const fromIdx = args.indexOf("--from")

  if (fromIdx !== -1) {
    const templateDir = path.resolve(args[fromIdx + 1] ?? "")

    if (!templateDir || !existsSync(templateDir)) {
      console.error(`[sync-kernel] Invalid --from template directory: ${templateDir}`)
      process.exit(1)
    }

    const templateFiles = collectFiles(templateDir)

    for (const relPath of templateFiles) {
      const src = path.join(templateDir, relPath)
      const dst = path.join(repoRoot, relPath)

      mkdirSync(path.dirname(dst), { recursive: true })
      copyFileSync(src, dst)
    }

    const manifest = buildManifest(repoRoot)

    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8")
    console.info(
      `[sync-kernel] Synced ${templateFiles.length} file(s) from ${templateDir} and updated kernel.manifest.json.`
    )

    return
  }

  console.info(
    "Usage: node scripts/sync-kernel.mjs [--write-manifest | --check | --from <templateDir>]"
  )
}

main()
