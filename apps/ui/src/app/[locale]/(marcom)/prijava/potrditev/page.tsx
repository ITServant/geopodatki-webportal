import type { Metadata } from "next"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

import { getSessionSSR } from "@/lib/auth"

export const metadata: Metadata = {
  title: "Potrditev prijave | geopodatki.si",
  robots: {
    index: false,
    follow: false,
  },
}

export default async function MagicLinkConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{
    token?: string
    callbackURL?: string
    error?: string
  }>
}) {
  const { token, callbackURL, error } = await searchParams
  const safeCallback =
    callbackURL &&
    callbackURL.startsWith("/") &&
    !callbackURL.startsWith("//") &&
    !callbackURL.startsWith("/\\")
      ? callbackURL
      : "/racun"
  const isInvalidOrExpired = Boolean(error) || !token

  if (isInvalidOrExpired) {
    try {
      const session = await getSessionSSR(await headers())
      if (session?.user?.id) {
        redirect(safeCallback)
      }
    } catch (err) {
      // Re-throw Next.js redirect control-flow error
      if (
        err instanceof Error &&
        (err.message === "NEXT_REDIRECT" ||
          (err as { digest?: string }).digest?.startsWith("NEXT_REDIRECT"))
      ) {
        throw err
      }
    }
  }

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 py-16 text-center">
      <h1 className="text-2xl font-semibold text-[var(--gp-ink)]">
        Potrditev prijave
      </h1>
      <p className="mt-3 text-sm text-[var(--gp-ink-muted)]">
        Za varno prijavo v vaš račun geopodatki.si kliknite spodnji gumb.
      </p>
      {isInvalidOrExpired ? (
        <p className="mt-6 text-sm text-[var(--gp-status-danger)]">
          Prijavna povezava ni veljavna ali je potekla. Zahtevajte novo na
          strani za prijavo.
        </p>
      ) : (
        <form
          method="POST"
          action="/api/auth/magic-link/verify"
          className="mt-6 w-full"
        >
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="callbackURL" value={safeCallback} />
          <button
            type="submit"
            className="w-full rounded-full bg-[var(--gp-accent-strong)] px-6 py-3 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
          >
            Prijava
          </button>
        </form>
      )}
    </main>
  )
}
