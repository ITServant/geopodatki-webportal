import { SLOVENIAN_MUNICIPALITIES_212 } from "@itservant/mod-cadastre"
import { strapiCacheTag } from "@repo/shared-data"
import type { MetadataRoute } from "next"
import type { Locale } from "next-intl"

import { getEnvVar } from "@/lib/env-vars"
import { isDevelopment, isProduction } from "@/lib/general-helpers"
import { createPublicFullPath, routing } from "@/lib/navigation"
import { fetchAllPages } from "@/lib/strapi-api/content/server"

// This should be static or dynamic based on build/runtime needs
export const dynamic = "force-dynamic"

/**
 * Note: We could use generateSitemaps to separate the sitemaps, however that does not create the root sitemap.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isProduction() && !isDevelopment()) {
    // Deployment environments other than production should not generate sitemap
    return []
  }

  const baseUrl = getEnvVar("APP_PUBLIC_URL") || "https://geopodatki.si"
  const staticLastMod = new Date("2026-12-23T00:00:00.000Z")

  const rootUrl = new URL("/", baseUrl)
  const zemljevidUrl = new URL("/zemljevid", baseUrl)
  const legalizacijaUrl = new URL("/legalizacija", baseUrl)
  const kakoDelujeUrl = new URL("/kako-deluje", baseUrl)
  const izracunUrl = new URL("/izracun", baseUrl)
  const iskalnikUrl = new URL("/iskalnik", baseUrl)
  const pravnoUrl = new URL("/pravno", baseUrl)
  const sampleSummaryUrl = new URL("/povzetek/1736/412-3", baseUrl)
  const sampleKoUrl = new URL("/k.o./1736", baseUrl)
  const cenikZasebnikiUrl = new URL("/cenik/zasebniki", baseUrl)
  const cenikPodjetjaUrl = new URL("/cenik/podjetja", baseUrl)
  const ponudbaPoMeriUrl = new URL("/ponudba-po-meri", baseUrl)
  const partnerjiUrl = new URL("/partnerji", baseUrl)
  const apiDocsUrl = new URL("/api-docs", baseUrl)
  const vodnikIndexUrl = new URL("/vodnik", baseUrl)
  const vodnikGz1cUrl = new URL(
    "/vodnik/preverjanje-pred-legalizacijo-gz-1c",
    baseUrl
  )
  const vodnikMejaUrl = new URL(
    "/vodnik/urejena-meja-in-odstopanje-povrsine",
    baseUrl
  )
  const vodnikEzkUrl = new URL(
    "/vodnik/zakaj-ne-prikazujemo-lastnikov-ezk",
    baseUrl
  )

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: rootUrl.href,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: zemljevidUrl.href,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: legalizacijaUrl.href,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: kakoDelujeUrl.href,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: cenikZasebnikiUrl.href,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: cenikPodjetjaUrl.href,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: ponudbaPoMeriUrl.href,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: izracunUrl.href,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: iskalnikUrl.href,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: sampleSummaryUrl.href,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: sampleKoUrl.href,
      changeFrequency: "weekly",
      priority: 0.6,
    },
    {
      url: pravnoUrl.href,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: partnerjiUrl.href,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: apiDocsUrl.href,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: vodnikIndexUrl.href,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: vodnikGz1cUrl.href,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: vodnikMejaUrl.href,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: vodnikEzkUrl.href,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    ...[
      "/cenik",
      "/obcine",
      "/predlogi",
      "/slovar",
      "/vodnik/poplavna-nevarnost-plazovitost-vvo-in-obcinski-opn",
      "/vodnik/kako-brati-povzetek",
      "/vodnik/legalizacija-gz-1c",
      "/vodnik/nakup-stanovanja-v-bloku-etn-zvetl-prenova-in-potresna-varnost",
      "/vodnik/gradnja-prenova-in-predkupna-pravica-zvkd-evrd",
      "/vodnik/primer-nakup-hise-parcele-poplave-vvo-ev361-eiz",
      "/vodnik/primer-predpreverjanje-legalizacije-gz1-gz1b-gz1c",
      "/vodnik/primer-arhitekt-geodet-agencija-dxf-gpkg-pro-plus",
      "/pravno/impressum",
      "/pravno/pogoji",
      "/pravno/zasebnost",
      "/pravno/piskotki",
      "/pravno/viri",
    ].map((routePath) => {
      const routeUrl = new URL(routePath, baseUrl)

      return {
        url: routeUrl.href,
        changeFrequency: "monthly" as const,
        priority: 0.7,
      }
    }),
    ...SLOVENIAN_MUNICIPALITIES_212.map((m) => {
      const obcinaUrl = new URL(`/obcine/${m.slug}`, baseUrl)

      return {
        url: obcinaUrl.href,
        lastModified: staticLastMod,
        changeFrequency: "weekly" as const,
        priority: m.isMestna ? 0.8 : 0.6,
      }
    }),
  ]

  const promises = routing.locales.map((locale) =>
    generateLocalizedSitemap(locale)
  )
  const results = await Promise.allSettled(promises)

  const dynamicRoutes = results
    .filter((result) => result.status === "fulfilled")
    .reduce((acc, curr) => {
      acc.push(...curr.value)

      return acc
    }, [] as MetadataRoute.Sitemap)

  return [...staticRoutes, ...dynamicRoutes]
}

/**
 * Fetches all entries in a given collection - by default this is API::page.page
 * and generates sitemap entries for a single locale
 * @param locale locale to retrieve (must be defined in routing `@/lib/navigation`)
 * @returns Sitemap entries for a single locale
 */
