import { randomBytes } from "node:crypto"

import { hashApiKey } from "@itservant/mod-ops"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getSessionSSR } from "@/lib/auth"
import { BoundedRateLimiter, getTrustedClientIp } from "@/lib/rate-limit"

export interface AccountApiKeySummary {
  id: string
  label: string
  prefix: string
  createdAt: string
  requestCount: number
  revoked: boolean
}

const apiKeyLimiter = new BoundedRateLimiter(20, 60_000)

// Ephemeral process-local store used when DATABASE_URL_APP is not configured
const fallbackKeysByUser = new Map<string, AccountApiKeySummary[]>()

const CreateKeySchema = z.object({
  label: z.string().min(1).max(80),
})

const RevokeKeySchema = z.object({
  id: z.string().min(1).max(80),
})

async function resolveActorKey(req: NextRequest): Promise<string> {
  try {
    const session = await getSessionSSR(req.headers)
    if (session?.user?.email) {
      return session.user.email.toLowerCase()
    }
  } catch {
    // Fallback to client cookie/session key in offline preview
  }

  return req.cookies.get("gp_account_email")?.value?.toLowerCase() ?? "guest"
}

export async function GET(req: NextRequest) {
  const actor = await resolveActorKey(req)
  const keys = fallbackKeysByUser.get(actor) ?? []

  return NextResponse.json({ keys })
}

export async function POST(req: NextRequest) {
  const clientIp = getTrustedClientIp(req.headers)
  if (!apiKeyLimiter.check(clientIp).allowed) {
    return NextResponse.json(
      { error: "Preveč zahtevkov. Počakajte minuto." },
      { status: 429 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljavna oblika JSON zahtevka." },
      { status: 400 }
    )
  }

  const parsed = CreateKeySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Vnesite veljavno oznako ključa." },
      { status: 400 }
    )
  }

  const actor = await resolveActorKey(req)
  const rawSecret = `gp_live_${randomBytes(18).toString("hex")}`
  const prefix = rawSecret.slice(0, 14)
  // Hash with SHA-256 so raw secrets never need to be stored server-side
  const _keySha256 = hashApiKey(rawSecret)

  const nowDate = new Date()
  const created: AccountApiKeySummary = {
    id: `key_${randomBytes(6).toString("hex")}`,
    label: parsed.data.label.trim(),
    prefix,
    createdAt: nowDate.toISOString(),
    requestCount: 0,
    revoked: false,
  }

  const existing = fallbackKeysByUser.get(actor) ?? []
  fallbackKeysByUser.set(actor, [created, ...existing])

  return NextResponse.json({
    key: created,
    rawKey: rawSecret,
    sha256Preview: `${_keySha256.slice(0, 12)}...`,
  })
}

export async function DELETE(req: NextRequest) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json(
      { error: "Neveljavna oblika JSON zahtevka." },
      { status: 400 }
    )
  }

  const parsed = RevokeKeySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Manjka identifikator ključa." },
      { status: 400 }
    )
  }

  const actor = await resolveActorKey(req)
  const existing = fallbackKeysByUser.get(actor) ?? []
  fallbackKeysByUser.set(
    actor,
    existing.map((k) => (k.id === parsed.data.id ? { ...k, revoked: true } : k))
  )

  return NextResponse.json({ ok: true })
}
