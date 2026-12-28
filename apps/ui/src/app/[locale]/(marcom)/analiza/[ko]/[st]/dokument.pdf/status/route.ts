import { NextResponse, type NextRequest } from "next/server"

import { REPORT_V4_RENDERER_VERSION } from "@/lib/pdf-v4/report-cache"
import {
  getObjectWithMetadata,
  validatePdfBufferWithSha256,
} from "@/lib/s3-storage"

const SHA256_HEX_RE = /^[a-f0-9]{64}$/

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ ko: string; st: string }> }
) {
  const { ko, st } = await context.params
  const payloadKey = req.nextUrl.searchParams.get("k")?.trim().toLowerCase()
  if (!payloadKey || !SHA256_HEX_RE.test(payloadKey)) {
    return NextResponse.json(
      { error: "Manjkajoč ali neveljaven parameter k." },
      { status: 400 }
    )
  }

  const s3CacheKey = `pdf/v4/${REPORT_V4_RENDERER_VERSION}/${payloadKey}.pdf`
  try {
    const cached = await getObjectWithMetadata(s3CacheKey)
    if (cached) {
      const expectedSha = cached.metadata.sha256 ?? null
      const validation = validatePdfBufferWithSha256(cached.bytes, expectedSha)
      if (validation.valid) {
        const downloadUrl = `/analiza/${encodeURIComponent(ko)}/${encodeURIComponent(st)}/dokument.pdf`

        return NextResponse.json(
          {
            status: "ready",
            payloadKey,
            sha256: validation.sha256,
            rendererVersion: REPORT_V4_RENDERER_VERSION,
            downloadUrl,
          },
          {
            status: 200,
            headers: {
              "Cache-Control": "private, no-store",
            },
          }
        )
      }
    }
  } catch {
    // Treat transient S3 lookup errors as pending so client retries cleanly
  }

  return NextResponse.json(
    {
      status: "pending",
      payloadKey,
      rendererVersion: REPORT_V4_RENDERER_VERSION,
      retryAfterSeconds: 3,
    },
    {
      status: 202,
      headers: {
        "Retry-After": "3",
        "Cache-Control": "private, no-store",
      },
    }
  )
}
