import { NextResponse, type NextRequest } from "next/server"

import { buildTrialManifestAndCli } from "@/lib/manifest-trial"
import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { verifySameOrigin } from "@/lib/ops-request"

export async function POST(request: NextRequest) {
  const csrfErr = verifySameOrigin(request)
  if (csrfErr) return csrfErr

  const auth = await authorizeControlPlaneOperator(request.headers)

  if (!auth.authorized) {
    return NextResponse.json(
      { error: auth.reason ?? "Unauthorized" },
      { status: auth.status }
    )
  }

  let body: {
    brandId?: string
    recommendedModule?: string | null
    currentModules?: string[]
  }

  try {
    body = (await request.json()) as {
      brandId?: string
      recommendedModule?: string | null
      currentModules?: string[]
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  if (!body.brandId || body.brandId.trim().length === 0) {
    return NextResponse.json({ error: "brandId is required" }, { status: 400 })
  }

  const baseModules = Array.isArray(body.currentModules)
    ? body.currentModules
    : ["consent", "forms"]
  const modules = body.recommendedModule
    ? [...baseModules, body.recommendedModule]
    : baseModules

  const result = buildTrialManifestAndCli({
    brandId: body.brandId.trim(),
    modules,
    privateKeyPem: process.env.CONTROL_PLANE_TRIAL_ED25519_PRIVATE_KEY,
  })

  return NextResponse.json(result)
}
