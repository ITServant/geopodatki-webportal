#!/usr/bin/env node
/**
 * Non-destructive project initializer for v2-core (Tier-1 / Tier-2 profiles).
 *
 * Updates pnpm-workspace.yaml globs, package.json name, and docker-compose project
 * metadata WITHOUT deleting packages/* directories.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token.startsWith("--")) {
      const key = token.slice(2)
      const next = argv[i + 1]
      if (next && !next.startsWith("--")) {
        args[key] = next
        i++
      } else {
        args[key] = true
      }
    }
  }
  return args
}

const args = parseArgs(process.argv.slice(2))
const profileName = String(args.profile || "tier2")
const slug = String(args.slug || "").trim()
const dryRun = Boolean(args["dry-run"])

if (!slug || !/^[a-z0-9][a-z0-9-]{1,48}$/.test(slug)) {
  console.error("Usage: node scripts/init-project.mjs --slug <project-slug> [--profile tier1|tier2] [--dry-run]")
  process.exit(1)
}

const profilePath = path.join(ROOT, "profiles", `${profileName}.json`)
if (!fs.existsSync(profilePath)) {
  console.error(`Unknown profile "${profileName}". Expected ${profilePath}`)
  process.exit(1)
}

const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"))

const pkgPath = path.join(ROOT, "package.json")
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"))
pkg.name = slug

const workspacePath = path.join(ROOT, "pnpm-workspace.yaml")
const workspaceRaw = fs.readFileSync(workspacePath, "utf8")
const packagesHeader = "packages:\n"
const headerIdx = workspaceRaw.indexOf(packagesHeader)
if (headerIdx === -1) {
  console.error("Could not locate 'packages:' block in pnpm-workspace.yaml")
  process.exit(1)
}

const afterPackages = workspaceRaw.slice(headerIdx + packagesHeader.length)
const nextSectionMatch = afterPackages.match(/\n[a-zA-Z0-9_-]+:/)
const blockEnd = nextSectionMatch ? headerIdx + packagesHeader.length + nextSectionMatch.index + 1 : workspaceRaw.length
const formattedGlobs = profile.workspaceGlobs.map((g) => `  - '${g}'`).join("\n") + "\n"
const updatedWorkspace =
  workspaceRaw.slice(0, headerIdx + packagesHeader.length) +
  formattedGlobs +
  workspaceRaw.slice(blockEnd)

console.log(`init-project: slug=${slug} profile=${profile.name} (non-destructive)`)
console.log(`  workspace globs: ${profile.workspaceGlobs.join(", ")}`)

if (!dryRun) {
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n")
  fs.writeFileSync(workspacePath, updatedWorkspace)
  console.log("Updated package.json and pnpm-workspace.yaml (packages/* preserved).")
} else {
  console.log("Dry-run complete. No files modified.")
}
