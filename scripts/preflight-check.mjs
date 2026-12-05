#!/usr/bin/env node
/* eslint-disable no-console */

import { createRequire } from "node:module"
import net from "node:net"

const require = createRequire(import.meta.url)
const { existsSync, readFileSync } = require("node:fs")

// ─────────────────────────────────────────────
// Configurable checks per-service
// ─────────────────────────────────────────────

const CI = process.env.CI === "true"

const STRAPI_SECRETS = [
  "ADMIN_JWT_SECRET",
  "JWT_SECRET",
  "APP_KEYS",
  "API_TOKEN_SALT",
  "TRANSFER_TOKEN_SALT",
]

const NEXTJS_REQUIRED = ["NEXT_PUBLIC_STRAPI_URL"]
const NEXTJS_RECOMMENDED = ["BETTER_AUTH_SECRET", "SENTRY_AUTH_TOKEN"]

const PROVIDER_MAP = {
  imgproxy: ["IMGPROXY_URL"],
  cloudinary: ["CLOUDINARY_NAME", "CLOUDINARY_KEY", "CLOUDINARY_SECRET"],
  aws: ["AWS_ACCESS_KEY_ID", "AWS_ACCESS_SECRET", "AWS_REGION", "AWS_BUCKET"],
  smtp: ["SMTP_HOST", "SMTP_PORT", "SMTP_USERNAME", "SMTP_PASSWORD"],
  sendgrid: ["SENDGRID_API_KEY"],
}

const ENV_EXAMPLE_FILES = [
  ".env.example",
  "apps/ui/.env.local.example",
  "apps/strapi/.env.example",
]

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

function createSocket(host, port, timeout) {
  return new Promise((resolve) => {
    const socket = new net.Socket()
    socket.setTimeout(timeout)

    socket.on("connect", () => {
      socket.destroy()
      resolve(true)
    })

    socket.on("error", () => {
      socket.destroy()
      resolve(false)
    })

    socket.on("timeout", () => {
      socket.destroy()
      resolve(false)
    })

    socket.connect(port, host)
  })
}

function someSet(vars) {
  return vars.some((v) => process.env[v])
}

function allSet(vars) {
  return vars.every((v) => process.env[v])
}

function fileExists(filePath) {
  try {
    return existsSync(filePath)
  } catch {
    return false
  }
}

function extractRequiredMajor(range) {
  // Handles ^24.0.0, >=24, ~24.0, plain 24, or any semver range
  const match = range.match(/(\d+)/u)

  return Number(match?.[0] ?? 0)
}

// ─────────────────────────────────────────────
// Section checkers
// ─────────────────────────────────────────────

function checkStrapiSecrets() {
  let errors = 0

  console.warn("📦 Strapi Configuration:")
  for (const secret of STRAPI_SECRETS) {
    if (!process.env[secret]) {
      console.error(`  ❌ Missing required secret: ${secret}`)
      errors++
    } else {
      console.warn(`  ✓ ${secret} is present`)
    }
  }

  return errors
}

function checkNextJsEnv() {
  let errors = 0
  let warnings = 0

  console.warn("\n💻 Frontend Environment:")
  for (const secret of NEXTJS_REQUIRED) {
    if (!process.env[secret]) {
      console.error(`  ❌ Missing required variable: ${secret}`)
      errors++
    } else {
      console.warn(`  ✓ ${secret} is present`)
    }
  }

  if (CI) {
    for (const secret of NEXTJS_RECOMMENDED) {
      if (!process.env[secret]) {
        console.warn(`  ⚠️  Recommended env not set: ${secret}`)
        warnings++
      } else {
        console.warn(`  ✓ ${secret} (recommended)`)
      }
    }
  }

  return { errors, warnings }
}

async function checkDatabaseConnectivity() {
  const dbClient = process.env.DATABASE_CLIENT ?? "postgres"
  const dbUrl = process.env.DATABASE_URL
  let warnings = 0

  console.warn(`\n🗄️ Database (${dbClient}):`)

  if (dbClient === "sqlite") {
    console.warn("  ℹ️  SQLite mode — skipping TCP check.")

    return 0
  }

  if (dbUrl) {
    console.warn("  ℹ️  Using DATABASE_URL — skipping host:port check.")

    return 0
  }

  const host = process.env.DATABASE_HOST ?? "127.0.0.1"
  const port = Number(process.env.DATABASE_PORT ?? 5432)
  const reachable = await createSocket(host, port, 3000)

  if (!reachable) {
    if (CI) {
      console.error(`  ❌ DB unreachable at ${host}:${port}`)
    } else {
      console.warn(`  ⚠️  DB unreachable at ${host}:${port} (may be offline in dev)`)
      warnings++
    }
  } else {
    console.warn(`  ✓ Database port open at ${host}:${port}`)
  }

  return warnings
}

