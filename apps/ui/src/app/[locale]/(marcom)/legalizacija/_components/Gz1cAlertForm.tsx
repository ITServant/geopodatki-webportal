"use client"

import { Bell, CheckCircle2, Loader2 } from "lucide-react"
import { useState, type FormEvent } from "react"

import { trackUmamiEvent } from "@/lib/umami"

function isValidEmail(value: string): boolean {
  const at = value.indexOf("@")
  if (at <= 0 || value.includes("@", at + 1)) return false
  if (value.includes(" ")) return false
  const dot = value.indexOf(".", at + 2)

  return dot > at + 1 && dot < value.length - 1
}

export function Gz1cAlertForm() {
  const [email, setEmail] = useState("")
  const [consentAccepted, setConsentAccepted] = useState(false)
  const [website, setWebsite] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const trimmedEmail = email.trim()
    if (!isValidEmail(trimmedEmail)) {
      setError("Prosimo, vnesite veljaven e-poštni naslov.")
      trackUmamiEvent("legalizacija_gz1c_alert_error", {
        reason: "invalid_email",
      })

      return
    }
    if (!consentAccepted) {
      setError(
        "Za prijavo je potrebno soglasje za obdelavo e-poštnega naslova."
      )
      trackUmamiEvent("legalizacija_gz1c_alert_error", {
        reason: "consent_missing",
      })

      return
    }
    setSubmitting(true)
    try {
      const res = await fetch("/api/crm/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          track: "owner_waitlist",
          leadHook: "gz1c_decree_alert",
          source: "legalizacija_gz1c_alert",
          consentAccepted: true,
          website,
        }),
      })
      if (!res.ok) {
        let errMessage = "Prijave trenutno ni bilo mogoče shraniti."
        try {
          const data = (await res.json()) as { error?: string }
          if (data.error) errMessage = data.error
        } catch {
          // ignore JSON parse errors
        }
        setError(errMessage)
        trackUmamiEvent("legalizacija_gz1c_alert_error", {
          reason: "api_error",
        })

        return
      }
      setSubmitted(true)
      trackUmamiEvent("legalizacija_gz1c_alert_signup")
    } catch {
      setError("Napaka pri povezavi. Poskusite znova.")
      trackUmamiEvent("legalizacija_gz1c_alert_error", {
        reason: "network_error",
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section
      aria-label="Obvestilo ob uveljavitvi novele GZ-1C"
      className="umami-block rounded-2xl border border-l-2 border-[var(--gp-line)] border-l-[var(--gp-accent)] bg-[var(--gp-surface-muted)] p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <Bell
          className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gp-accent)]"
          aria-hidden="true"
        />
        <div className="w-full space-y-3">
          <div>
            <h2 className="text-base font-bold text-[var(--gp-ink)]">
              Obvestilo ob uveljavitvi novele GZ-1C
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              Obvestili vas bomo, ko bo novela GZ-1C objavljena v Uradnem listu
              RS in bo sprejeta uredba o nadomestilu za starejše objekte.
            </p>
          </div>

          {submitted ? (
            <div className="flex items-center gap-2 rounded-xl border border-[var(--gp-status-ok)]/30 bg-[var(--gp-status-ok)]/10 px-4 py-3 text-sm text-[var(--gp-ink)]">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-[var(--gp-status-ok)]"
                aria-hidden="true"
              />
              <span>
                Prijava je zabeležena. Poslali vam bomo enkratno obvestilo ob
                uveljavitvi uredbe.
              </span>
            </div>
          ) : (
            <form noValidate onSubmit={handleSubmit} className="space-y-3">
              {/* Honeypot field */}
              <input
                type="text"
                name="website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="hidden"
              />

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ime.priimek@primer.si"
                  aria-label="E-poštni naslov za obvestilo GZ-1C"
                  className="w-full rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3.5 py-2.5 text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:border-[var(--gp-accent)] focus:ring-2 focus:ring-[var(--gp-accent)]/20 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--gp-accent)] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
                >
                  {submitting && (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  Prijavi se
                </button>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[var(--gp-ink-muted)]">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[var(--gp-accent)]"
                />
                <span>
                  Strinjam se z obdelavo e-poštnega naslova (GDPR) izključno za
                  obvestilo ob uveljavitvi novele GZ-1C in pripadajoče uredbe.
                </span>
              </label>

              {error && (
                <p
                  role="alert"
                  className="text-xs font-medium text-[var(--gp-status-err)]"
                >
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
