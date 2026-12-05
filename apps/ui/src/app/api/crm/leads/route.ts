import { validateVatFormat } from "@itservant/mod-crm"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

const LeadCaptureSchema = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email(),
  track: z.enum(["owner_waitlist", "pro_partner_waitlist"]).optional(),
  consentAccepted: z.boolean().optional(),
  vatCountry: z.string().trim().length(2).optional(),
  vatId: z.string().trim().max(32).optional(),
  source: z.string().trim().max(64).optional(),
})

/**
 * Starter CRM lead-capture endpoint wired to `@itservant/mod-crm`.
 * Validates lead payload + optional EU/SI VAT format and returns normalized lead data
 * ready for persistence via `createCrmAccount` or Strapi outbox dispatch.
 */
export async function POST(req: NextRequest) {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 })
  }

  const parsed = LeadCaptureSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    )
  }

  const { vatCountry, vatId } = parsed.data
  const vatFormatValid =
    vatId && vatCountry ? validateVatFormat(vatCountry, vatId) : null

  return NextResponse.json(
    {
      ok: true,
      lead: {
        name: parsed.data.name,
        email: parsed.data.email,
        track: parsed.data.track ?? "owner_waitlist",
        consentAccepted: parsed.data.consentAccepted ?? false,
        vatCountry: vatCountry ?? null,
        vatId: vatId ?? null,
        vatFormatValid,
        source: parsed.data.source ?? "web",
      },
    },
    { status: 202 }
  )
}
