"use client"

import { CheckCircle2, Mail, MapPin, Send } from "lucide-react"
import { useState } from "react"

import { captureUmamiException, trackUmamiEvent } from "@/lib/analytics"
import { Link } from "@/lib/navigation"

const CATEGORY_OPTIONS = [
  { value: "splosno", label: "Splošno vprašanje" },
  { value: "narocilo", label: "Naročilo, plačilo ali prenos datotek" },
  {
    value: "b2b_ponudba",
    label: "Poslovni paketi (Pro, Pro+, Studio) in ponudba",
  },
  { value: "podatki_opn", label: "Podatki parcel, OPN ali katastrski sloji" },
  { value: "pravno_gdpr", label: "Pravne zadeve in varstvo podatkov (GDPR)" },
  { value: "tehnicno", label: "Tehnična podpora ali API dostop" },
] as const

export function KontaktFormClient({
  initialCategory = "splosno",
  initialKo = "",
  initialParcel = "",
}: {
  initialCategory?: string
  initialKo?: string
  initialParcel?: string
}) {
  const [category, setCategory] = useState(
    CATEGORY_OPTIONS.some((c) => c.value === initialCategory)
      ? initialCategory
      : "splosno"
  )
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [koId, setKoId] = useState(initialKo)
  const [parcelNumber, setParcelNumber] = useState(initialParcel)
  const [subject, setSubject] = useState("")
  const [message, setMessage] = useState("")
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
      setErrorMsg("Vnesite veljaven e-poštni naslov.")

      return
    }
    if (subject.trim().length < 3) {
      setErrorMsg("Vnesite zadevo sporočila.")

      return
    }
    if (message.trim().length < 10) {
      setErrorMsg("Sporočilo naj vsebuje vsaj 10 znakov.")

      return
    }
    if (!consentAccepted) {
      setErrorMsg("Pred oddajo potrdite soglasje za obdelavo podatkov.")

      return
    }

    setSubmitting(true)

    const trimmedKo = koId.trim()
    const parsedKoId = trimmedKo ? Number(trimmedKo) : undefined

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          fullName,
          email,
          phone: phone || undefined,
          companyName: companyName || undefined,
          koId: parsedKoId,
          parcelNumber: parcelNumber.trim() || undefined,
          subject,
          message,
          sourcePath: "/kontakt",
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
        trackUmamiEvent("contact_form_error", { topic: category })
        setErrorMsg(
          data.error ?? "Oddaja sporočila ni uspela. Preverite vnesene podatke."
        )

        return
      }

      trackUmamiEvent("contact_form_submit", { topic: category })
      setSubmittedId(data.id ?? "prejeto")
    } catch (err) {
      trackUmamiEvent("contact_form_error", { topic: category })
      captureUmamiException(err, "contact_form")
      setErrorMsg("Omrežna napaka pri oddaji obrazca. Poskusite znova.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
      {/* Left support card */}
      <aside className="min-w-0 space-y-4">
        <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
          <p className="font-mono text-xs font-semibold tracking-wide text-[var(--gp-accent)] uppercase">
            Podpora uporabnikom
          </p>
          <h2 className="mt-2 text-lg font-bold text-[var(--gp-ink)]">
            ECO-VIVO d.o.o.
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
            Upravljavec platforme geopodatki.si. Na vaša vprašanja odgovorimo
            praviloma v enem delovnem dnevu.
          </p>

          <dl className="mt-5 space-y-3 border-t border-[var(--gp-line)] pt-4 text-xs">
            <div className="flex items-start gap-2.5">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-accent)]" />
              <div>
                <dt className="font-semibold text-[var(--gp-ink)]">
                  Elektronska pošta
                </dt>
                <dd>
                  <a
                    href="mailto:podpora@geopodatki.si"
                    className="text-[var(--gp-accent)] underline-offset-4 hover:underline"
                  >
                    podpora@geopodatki.si
                  </a>
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-accent)]" />
              <div>
                <dt className="font-semibold text-[var(--gp-ink)]">
                  Delovni čas podpore
                </dt>
                <dd className="text-[var(--gp-ink-muted)]">
                  Ponedeljek–petek, 09:00–16:00
                </dd>
              </div>
            </div>
          </dl>
        </div>

        <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
          <p className="font-semibold text-[var(--gp-ink)]">
            Poslovna naročila in SEPA
          </p>
          <p className="mt-1">
            Za ponudbe po predračunu (SEPA nakazilo na račun podjetja) ali
            naročniške pakete Pro, Pro+ in Studio izberite kategorijo{" "}
            <span className="font-medium text-[var(--gp-ink)]">
              Poslovni paketi in ponudba
            </span>
            .
          </p>
        </div>
      </aside>

      {/* Main form */}
      <div className="min-w-0 lg:col-span-2">
        {submittedId ? (
          <div className="rounded-xl border border-[var(--gp-success)]/40 bg-[var(--gp-surface)] p-8 shadow-sm">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[var(--gp-success)]" />
              <div className="space-y-2">
                <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                  Vaše sporočilo smo uspešno prejeli
                </h2>
                <p className="text-sm text-[var(--gp-ink-muted)]">
                  Referenčna oznaka zahtevka:{" "}
                  <span className="font-mono font-semibold text-[var(--gp-ink)]">
                    {submittedId}
                  </span>
                  . Odgovor bomo poslali na naslov{" "}
                  <span className="font-medium text-[var(--gp-ink)]">
                    {email}
                  </span>
                  .
                </p>
                <div className="flex flex-wrap gap-3 pt-3">
                  <Link
                    href="/"
                    className="inline-flex items-center rounded-lg bg-[var(--gp-accent)] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
                  >
                    Nazaj na zemljevid
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmittedId(null)
                      setSubject("")
                      setMessage("")
                    }}
                    className="inline-flex items-center rounded-lg border border-[var(--gp-line)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-muted)]"
                  >
                    Pošljite novo sporočilo
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <form
            noValidate
            onSubmit={handleSubmit}
            className="space-y-5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm sm:p-8"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="contact-category"
                  className="block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Področje povpraševanja
                </label>
                <select
                  id="contact-category"
                  name="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1.5 w-full max-w-full min-w-0 truncate rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="contact-name"
                  className="block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Ime in priimek *
                </label>
                <input
                  id="contact-name"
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
                  htmlFor="contact-email"
                  className="block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Elektronski naslov *
                </label>
                <input
                  id="contact-email"
                  name="email"
                  type="email"
                  required
                  maxLength={200}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ime@podjetje.si"
                  className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-phone"
                  className="block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Telefon (neobvezno)
                </label>
                <input
                  id="contact-phone"
                  name="phone"
                  type="tel"
                  maxLength={40}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Telefonska številka"
                  className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-company"
                  className="block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Podjetje ali organizacija (neobvezno)
                </label>
                <input
                  id="contact-company"
                  name="companyName"
                  type="text"
                  maxLength={160}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ime podjetja ali organizacije"
                  className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-ko"
                  className="block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Šifra k.o. (neobvezno)
                </label>
                <input
                  id="contact-ko"
                  name="koId"
                  type="number"
                  min={1}
                  max={9999}
                  value={koId}
                  onChange={(e) => setKoId(e.target.value)}
                  placeholder="1723"
                  className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 font-mono text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-parcel"
                  className="block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Parcelna številka (neobvezno)
                </label>
                <input
                  id="contact-parcel"
                  name="parcelNumber"
                  type="text"
                  maxLength={32}
                  value={parcelNumber}
                  onChange={(e) => setParcelNumber(e.target.value)}
                  placeholder="699"
                  className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 font-mono text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="contact-subject"
                  className="block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Zadeva *
                </label>
                <input
                  id="contact-subject"
                  name="subject"
                  type="text"
                  required
                  minLength={3}
                  maxLength={200}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Kratek povzetek vašega vprašanja"
                  className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="contact-message"
                  className="block text-xs font-semibold text-[var(--gp-ink)]"
                >
                  Sporočilo *
                </label>
                <textarea
                  id="contact-message"
                  name="message"
                  required
                  minLength={10}
                  maxLength={4000}
                  rows={5}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Opišite vaše vprašanje ali zahtevo (vsaj 10 znakov)..."
                  className="mt-1.5 w-full rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)] focus:border-[var(--gp-accent)] focus:outline-none"
                />
              </div>
            </div>

            {/* Honeypot */}
            <div className="hidden" aria-hidden="true">
              <label htmlFor="contact-website">Spletna stran</label>
              <input
                id="contact-website"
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
                Strinjam se z obdelavo vnesenih podatkov za namen odgovora na
                moje povpraševanje v skladu s{" "}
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

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--gp-accent)] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                {submitting ? "Pošiljanje..." : "Pošljite sporočilo"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
