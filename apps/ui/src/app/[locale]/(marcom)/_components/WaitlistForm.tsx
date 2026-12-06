"use client"

import { Building2, CheckCircle2, Home, Loader2 } from "lucide-react"
import { useState, type FormEvent } from "react"
import { z } from "zod"

import { getConsent } from "@/lib/cookie-consent"

type WaitlistTrack = "owner_waitlist" | "pro_partner_waitlist"

export function WaitlistForm() {
  const [track, setTrack] = useState<WaitlistTrack>("owner_waitlist")
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [vatId, setVatId] = useState("")
  const [website, setWebsite] = useState("")
  const [consentAccepted, setConsentAccepted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErrorMsg(null)

    const trimmedName = name.trim()

    if (!trimmedName) {
      setErrorMsg("Vnesite ime in priimek ali naziv podjetja.")

      return
    }

    const trimmedEmail = email.trim()

    if (!trimmedEmail || !z.string().email().safeParse(trimmedEmail).success) {
      setErrorMsg("Vnesite veljaven e-poštni naslov.")

      return
    }

    if (!consentAccepted) {
      setErrorMsg("Za prijavo potrdite soglasje za obdelavo podatkov.")

      return
    }

    setSubmitting(true)
    try {
      const payload: Record<string, unknown> = {
        name: trimmedName,
        email: trimmedEmail,
        track,
        consentAccepted,
        website,
        source: `phase0_5_${track}`,
      }

      if (track === "pro_partner_waitlist" && vatId.trim()) {
        payload.vatCountry = "SI"
        payload.vatId = vatId.trim()
      }

      const res = await fetch("/api/crm/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        setErrorMsg("Prijava ni uspela. Preverite vnesene podatke.")

        return
      }

      const consent = getConsent()
      if (consent?.analytics && typeof window !== "undefined") {
        window.umami?.track("waitlist_submit", { track })
      }

      setSubmitted(true)
    } catch {
      setErrorMsg("Omrežna napaka pri pošiljanju. Poskusite znova.")
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <div className="rounded-2xl border border-[var(--gp-status-ok)] bg-[var(--gp-surface)] p-6 text-center shadow-sm">
        <CheckCircle2
          className="mx-auto h-8 w-8 text-[var(--gp-status-ok)]"
          aria-hidden="true"
        />
        <h3 className="mt-3 text-lg font-semibold text-[var(--gp-ink)]">
          Prijava je zabeležena
        </h3>
        <p className="mt-1.5 text-sm text-[var(--gp-ink-muted)]">
          Obvestili vas bomo takoj, ko odpremo{" "}
          {track === "owner_waitlist"
            ? "brezplačni katastrski povzetek in GZ-1C preverjanje."
            : "B2B Pro dostop do DXF/PDF analiz in partnerske mreže."}
        </p>
      </div>
    )
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm"
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setTrack("owner_waitlist")}
          className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
            track === "owner_waitlist"
              ? "border-[var(--gp-accent)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink)]"
              : "border-[var(--gp-line)] bg-[var(--gp-surface)] text-[var(--gp-ink-muted)] hover:border-[var(--gp-line-control)]"
          }`}
        >
          <Home
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-accent)]"
            aria-hidden="true"
          />
          <div>
            <div className="text-xs font-semibold text-[var(--gp-ink)]">
              Lastniki nepremičnin
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--gp-ink-muted)]">
              Brezplačen povzetek in GZ-1C predpreverjanje
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTrack("pro_partner_waitlist")}
          className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
            track === "pro_partner_waitlist"
              ? "border-[var(--gp-accent)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink)]"
              : "border-[var(--gp-line)] bg-[var(--gp-surface)] text-[var(--gp-ink-muted)] hover:border-[var(--gp-line-control)]"
          }`}
        >
          <Building2
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-accent)]"
            aria-hidden="true"
          />
          <div>
            <div className="text-xs font-semibold text-[var(--gp-ink)]">
              Geodeti, arhitekti in agencije
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--gp-ink-muted)]">
              Zgodnji B2B Pro DXF/PDF dostop in povpraševanja
            </div>
          </div>
        </button>
      </div>

      <div className="mt-4 space-y-3">
        <div className="hidden" aria-hidden="true">
          <label htmlFor="waitlist-website">Website</label>
          <input
            id="waitlist-website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>

        <div>
          <label
            htmlFor="waitlist-name"
            className="block text-xs font-medium text-[var(--gp-ink)]"
          >
            Ime in priimek ali podjetje
          </label>
          <input
            id="waitlist-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Janez Novak"
            className="mt-1 w-full rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:border-[var(--gp-accent)] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="waitlist-email"
            className="block text-xs font-medium text-[var(--gp-ink)]"
          >
            E-poštni naslov
          </label>
          <input
            id="waitlist-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ime@podjetje.si"
            className="mt-1 w-full rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:border-[var(--gp-accent)] focus:outline-none"
          />
        </div>

        {track === "pro_partner_waitlist" ? (
          <div>
            <label
              htmlFor="waitlist-vat"
              className="block text-xs font-medium text-[var(--gp-ink)]"
            >
              Davčna številka (neobvezno, za B2B Pro)
            </label>
            <input
              id="waitlist-vat"
              type="text"
              value={vatId}
              onChange={(e) => setVatId(e.target.value)}
              placeholder="SI12345678"
              className="gp-num mt-1 w-full rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 font-mono text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:border-[var(--gp-accent)] focus:outline-none"
            />
          </div>
        ) : null}

        <label className="flex items-start gap-2.5 pt-1 text-xs text-[var(--gp-ink-muted)]">
          <input
            type="checkbox"
            checked={consentAccepted}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--gp-line-control)] accent-[var(--gp-accent-strong)]"
          />
          <span>
            Strinjam se z obdelavo podatkov za enkratno obvestilo ob zagonu
            portala geopodatki.si v skladu z GDPR.
          </span>
        </label>
      </div>

      {errorMsg ? (
        <p className="mt-3 text-xs text-[var(--gp-status-danger)]" role="alert">
          {errorMsg}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--gp-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent-strong)] disabled:opacity-60"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Pošiljanje prijave...
          </>
        ) : (
          "Prijavite se na obvestilo ob zagonu"
        )}
      </button>
    </form>
  )
}
