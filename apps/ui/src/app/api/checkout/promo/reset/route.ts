import { NextResponse } from "next/server"

import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"

export function POST() {
  const response = NextResponse.json({
    ok: true,
    message: "Promocijski dostop ponastavljen.",
  })

  response.cookies.set(BETA_ENTITLEMENT_COOKIE, "", {
    httpOnly: true,
    secure:
      process.env.NODE_ENV === "production" &&
      process.env.DISABLE_HTTPS_REDIRECT !== "true",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  })

  return response
}
