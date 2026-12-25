import { NextResponse, type NextRequest } from "next/server"

import {
  suppressUnsubscribedEmail,
  verifyUnsubscribeToken,
} from "@/lib/email-unsubscribe"
import { getEnvVar } from "@/lib/env-vars"

export const dynamic = "force-dynamic"

const SUCCESS_MESSAGE_SL =
  "Odjava je uspela. Vaš e-poštni naslov je odstranjen s seznama za enkratno obvestilo GZ-1C."

const INVALID_TOKEN_MESSAGE_SL =
  "Neveljavna ali potekla povezava za odjavo. Če potrebujete pomoč, nam pišite na podpora@geopodatki.si."

async function extractToken(req: NextRequest): Promise<string | null> {
  const fromQuery = req.nextUrl.searchParams.get("token")?.trim()
  if (fromQuery) return fromQuery

  const contentType = req.headers.get("content-type")?.toLowerCase() ?? ""

  try {
    if (contentType.includes("application/json")) {
      const body = (await req.json()) as { token?: unknown }
      if (typeof body.token === "string" && body.token.trim().length > 0) {
        return body.token.trim()
      }

      return null
    }

    if (
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data")
    ) {
      const formData = await req.formData()
      const tokenVal = formData.get("token")
      if (typeof tokenVal === "string" && tokenVal.trim().length > 0) {
        return tokenVal.trim()
      }
    }
  } catch {
    return null
  }

  return null
}

/**
 * GDPR one-click unsubscribe endpoint supporting RFC 8058
 * (`List-Unsubscribe-Post: List-Unsubscribe=One-Click`).
 */
export async function POST(req: NextRequest) {
  const token = await extractToken(req)
  const payload = verifyUnsubscribeToken(token)

  if (!payload) {
    return NextResponse.json(
      { ok: false, error: INVALID_TOKEN_MESSAGE_SL },
      { status: 400 }
    )
  }

  const dbUrl = getEnvVar("DATABASE_URL_APP")
  if (!dbUrl) {
    return NextResponse.json(
      { ok: false, error: "Strežniška konfiguracija baze manjka." },
      { status: 500 }
    )
  }

  const suppressed = await suppressUnsubscribedEmail(dbUrl, payload.email)
  if (!suppressed) {
    return NextResponse.json(
      { ok: false, error: "Odjave trenutno ni bilo mogoče zabeležiti." },
      { status: 500 }
    )
  }

  return NextResponse.json(
    {
      ok: true,
      email: payload.email,
      scope: payload.scope,
      message: SUCCESS_MESSAGE_SL,
    },
    { status: 200 }
  )
}
