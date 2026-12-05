import { createHash } from "node:crypto"

import { NextResponse } from "next/server"

import { evaluateStaleHeartbeats } from "@/lib/advisory-radar"
import { verifyBearerToken } from "@/lib/auth"
import { getControlPlaneDb } from "@/lib/db-control-plane"
import { authorizeControlPlaneOperator } from "@/lib/operator-auth"

export async function POST(request: Request) {
  const cronSecret = process.env.CRON_SECRET
  const authHeader = request.headers.get("authorization")

  let authorized = false

  if (cronSecret && authHeader) {
    const expectedHash = createHash("sha256")
      .update(cronSecret, "utf8")
      .digest("hex")

    authorized = verifyBearerToken(authHeader, expectedHash)
  }

  if (!authorized) {
    const operatorAuth = await authorizeControlPlaneOperator(request.headers)

    if (!operatorAuth.authorized) {
      return NextResponse.json(
        { error: operatorAuth.reason ?? "Unauthorized" },
        { status: operatorAuth.status }
      )
    }
  }

  const db = getControlPlaneDb()

  if (!db) {
    return NextResponse.json(
      { error: "Control plane database is not configured" },
      { status: 503 }
    )
  }

  const result = await evaluateStaleHeartbeats(db)

  return NextResponse.json({
    ok: true,
    ...result,
  })
}
