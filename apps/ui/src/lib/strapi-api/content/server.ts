import "server-only"

import { strapiCacheTag } from "@repo/shared-data"
import { draftMode } from "next/headers"
import type { Locale } from "next-intl"

import { getEnvVar } from "@/lib/env-vars"
import { logNonBlockingError } from "@/lib/logging"
import { PublicStrapiClient } from "@/lib/strapi-api"
import type { CustomFetchOptions } from "@/types/general"
import type { UID } from "@/types/strapi-compat"

/**
 * Returns an ordered fallback chain for a requested locale.
 *
 * Reads `LOCALE_FALLBACKS` (comma-separated, e.g. `sl,en`) and builds a list
 * excluding the requested locale itself. When the env var is not set, defaults
 * to `sl,en` (Slovenian first, then English).
 */
export function getLocaleFallbackChain(requestedLocale: Locale): Locale[] {
  const raw = getEnvVar("LOCALE_FALLBACKS") ?? "sl,en"

  return raw
    .split(",")
    .map((l) => l.trim())
    .filter((l): l is Locale => l !== "" && l !== requestedLocale)
}

// ------ Locale-aware fallback fetchers

interface FallbackResult<T> {
  data: T | null
  resolvedLocale: Locale | null
}

/**
 * Tries the requested locale first, then walks the fallback chain. Returns the
 * first non-null result together with the locale it was found in.
 */
async function withLocaleFallback<T>(
  fetchFn: (locale: Locale) => Promise<T | undefined | null>,
  locale: Locale
): Promise<FallbackResult<NonNullable<T>>> {
  const data = await fetchFn(locale)
  if (data != null)
    return { data: data as NonNullable<T>, resolvedLocale: locale }

  for (const fallbackLocale of getLocaleFallbackChain(locale)) {
    const fallbackData = await fetchFn(fallbackLocale)
    if (fallbackData != null) {
      return {
        data: fallbackData as NonNullable<T>,
        resolvedLocale: fallbackLocale,
      }
    }
  }

  return { data: null, resolvedLocale: null }
}

// ------ Page fetching functions
export async function fetchPage(
  fullPath: string,
  locale: Locale,
  requestInit?: RequestInit,
  options?: CustomFetchOptions
) {
  const dm = await draftMode()

  try {
    return await PublicStrapiClient.fetchOneByFullPath(
      "api::page.page",
      fullPath,
      {
        locale,
        status: dm.isEnabled ? "draft" : "published",
        populate: { seo: "smart", content: "smart" },
      },
      {
        ...requestInit,
        next: {
          ...requestInit?.next,
          revalidate: requestInit?.next?.revalidate ?? 120,
        },
      },
      options
    )
  } catch (e: unknown) {
    logNonBlockingError({
      message: `Error fetching page '${fullPath}' for locale '${locale}'`,
      error: {
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      },
    })
  }
}

/**
 * Fetches a page with automatic locale fallback.
 *
 * Tries the requested locale first. If the page is not available, walks the
 * fallback chain (default: `sl, en`). Returns the response and the locale it
 * was actually found in, so the caller can issue a redirect when the resolved
 * locale differs from the requested one.
 */
export async function fetchPageWithFallback(
  fullPath: string,
  locale: Locale,
  requestInit?: RequestInit,
  options?: CustomFetchOptions
) {
  const result = await withLocaleFallback(async (l) => {
    const resp = await fetchPage(fullPath, l, requestInit, options)
    // Strapi returns `{ data: null }` when the page doesn't exist in a
    // locale — treat that as "not found" so the fallback chain continues.
    if (resp?.data == null) return

    return resp
  }, locale)

  return {
    response: result.data,
    resolvedLocale: result.resolvedLocale,
  }
}

