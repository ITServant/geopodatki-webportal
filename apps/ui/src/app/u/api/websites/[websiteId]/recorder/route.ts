import { connection, NextResponse, type NextRequest } from "next/server"

import { normalizeUmamiBaseUrl } from "@/lib/umami-proxy"

const WEBSITE_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Proxies Umami 3.5+ recorder configuration lookup:
 * `GET /u/api/websites/:websiteId/recorder` -> `${UMAMI_INTERNAL_URL}/api/websites/:websiteId/recorder`.
 *
 * `recorder.js` requires this endpoint to return `{ enabled, replayEnabled, heatmapEnabled, ... }`
 * before starting rrweb session replay or heatmap capture.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ websiteId: string }> }
) {
  await connection()
  const { websiteId } = await context.params

  if (!websiteId || !WEBSITE_ID_RE.test(websiteId)) {
    return NextResponse.json({ enabled: false }, { status: 400 })
  }

  const internalBaseUrl = normalizeUmamiBaseUrl(process.env.UMAMI_INTERNAL_URL)
  if (!internalBaseUrl) {
    return NextResponse.json({ enabled: false }, { status: 503 })
  }

  try {
    const upstream = await fetch(
      `${internalBaseUrl}/api/websites/${encodeURIComponent(websiteId)}/recorder`,
      {
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      }
    )

    const text = await upstream.text()

    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        "Content-Type":
          upstream.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      },
    })
  } catch {
    return NextResponse.json({ enabled: false }, { status: 502 })
  }
}
