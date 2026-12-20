import { NextResponse, type NextRequest } from "next/server"

import { auth } from "@/lib/auth"

/**
 * Post-login password setup / update (blueprint §3.1 pillar 2, D8).
 * Magic-link users have no credential account yet: `set` provisions one via
 * Better Auth's native endpoint; `change` rotates an existing password.
 */
export async function POST(req: NextRequest) {
  let session: Awaited<ReturnType<typeof auth.api.getSession>>
  try {
    session = await auth.api.getSession({ headers: req.headers })
  } catch {
    session = null
  }
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Prijava je obvezna." }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    body = null
  }
  const payload = (body ?? null) as null | {
    action?: unknown
    currentPassword?: unknown
    newPassword?: unknown
  }
  const action =
    payload?.action === "set" || payload?.action === "change"
      ? payload.action
      : "change"
  const newPassword =
    typeof payload?.newPassword === "string" ? payload.newPassword : ""
  if (newPassword.length < 8 || newPassword.length > 128) {
    return NextResponse.json(
      { error: "Geslo mora imeti vsaj 8 znakov." },
      { status: 400 }
    )
  }

  try {
    const api = auth.api as unknown as {
      setPassword?: (opts: {
        headers: Headers
        body: {
          newPassword: string
          userId: string
          revokeOtherSessions?: boolean
        }
      }) => Promise<unknown>
      changePassword?: (opts: {
        headers: Headers
        body: {
          currentPassword: string
          newPassword: string
          revokeOtherSessions?: boolean
        }
      }) => Promise<unknown>
    }
    if (action === "set" && typeof api.setPassword === "function") {
      await api.setPassword({
        headers: req.headers,
        body: {
          newPassword,
          userId: session.user.id,
          revokeOtherSessions: true,
        },
      })
    } else {
      await api.changePassword?.({
        headers: req.headers,
        body: {
          currentPassword:
            typeof payload?.currentPassword === "string"
              ? payload.currentPassword
              : "",
          newPassword,
          revokeOtherSessions: true,
        },
      })
    }

    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json(
      {
        error:
          "Sprememba gesla ni uspela. Preverite trenutno geslo in poskusite znova.",
      },
      { status: 400 }
    )
  }
}
