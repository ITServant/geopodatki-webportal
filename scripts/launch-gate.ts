import dns from "node:dns/promises"
import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

import type * as PgModule from "pg"

type GateMode = "pre-flip" | "smoke"

interface CheckResult {
  name: string
  ok: boolean
  detail: string
}

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
)

function parseMode(argv: string[]): GateMode | null {
  const arg = argv.find((a) => a.startsWith("--mode="))
  const mode = arg?.slice("--mode=".length)
  if (mode === "pre-flip" || mode === "smoke") {
    return mode
  }
  console.error("Usage: pnpm launch:gate -- --mode=pre-flip | --mode=smoke")

  return null
}

function checkPublicShadows(): CheckResult {
  const publicDir = path.join(ROOT_DIR, "apps/ui/public")
  const appDir = path.join(ROOT_DIR, "apps/ui/src/app")
  const shadowed: string[] = []

  const appRoutePairs: [string, string[]][] = [
    ["llms.txt", ["llms.txt/route.ts"]],
    ["llms-full.txt", ["llms-full.txt/route.ts"]],
    ["robots.txt", ["robots.ts"]],
    ["sitemap.xml", ["sitemap.ts"]],
    ["icon.svg", ["icon.svg"]],
    ["apple-icon.png", ["apple-icon.png"]],
    ["manifest.webmanifest", ["manifest.ts", "manifest.webmanifest"]],
  ]

  for (const [pubFile, appCandidates] of appRoutePairs) {
    const pubExists = fs.existsSync(path.join(publicDir, pubFile))
    const appExists = appCandidates.some((c) =>
      fs.existsSync(path.join(appDir, c))
    )
    if (pubExists && appExists) {
      shadowed.push(pubFile)
    }
  }

  return {
    name: "public/ shadow audit",
    ok: shadowed.length === 0,
    detail:
      shadowed.length === 0
        ? "No static files in apps/ui/public/ shadow App Router routes."
        : `Shadowed routes found: ${shadowed.join(", ")}`,
  }
}

async function checkStripeEnv(): Promise<CheckResult> {
  const paymentMode = (process.env.PAYMENT_MODE ?? "").trim().toLowerCase()
  if (paymentMode !== "live") {
    return {
      name: "Stripe live env consistency",
      ok: false,
      detail: `PAYMENT_MODE is "${paymentMode || "unset"}" (expected "live" for pre-flip).`,
    }
  }

  const secretKey = process.env.STRIPE_SECRET_KEY?.trim() ?? ""
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? ""
  const errors: string[] = []

  if (!secretKey.startsWith("sk_live_")) {
    errors.push("STRIPE_SECRET_KEY must start with sk_live_")
  }
  if (!webhookSecret.startsWith("whsec_")) {
    errors.push("STRIPE_WEBHOOK_SECRET must start with whsec_")
  }

  const priceEnvKeys = Object.keys(process.env).filter(
    (k) =>
      (k.startsWith("STRIPE_PRICE_") ||
        k.startsWith("NEXT_PUBLIC_STRIPE_PRICE_")) &&
      Boolean(process.env[k]?.trim())
  )

  for (const key of priceEnvKeys) {
    const priceId = process.env[key]?.trim() ?? ""
    if (!priceId.startsWith("price_")) {
      errors.push(`${key} must start with price_`)
      continue
    }
    if (secretKey.startsWith("sk_live_")) {
      try {
        const res = await fetch(
          `https://api.stripe.com/v1/prices/${encodeURIComponent(priceId)}`,
          {
            method: "GET",
            headers: { Authorization: `Bearer ${secretKey}` },
            signal: AbortSignal.timeout(5000),
          }
        )
        if (!res.ok) {
          errors.push(`${key} (${priceId}) returned HTTP ${String(res.status)}`)
        } else {
          const body = (await res.json()) as {
            active?: boolean
            livemode?: boolean
          }
          if (!body.active || !body.livemode) {
            errors.push(`${key} (${priceId}) is not active+livemode in Stripe`)
          }
        }
      } catch (err) {
        errors.push(`${key} check failed: ${(err as Error).message}`)
      }
    }
  }

  return {
    name: "Stripe live env consistency",
    ok: errors.length === 0,
    detail:
      errors.length === 0
        ? `PAYMENT_MODE=live, sk_live_*, whsec_*, and ${String(priceEnvKeys.length)} price_* verified.`
        : errors.join("; "),
  }
}

