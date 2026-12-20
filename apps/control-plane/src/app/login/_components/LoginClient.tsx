"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { AdminHeader } from "@/components/AdminHeader"
import { authClient } from "@/lib/auth-client"

const REASON_MESSAGES_SL: Record<string, string> = {
  cf_missing:
    "Manjka potrditev Cloudflare Access. Dostopajte prek zaščitenega naslova admin.geopodatki.si.",
  cf_invalid:
    "Potrditev Cloudflare Access ni veljavna ali je potekla. Osvežite sejo Cloudflare Access.",
  session_missing: "Za dostop se morate prijaviti s ključem Passkey.",
  role_denied: "Dostop je dovoljen samo uporabnikom z vlogo Administrator.",
  email_mismatch:
    "E-pošta seje Cloudflare Access se ne ujema s prijavljenim računom.",
}

export function LoginClient({
  isProduction = false,
  initialReason = null,
}: {
  isProduction?: boolean
  initialReason?: string | null
}) {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(
    initialReason ? (REASON_MESSAGES_SL[initialReason] ?? initialReason) : null
  )

  const handlePasskeySignIn = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await authClient.signIn.passkey()
      if (res?.error) {
        const msg = res.error.message ?? ""
        if (/cancel|abort|notallowed/i.test(msg)) {
          setError("Prijava s ključem Passkey je bila preklicana.")
        } else if (/domain|origin|rpId|credential/i.test(msg)) {
          setError(
            "Ključ Passkey ne ustreza tej domeni (admin.geopodatki.si vs. localhost). Uporabite ključ za to domeno ali break-glass povezavo."
          )
        } else {
          setError(msg || "Prijava s ključem (Passkey) ni uspela.")
        }

        return
      }
      router.push("/")
      router.refresh()
    } catch (err) {
      const msg = err instanceof Error ? err.message : ""
      if (/NotAllowedError|AbortError|cancel/i.test(msg)) {
        setError("Prijava s ključem Passkey je bila preklicana.")
      } else if (/SecurityError|rpId/i.test(msg)) {
        setError(
          "Brskalnik je zavrnil ključ Passkey ali pa je bil registriran na drugi domeni (admin.geopodatki.si vs. localhost)."
        )
      } else {
        setError("Prijava s ključem (Passkey) ni uspela.")
      }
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
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <AdminHeader />
      <main className="mx-auto w-full max-w-[1440px] px-4 pb-16 sm:px-6 lg:px-8">
        <div className="mx-auto mt-20 max-w-md space-y-6 rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-8 shadow-sm">
          <div>
            <p className="font-mono text-xs font-medium text-[var(--gp-accent)]">
              admin.geopodatki.si
            </p>
            <h1 className="mt-1 text-xl font-semibold text-[var(--gp-ink)]">
              Prijava operaterja
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              Uporabite strojni ali brskalniški ključ Passkey oziroma e-poštno
              prijavo.
            </p>
          </div>

          <button
            type="button"
            onClick={handlePasskeySignIn}
            disabled={loading}
            className="w-full rounded-lg bg-[var(--gp-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent-strong)] disabled:opacity-50"
          >
            {loading ? "Preverjanje..." : "Prijava s ključem (Passkey)"}
          </button>

          {!isProduction ? (
            <>
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[var(--gp-border)]" />
                <span className="mx-3 flex-shrink text-[11px] text-[var(--gp-ink-muted)]">
                  ali z geslom (samo dev)
                </span>
                <div className="flex-grow border-t border-[var(--gp-border)]" />
              </div>

              <form onSubmit={handleEmailSignIn} className="space-y-3">
                <div>
                  <label
                    htmlFor="operator-email"
                    className="block text-xs font-medium text-[var(--gp-ink)]"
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
                    className="mt-1 w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] transition outline-none focus:border-[var(--gp-accent)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="operator-password"
                    className="block text-xs font-medium text-[var(--gp-ink)]"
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
                    className="mt-1 w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] transition outline-none focus:border-[var(--gp-accent)]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface-muted)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] disabled:opacity-50"
                >
                  Prijava z e-pošto in geslom
                </button>
              </form>
            </>
          ) : (
            <p className="text-center text-[11px] text-[var(--gp-ink-muted)]">
              V produkciji je dovoljena izključno prijava prek Cloudflare Access
              in strojnega ali brskalniškega ključa Passkey.
            </p>
          )}

          {error ? (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
              {error}
            </p>
          ) : null}
        </div>
      </main>
    </div>
  )
}