export async function fetchAllPages(
  uid: Extract<UID.ContentType, "api::page.page"> = "api::page.page",
  locale?: Locale,
  params?: Record<string, unknown>,
  requestInit?: RequestInit
) {
  try {
    return await PublicStrapiClient.fetchAll(
      uid,
      {
        locale,
        fields: ["fullPath", "locale", "updatedAt", "createdAt", "slug"],
        populate: {},
        status: "published",
        ...params,
      },
      requestInit
    )
  } catch (e: unknown) {
    logNonBlockingError({
      message: `Error fetching all pages for locale '${locale}'`,
      error: {
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      },
    })

    return { data: [] }
  }
}

// ------ SEO fetching functions

export async function fetchSeo(
  // eslint-disable-next-line @typescript-eslint/default-param-last
  uid: Extract<UID.ContentType, "api::page.page"> = "api::page.page",
  fullPath: string | null,
  locale: Locale
) {
  try {
    return await PublicStrapiClient.fetchOneByFullPath(uid, fullPath, {
      locale,
      populate: {
        seo: "smart",
        localizations: true,
      },
    })
  } catch (e: unknown) {
    logNonBlockingError({
      message: `Error fetching SEO for '${uid}' with fullPath '${fullPath}' for locale '${locale}'`,
      error: {
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      },
    })
  }
}

// ------ Navbar fetching functions

export async function fetchNavbar(locale: Locale) {
  try {
    return await PublicStrapiClient.fetchOne(
      "api::navbar.navbar",
      undefined,
      {
        locale,
        populate: {
          logoImage: "smart",
          primaryButtons: "smart",
          navbarItems: "smart",
        },
      },
      {
        next: {
          revalidate: 600, // 10 minutes; tag-revalidated on Strapi publish
          tags: [strapiCacheTag("api::navbar.navbar")],
        },
      }
    )
  } catch (e: unknown) {
    logNonBlockingError({
      message: `Error fetching navbar for locale '${locale}'`,
      error: {
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      },
    })
  }
}

/**
 * Fetches navbar with locale fallback, so the shell always renders even when
 * the requested locale has no translation yet.
 */
export async function fetchNavbarWithFallback(locale: Locale) {
  return withLocaleFallback(async (l) => {
    const resp = await fetchNavbar(l)
    if (resp?.data == null) return

    return resp
  }, locale)
}

// ------ Footer fetching functions

export async function fetchFooter(locale: Locale) {
  try {
    return await PublicStrapiClient.fetchOne(
      "api::footer.footer",
      undefined,
      {
        locale,
        populate: {
          sections: "smart",
          logoImage: "smart",
          links: "smart",
        },
      },
      {
        next: {
          revalidate: 600, // 10 minutes; tag-revalidated on Strapi publish
          tags: [strapiCacheTag("api::footer.footer")],
        },
      }
    )
  } catch (e: unknown) {
    logNonBlockingError({
      message: `Error fetching footer for locale '${locale}'`,
      error: {
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      },
    })
  }
}

/**
 * Fetches footer with locale fallback, so the shell always renders even when
 * the requested locale has no translation yet.
 */
export async function fetchFooterWithFallback(locale: Locale) {
  return withLocaleFallback(async (l) => {
    const resp = await fetchFooter(l)
    if (resp?.data == null) return

    return resp
  }, locale)
}

// ------ Redirect fetching functions

export async function fetchRedirects() {
  try {
    // fetchAll paginates through every page — a redirect list capped at one
    // page would silently drop redirects beyond the page size (easy to hit
    // after a site migration).
    const response = await PublicStrapiClient.fetchAll(
      "api::redirect.redirect",
      {
        status: "published",
      },
      {
        // Redirects are cached in-process by `src/lib/redirects.ts`. Avoid
        // stacking Next's Data Cache underneath it, because proxy refreshes
        // should decide freshness from the local stale-while-refresh cache.
        cache: "no-store",
      }
    )

    return response.data
  } catch (e: unknown) {
    logNonBlockingError({
      message: "Error fetching redirects",
      error: {
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
      },
    })

    // Rethrow instead of returning [] — the redirect cache must distinguish
    // "no redirects exist" from "Strapi unreachable". An empty list here would
    // be cached and wipe the last known good redirects for a full TTL.
    throw e instanceof Error ? e : new Error(String(e))
  }
}
