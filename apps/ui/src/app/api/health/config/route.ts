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
  const webhookSecret = process.env.CONTROL_PLANE_WEBHOOK_SECRET
  const authHeader = request.headers.get("authorization")

  if (webhookSecret && authHeader !== `Bearer ${webhookSecret}`) {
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
