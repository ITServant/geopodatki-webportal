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
    <main className="flex min-h-screen items-center justify-center bg-[#0B0C0E] px-6 text-zinc-100">
      <div className="w-full max-w-md space-y-6 rounded-xl border border-white/[0.08] bg-[#131519] p-6">
        <div>
          <p className="text-xs text-zinc-400">admin.geopodatki.si</p>
          <h1 className="mt-1 text-xl font-medium text-zinc-100">
            Prijava operaterja
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Uporabite strojni ali brskalniški ključ Passkey ali e-poštno
            prijavo.
          </p>
        </div>

        <button
          type="button"
          onClick={handlePasskeySignIn}
          disabled={loading}
          className="w-full rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          {loading ? "Preverjanje..." : "Prijava s ključem Passkey"}
        </button>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-white/[0.08]" />
          <span className="mx-3 flex-shrink text-[11px] text-zinc-500">
            ali z geslom
          </span>
          <div className="flex-grow border-t border-white/[0.08]" />
        </div>

        <form onSubmit={handleEmailSignIn} className="space-y-3">
          <div>
            <label
              htmlFor="operator-email"
              className="block text-xs text-zinc-400"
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
              className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0B0C0E] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label
              htmlFor="operator-password"
              className="block text-xs text-zinc-400"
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
              className="mt-1 w-full rounded-md border border-white/[0.1] bg-[#0B0C0E] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md border border-white/[0.12] bg-white/[0.06] px-4 py-2 text-xs font-medium text-zinc-100 hover:bg-white/[0.12] disabled:opacity-50"
          >
            Prijava z e-pošto in geslom
          </button>
        </form>

        {error ? (
          <p className="rounded-md border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
            {error}
          </p>
        ) : null}
      </div>
    </main>
  )
}
