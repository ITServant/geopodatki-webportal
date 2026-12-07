import { toNextJsHandler } from "better-auth/next-js"
import { NextResponse } from "next/server"

import { getControlPlaneAuth } from "@/lib/passkey-auth"

export async function GET(req: Request) {
  const auth = getControlPlaneAuth()
  if (!auth) {
    return NextResponse.json(
      { error: "Control-plane auth is not configured" },
      { status: 503 }
    )
  }

  return toNextJsHandler(auth).GET(req)
}

export async function POST(req: Request) {
  const auth = getControlPlaneAuth()
  if (!auth) {
    return NextResponse.json(
      { error: "Control-plane auth is not configured" },
      { status: 503 }
    )
  }

  return toNextJsHandler(auth).POST(req)
}
