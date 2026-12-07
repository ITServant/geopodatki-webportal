import { createHash, timingSafeEqual } from "node:crypto"

import { NextResponse } from "next/server"

import { MODULE_REGISTRY } from "@/modules/registry.generated"

export const dynamic = "force-dynamic"

export async function GET() {
  const enabledModules = Object.entries(MODULE_REGISTRY)
    .filter(([, mod]) => mod.enabled)
    .map(([key]) => key)

  const epoch = Number(process.env.BUILD_MIN_EPOCH || 0)
  const source = process.env.CONTROL_PLANE_ENDPOINT ? "remote" : "build_default"
  const stale = false
  const now = new Date()

  return NextResponse.json(
    {
      status: "ok",
      epoch,
      source,
      stale,
      enabledModules,
      timestamp: now.toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Content-Type": "application/json",
      },
    }
  )
}

export async function POST(request: Request) {
  const webhookSecret = process.env.CONTROL_PLANE_WEBHOOK_SECRET?.trim()
  if (!webhookSecret) {
    return NextResponse.json(
      { error: "Webhook secret is not configured" },
      { status: 503 }
    )
  }

  const authHeader = request.headers.get("authorization") ?? ""
  const expected = `Bearer ${webhookSecret}`
  const authHash = createHash("sha256").update(authHeader, "utf8").digest()
  const expectedHash = createHash("sha256").update(expected, "utf8").digest()
  if (!timingSafeEqual(authHash, expectedHash)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const coolifyWebhookUrl = process.env.COOLIFY_REDEPLOY_WEBHOOK_URL
  if (coolifyWebhookUrl) {
    try {
      await fetch(coolifyWebhookUrl, { method: "POST" })
    } catch {
      return NextResponse.json(
        { error: "Failed to trigger redeploy webhook" },
        { status: 502 }
      )
    }
  }

  return NextResponse.json({ status: "acknowledged" }, { status: 200 })
}
