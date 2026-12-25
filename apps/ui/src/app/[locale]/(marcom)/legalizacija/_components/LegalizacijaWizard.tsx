"use client"

import {
  findMunicipalityBySlugOrName,
  type LegalizationEra,
  type LegalizationPrecheckResult,
} from "@itservant/mod-cadastre"
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileDown,
  Loader2,
  MapPin,
  Search,
  ShieldAlert,
} from "lucide-react"
import { useEffect, useState } from "react"

import { Link } from "@/lib/navigation"
import { trackUmamiEvent } from "@/lib/umami"

interface SuggestItem {
  source: string
  kind?: string
  koId: number | null
  koName: string | null
  parcelNumber: string | null
  addressLabel: string
}

const ERA_OPTIONS: readonly {
  readonly value: LegalizationEra
  readonly label: string
  readonly hint: string
}[] = [
  {
    value: "pre_1995",
    label: "Pred 1. 1. 1995",
    hint: "Starejši objekti pred začetkom leta 1995",
  },
  {
    value: "1995_2005",
    label: "1995–2005",
    hint: "Objekti zgrajeni pred 1. 1. 2005 (meja za 150. člen GZ-1)",
  },
  {
    value: "2006_2017",
    label: "2006–17. 11. 2017",
    hint: "Obdobje pred uveljavitvijo GZ",
  },
  {
    value: "post_2017",
    label: "Po 17. 11. 2017",
    hint: "Novejši objekti ali poznejši prizidki",
  },
  {
    value: "unknown",
    label: "Ne vem natančno",
    hint: "Leto gradnje bo treba potrditi iz dokazil",
  },
]

const ROLE_LABELS: Record<"lastnik" | "geodet" | "projektant", string> = {
  lastnik: "Lastnik",
  geodet: "Geodet",
  projektant: "Projektant",
}

const SEVERITY_STYLES: Record<string, string> = {
  blocking:
    "border-[var(--gp-status-err)]/30 bg-[var(--gp-status-err)]/10 text-[var(--gp-status-err)]",
  caution:
    "border-[var(--gp-accent)]/30 bg-[var(--gp-accent-soft)] text-[var(--gp-accent)]",
  info: "border-[var(--gp-line)] bg-[var(--gp-surface-alt)] text-[var(--gp-ink-muted)]",
}