async function checkPostgresDatabases(): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  let pgMod: typeof PgModule
  try {
    const req = createRequire(path.join(ROOT_DIR, "apps/ui/package.json"))
    pgMod = req("pg") as typeof PgModule
  } catch {
    try {
      pgMod = await import("pg")
    } catch {
      return [
        {
          name: "PostgreSQL connectivity",
          ok: false,
          detail: "pg package could not be imported.",
        },
      ]
    }
  }

  const appUrl = process.env.DATABASE_URL_APP?.trim()
  const geoUrl = process.env.DATABASE_URL_GEO?.trim()

  if (!appUrl) {
    results.push({
      name: "geopodatki_app (5432)",
      ok: false,
      detail: "DATABASE_URL_APP is not set.",
    })
  } else {
    const client = new pgMod.Client({ connectionString: appUrl })
    try {
      await client.connect()
      const res = await client.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.tables
           WHERE table_schema = 'ops' AND table_name = 'email_suppressions'
         ) AS exists`
      )
      const ok = Boolean(res.rows[0]?.exists)
      results.push({
        name: "geopodatki_app (5432) + ops.email_suppressions",
        ok,
        detail: ok
          ? "Connected and ops.email_suppressions present."
          : "Connected, but ops.email_suppressions is missing.",
      })
    } catch (err) {
      results.push({
        name: "geopodatki_app (5432) + ops.email_suppressions",
        ok: false,
        detail: (err as Error).message,
      })
    } finally {
      try {
        await client.end()
      } catch {
        // ignore close error
      }
    }
  }

  if (!geoUrl) {
    results.push({
      name: "geopodatki_geo (5433)",
      ok: false,
      detail: "DATABASE_URL_GEO is not set.",
    })
  } else {
    const client = new pgMod.Client({ connectionString: geoUrl })
    try {
      await client.connect()
      const res = await client.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'cadastre' AND p.proname = 'fn_subject_bundle'
         ) AS exists`
      )
      const ok = Boolean(res.rows[0]?.exists)
      results.push({
        name: "geopodatki_geo (5433) + cadastre.fn_subject_bundle",
        ok,
        detail: ok
          ? "Connected and cadastre.fn_subject_bundle present."
          : "Connected, but cadastre.fn_subject_bundle is missing.",
      })

      const datasetTables = [
        "mope_eiz",
        "zces2_road_corridors",
        "arso_noise_contours",
        "etn_sales",
        "opn_eup_zones",
      ] as const
      const counts: string[] = []
      const emptyTables: string[] = []
      for (const tbl of datasetTables) {
        try {
          const cntRes = await client.query<{ cnt: string }>(
            `SELECT count(*)::text AS cnt FROM cadastre.${tbl}`
          )
          const cnt = Number(cntRes.rows[0]?.cnt ?? "0")
          counts.push(`${tbl}=${String(cnt)}`)
          if (cnt === 0) emptyTables.push(tbl)
        } catch {
          counts.push(`${tbl}=MISSING`)
          emptyTables.push(tbl)
        }
      }
      results.push({
        name: "geopodatki_geo dataset row counts",
        ok: true,
        detail:
          emptyTables.length > 0
            ? `WARNING (${emptyTables.length} empty/missing: ${emptyTables.join(", ")}): ${counts.join(", ")}`
            : `All datasets populated: ${counts.join(", ")}`,
      })
    } catch (err) {
      results.push({
        name: "geopodatki_geo (5433) + cadastre.fn_subject_bundle",
        ok: false,
        detail: (err as Error).message,
      })
    } finally {
      try {
        await client.end()
      } catch {
        // ignore close error
      }
    }
  }

  return results
}

function checkControlPlaneAndOrigins(): CheckResult {
  const cpUrl = process.env.CONTROL_PLANE_URL?.trim() ?? ""
  const trustedOrigins = process.env.APP_TRUSTED_ORIGINS?.trim() ?? ""
  const errors: string[] = []

  if (!cpUrl.startsWith("https://admin.geopodatki.si")) {
    errors.push(
      `CONTROL_PLANE_URL must start with https://admin.geopodatki.si (got "${cpUrl || "unset"}")`
    )
  }
  if (trustedOrigins.toLowerCase().includes("localhost")) {
    errors.push("APP_TRUSTED_ORIGINS must not contain localhost")
  }

  return {
    name: "Control Plane URL & trustedOrigins",
    ok: errors.length === 0,
    detail:
      errors.length === 0
        ? "CONTROL_PLANE_URL=https://admin.geopodatki.si and zero localhost origins."
        : errors.join("; "),
  }
}

function checkPromoFlags(): CheckResult {
  const paymentMode = (process.env.PAYMENT_MODE ?? "").trim().toLowerCase()
  const betaEnabled = process.env.BETA_PROMO_ENABLED === "true"
  const testPromoEnabled = process.env.PROMO_TEST_CODES_ENABLED === "true"

  if (paymentMode === "live" && (betaEnabled || testPromoEnabled)) {
    return {
      name: "Beta/test promo codes disabled",
      ok: false,
      detail:
        "BETA_PROMO_ENABLED or PROMO_TEST_CODES_ENABLED is true while PAYMENT_MODE=live.",
    }
  }

  return {
    name: "Beta/test promo codes disabled",
    ok: true,
    detail: "Beta/test promo flags are disabled.",
  }
}

