export interface UmamiWebsiteStats {
  websiteId: string
  windowDays: number
  visitors: number
  pageviews: number
  bounceRate: number
}

export async function fetchUmamiStats(
  websiteId: string | null | undefined,
  options?: {
    windowDays?: number
    baseUrl?: string
    apiToken?: string
    fetchFn?: typeof fetch
  }
): Promise<UmamiWebsiteStats | null> {
  if (!websiteId) {
    return null
  }

  const baseUrl = (
    options?.baseUrl ??
    process.env.UMAMI_BASE_URL ??
    "https://analytics.sluga.me"
  ).replace(/\/$/, "")
  const apiToken = options?.apiToken ?? process.env.UMAMI_API_TOKEN

  if (!apiToken) {
    return null
  }

  const windowDays = options?.windowDays ?? 30
  const endAt = Date.now()
  const startAt = endAt - windowDays * 24 * 60 * 60 * 1000
  const url = `${baseUrl}/api/websites/${encodeURIComponent(websiteId)}/stats?startAt=${startAt}&endAt=${endAt}`
  const fetchFn = options?.fetchFn ?? fetch

  try {
    const response = await fetchFn(url, {
      headers: {
        authorization: `Bearer ${apiToken}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(4000),
    })

    if (!response.ok) {
      return null
    }

    const data = (await response.json()) as {
      visitors?: number | { value?: number }
      pageviews?: number | { value?: number }
      bounces?: number | { value?: number }
    }

    const visitors =
      typeof data.visitors === "number"
        ? data.visitors
        : (data.visitors?.value ?? 0)
    const pageviews =
      typeof data.pageviews === "number"
        ? data.pageviews
        : (data.pageviews?.value ?? 0)
    const bounces =
      typeof data.bounces === "number"
        ? data.bounces
        : (data.bounces?.value ?? 0)

    const bounceRate = visitors > 0 ? Math.round((bounces / visitors) * 100) : 0

    return {
      websiteId,
      windowDays,
      visitors,
      pageviews,
      bounceRate,
    }
  } catch {
    return null
  }
}
