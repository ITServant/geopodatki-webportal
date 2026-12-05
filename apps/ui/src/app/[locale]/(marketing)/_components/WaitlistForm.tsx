"use client"

import { Building2, CheckCircle2, Home, Loader2 } from "lucide-react"
import { useState, type FormEvent } from "react"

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

    if (!consentAccepted) {
      setErrorMsg("Za prijavo potrdite soglasje za obdelavo podatkov.")

      return
    }

    setSubmitting(true)
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        email: email.trim(),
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
      <div className="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-6 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
        <h3 className="mt-3 text-lg font-semibold text-white">
          Prijava je zabeležena
        </h3>
        <p className="mt-1.5 text-sm text-slate-300">
          Obvestili vas bomo takoj, ko odpremo{" "}
          {track === "owner_waitlist"
            ? "brezplačni katastrski vpogled in GZ-1C preverjanje."
            : "B2B Pro dostop do DXF/PDF izvozov in partnerske mreže."}
        </p>
      </div>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-slate-800 bg-slate-950/90 p-6 shadow-xl"
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setTrack("owner_waitlist")}
          className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
            track === "owner_waitlist"
              ? "border-cyan-500/60 bg-cyan-500/10 text-white"
              : "border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700"
          }`}
        >
          <Home className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
          <div>
            <div className="text-xs font-semibold">Lastniki nepremičnin</div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Brezplačen vpogled in GZ-1C predpreverjanje
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTrack("pro_partner_waitlist")}
          className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
            track === "pro_partner_waitlist"
              ? "border-emerald-500/60 bg-emerald-500/10 text-white"
              : "border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700"
          }`}
        >
          <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <div>
            <div className="text-xs font-semibold">
              Geodeti, arhitekti in agencije
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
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
            className="block text-xs font-medium text-slate-300"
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
            className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="waitlist-email"
            className="block text-xs font-medium text-slate-300"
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
            className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        {track === "pro_partner_waitlist" ? (
          <div>
            <label
              htmlFor="waitlist-vat"
              className="block text-xs font-medium text-slate-300"
            >
              Davčna številka (neobvezno, za B2B Pro)
            </label>
            <input
              id="waitlist-vat"
              type="text"
              value={vatId}
              onChange={(e) => setVatId(e.target.value)}
              placeholder="SI12345678"
              className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        ) : null}

        <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-400">
          <input
            type="checkbox"
            checked={consentAccepted}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
          />
          <span>
            Strinjam se z obdelavo podatkov za enkratno obvestilo ob zagonu
            portala geopodatki.si v skladu z GDPR.
          </span>
        </label>
      </div>

      {errorMsg ? (
        <p className="mt-3 text-xs text-rose-400" role="alert">
          {errorMsg}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Pošiljanje prijave...
          </>
        ) : (
          "Prijavi se na obvestilo ob zagonu"
        )}
      </button>
    </form>
  )
}
