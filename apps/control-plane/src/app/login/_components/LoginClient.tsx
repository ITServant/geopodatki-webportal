"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { authClient } from "@/lib/auth-client"

export function LoginClient() {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handlePasskeySignIn = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await authClient.signIn.passkey()
      if (res?.error) {
        setError(res.error.message ?? "Prijava s ključem Passkey ni uspela.")

        return
      }
      router.push("/")
      router.refresh()
    } catch {
      setError("Prijava s ključem Passkey ni uspela.")
    } finally {
      setLoading(false)
    }
  }

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await authClient.signIn.email({
        email: email.trim(),
        password,
      })
      if (res?.error) {
        setError(res.error.message ?? "Napačen e-poštni naslov ali geslo.")

        return
      }
      router.push("/")
      router.refresh()
    } catch {
      setError("Prijava z e-pošto in geslom ni uspela.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen bg-zinc-50 px-6 py-12 text-zinc-900">
      <div className="mx-auto mt-24 max-w-md space-y-6 rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm">
        <div>
          <p className="font-mono text-xs font-medium text-emerald-700">
            admin.geopodatki.si
          </p>
          <h1 className="mt-1 text-xl font-semibold text-zinc-900">
            Prijava operaterja
          </h1>
          <p className="mt-1 text-xs text-zinc-600">
            Uporabite strojni ali brskalniški ključ Passkey ali e-poštno
            prijavo.
          </p>
        </div>

        <button
          type="button"
          onClick={handlePasskeySignIn}
          disabled={loading}
          className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-50"
        >
          {loading ? "Preverjanje..." : "Prijava s ključem Passkey"}
        </button>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-zinc-200" />
          <span className="mx-3 flex-shrink text-[11px] text-zinc-500">
            ali z geslom
          </span>
          <div className="flex-grow border-t border-zinc-200" />
        </div>

        <form onSubmit={handleEmailSignIn} className="space-y-3">
          <div>
            <label
              htmlFor="operator-email"
              className="block text-xs font-medium text-zinc-700"
            >
              E-pošta
            </label>
            <input
              id="operator-email"
              type="email"
              required
              autoComplete="username webauthn"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-emerald-700"
            />
          </div>
          <div>
            <label
              htmlFor="operator-password"
              className="block text-xs font-medium text-zinc-700"
            >
              Geslo
            </label>
            <input
              id="operator-password"
              type="password"
              required
              autoComplete="current-password webauthn"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-emerald-700"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-100 disabled:opacity-50"
          >
            Prijava z e-pošto in geslom
          </button>
        </form>

        {error ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </p>
        ) : null}
      </div>
    </main>
  )
}
