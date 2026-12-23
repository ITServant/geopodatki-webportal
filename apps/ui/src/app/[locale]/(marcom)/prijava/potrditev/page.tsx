import type { Metadata } from "next"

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
    callbackURL && callbackURL.startsWith("/") && !callbackURL.startsWith("//")
      ? callbackURL
      : "/racun"

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 py-16 text-center">
      <h1 className="text-2xl font-semibold text-stone-900">
        Potrditev prijave
      </h1>
      <p className="mt-3 text-sm text-stone-600">
        Za varno prijavo v vaš račun geopodatki.si kliknite spodnji gumb.
      </p>
      {error ? (
        <p className="mt-6 text-sm text-red-700">
          Prijavna povezava ni veljavna ali je potekla. Zahtevajte novo na
          strani za prijavo.
        </p>
      ) : null}
      {token ? (
        <form
          method="POST"
          action="/api/auth/magic-link/verify"
          className="mt-6 w-full"
        >
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="callbackURL" value={safeCallback} />
          <button
            type="submit"
            className="w-full rounded-full bg-amber-700 px-6 py-3 text-sm font-semibold text-white transition hover:bg-amber-800"
          >
            Prijava
          </button>
        </form>
      ) : (
        <p className="mt-6 text-sm text-red-700">
          Prijavna povezava ni veljavna ali je potekla. Zahtevajte novo na
          strani za prijavo.
        </p>
      )}
    </main>
  )
}
