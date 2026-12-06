"use client"

import { Building2, Compass, CheckCircle2, Ruler, Scale, X } from "lucide-react"
import { useState } from "react"

const PARTNER_CATEGORIES = [
  {
    providerType: "geodet",
    title: "Pooblaščeni geodeti",
    leadHook: "geodet_precheck",
    description:
      "Ureditev meje, parcelacija, geodetski načrt ter vpis stavbe in delov stavbe v kataster nepremičnin.",
    legalBasis: "ZKN, GZ-1C 146.a člen",
  },
  {
    providerType: "arhitekt",
    title: "Pooblaščeni arhitekti",
    leadHook: "arhitekt_design",
    description:
      "Ocena skladnosti z občinskim prostorskim načrtom, idejna zasnova in projektna dokumentacija.",
    legalBasis: "GZ-1, ZUreP-3",
  },
  {
    providerType: "projektant",
    title: "Odgovorni projektanti",
    leadHook: "projektant_review",
    description:
      "Priprava dokumentacije za legalizacijo, pridobivanje mnenj ter izračun komunalnega prispevka.",
    legalBasis: "GZ-1",
  },
  {
    providerType: "odvetnik",
    title: "Nepremičninski odvetniki",
    leadHook: "odvetnik_legal",
    description:
      "Pravna preveritev zemljiškoknjižnega stanja, služnosti, solastniških deležev in upravnih postopkov.",
    legalBasis: "SPZ, ZZK-1",
  },
] as const

function categoryIcon(type: string) {
  switch (type) {
    case "geodet":
      return (
        <Compass
          className="h-5 w-5 text-[var(--gp-accent)]"
          aria-hidden="true"
        />
      )
    case "arhitekt":
      return (
        <Building2
          className="h-5 w-5 text-[var(--gp-accent)]"
          aria-hidden="true"
        />
      )
    case "projektant":
      return (
        <Ruler className="h-5 w-5 text-[var(--gp-accent)]" aria-hidden="true" />
      )

    default:
      return (
        <Scale className="h-5 w-5 text-[var(--gp-accent)]" aria-hidden="true" />
      )
  }
}

export function PartnerjiClient() {
  const [selectedCategory, setSelectedCategory] = useState<
    (typeof PARTNER_CATEGORIES)[number] | null
  >(null)
  const [email, setEmail] = useState("")
  const [parcelNote, setParcelNote] = useState("")
  const [consent, setConsent] = useState(true)
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">(
    "idle"
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedCategory || !email.trim()) return
    setStatus("sending")
    try {
      const res = await fetch("/api/crm/leads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          track: "pro_partner_waitlist",
          gdprConsent: consent,
          note: `${selectedCategory.leadHook}: ${parcelNote.trim()}`,
        }),
      })
      setStatus(res.ok ? "sent" : "error")
    } catch {
      setStatus("error")
    }
  }

  return (
    <>
      <div className="grid gap-5 md:grid-cols-2">
        {PARTNER_CATEGORIES.map((item) => (
          <section
            key={item.providerType}
            className="flex flex-col justify-between rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-sm"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  {categoryIcon(item.providerType)}
                  <h2 className="text-lg font-semibold tracking-tight">
                    {item.title}
                  </h2>
                </div>
                <span className="rounded-full bg-[var(--gp-bg)] px-2.5 py-0.5 font-mono text-xs text-[var(--gp-ink-muted)]">
                  {item.legalBasis}
                </span>
              </div>
              <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                {item.description}
              </p>
            </div>
            <div className="mt-4 flex items-center justify-end border-t border-[var(--gp-line)] pt-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory(item)
                  setStatus("idle")
                }}
                className="rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
              >
                Izberite partnerja
              </button>
            </div>
          </section>
        ))}
      </div>

      {selectedCategory ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Povpraševanje za strokovnega partnerja"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[var(--gp-accent)]">
                  Povpraševanje brez posredovanja osebnih podatkov GURS
                </p>
                <h3 className="mt-0.5 text-lg font-semibold tracking-tight">
                  {selectedCategory.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory(null)
                }}
                aria-label="Zapri okno"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--gp-ink-muted)] hover:bg-[var(--gp-surface-muted)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {status === "sent" ? (
              <div className="mt-4 space-y-3 rounded-xl bg-[var(--gp-bg)] p-4 text-sm">
                <p className="flex items-center gap-2 font-semibold text-[var(--gp-status-ok)]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Povpraševanje je oddano
                </p>
                <p className="text-[var(--gp-ink-muted)]">
                  Hvala za zaupanje. Odgovorili vam bomo na vneseni e-naslov v
                  najkrajšem času.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory(null)
                  }}
                  className="rounded-full bg-[var(--gp-accent-strong)] px-4 py-1.5 text-xs font-semibold text-[var(--gp-accent-contrast)]"
                >
                  Zapri
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  void handleSubmit(e)
                }}
                className="mt-4 space-y-4"
              >
                <div>
                  <label className="block text-xs font-semibold text-[var(--gp-ink)]">
                    Vaš e-naslov
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value)
                      }}
                      placeholder="ime.priimek@primer.si"
                      className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
                    />
                  </label>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--gp-ink)]">
                    Naslov ali številka parcele (neobvezno)
                    <input
                      type="text"
                      value={parcelNote}
                      onChange={(e) => {
                        setParcelNote(e.target.value)
                      }}
                      placeholder="Npr. Krakovska ulica 12 ali k.o. Vič 412/5"
                      className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm text-[var(--gp-ink)]"
                    />
                  </label>
                </div>
                <label className="flex items-start gap-2 text-xs text-[var(--gp-ink-muted)]">
                  <input
                    type="checkbox"
                    required
                    checked={consent}
                    onChange={(e) => {
                      setConsent(e.target.checked)
                    }}
                    className="mt-0.5"
                  />
                  <span>
                    Strinjam se z obdelavo kontaktnega vnosa za namen povezave s
                    strokovnjakom.
                  </span>
                </label>
                {status === "error" ? (
                  <p className="text-xs text-[var(--gp-status-danger)]">
                    Oddaja ni uspela. Poskusite znova.
                  </p>
                ) : null}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory(null)
                    }}
                    className="rounded-full border border-[var(--gp-line)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink-muted)]"
                  >
                    Prekliči
                  </button>
                  <button
                    type="submit"
                    disabled={status === "sending"}
                    className="rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)] disabled:opacity-60"
                  >
                    {status === "sending"
                      ? "Pošiljanje..."
                      : "Pošljite povpraševanje"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </>
  )
}
