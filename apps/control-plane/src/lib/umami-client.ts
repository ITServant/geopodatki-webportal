export interface UmamiWebsiteStats {
  websiteId: string
  windowDays: number
  visitors: number
  pageviews: number
  visits: number
  bounces: number
  totaltime: number
  bounceRate: number
  avgVisitDurationSec: number
}

export interface UmamiMetricItem {
  x: string
  y: number
}

export interface UmamiAnalyticsReport extends UmamiWebsiteStats {
  available: boolean
  missingToken: boolean
  activeVisitors: number
  pageviews7d: number
  pageviews30d: number
  visitors30d: number
  visits30d: number
  topPages: UmamiMetricItem[]
  referrers: UmamiMetricItem[]
  languages: UmamiMetricItem[]
  events: UmamiMetricItem[]
  devices: UmamiMetricItem[]
  browsers: UmamiMetricItem[]
}

function parseUmamiNumber(
  val: number | undefined | { value?: number }
): number {
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : 0
  }
  if (
    typeof val === "object" &&
    val !== null &&
    typeof val.value === "number" &&
    Number.isFinite(val.value)
  ) {
    return val.value
  }

  return 0
}

function resolveUmamiApiBaseUrl(override?: string): string {
  return (
    override ??
    process.env.UMAMI_UPSTREAM_URL ??
    process.env.UMAMI_INTERNAL_URL ??
    process.env.UMAMI_BASE_URL ??
    "https://stats.sluga.me"
  ).replace(/\/$/, "")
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

  const baseUrl = resolveUmamiApiBaseUrl(options?.baseUrl)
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
      visits?: number | { value?: number }
      bounces?: number | { value?: number }
      totaltime?: number | { value?: number }
    }

    const visitors = parseUmamiNumber(data.visitors)
    const pageviews = parseUmamiNumber(data.pageviews)
    const visits = parseUmamiNumber(data.visits)
    const bounces = parseUmamiNumber(data.bounces)
    const totaltime = parseUmamiNumber(data.totaltime)

    const denom = visits > 0 ? visits : visitors
    const bounceRate = denom > 0 ? Math.round((bounces / denom) * 100) : 0
    const avgVisitDurationSec = visits > 0 ? Math.round(totaltime / visits) : 0

    return {
      websiteId,
      windowDays,
      visitors,
      pageviews,
      visits,
      bounces,
      totaltime,
      bounceRate,
      avgVisitDurationSec,
    }
  } catch {
    return null
  }
}

async function fetchUmamiActiveVisitors(
  baseUrl: string,
  websiteId: string,
  apiToken: string,
  fetchFn: typeof fetch
): Promise<number> {
  try {
    const url = `${baseUrl}/api/websites/${encodeURIComponent(websiteId)}/active`
    const res = await fetchFn(url, {
      headers: {
        authorization: `Bearer ${apiToken}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return 0
    const data = (await res.json()) as
      | { x?: number }[]
      | { visitors?: number; x?: number }
    if (Array.isArray(data)) {
      return typeof data[0]?.x === "number" ? data[0].x : 0
    }
    if (typeof data.visitors === "number") return data.visitors
    if (typeof data.x === "number") return data.x

    return 0
  } catch {
    return 0
  }
}

type UmamiMetricType =
  | "path"
  | "url"
  | "referrer"
  | "language"
  | "event"
  | "device"
  | "browser"

async function fetchUmamiMetrics(
  baseUrl: string,
  websiteId: string,
  apiToken: string,
  type: UmamiMetricType,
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
  const apiToken = (options?.apiToken ?? process.env.UMAMI_API_TOKEN)?.trim()
  const missingToken = !apiToken
  const fallback: UmamiAnalyticsReport = {
    available: false,
    missingToken,
    websiteId: websiteId ?? "",
    windowDays,
    visitors: 0,
    pageviews: 0,
    visits: 0,
    bounces: 0,
    totaltime: 0,
    bounceRate: 0,
    avgVisitDurationSec: 0,
    activeVisitors: 0,
    pageviews7d: 0,
    pageviews30d: 0,
    visitors30d: 0,
    visits30d: 0,
    topPages: [],
    referrers: [],
    languages: [],
    events: [],
    devices: [],
    browsers: [],
  }
  if (!websiteId || !apiToken) return fallback

  const baseUrl = resolveUmamiApiBaseUrl(options?.baseUrl)
  const fetchFn = options?.fetchFn ?? fetch
  const endAt = Date.now()
  const startAt = endAt - windowDays * 24 * 60 * 60 * 1000

  const [
    activeVisitors,
    stats7d,
    stats30d,
    topPagesByPath,
    referrers,
    languages,
    events,
    devices,
    browsers,
  ] = await Promise.all([
    fetchUmamiActiveVisitors(baseUrl, websiteId, apiToken, fetchFn),
    fetchUmamiStats(websiteId, { windowDays: 7, baseUrl, apiToken, fetchFn }),
    fetchUmamiStats(websiteId, { windowDays: 30, baseUrl, apiToken, fetchFn }),
    fetchUmamiMetrics(
      baseUrl,
      websiteId,
      apiToken,
      "path",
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
    fetchUmamiMetrics(
      baseUrl,
      websiteId,
      apiToken,
      "language",
      startAt,
      endAt,
      fetchFn
    ),
    fetchUmamiMetrics(
      baseUrl,
      websiteId,
      apiToken,
      "event",
      startAt,
      endAt,
      fetchFn
    ),
    fetchUmamiMetrics(
      baseUrl,
      websiteId,
      apiToken,
      "device",
      startAt,
      endAt,
      fetchFn
    ),
    fetchUmamiMetrics(
      baseUrl,
      websiteId,
      apiToken,
      "browser",
      startAt,
      endAt,
      fetchFn
    ),
  ])

  const topPages =
    topPagesByPath.length > 0
      ? topPagesByPath
      : await fetchUmamiMetrics(
          baseUrl,
          websiteId,
          apiToken,
          "url",
          startAt,
          endAt,
          fetchFn
        )

  const selectedStats = windowDays === 7 ? stats7d : stats30d
  if (!selectedStats && !stats7d && !stats30d) return fallback
  const activeStats = selectedStats ?? stats30d ?? stats7d!

  return {
    available: true,
    missingToken: false,
    ...activeStats,
    windowDays,
    activeVisitors,
    pageviews7d: stats7d?.pageviews ?? 0,
    pageviews30d: stats30d?.pageviews ?? 0,
    visitors30d: stats30d?.visitors ?? 0,
    visits30d: stats30d?.visits ?? 0,
    topPages,
    referrers,
    languages,
    events,
    devices,
    browsers,
  }
}