export function LegalizacijaWizard() {
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [query, setQuery] = useState("")
  const [suggestions, setSuggestions] = useState<SuggestItem[]>([])
  const [searching, setSearching] = useState(false)
  const [selectedParcel, setSelectedParcel] = useState<null | {
    koId: number
    koName: string | null
    parcelNumber: string
    label: string
  }>(null)

  const [era, setEra] = useState<LegalizationEra>("unknown")
  const [finished, setFinished] = useState<boolean>(true)
  const [inspectionActive, setInspectionActive] = useState<boolean>(false)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<LegalizationPrecheckResult | null>(null)

  useEffect(() => {
    const trimmed = query.trim()
    if (
      (selectedParcel && trimmed === selectedParcel.label) ||
      trimmed.length < 2
    ) {
      return
    }

    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const res = await fetch(
          `/api/parcels/suggest?q=${encodeURIComponent(trimmed)}&limit=8`,
          { signal: controller.signal }
        )
        if (!res.ok) {
          setSuggestions([])

          return
        }
        const data = (await res.json()) as { suggestions?: SuggestItem[] }
        setSuggestions(
          (data.suggestions ?? []).filter(
            (item) => item.koId !== null && Boolean(item.parcelNumber)
          )
        )
      } catch {
        if (!controller.signal.aborted) {
          setSuggestions([])
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false)
        }
      }
    }, 250)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, selectedParcel])

  async function runPrecheck() {
    if (!selectedParcel) return
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({
        koId: String(selectedParcel.koId),
        parcelNumber: selectedParcel.parcelNumber,
        era,
        finished: String(finished),
        inspectionActive: String(inspectionActive),
      })
      const res = await fetch(`/api/legalizacija/precheck?${params.toString()}`)
      const payload = (await res.json()) as
        | LegalizationPrecheckResult
        | { error?: string }
      if (!res.ok) {
        setError(
          "error" in payload && payload.error
            ? payload.error
            : "Predpreverjanja trenutno ni bilo mogoče izvesti."
        )
        setResult(null)

        return
      }
      setResult(payload as LegalizationPrecheckResult)
      trackUmamiEvent("legalizacija_wizard_complete", {
        koId: selectedParcel.koId,
        era,
        finished,
        inspectionActive,
      })
    } catch {
      setError("Napaka pri povezavi s strežnikom. Poskusite znova.")
      setResult(null)
    } finally {
      setLoading(false)
    }
  }

  const visibleMnenjedajalci = result
    ? result.mnenjedajalci.filter(
        (m) =>
          typeof m.authorityNameSl === "string" &&
          m.authorityNameSl.trim().length > 0
      )
    : []

  const analizaHref = result
    ? `/analiza/${result.parcelRef.koId}/${result.parcelRef.parcelNumber.replaceAll("/", "-")}`
    : "/iskalnik"

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-xs sm:p-6">
        <div
          className="mb-6 flex flex-wrap items-center gap-2 border-b border-[var(--gp-line)] pb-4"
          aria-label="Koraki predpreverjanja"
        >
          {[
            { num: 1 as const, label: "1. Naslov ali parcela" },
            { num: 2 as const, label: "2. Čas gradnje" },
            { num: 3 as const, label: "3. Stanje in postopki" },
          ].map((s) => {
            const active = step === s.num
            const completed = step > s.num

            return (
              <button
                key={s.num}
                type="button"
                onClick={() => {
                  if (s.num === 1 || selectedParcel) {
                    setStep(s.num)
                  }
                }}
                disabled={s.num > 1 && !selectedParcel}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-[var(--gp-accent)] text-white"
                    : completed
                      ? "bg-[var(--gp-accent-soft)] text-[var(--gp-accent)]"
                      : "bg-[var(--gp-surface-alt)] text-[var(--gp-ink-muted)] disabled:opacity-50"
                }`}
              >
                {s.label}
              </button>
            )
          })}
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                Izberite zemljišče (naslov ali parcela)
              </h2>
              <p className="mt-1 text-sm text-[var(--gp-ink-muted)]">
                Vnesite naslov ali{" "}
                <span className="font-medium text-[var(--gp-ink)]">
                  k.o. / št. parcele
                </span>{" "}
                (npr. 1736 412/3), da preverimo vpisane stavbe in varovalne
                režime.
              </p>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-[var(--gp-ink-muted)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  const nextVal = e.target.value
                  setQuery(nextVal)
                  if (selectedParcel) setSelectedParcel(null)
                  if (nextVal.trim().length < 2) setSuggestions([])
                }}
                placeholder="Npr. Dunajska cesta 5, Ljubljana ali 1736 412/3"
                aria-label="Naslov ali parcela"
                className="w-full rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] py-3 pr-10 pl-10 text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:border-[var(--gp-accent)] focus:ring-2 focus:ring-[var(--gp-accent)]/20 focus:outline-none"
              />
              {searching && (
                <Loader2
                  className="absolute top-3.5 right-3.5 h-4 w-4 animate-spin text-[var(--gp-ink-muted)]"
                  aria-hidden="true"
                />
              )}

              {suggestions.length > 0 && (
                <ul
                  role="listbox"
                  className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] shadow-lg"
                >
                  {suggestions.map((item, idx) => {
                    const key = `${item.koId}:${item.parcelNumber}:${idx}`

                    return (
                      <li key={key}>
                        <button
                          type="button"
                          onClick={() => {
                            if (item.koId === null || !item.parcelNumber) {
                              return
                            }
                            setSelectedParcel({
                              koId: item.koId,
                              koName: item.koName,
                              parcelNumber: item.parcelNumber,
                              label: item.addressLabel,
                            })
                            setQuery(item.addressLabel)
                            setSuggestions([])
                            setResult(null)
                            setError(null)
                          }}
                          className="flex w-full items-start gap-2.5 border-b border-[var(--gp-line)]/60 px-3.5 py-2.5 text-left text-sm transition last:border-b-0 hover:bg-[var(--gp-surface-alt)]"
                        >
                          <MapPin
                            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-accent)]"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[var(--gp-ink)]">
                              {item.addressLabel}
                            </p>
                            <p className="text-xs text-[var(--gp-ink-muted)]">
                              k.o. {item.koName ?? item.koId} ({item.koId}) /
                              parcelna številka {item.parcelNumber}
                            </p>
                          </div>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            {selectedParcel && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--gp-status-ok)]/30 bg-[var(--gp-status-ok)]/10 px-4 py-3 text-sm">
                <div className="flex items-center gap-2 text-[var(--gp-ink)]">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[var(--gp-status-ok)]"
                    aria-hidden="true"
                  />
                  <span>
                    Izbrano:{" "}
                    <strong>
                      k.o. {selectedParcel.koName ?? selectedParcel.koId} (
                      {selectedParcel.koId}) / {selectedParcel.parcelNumber}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    trackUmamiEvent("legalizacija_wizard_step1_complete", {
                      koId: selectedParcel.koId,
                    })
                    setStep(2)
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--gp-accent)] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
                >
                  Naprej
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                Kdaj je bil objekt zgrajen ali spremenjen?
              </h2>
              <p className="mt-1 text-sm text-[var(--gp-ink-muted)]">
                Izberite najbolj verjetno obdobje izgradnje oziroma zadnje večje
                rekonstrukcije.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {ERA_OPTIONS.map((opt) => {
                const selected = era === opt.value

                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setEra(opt.value)}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      selected
                        ? "border-[var(--gp-accent)] bg-[var(--gp-accent-soft)]"
                        : "border-[var(--gp-line)] bg-[var(--gp-surface)] hover:bg-[var(--gp-surface-alt)]"
                    }`}
                  >
                    <p className="text-sm font-bold text-[var(--gp-ink)]">
                      {opt.label}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--gp-ink-muted)]">
                      {opt.hint}
                    </p>
                  </button>
                )
              })}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-line)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-alt)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Nazaj
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--gp-accent)] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
              >
                Naprej
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-bold text-[var(--gp-ink)]">
                Stanje in postopki
              </h2>
              <p className="mt-1 text-sm text-[var(--gp-ink-muted)]">
                Odgovorite na dve kratki vprašanji, da pravilno usmerimo
                trijažo.
              </p>
            </div>

            <div className="space-y-3">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-alt)]/50 p-3.5">
                <input
                  type="checkbox"
                  checked={finished}
                  onChange={(e) => setFinished(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-[var(--gp-accent)]"
                />
                <span>
                  <span className="block text-sm font-semibold text-[var(--gp-ink)]">
                    Objekt je dokončan
                  </span>
                  <span className="block text-xs text-[var(--gp-ink-muted)]">
                    Gradbena dela so zaključena in objekt je v uporabi oziroma
                    zaprt.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-alt)]/50 p-3.5">
                <input
                  type="checkbox"
                  checked={inspectionActive}
                  onChange={(e) => setInspectionActive(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-[var(--gp-accent)]"
                />
                <span>
                  <span className="block text-sm font-semibold text-[var(--gp-ink)]">
                    Teče inšpekcijski postopek?
                  </span>
                  <span className="block text-xs text-[var(--gp-ink-muted)]">
                    Prejeli ste vabilo, zapisnik ali odločbo gradbene
                    inšpekcije.
                  </span>
                </span>
              </label>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-line)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-alt)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Nazaj
              </button>
              <button
                type="button"
                onClick={runPrecheck}
                disabled={loading || !selectedParcel}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--gp-accent)] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
              >
                {loading && (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                )}
                Prikaži brezplačno predpreverjanje
              </button>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--gp-status-err)]/30 bg-[var(--gp-status-err)]/10 p-4 text-sm text-[var(--gp-status-err)]"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <section
          aria-label="Rezultat brezplačnega predpreverjanja"
          className="space-y-5 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-xs sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--gp-line)] pb-4">
            <div>
              <p className="text-xs font-semibold tracking-wide text-[var(--gp-accent)] uppercase">
                Brezplačna triaža zemljišča
              </p>
              <h3 className="mt-1 text-xl font-bold text-[var(--gp-ink)]">
                k.o. {result.parcelRef.koName} ({result.parcelRef.koId}) /{" "}
                {result.parcelRef.parcelNumber}
              </h3>
              {result.parcelRef.municipality && (
                <p className="text-xs text-[var(--gp-ink-muted)]">
                  Občina{" "}
                  {(() => {
                    const resolvedMuni = findMunicipalityBySlugOrName(
                      result.parcelRef.municipality
                    )
                    if (!resolvedMuni) return result.parcelRef.municipality

                    return (
                      <Link
                        href={`/obcine/${resolvedMuni.slug}`}
                        className="font-medium text-[var(--gp-accent)] underline-offset-2 hover:underline"
                      >
                        {result.parcelRef.municipality}
                      </Link>
                    )
                  })()}
                  {result.parcelRef.areaOfficialM2
                    ? ` · ${Math.round(result.parcelRef.areaOfficialM2)} m²`
                    : ""}
                </p>
              )}
            </div>
            <span className="inline-flex items-center rounded-full bg-[var(--gp-surface-alt)] px-3 py-1 text-xs font-semibold text-[var(--gp-ink)]">
              Veljavni režim: {result.activeTrack.effectiveRuleSet} (rok{" "}
              {result.activeTrack.filingDeadlineSl})
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-alt)]/40 p-4">
              <h4 className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--gp-ink)]">
                <Building2
                  className="h-4 w-4 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                Vpis v kataster nepremičnin
              </h4>
              <p className="text-sm font-medium text-[var(--gp-ink)]">
                {result.cadastreStatus.statusLabelSl}
              </p>
              <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                {result.cadastreStatus.katasterDisclaimerSl}
              </p>
              {result.cadastreStatus.buildings.length > 0 && (
                <ul className="space-y-1.5 pt-1 text-xs text-[var(--gp-ink-muted)]">
                  {result.cadastreStatus.buildings.slice(0, 6).map((b) => (
                    <li
                      key={b.stavbaEid}
                      className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-2"
                    >
                      <span className="font-semibold text-[var(--gp-ink)]">
                        Stavba {b.stStavbe ?? b.stavbaEid}
                      </span>
                      {b.yearBuilt
                        ? ` · leto ${b.yearBuilt}`
                        : " · leto ni vpisano"}
                      {b.footprintAreaM2
                        ? ` · tloris ${Math.round(b.footprintAreaM2)} m²`
                        : ""}
                      {` · deli stavb: ${b.partsCount}`}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-alt)]/40 p-4">
              <h4 className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--gp-ink)]">
                <ShieldAlert
                  className="h-4 w-4 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                Verjetni mnenjedajalci in režimi
              </h4>
              {visibleMnenjedajalci.length === 0 ? (
                <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                  V trenutno povezanih prostorskih slojih za to zemljišče ni
                  zaznanih posebnih varovalnih režimov. Pred oddajo vloge naj
                  projektant preveri še občinski{" "}
                  <abbr title="občinski prostorski načrt">OPN</abbr> (občinski
                  prostorski načrt) in lokacijsko informacijo.
                </p>
              ) : (
                <ul className="list-none space-y-2 pl-0">
                  {visibleMnenjedajalci.map((m) => {
                    const titleText = m.authorityNameSl.trim()
                    const reasonText = m.reasonSl?.trim() ?? ""
                    const showReason =
                      reasonText.length > 0 &&
                      reasonText.toLowerCase() !== titleText.toLowerCase()

                    return (
                      <li
                        key={m.authorityCode}
                        className={`rounded-lg border px-3 py-2 text-xs ${
                          SEVERITY_STYLES[m.highestSeverity] ??
                          SEVERITY_STYLES.info
                        }`}
                      >
                        <span className="block font-bold">{titleText}</span>
                        {showReason ? (
                          <span className="block opacity-90">{reasonText}</span>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              )}
              {result.hazardFlags.labelsSl.length > 0 && (
                <p className="pt-1 text-xs text-[var(--gp-ink-muted)]">
                  Opozorila: {result.hazardFlags.labelsSl.join(" · ")}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-[var(--gp-accent)]/30 bg-[var(--gp-accent-soft)] p-4">
            <div className="space-y-1">
              <p className="text-[11px] font-bold tracking-wide text-[var(--gp-accent)] uppercase">
                Veljavni zakon: {result.activeTrack.effectiveRuleSet} (rok{" "}
                {result.activeTrack.filingDeadlineSl})
              </p>
              <h4 className="text-sm font-bold text-[var(--gp-ink)]">
                {result.activeTrack.titleSl}
              </h4>
              <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                {result.activeTrack.summarySl}
              </p>
            </div>
            <div className="space-y-1 border-t border-[var(--gp-accent)]/20 pt-2.5">
              <p className="text-[11px] font-bold tracking-wide text-[var(--gp-ink)] uppercase">
                Potrjena novela GZ-1C (22. 12. 2026 — čaka na objavo in uredbo)
              </p>
              <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                {result.gz1cInformationalNoteSl}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-sm font-bold text-[var(--gp-ink)]">
              Praktični naslednji koraki
            </h4>
            <div className="grid gap-3 md:grid-cols-3">
              {result.nextStepChecklist.map((item) => (
                <div
                  key={`${item.role}:${item.titleSl}`}
                  className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-3.5"
                >
                  <p className="text-[11px] font-bold tracking-wide text-[var(--gp-accent)] uppercase">
                    {ROLE_LABELS[item.role]}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[var(--gp-ink)]">
                    {item.titleSl}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                    {item.detailSl}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-alt)] p-4 sm:flex-row sm:items-center">
            <div>
              <p className="text-sm font-bold text-[var(--gp-ink)]">
                Potrebujete celovite podlage za vlogo?
              </p>
              <p className="mt-0.5 text-xs text-[var(--gp-ink-muted)]">
                Paket <strong>PDF + DXF (19,90 €)</strong> vključuje podrobne
                prostorske parametre, mnenjedajalce in{" "}
                <abbr title="CAD datoteka za projektanta ali geodeta">DXF</abbr>{" "}
                podlage (EPSG:3794) za projektanta ali geodeta.
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
              <Link
                href={analizaHref}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[var(--gp-accent)] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
                PDF + DXF (19,90 €)
              </Link>
              <Link
                href="/povzetek/1723/699"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-[var(--gp-ink-muted)] transition hover:text-[var(--gp-accent)] hover:underline"
              >
                Najprej poglejte primer: K.O. 1723 / 699 →
              </Link>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