async function generateLocalizedSitemap(
  locale: Locale
): Promise<MetadataRoute.Sitemap> {
  const pageEntities: Partial<
    Record<PageEntityUID, Awaited<ReturnType<typeof fetchAllPages>>["data"]>
  > = {}

  // Fetch all records for each entity individually
  for (const entityUid of pageEntityUids) {
    const entityResponse = await fetchAllPages(
      entityUid,
      locale,
      {
        populate: { seo: true },
        filters: {
          $or: [
            // No seo component configured -> include
            { seo: { $null: true } },
            // seo.metaRobots explicitly not set to noindex variants
            {
              seo: {
                metaRobots: {
                  $notIn: ["noindex", "noindex,nofollow", "noindex,follow"],
                },
              },
            },
            // seo.metaRobots is null/undefined -> include
            { seo: { metaRobots: { $null: true } } },
          ],
        },
      },
      // Cache the page list; the tag invalidates it instantly on page changes,
      // the TTL is a backstop.
      { next: { revalidate: 3600, tags: [strapiCacheTag("api::page.page")] } }
    )

    if (entityResponse.data.length > 0) {
      pageEntities[entityUid] = entityResponse.data
    }
  }

  /**
   * iterate over all pageable collections, and push each entry into the sitemap array,
   * alongside mapping of changeFrequency
   */
  return Object.entries(pageEntities).reduce((acc, [uid, pages]) => {
    for (const page of pages) {
      if (page.fullPath) {
        acc.push({
          url: createPublicFullPath(page.fullPath, String(page.locale)),
          lastModified: page.updatedAt ?? page.createdAt ?? undefined,
          changeFrequency:
            entityChangeFrequency[uid as PageEntityUID] ?? "monthly",
        })
      }
    }

    return acc
  }, [] as MetadataRoute.Sitemap)
}

// Should you have multiple "pageable" collections, add them to this array
const pageEntityUids = ["api::page.page"] as const

type PageEntityUID = (typeof pageEntityUids)[number]

/**
 * Object that determines default changeFrequency attribute for crawlers.
 * For example, pages may change once a month or year, whereas blog articles could update weekly
 */
const entityChangeFrequency: Record<
  PageEntityUID,
  MetadataRoute.Sitemap[number]["changeFrequency"]
> = {
  "api::page.page": "monthly",
}
