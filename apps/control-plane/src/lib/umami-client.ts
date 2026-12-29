export interface UmamiWebsiteStats {
  websiteId: string
  windowDays: number
  visitors: number
  pageviews: number
  bounceRate: number
}

export interface UmamiMetricItem {
  x: string
  y: number
}

export interface UmamiAnalyticsReport extends UmamiWebsiteStats {
  available: boolean
  topPages: UmamiMetricItem[]
  referrers: UmamiMetricItem[]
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
    process.env.UMAMI_UPSTREAM_URL ??
    process.env.UMAMI_INTERNAL_URL ??
    process.env.UMAMI_BASE_URL ??
    "https://stats.sluga.me"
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

async function fetchUmamiMetrics(
  baseUrl: string,
  websiteId: string,
  apiToken: string,
  type: "url" | "referrer",
  startAt: number,
  endAt: number,
  fetchFn: typeof fetch
): Promise<UmamiMetricItem[]> {
  try {
    const url = `${baseUrl}/api/websites/${encodeURIComponent(websiteId)}/metrics?startAt=${startAt}&endAt=${endAt}&type=${type}`
    const res = await fetchFn(url, {
      headers: {
        authorization: `Bearer ${apiToken}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return []
    const rows = (await res.json()) as { x?: string; y?: number }[]
    if (!Array.isArray(rows)) return []

    return rows
      .filter((r) => typeof r.x === "string" && typeof r.y === "number")
      .slice(0, 10)
      .map((r) => ({ x: r.x!, y: r.y! }))
  } catch {
    return []
  }
}

export async function fetchUmamiAnalyticsReport(
  websiteId: string | null | undefined,
  options?: {
    range?: "7d" | "30d"
    baseUrl?: string
    apiToken?: string
    fetchFn?: typeof fetch
  }
): Promise<UmamiAnalyticsReport> {
  const windowDays = options?.range === "7d" ? 7 : 30
  const fallback: UmamiAnalyticsReport = {
    available: false,
    websiteId: websiteId ?? "",
    windowDays,
    visitors: 0,
    pageviews: 0,
    bounceRate: 0,
    topPages: [],
    referrers: [],
  }
  if (!websiteId) return fallback

  const baseUrl = (
    options?.baseUrl ??
    process.env.UMAMI_UPSTREAM_URL ??
    process.env.UMAMI_INTERNAL_URL ??
    process.env.UMAMI_BASE_URL ??
    "https://stats.sluga.me"
  ).replace(/\/$/, "")
  const apiToken = options?.apiToken ?? process.env.UMAMI_API_TOKEN
  if (!apiToken) return fallback

  const fetchFn = options?.fetchFn ?? fetch
  const endAt = Date.now()
  const startAt = endAt - windowDays * 24 * 60 * 60 * 1000

  const [stats, topPages, referrers] = await Promise.all([
    fetchUmamiStats(websiteId, { windowDays, baseUrl, apiToken, fetchFn }),
    fetchUmamiMetrics(
      baseUrl,
      websiteId,
      apiToken,
      "url",
      startAt,
      endAt,
      fetchFn
    ),
    fetchUmamiMetrics(
      baseUrl,
      websiteId,
      apiToken,
      "referrer",
      startAt,
      endAt,
      fetchFn
    ),
  ])

  if (!stats) return fallback

  return {
    available: true,
    ...stats,
    topPages,
    referrers,
  }
}