function checkProviderCredentials() {
  let warnings = 0

  console.warn("\n🔌 Provider Credentials:")
  for (const [name, vars] of Object.entries(PROVIDER_MAP)) {
    if (someSet(vars) && !allSet(vars)) {
      console.warn(`  ⚠️  ${name}: partially configured — some keys missing`)
      warnings++
    } else if (allSet(vars)) {
      console.warn(`  ✓ ${name}: fully configured`)
    } else {
      console.warn(`  ℹ️  ${name}: not set (optional)`)
    }
  }

  return warnings
}

function checkCorsDomains() {
  const appUrl = process.env.APP_PUBLIC_URL
  const strapiUrl = process.env.STRAPI_URL

  console.warn("\n🌐 Domain / CORS:")

  if (!appUrl || !strapiUrl) {
    console.warn("  ℹ️  APP_PUBLIC_URL or STRAPI_URL not set — skip CORS (optional)")

    return 0
  }

  try {
    const appHost = new URL(appUrl).hostname
    const strapiHost = new URL(strapiUrl).hostname

    if (appHost !== strapiHost) {
      console.warn(`  ⚠️  APP_PUBLIC_URL (${appHost}) ≠ STRAPI_URL (${strapiHost}) — check CORS`)

      return 1
    }

    console.warn(`  ✓ APP_PUBLIC_URL and STRAPI_URL share hostname: ${appHost}`)

    return 0
  } catch {
    console.warn("  ⚠️  Could not parse URLs — check format")

    return 1
  }
}

function checkNodeMemory() {
  const maxOldSpace = process.env.NODE_OPTIONS?.includes("--max-old-space-size")

  console.warn("\n🧠 Node Memory:")

  if (!maxOldSpace) {
    console.warn(
      "  ⚠️  NODE_OPTIONS='--max-old-space-size=…' not set — may OOM on large bundles",
    )

    return 1
  }

  console.warn(`  ✓ NODE_OPTIONS memory constraint configured: ${process.env.NODE_OPTIONS}`)

  return 0
}

function checkNodeVersion() {
  let error = 0

  console.warn("\n🤖 Node.js Version:")

  try {
    const rootPkg = JSON.parse(readFileSync("package.json", "utf8"))
    const engineNode = rootPkg.engines?.node

    if (!engineNode) {
      console.warn("  ℹ️  No engine.node constraint in package.json")

      return 0
    }

    const currentMajor = Number(process.versions.node.split(".")[0])
    const requiredMajor = extractRequiredMajor(engineNode)

    if (currentMajor < requiredMajor) {
      console.error(`  ❌ Node ${requiredMajor}+ required, found ${currentMajor}`)
      error++
    } else {
      console.warn(`  ✓ Node ${process.versions.node} satisfies ${engineNode}`)
    }
  } catch {
    console.warn("  ⚠️  Could not read package.json for engine check")
    error++
  }

  return error
}

function checkLockfileIntegrity() {
  let warnings = 0

  console.warn("\n🔒 Lockfile Integrity:")

  try {
    const lock = readFileSync("pnpm-lock.yaml", "utf8")

    if (lock.length > 0) {
      console.warn("  ✓ pnpm-lock.yaml present")
    } else {
      console.warn("  ⚠️  pnpm-lock.yaml empty — run pnpm install")
      warnings++
    }
  } catch {
    console.warn("  ⚠️  Could not read pnpm-lock.yaml")
    warnings++
  }

  return warnings
}

function checkEnvExampleFiles() {
  let warnings = 0

  console.warn("\n📄 Environment example files:")

  for (const filePath of ENV_EXAMPLE_FILES) {
    if (fileExists(filePath)) {
      console.warn(`  ✓ ${filePath}`)
    } else {
      console.warn(`  ⚠️  ${filePath} missing`)
      warnings++
    }
  }

  return warnings
}

// ─────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────

async function runPreflight() {
  console.warn("🔍 Running deployment pre-flight checks…\n")

  const strapiErrors = checkStrapiSecrets()

  const { errors: nextErrors, warnings: nextWarnings } = checkNextJsEnv()

  const dbWarnings = await checkDatabaseConnectivity()
  const providerWarnings = checkProviderCredentials()
  const corsWarnings = checkCorsDomains()
  const memoryWarnings = checkNodeMemory()
  const engineErrors = checkNodeVersion()

  let ciWarnings = 0
  if (CI) {
    ciWarnings += checkLockfileIntegrity()
  }

  const envWarnings = checkEnvExampleFiles()

  const errors = strapiErrors + nextErrors + engineErrors
  const warnings =
    nextWarnings +
    dbWarnings +
    providerWarnings +
    corsWarnings +
    memoryWarnings +
    ciWarnings +
    envWarnings

  console.warn()
  if (errors > 0) {
    console.error(
      `💥 Pre-flight FAILED — ${errors} error(s), ${warnings} warning(s)\n`,
    )
    process.exit(1)
  }

  console.warn(
    `✅ All pre-flight checks passed${warnings > 0 ? ` (${warnings} warning(s))` : ""}!\n`,
  )
}

await runPreflight()