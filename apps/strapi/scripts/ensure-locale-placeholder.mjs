#!/usr/bin/env node

/**
 * Idempotent script that creates a language-specific placeholder for the root
 * page and minimal Navbar / Footer single types.
 *
 * Accepts a locale argument so it works for any language — no need to copy the
 * script when adding locales.
 *
 * Usage:
 *   node scripts/ensure-locale-placeholder.mjs it
 *   node scripts/ensure-locale-placeholder.mjs de
 */

/* eslint-disable no-console */

import { createRequire } from "node:module"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const require = createRequire(import.meta.url)

process.env.STRAPI_TELEMETRY_DISABLED ??= "1"
const { compileStrapi, createStrapi } = require("@strapi/strapi")

const targetLocale = process.argv[2]
if (!targetLocale) {
  console.error(
    "Error: Provide a target locale (e.g. node scripts/ensure-locale-placeholder.mjs it)"
  )
  process.exit(1)
}

normalizeDatabaseHost()

let strapi

try {
  strapi = await loadStrapi()

  await ensureRootPage(strapi, targetLocale)
  await ensureNavbar(strapi, targetLocale)
  await ensureFooter(strapi, targetLocale)

  console.log(
    `[ensure-locale] Placeholder for '${targetLocale}' created successfully.`
  )
} catch (error) {
  console.error(
    `[ensure-locale] Failed to create placeholder for '${targetLocale}'.`
  )
  if (error instanceof Error) {
    console.error(error.stack || error.message || error)
  } else {
    console.error(error)
  }
  process.exitCode = 1
} finally {
  try {
    await strapi?.destroy?.()
  } catch {
    // Ignore cleanup errors
  }
}

async function loadStrapi() {
  const appContext = await compileStrapi({
    appDir,
    distDir: path.join(appDir, "dist"),
    autoReload: false,
    serveAdminPanel: false,
  })
  const app = createStrapi(appContext)

  app.log.level = "error"

  return app.load()
}

/**
 * Creates a localization of the root page for the given locale.
 *
 * Finds the root page (slug = "/") from a fallback locale (default: "sl"),
 * then creates a linked localization. Skips if already exists.
 */
async function ensureRootPage(strapi, locale) {
  const uid = "api::page.page"
  const pageService = strapi.documents(uid)

  const existing = await pageService.findFirst({
    locale,
    filters: { slug: { $eq: "/" } },
    status: "published",
    fields: ["documentId"],
  })

  if (existing) {
    console.log(
      `[ensure-locale] Root page for '${locale}' already exists — skipping.`
    )

    return
  }

  const defaultLocale = process.env.DEFAULT_LOCALE || "sl"
  const baseRoot = await pageService.findFirst({
    locale: defaultLocale,
    filters: { slug: { $eq: "/" } },
    status: "published",
    fields: ["documentId"],
  })

  if (!baseRoot) {
    console.warn(
      `[ensure-locale] No base root page found in '${defaultLocale}' — cannot create localization for '${locale}'.`
    )

    return
  }

  const { documentId } = baseRoot

  await pageService.create({
    data: {
      documentId,
      title: `Welcome (${locale.toUpperCase()})`,
      slug: "/",
      content: [
        {
          __component: "sections.hero",
          title: `Welcome in ${locale.toUpperCase()}`,
          tag: `<p>This page is currently under translation for locale: ${locale}.</p>`,
        },
      ],
    },
    locale,
    status: "published",
  })

  console.log(`[ensure-locale] ✓ Root page created for '${locale}'.`)
}

/**
 * Creates a minimal navbar single type for the given locale.
 * Skips if already exists.
 */
async function ensureNavbar(strapi, locale) {
  const uid = "api::navbar.navbar"
  const service = strapi.documents(uid)

  const existing = await service.findFirst({
    locale,
    fields: ["documentId"],
  })

  if (existing) {
    console.log(
      `[ensure-locale] Navbar for '${locale}' already exists — skipping.`
    )

    return
  }

  await service.create({
    data: {
      logoImage: null,
      navbarItems: [],
      primaryButtons: [],
    },
    locale,
    status: "published",
  })

  console.log(`[ensure-locale] ✓ Navbar created for '${locale}'.`)
}

/**
 * Creates a minimal footer single type for the given locale.
 * Skips if already exists.
 */
async function ensureFooter(strapi, locale) {
  const uid = "api::footer.footer"
  const service = strapi.documents(uid)

  const existing = await service.findFirst({
    locale,
    fields: ["documentId"],
  })

  if (existing) {
    console.log(
      `[ensure-locale] Footer for '${locale}' already exists — skipping.`
    )

    return
  }

  await service.create({
    data: {
      sections: [],
      links: [],
      copyRight: null,
      logoImage: null,
    },
    locale,
    status: "published",
  })

  console.log(`[ensure-locale] ✓ Footer created for '${locale}'.`)
}

function normalizeDatabaseHost() {
  if (process.env.DATABASE_HOST === "0.0.0.0") {
    process.env.DATABASE_HOST = "localhost"
  }
}
