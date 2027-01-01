const PARCEL_PATH_RE =
  /^(\/(?:sl|en|de))?\/(analiza|povzetek)\/[^/?#]+\/[^/?#]+(?:\/.*)?$/

/**
 * Strips query parameters and hash fragments and normalizes dynamic parcel paths:
 * - `/analiza/<ko>/<st>` -> `/analiza/:ko/:st`
 * - `/povzetek/<ko>/<st>` -> `/povzetek/:ko/:st`
 * Preserves public marketing/SEO paths such as `/obcine/<slug>`, `/cenik`, `/legalizacija`.
 */
export function normalizeUmamiUrl(rawUrl: string): string {
  if (!rawUrl) return rawUrl

  let pathname: string
  let originPrefix = ""

  if (/^https?:\/\//i.test(rawUrl)) {
    try {
      const parsed = new URL(rawUrl)
      originPrefix = parsed.origin
      pathname = parsed.pathname
    } catch {
      pathname = rawUrl.split(/[?#]/, 1)[0] ?? rawUrl
    }
  } else {
    pathname = rawUrl.split(/[?#]/, 1)[0] ?? rawUrl
    if (pathname && !pathname.startsWith("/")) {
      pathname = `/${pathname}`
    }
  }

  const normalized = pathname.replace(PARCEL_PATH_RE, (_, locale, section) => {
    const prefix = typeof locale === "string" ? locale : ""

    return `${prefix}/${section}/:ko/:st`
  })

  return `${originPrefix}${normalized}`
}
