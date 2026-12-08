"use client"

import { passkeyClient } from "@better-auth/passkey/client"
import { createAuthClient } from "better-auth/react"

type PasskeyAuthClient = ReturnType<typeof createAuthClient> & {
  signIn: ReturnType<typeof createAuthClient>["signIn"] & {
    passkey: (opts?: {
      autoFill?: boolean
    }) => Promise<undefined | { error?: null | { message?: string } }>
  }
  passkey: {
    addPasskey: (opts?: {
      name?: string
    }) => Promise<undefined | { error?: null | { message?: string } }>
  }
}

export const authClient = createAuthClient({
  baseURL:
    typeof window !== "undefined"
      ? window.location.origin
      : (process.env.NEXT_PUBLIC_CONTROL_PLANE_URL ??
        "https://admin.geopodatki.si"),
  plugins: [
    passkeyClient() as unknown as NonNullable<
      Parameters<typeof createAuthClient>[0]
    >["plugins"] extends (infer P)[] | undefined
      ? P
      : never,
  ],
}) as unknown as PasskeyAuthClient
