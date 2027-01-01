import type { MetadataRoute } from "next"

import { getEnvVar } from "@/lib/env-vars"
import { isProduction } from "@/lib/general-helpers"

// Evaluate at request time so APP_ENV (injected at runtime, not build time) is read.
export const dynamic = "force-dynamic"

const ALLOW_ROUTES = [
  "/",
  "/zemljevid",
  "/legalizacija",
  "/kako-deluje",
  "/cenik",
  "/ponudba-po-meri",
  "/pravno",
  "/povzetek/*",
  "/stavba/*",
  "/stanovanje/*",
  "/obcine/*",
  "/obcina/*",
  "/k.o./*",
  "/vodnik/*",
  "/slovar",
  "/izracun",
  "/iskalnik",
  "/llms.txt",
  "/llms-full.txt",
]

const DISALLOW_ROUTES = [
  "/analiza/*",
  "/ponudba/*",
  "/moje/*",
  "/racun",
  "/racun/*",
  "/prijava/*",
  "/u/*",
  "/api/*",
  "/*/analiza/*",
  "/*/ponudba/*",
  "/*/moje/*",
  "/*/racun",
  "/*/racun/*",
  "/*/prijava/*",
  "/*/u/*",
  "/*?*sku=*",
  "/*?*order=*",
]

const AI_TRAINING_BOTS = [
  "GPTBot",
  "CCBot",
  "ClaudeBot",
  "Bytespider",
  "Google-Extended",
  "Applebot-Extended",
]

export default function robots(): MetadataRoute.Robots {
  if (!isProduction()) {
    return { rules: { userAgent: "*", disallow: "/" } }
  }

  const baseUrl = getEnvVar("APP_PUBLIC_URL")
  const rules: MetadataRoute.Robots["rules"] = [
    {
      userAgent: AI_TRAINING_BOTS,
      disallow: "/",
    },
    {
      userAgent: "*",
      allow: ALLOW_ROUTES,
      disallow: DISALLOW_ROUTES,
    },
    {
      userAgent: [
        "Googlebot",
        "OAI-SearchBot",
        "PerplexityBot",
        "Claude-SearchBot",
      ],
      allow: ALLOW_ROUTES,
      disallow: DISALLOW_ROUTES,
    },
  ]

  if (!baseUrl) {
    return { rules }
  }

  const sitemapUrl = new URL("./sitemap.xml", baseUrl)

  return {
    rules,
    sitemap: sitemapUrl.href,
  }
}
