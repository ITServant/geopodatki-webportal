"use client"

import { useState, type FormEvent } from "react"

const SUGGESTION_TOPICS = [
  "Manjkajoč podatek ali sloj",
  "Napaka ali neskladje v podatkih",
  "Nova funkcionalnost",
  "Predlog za stanovanja / hiše / OPN",
  "Drugo",
] as const

export function PredlogiFormClient({
  initialPredmet = "",
}: {
  initialPredmet?: string
}) {
  const [topic, setTopic] = useState<string>(SUGGESTION_TOPICS[0])
  const [subjectRef, setSubjectRef] = useState<string>(initialPredmet)
  const [description, setDescription] = useState<string>("")
  const [replyEmail, setReplyEmail] = useState<string>("")
  const [submitting, setSubmitting] = useState(false)
  const [submittedId, setSubmittedId] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    if (description.trim().length < 10) {
      setErrorMsg("Prosimo, opišite predlog z vsaj 10 znaki.")

      return
    }
    if (replyEmail.trim() && !replyEmail.trim().includes("@")) {
      setErrorMsg("Vnesite veljaven e-poštni naslov za odgovor.")

      return
    }

    setSubmitting(true)
    try {
      const subjectLine = subjectRef.trim()
        ? `[${topic}] ${subjectRef.trim()}`
        : `[${topic}] Predlog uporabnika`
      const bodyText = subjectRef.trim()
        ? `Predmet: ${subjectRef.trim()}\nKategorija: ${topic}\n\n${description.trim()}`
        : `Kategorija: ${topic}\n\n${description.trim()}`

      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "predlog",
          fullName: "Uporabnik (predlog)",
          email: replyEmail.trim() || undefined,
          subject: subjectLine.slice(0, 195),
          message: bodyText.slice(0, 3950),
          sourcePath: "/predlogi",
          consentAccepted: true,
        }),
      })
      const json = (await res.json()) as { id?: string; error?: string }
      if (!res.ok) {
        setErrorMsg(json.error ?? "Pošiljanje predloga ni uspelo.")

        return
      }
      setSubmittedId(json.id ?? "prejeto")
      setDescription("")
    } catch {
      setErrorMsg("Omrežna napaka pri pošiljanju predloga.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm lg:col-span-2">
        {submittedId ? (
          <div className="space-y-3 rounded-xl border border-[var(--gp-status-ok)]/40 bg-[var(--gp-bg)] p-5">
            <h2 className="text-lg font-semibold">Hvala za vaš predlog!</h2>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Vaše sporočilo je bilo zabeleženo v našo uredniško čakalno vrsto
              (oznaka <span className="font-mono">{submittedId}</span>).
            </p>
            <button
              type="button"
              onClick={() => setSubmittedId(null)}
              className="rounded-full border border-[var(--gp-line-control)] px-4 py-1.5 text-xs font-semibold hover:bg-black/5"
            >
              Pošlji nov predlog
            </button>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="predlog-topic"
                className="block text-xs font-semibold text-[var(--gp-ink)]"
              >
                Vrsta predloga
              </label>
              <select
                id="predlog-topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
              >
                {SUGGESTION_TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="predlog-predmet"
                className="block text-xs font-semibold text-[var(--gp-ink)]"
              >
                Referenca predmeta (neobvezno, npr. k.o. Vič (1723), parcela 699
                ali naslov)
              </label>
              <input
                id="predlog-predmet"
                type="text"
                value={subjectRef}
                onChange={(e) => setSubjectRef(e.target.value)}
                placeholder="npr. k.o. Vič (1723), parcela 699"
                className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="predlog-desc"
                className="block text-xs font-semibold text-[var(--gp-ink)]"
              >
                Opis predloga ali opažene napake *
              </label>
              <textarea
                id="predlog-desc"
                rows={5}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Opišite, kateri podatek pogrešate, kje ste opazili neskladje ali katero izboljšavo predlagate..."
                className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="predlog-email"
                className="block text-xs font-semibold text-[var(--gp-ink)]"
              >
                E-pošta za odgovor (neobvezno)
              </label>
              <input
                id="predlog-email"
                type="email"
                value={replyEmail}
                onChange={(e) => setReplyEmail(e.target.value)}
                placeholder="ime@primer.si"
                className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
              />
            </div>

            {errorMsg ? (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
                {errorMsg}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center rounded-full bg-[var(--gp-accent-strong)] px-6 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-60"
            >
              {submitting ? "Pošiljam..." : "Pošlji predlog"}
            </button>
          </form>
        )}
      </div>

      <aside className="space-y-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 text-sm shadow-sm">
        <h2 className="text-base font-semibold">
          Kaj najpogosteje izboljšamo?
        </h2>
        <ul className="space-y-2 text-xs text-[var(--gp-ink-muted)]">
          <li>Dopolnitve občinskih OPN / OPPN členov in odlokov</li>
          <li>Povezave na manjkajoče sloje ZVKD, DRSV ali ZKGJI</li>
          <li>Izboljšave prikaza etažne lastnine in ETN primerjav</li>
          <li>Podatki o občinskih predkupnih pravicah</li>
        </ul>
      </aside>
    </div>
  )
}