async function checkMailDnsTxt(): Promise<CheckResult> {
  const domain = "mail.geopodatki.si"
  const dkimSelector = process.env.MAIL_DKIM_SELECTOR?.trim() || "resend"
  const findings: string[] = []
  let ok = true

  try {
    const spfRecords = await dns.resolveTxt(domain)
    const hasSpf = spfRecords.some((r) =>
      r.join("").toLowerCase().includes("v=spf1")
    )
    if (!hasSpf) ok = false
    findings.push(`SPF(${domain}): ${hasSpf ? "OK" : "MISSING"}`)
  } catch (err) {
    ok = false
    findings.push(`SPF(${domain}): ${(err as Error).message}`)
  }

  try {
    const dmarcRecords = await dns.resolveTxt(`_dmarc.${domain}`)
    const hasDmarc = dmarcRecords.some((r) =>
      r.join("").toLowerCase().includes("v=dmarc1")
    )
    if (!hasDmarc) ok = false
    findings.push(`DMARC(_dmarc.${domain}): ${hasDmarc ? "OK" : "MISSING"}`)
  } catch (err) {
    ok = false
    findings.push(`DMARC(_dmarc.${domain}): ${(err as Error).message}`)
  }

  try {
    const dkimHost = `${dkimSelector}._domainkey.${domain}`
    const dkimRecords = await dns.resolveTxt(dkimHost)
    const hasDkim = dkimRecords.some((r) =>
      r.join("").toLowerCase().includes("v=dkim1")
    )
    if (!hasDkim) ok = false
    findings.push(`DKIM(${dkimHost}): ${hasDkim ? "OK" : "MISSING"}`)
  } catch (err) {
    ok = false
    findings.push(
      `DKIM(${dkimSelector}._domainkey.${domain}): ${(err as Error).message}`
    )
  }

  return {
    name: "DNS TXT (SPF/DKIM/DMARC for mail.geopodatki.si)",
    ok,
    detail: findings.join(" | "),
  }
}

async function runPreFlip(): Promise<CheckResult[]> {
  const results: CheckResult[] = [
    checkPublicShadows(),
    checkControlPlaneAndOrigins(),
    checkPromoFlags(),
    await checkStripeEnv(),
    ...(await checkPostgresDatabases()),
    await checkMailDnsTxt(),
  ]

  return results
}

async function fetchSmoke(url: string): Promise<CheckResult> {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status !== 200) {
      return {
        name: `GET ${url}`,
        ok: false,
        detail: `HTTP ${String(res.status)}`,
      }
    }
    const setCookie = res.headers.get("set-cookie") ?? ""
    const hasSharedDomainCookie = /domain=\.?geopodatki\.si/i.test(setCookie)
    if (hasSharedDomainCookie) {
      return {
        name: `GET ${url}`,
        ok: false,
        detail: `Set-Cookie contains forbidden Domain=.geopodatki.si (${setCookie})`,
      }
    }

    return {
      name: `GET ${url}`,
      ok: true,
      detail: "HTTP 200, host-only cookies verified.",
    }
  } catch (err) {
    return {
      name: `GET ${url}`,
      ok: false,
      detail: (err as Error).message,
    }
  }
}

async function runSmoke(): Promise<CheckResult[]> {
  const publicBase =
    process.env.SMOKE_PUBLIC_URL?.trim() || "https://geopodatki.si"
  const adminBase =
    process.env.SMOKE_ADMIN_URL?.trim() || "https://admin.geopodatki.si"
  const povzetekPath =
    process.env.SMOKE_POVZETEK_PATH?.trim() || "/povzetek/1723/699"
  const stavbaPath = process.env.SMOKE_STAVBA_PATH?.trim() || "/stavba/1723/1"
  const stanovanjePath =
    process.env.SMOKE_STANOVANJE_PATH?.trim() || "/stanovanje/1723/1/1"

  const targets = [
    `${publicBase}/api/health`,
    `${publicBase}/llms.txt`,
    `${publicBase}/robots.txt`,
    `${publicBase}/sitemap.xml`,
    `${publicBase}${povzetekPath}`,
    `${publicBase}${stavbaPath}`,
    `${publicBase}${stanovanjePath}`,
    `${adminBase}/api/health`,
  ]

  return Promise.all(targets.map((url) => fetchSmoke(url)))
}

const mode = parseMode(process.argv.slice(2))
if (!mode) {
  process.exitCode = 2
} else {
  console.info(`\n=== geopodatki.si Launch Gate (--mode=${mode}) ===`)

  const results = mode === "pre-flip" ? await runPreFlip() : await runSmoke()

  let passed = 0
  for (const r of results) {
    const icon = r.ok ? "PASS" : "FAIL"
    console.info(`[${icon}] ${r.name}: ${r.detail}`)
    if (r.ok) passed++
  }

  console.info(
    `\nSummary: ${String(passed)}/${String(results.length)} checks passed.`
  )
  if (passed !== results.length) {
    process.exitCode = 1
  }
}
