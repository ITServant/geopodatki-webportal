"use client"

import { CheckCircle2, Send } from "lucide-react"
import { useState } from "react"

import { Link } from "@/lib/navigation"

const ORGANIZATION_TYPE_OPTIONS = [
  { value: "obcina_javni", label: "Občina / javni sektor" },
  {
    value: "upravna_enota_agencija",
    label: "Upravna enota / agencija / ministrstvo",
  },
  { value: "geodetski_arhitekturni", label: "Geodetski ali arhitekturni biro" },
  {
    value: "nepremicninska_agencija",
    label: "Nepremičninska agencija / posredništvo",
  },
  { value: "banka_fin_inst", label: "Banka ali finančna institucija" },
  {
    value: "investitor_razvijalec",
    label: "Investitor / razvijalec nepremičnin",
  },
  { value: "odvetniska_pisarna", label: "Odvetniška ali svetovalna pisarna" },
  { value: "drugo_podjetje", label: "Drugo podjetje ali organizacija" },
] as const

export function CustomOfferFormClient() {
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [organizationType, setOrganizationType] = useState("")
  const [teamNeeds, setTeamNeeds] = useState("")
  const [description, setDescription] = useState("")
  const [consentAccepted, setConsentAccepted] = useState(false)
  const [website, setWebsite] = useState("")

  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [submittedId, setSubmittedId] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErrorMsg(null)

    if (fullName.trim().length < 2) {
      setErrorMsg("Vnesite ime in priimek.")

      return
    }
    if (!email.trim() || !email.includes("@")) {
      setErrorMsg("Vnesite veljaven službeni e-poštni naslov.")

      return
    }
    if (companyName.trim().length < 2) {
      setErrorMsg("Vnesite naziv podjetja ali institucije.")

      return
    }
    if (!organizationType) {
      setErrorMsg("Izberite tip organizacije.")

      return
    }
    if (!consentAccepted) {
      setErrorMsg("Pred oddajo potrdite soglasje za obdelavo podatkov.")

      return
    }

    const orgTypeLabel =
      ORGANIZATION_TYPE_OPTIONS.find((o) => o.value === organizationType)
        ?.label ?? organizationType

    const messageParts = [
      `Tip organizacije: ${orgTypeLabel}`,
      `Organizacija: ${companyName.trim()}`,
    ]
    if (teamNeeds.trim()) {
      messageParts.push(`Velikost ekipe / potrebe: ${teamNeeds.trim()}`)
    }
    if (description.trim()) {
      messageParts.push(`Opis: ${description.trim()}`)
    }

    setSubmitting(true)

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "custom_offer",
          fullName: fullName.trim(),
          email: email.trim(),
          companyName: companyName.trim(),
          subject: `Ponudba po meri: ${companyName.trim()} (${orgTypeLabel})`,
          message: messageParts.join("\n"),
          sourcePath: "/ponudba-po-meri",
          consentAccepted,
          website,
        }),
      })

      const data = (await res.json()) as {
        ok?: boolean
        id?: string
        error?: string
      }

      if (!res.ok || !data.ok) {
        setErrorMsg(
          data.error ??
            "Oddaja povpraševanja ni uspela. Preverite vnesene podatke."
        )

        return
      }

      setSubmittedId(data.id ?? "prejeto")
    } catch {
      setErrorMsg("Omrežna napaka pri oddaji obrazca. Poskusite znova.")
    } finally {
      setSubmitting(false)
    }
  }

  if (submittedId) {
    return (
      <div className="rounded-2xl border border-[var(--gp-success)]/40 bg-[var(--gp-surface)] p-8 shadow-sm">
        <div className="flex items-start gap-3">
          <CheckCircle2
            className="mt-0.5 h-6 w-6 shrink-0 text-[var(--gp-success)]"
            aria-hidden="true"
          />
          <div className="space-y-2">
            <h3 className="text-lg font-bold text-[var(--gp-ink)]">
              Vaše povpraševanje za ponudbo po meri smo prejeli
            </h3>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Referenčna oznaka:{" "}
              <span className="font-mono font-semibold text-[var(--gp-ink)]">
                {submittedId}
              </span>
              . Odzvali se bomo na naslov{" "}
              <span className="font-medium text-[var(--gp-ink)]">{email}</span>{" "}
              praviloma v enem delovnem dnevu z osnutkom obsega in predračunom
              oziroma ponudbo.
            </p>
            <div className="flex flex-wrap gap-3 pt-3">
              <Link
                href="/cenik?tab=podjetja"
                className="inline-flex items-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
              >
                Nazaj na cenik
              </Link>
              <button
                type="button"
                onClick={() => {
                  setSubmittedId(null)
                  setTeamNeeds("")
                  setDescription("")
                }}
                className="inline-flex items-center rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
              >
                Oddajte novo povpraševanje
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="space-y-5 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm sm:p-8"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="offer-name"
            className="block text-xs font-semibold text-[var(--gp-ink)]"
          >
            Ime in priimek *
          </label>
          <input
            id="offer-name"
            name="fullName"
            type="text"
            required
            minLength={2}
            maxLength={160}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Ime in priimek"
            className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="offer-email"
            className="block text-xs font-semibold text-[var(--gp-ink)]"
          >
            Službeni e-poštni naslov *
          </label>
          <input
            id="offer-email"
            name="email"
            type="email"
            required
            maxLength={200}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ime@organizacija.si"
            className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="offer-company"
            className="block text-xs font-semibold text-[var(--gp-ink)]"
          >
            Organizacija *
          </label>
          <input
            id="offer-company"
            name="companyName"
            type="text"
            required
            minLength={2}
            maxLength={160}
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="Naziv podjetja, občine ali ustanove"
            className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="offer-org-type"
            className="block text-xs font-semibold text-[var(--gp-ink)]"
          >
            Tip organizacije *
          </label>
          <select
            id="offer-org-type"
            name="organizationType"
            required
            value={organizationType}
            onChange={(e) => setOrganizationType(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
          >
            <option value="">Izberite tip organizacije…</option>
            {ORGANIZATION_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor="offer-team-needs"
            className="block text-xs font-semibold text-[var(--gp-ink)]"
          >
            Velikost ekipe in okvirne potrebe (neobvezno)
          </label>
          <input
            id="offer-team-needs"
            name="teamNeeds"
            type="text"
            maxLength={300}
            value={teamNeeds}
            onChange={(e) => setTeamNeeds(e.target.value)}
            placeholder="npr. 15 uporabnikov, mesečno ~150 poročil, API dostop ali UJP e-Račun"
            className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
          />
        </div>

        <div className="sm:col-span-2">
          <label
            htmlFor="offer-description"
            className="block text-xs font-semibold text-[var(--gp-ink)]"
          >
            Kratek opis potreb ali posebni pogoji (neobvezno)
          </label>
          <textarea
            id="offer-description"
            name="description"
            rows={4}
            maxLength={2500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Opišite želene izvoze, obseg API zahtevkov, zahteve glede pogodbe ali naročilnice…"
            className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
          />
        </div>
      </div>

      {/* Honeypot */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="offer-website">Spletna stran</label>
        <input
          id="offer-website"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
        />
      </div>

      <label className="flex items-start gap-2.5 text-xs text-[var(--gp-ink-muted)]">
        <input
          type="checkbox"
          required
          checked={consentAccepted}
          onChange={(e) => setConsentAccepted(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-[var(--gp-line)] accent-[var(--gp-accent)]"
        />
        <span>
          Strinjam se z obdelavo vnesenih podatkov za pripravo ponudbe po meri v
          skladu s{" "}
          <Link
            href="/pravno/zasebnost"
            className="font-medium text-[var(--gp-ink)] underline underline-offset-4 hover:text-[var(--gp-accent)]"
          >
            politiko zasebnosti (GDPR)
          </Link>
          . *
        </span>
      </label>

      {errorMsg ? (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400"
        >
          {errorMsg}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-xs text-[var(--gp-ink-muted)]">
          Za splošna vprašanja ali posamične parcele uporabite{" "}
          <Link
            href="/kontakt"
            className="font-medium text-[var(--gp-ink)] underline underline-offset-4 hover:text-[var(--gp-accent)]"
          >
            kontaktni obrazec
          </Link>
          .
        </p>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-6 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          {submitting ? "Pošiljanje..." : "Pošljite povpraševanje"}
        </button>
      </div>
    </form>
  )
}
