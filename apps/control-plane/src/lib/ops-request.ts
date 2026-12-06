import { NextResponse, type NextRequest } from "next/server"

import type { OperatorAuthResult } from "./operator-auth"

export function authErrorResponse(auth: OperatorAuthResult) {
  return NextResponse.json(
    { error: auth.reason ?? "Unauthorized" },
    { status: auth.status === 403 ? 403 : 401 }
  )
}

export function verifySameOrigin(req: NextRequest): NextResponse | null {
  const origin = req.headers.get("origin")
  if (!origin) return null

  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host")
  if (!host) return null

  try {
    const originUrl = new URL(origin)
    if (originUrl.host !== host) {
      return NextResponse.json(
        { error: "Cross-origin request rejected" },
        { status: 403 }
      )
    }
  } catch {
    return NextResponse.json(
      { error: "Invalid Origin header" },
      { status: 403 }
    )
  }

  return null
}
