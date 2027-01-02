import { NextResponse, type NextRequest } from "next/server"

import {
  isSafeEmailAttachmentKey,
  resolveSafeDownloadContentType,
  sanitizeAttachmentFilename,
} from "@/lib/email-attachments"
import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { authErrorResponse } from "@/lib/ops-request"
import {
  getEmailAttachmentFromS3,
  getS3EmailAttachmentConfig,
} from "@/lib/s3-attachments"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const auth = await authorizeControlPlaneOperator(req.headers)
  if (!auth.authorized) {
    return authErrorResponse(auth)
  }

  const key = req.nextUrl.searchParams.get("key")?.trim() ?? ""
  if (!isSafeEmailAttachmentKey(key)) {
    return NextResponse.json(
      { error: "Neveljaven ključ priloge." },
      { status: 400 }
    )
  }

  if (!getS3EmailAttachmentConfig()) {
    return NextResponse.json(
      { error: "Shramba prilog (S3/RustFS) ni nastavljena." },
      { status: 503 }
    )
  }

  const bucket = req.nextUrl.searchParams.get("bucket")?.trim() || null
  const requestedFilename = req.nextUrl.searchParams.get("filename")?.trim()
  const keyBasename = key.split("/").pop() ?? "priloga"
  const safeFilename = sanitizeAttachmentFilename(
    requestedFilename || keyBasename
  )

  const file = await getEmailAttachmentFromS3({ bucket, objectKey: key })
  if (!file) {
    return NextResponse.json(
      { error: "Priloga ne obstaja ali ni dosegljiva v shrambi." },
      { status: 404 }
    )
  }

  const safeContentType = resolveSafeDownloadContentType(
    safeFilename,
    file.contentType
  )
  const asciiFilename = [...safeFilename]
    .map((ch) => {
      const code = ch.codePointAt(0) ?? 0

      return code >= 0x20 && code <= 0x7e && ch !== '"' ? ch : "_"
    })
    .join("")

  return new NextResponse(Buffer.from(file.bytes), {
    status: 200,
    headers: {
      "Content-Type": safeContentType,
      "Content-Disposition": `attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  })
}
