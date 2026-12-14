import { createHmac, timingSafeEqual } from "node:crypto"

import {
  recordEmailSuppression,
  type MinimalPgQueryClient,
} from "@itservant/mod-ops"
import { getAppDb } from "@repo/db"
import { NextResponse, type NextRequest } from "next/server"

function verifySvixSignature(
  rawBody: string,
  headers: Headers,
  secret: string
): boolean {
  const svixId = headers.get("svix-id")
  const svixTimestamp = headers.get("svix-timestamp")
  const svixSignature = headers.get("svix-signature")
  if (!svixId || !svixTimestamp || !svixSignature) return false

  const cleanSecret = secret.startsWith("whsec_")
    ? secret.slice("whsec_".length)
    : secret
  // eslint-disable-next-line unicorn/prefer-uint8array-base64 -- Node Buffer base64 decode for Svix secret
  const key = Buffer.from(cleanSecret, "base64")
  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`
  const expected = createHmac("sha256", key)
    .update(signedContent)
    .digest("base64")

  const signatures = svixSignature
    .split(" ")
    .map((s) => s.split(",", 2)[1] ?? "")
    .filter(Boolean)

  for (const sig of signatures) {
    const a = Buffer.from(sig, "utf8")
    const b = Buffer.from(expected, "utf8")
    if (a.length === b.length && timingSafeEqual(a, b)) {
      return true
    }
  }

  return false
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text()
  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET?.trim()

  if (
    webhookSecret &&
    !verifySvixSignature(rawBody, req.headers, webhookSecret)
  ) {
    return NextResponse.json(
      { error: "Invalid webhook signature" },
      { status: 401 }
    )
  }

  let event: {
    type?: string
    data?: {
      email_id?: string
      to?: string[] | string
      bounce?: { message?: string; subType?: string }
    }
  }
  try {
    event = JSON.parse(rawBody) as typeof event
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const eventType = event.type ?? ""
  if (eventType !== "email.bounced" && eventType !== "email.complained") {
    return NextResponse.json({ ok: true, ignored: eventType })
  }

  const recipients = Array.isArray(event.data?.to)
    ? event.data.to
    : typeof event.data?.to === "string"
      ? [event.data.to]
      : []

  const appDbUrl = process.env.DATABASE_URL_APP?.trim()
  if (appDbUrl && recipients.length > 0) {
    const db = getAppDb(appDbUrl) as unknown as {
      $client?: MinimalPgQueryClient
    }
    if (db.$client) {
      const reason =
        eventType === "email.bounced"
          ? `bounce:${event.data?.bounce?.subType ?? "hard"}:${event.data?.bounce?.message ?? ""}`
          : "spam_complaint"
      for (const email of recipients) {
        await recordEmailSuppression(
          db.$client,
          email,
          reason,
          "resend_webhook",
          event.data?.email_id ?? null
        )
      }
    }
  }

  return NextResponse.json({ ok: true, suppressed: recipients.length })
}
