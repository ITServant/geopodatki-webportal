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
  Check,
  CheckCircle2,
  FileDown,
  Loader2,
  MapPin,
  Search,
  ShieldAlert,
  X,
} from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"

import type { OmniboxSuggestion } from "@/components/search/AddressOmnibox"
import { Link } from "@/lib/navigation"
import { trackUmamiEvent } from "@/lib/umami"

interface SelectedParcelState {
  koId: number
  koName: string | null
  parcelNumber: string
  label: string
  source: "address" | "parcel"
}

function classifySuggestItem(item: OmniboxSuggestion): {
  kindLabel: string
  subLabel: string | null
} {
  if (item.koId !== null && item.parcelNumber) {
    const koPart = item.koName
      ? `k.o. ${item.koName} (${String(item.koId)})`
      : `k.o. ${String(item.koId)}`

    return {
      kindLabel: "Parcela",
      subLabel: `${koPart} · št. ${item.parcelNumber}`,
    }
  }

  const hasHouseNumber =
    item.kind === "house" || Boolean(item.housenumber?.trim())
  const kindLabel = hasHouseNumber
    ? "Hišna številka"
    : item.kind === "street" || Boolean(item.street?.trim())
      ? "Ulica"
      : "Naselje"

  return {
    kindLabel,
    subLabel: item.source === "photon" ? "Naslovni register" : "GURS",
  }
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

const WIZARD_STEPS = [
  { num: 1 as const, label: "Naslov ali parcela" },
  { num: 2 as const, label: "Čas gradnje" },
  { num: 3 as const, label: "Stanje in postopki" },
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
  const inputId = useId()
  const listboxId = useId()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const resultRef = useRef<HTMLElement | null>(null)
  const requestSeqRef = useRef(0)
  const lookupSeqRef = useRef(0)
  const lookupAbortRef = useRef<AbortController | null>(null)
  const wizardStartedRef = useRef(false)

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [query, setQuery] = useState("")
  const [settledQuery, setSettledQuery] = useState("")
  const [suggestions, setSuggestions] = useState<OmniboxSuggestion[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [resolving, setResolving] = useState(false)
  const [resolveError, setResolveError] = useState<string | null>(null)
  const [houseNumberHint, setHouseNumberHint] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [selectedParcel, setSelectedParcel] =
    useState<SelectedParcelState | null>(null)

  const [era, setEra] = useState<LegalizationEra>("unknown")
  const [finished, setFinished] = useState<boolean>(true)
  const [inspectionActive, setInspectionActive] = useState<boolean>(false)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<LegalizationPrecheckResult | null>(null)

  const markWizardStarted = useCallback(() => {
    if (wizardStartedRef.current) return
    wizardStartedRef.current = true
    trackUmamiEvent("legalizacija_wizard_start")
  }, [])

  const goToStep = useCallback((nextStep: 1 | 2 | 3) => {
    setStep(nextStep)
    trackUmamiEvent("legalizacija_wizard_step", { step: nextStep })
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (
      !isOpen ||
      (selectedParcel && trimmed === selectedParcel.label) ||
      trimmed.length < 2
    ) {
      return
    }

    let cancelled = false
    const seq = ++requestSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setSearching(true)
      setSearchError(null)
      const load = async () => {
        try {
          const res = await fetch(
            `/api/search/suggest?q=${encodeURIComponent(trimmed)}&limit=7`,
            { signal: controller.signal }
          )
          if (!res.ok) {
            if (!cancelled && seq === requestSeqRef.current) {
              setSuggestions([])
              setSettledQuery(trimmed)
              setSearchError(
                "Iskanje trenutno ni dosegljivo. Poskusite znova čez trenutek."
              )
            }

            return
          }
          const data = (await res.json()) as {
            suggestions?: OmniboxSuggestion[]
            items?: OmniboxSuggestion[]
          }
          if (!cancelled && seq === requestSeqRef.current) {
            setSuggestions(data.suggestions ?? data.items ?? [])
            setSettledQuery(trimmed)
            setActiveIndex(-1)
          }
        } catch {
          if (
            !cancelled &&
            !controller.signal.aborted &&
            seq === requestSeqRef.current
          ) {
            setSuggestions([])
            setSettledQuery(trimmed)
            setSearchError("Napaka pri povezavi z iskalnikom. Poskusite znova.")
          }
        } finally {
          if (!cancelled && seq === requestSeqRef.current) {
            setSearching(false)
          }
        }
      }
      void load()
    }, 180)

    return () => {
      cancelled = true
      clearTimeout(timer)
      controller.abort()
    }
  }, [isOpen, query, selectedParcel])

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleOutsideClick)

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick)
    }
  }, [])

  useEffect(() => {
    return () => {
      lookupAbortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (result && resultRef.current) {
      resultRef.current.scrollIntoView({ behavior: "smooth", block: "start" })
    }
  }, [result])

  const resolveParcelFromSuggestion = useCallback(
    async (item: OmniboxSuggestion) => {
      markWizardStarted()
      setActiveIndex(-1)
      setSearchError(null)
      setResolveError(null)
      setHouseNumberHint(null)
      setError(null)
      setResult(null)

      // Direct parcel match from GURS suggest
      if (item.koId !== null && item.parcelNumber) {
        setIsOpen(false)
        setQuery(item.addressLabel)
        setSelectedParcel({
          koId: item.koId,
          koName: item.koName,
          parcelNumber: item.parcelNumber,
          label: item.addressLabel,
          source: "parcel",
        })
        trackUmamiEvent("legalizacija_address_select", { source: "parcel" })

        return
      }

      // Street-only suggestion without a house number: pre-fill "<Street> ",
      // keep focus, prompt subtly, and keep suggestions open as they type.
      const isStreetOnly = item.kind === "street" && !item.housenumber?.trim()
      if (isStreetOnly) {
        const streetName =
          item.street?.trim() ||
          item.addressLabel.split(",", 1)[0]?.trim() ||
          item.addressLabel.trim()
        setQuery(`${streetName} `)
        setIsOpen(true)
        setSearching(true)
        setHouseNumberHint("Dodajte še hišno številko za točno izbiro parcele.")
        requestAnimationFrame(() => {
          const el = inputRef.current
          if (!el) return
          el.focus()
          const end = el.value.length
          el.setSelectionRange(end, end)
        })

        return
      }

      setIsOpen(false)
      setQuery(item.addressLabel)

      // Settlement-only match without centroid cannot resolve to a parcel
      if (
        item.kind === "settlement" &&
        !item.housenumber?.trim() &&
        !item.centroid
      ) {
        setResolveError(
          "Prosimo, izberite točen naslov s hišno številko ali vnesite k.o. in številko parcele."
        )

        return
      }

      if (!item.centroid) {
        setResolveError(
          "Za izbrani vnos ni mogoče določiti parcele. Poskusite s hišno številko ali k.o. / št. parcele."
        )

        return
      }

      lookupAbortRef.current?.abort()
      const controller = new AbortController()
      lookupAbortRef.current = controller
      const seq = ++lookupSeqRef.current
      setResolving(true)

      try {
        const params = new URLSearchParams()
        if (item.stavbaEid) {
          params.set("stavbaEid", item.stavbaEid)
        } else {
          const [lon, lat] = item.centroid
          params.set("lon", String(lon))
          params.set("lat", String(lat))
          params.set("address", item.addressLabel)
          if (item.street) params.set("street", item.street)
          if (item.housenumber) params.set("housenumber", item.housenumber)
          if (item.kind === "house" || item.housenumber?.trim()) {
            params.set("isHouse", "1")
          }
        }

        const res = await fetch(`/api/parcels/lookup?${params.toString()}`, {
          signal: controller.signal,
        })
        if (!res.ok) {
          if (seq === lookupSeqRef.current) {
            setResolveError(
              "Za izbrani naslov parcele nismo našli. Dodajte hišno številko ali vnesite k.o. in št. parcele (npr. 1736 412/3)."
            )
          }

          return
        }
        if (seq !== lookupSeqRef.current) return

        const payload = (await res.json()) as {
          unconfirmedHouseMatch?: boolean
          parcel?: null | {
            koId?: number | null
            koName?: string | null
            parcelNumber?: string | null
          }
        }

        if (payload.unconfirmedHouseMatch || !payload.parcel) {
          setResolveError(
            "Točne parcele za ta naslov ni bilo mogoče potrditi. Poskusite s celotnim naslovom (s hišno številko) ali vnesite k.o. / št. parcele."
          )

          return
        }

        const resolvedKoId = payload.parcel.koId
        const resolvedParcelNo = payload.parcel.parcelNumber
        if (
          resolvedKoId === null ||
          resolvedKoId === undefined ||
          !resolvedParcelNo
        ) {
          setResolveError(
            "Za izbrano lokacijo manjkajo podatki o parceli. Poskusite vnesti k.o. in številko parcele."
          )

          return
        }

        setSelectedParcel({
          koId: resolvedKoId,
          koName: payload.parcel.koName ?? null,
          parcelNumber: resolvedParcelNo,
          label: item.addressLabel,
          source: "address",
        })
        trackUmamiEvent("legalizacija_address_select", { source: "address" })
      } catch {
        if (!controller.signal.aborted && seq === lookupSeqRef.current) {
          setResolveError(
            "Napaka pri pridobivanju podatkov o parceli. Poskusite znova."
          )
        }
      } finally {
        if (seq === lookupSeqRef.current) {
          setResolving(false)
        }
      }
    },
    [markWizardStarted]
  )

  const handleResetParcel = useCallback(() => {
    lookupSeqRef.current += 1
    lookupAbortRef.current?.abort()
    setSelectedParcel(null)
    setQuery("")
    setSettledQuery("")
    setSuggestions([])
    setIsOpen(false)
    setSearching(false)
    setSearchError(null)
    setResolveError(null)
    setHouseNumberHint(null)
    setActiveIndex(-1)
    setResult(null)
    setError(null)
    setStep(1)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
  }, [])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setIsOpen(false)
      setActiveIndex(-1)

      return
    }
    if (e.key === "ArrowDown") {
      e.preventDefault()
      if (!isOpen && suggestions.length > 0) {
        setIsOpen(true)
      }
      setActiveIndex((prev) =>
        suggestions.length === 0 ? -1 : (prev + 1) % suggestions.length
      )

      return
    }
    if (e.key === "ArrowUp") {
      e.preventDefault()
      if (!isOpen && suggestions.length > 0) {
        setIsOpen(true)
      }
      setActiveIndex((prev) =>
        suggestions.length === 0
          ? -1
          : (prev - 1 + suggestions.length) % suggestions.length
      )

      return
    }
    if (e.key === "Enter") {
      const highlighted =
        activeIndex >= 0 ? suggestions.at(activeIndex) : undefined
      if (highlighted) {
        e.preventDefault()
        void resolveParcelFromSuggestion(highlighted)

        return
      }
      if (isOpen && settledQuery === query.trim() && suggestions[0]) {
        e.preventDefault()
        void resolveParcelFromSuggestion(suggestions[0])
      }
    }
  }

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

  const progressPct = Math.round((step / WIZARD_STEPS.length) * 100)

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-xs sm:p-6">
        {/* Step progress bar & navigation */}
        <div className="mb-6 space-y-3 border-b border-[var(--gp-line)] pb-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--gp-ink)]">
              Korak {step} od {WIZARD_STEPS.length}
            </span>
            <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
              {progressPct} %
            </span>
          </div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--gp-surface-alt)]"
            aria-hidden="true"
          >
            <div
              className="h-full rounded-full bg-[var(--gp-accent)] transition-all duration-300"
              style={{ width: `${String(progressPct)}%` }}
            />
          </div>
          <div
            className="flex flex-wrap items-center gap-2"
            aria-label="Koraki predpreverjanja"
          >
            {WIZARD_STEPS.map((s) => {
              const active = step === s.num
              const completed = step > s.num

              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => {
                    if (s.num === 1 || selectedParcel) {
                      goToStep(s.num)
                    }
                  }}
                  disabled={s.num > 1 && !selectedParcel}
                  aria-current={active ? "step" : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-[var(--gp-accent)] text-white shadow-xs"
                      : completed
                        ? "bg-[var(--gp-accent-soft)] text-[var(--gp-accent)] hover:opacity-90"
                        : "bg-[var(--gp-surface-alt)] text-[var(--gp-ink-muted)] disabled:opacity-50"
                  }`}
                >
                  {completed ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <span>{s.num}.</span>
                  )}
                  <span>{s.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Context pill on steps 2 & 3 so user always sees selected parcel */}
        {step > 1 && selectedParcel && (
          <div className="umami-block mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-alt)]/60 px-3.5 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-[var(--gp-ink)]">
              <MapPin
                className="h-3.5 w-3.5 shrink-0 text-[var(--gp-accent)]"
                aria-hidden="true"
              />
              <span className="truncate">
                Parcela:{" "}
                <strong>
                  k.o. {selectedParcel.koName ?? selectedParcel.koId} (
                  {selectedParcel.koId}) / {selectedParcel.parcelNumber}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={handleResetParcel}
              className="shrink-0 font-semibold text-[var(--gp-accent)] underline-offset-2 hover:underline"
            >
              Spremeni
            </button>
          </div>
        )}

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

            <div ref={containerRef} className="umami-block relative">
              <label htmlFor={inputId} className="sr-only">
                Naslov ali parcela
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-[var(--gp-ink-muted)]"
                  aria-hidden="true"
                />
                <input
                  ref={inputRef}
                  id={inputId}
                  type="text"
                  inputMode="search"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={isOpen && query.trim().length >= 2}
                  aria-controls={listboxId}
                  aria-activedescendant={
                    activeIndex >= 0
                      ? `${listboxId}-opt-${String(activeIndex)}`
                      : undefined
                  }
                  value={query}
                  onFocus={() => {
                    markWizardStarted()
                    if (
                      !selectedParcel &&
                      query.trim().length >= 2 &&
                      suggestions.length > 0
                    ) {
                      setIsOpen(true)
                    }
                  }}
                  onChange={(e) => {
                    const nextVal = e.target.value
                    markWizardStarted()
                    setQuery(nextVal)
                    setResolveError(null)
                    setSearchError(null)
                    if (houseNumberHint && /\d/.test(nextVal)) {
                      setHouseNumberHint(null)
                    }
                    if (selectedParcel) {
                      setSelectedParcel(null)
                      setResult(null)
                    }
                    if (nextVal.trim().length < 2) {
                      setSuggestions([])
                      setSettledQuery("")
                      setSearching(false)
                      setActiveIndex(-1)
                      setIsOpen(false)
                    } else {
                      setSearching(true)
                      setIsOpen(true)
                    }
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="Npr. Dunajska cesta 5, Ljubljana ali 1736 412/3"
                  aria-label="Naslov ali parcela"
                  className="min-h-[48px] w-full rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] py-3 pr-10 pl-10 text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:border-[var(--gp-accent)] focus:ring-2 focus:ring-[var(--gp-accent)]/20 focus:outline-none sm:text-[15px]"
                />
                {searching || resolving ? (
                  <Loader2
                    className="absolute top-3.5 right-3.5 h-4 w-4 animate-spin text-[var(--gp-ink-muted)]"
                    aria-hidden="true"
                  />
                ) : query ? (
                  <button
                    type="button"
                    onClick={handleResetParcel}
                    aria-label="Počistite iskalno polje"
                    className="absolute top-2.5 right-2.5 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--gp-ink-muted)] transition hover:bg-[var(--gp-surface-alt)] hover:text-[var(--gp-ink)]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {isOpen && query.trim().length >= 2 && (
                <div className="absolute right-0 left-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] shadow-xl">
                  {(searching || settledQuery !== query.trim()) &&
                  suggestions.length === 0 ? (
                    <p className="px-4 py-3 text-sm text-[var(--gp-ink-muted)]">
                      Iščemo naslove in parcele...
                    </p>
                  ) : searchError ? (
                    <p
                      role="alert"
                      className="px-4 py-3 text-sm text-[var(--gp-status-err)]"
                    >
                      {searchError}
                    </p>
                  ) : suggestions.length === 0 ? (
                    <p className="px-4 py-3 text-sm text-[var(--gp-ink-muted)]">
                      Ni najdenih zadetkov. Poskusite z drugim naslovom ali
                      vnesite k.o. / št. parcele (npr. 1736 412/3).
                    </p>
                  ) : (
                    <ul
                      id={listboxId}
                      role="listbox"
                      aria-label="Predlogi naslovov in parcel"
                      className="max-h-72 list-none divide-y divide-[var(--gp-line)]/60 overflow-y-auto"
                    >
                      {suggestions.map((item, idx) => {
                        const { kindLabel, subLabel } =
                          classifySuggestItem(item)
                        const isActive = idx === activeIndex
                        const key = `${item.source}-${item.eid ?? item.addressLabel}-${String(idx)}`

                        return (
                          <li
                            key={key}
                            id={`${listboxId}-opt-${String(idx)}`}
                            role="option"
                            aria-selected={isActive}
                          >
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault()
                              }}
                              onClick={() => {
                                void resolveParcelFromSuggestion(item)
                              }}
                              className={`flex min-h-[44px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition ${
                                isActive
                                  ? "bg-[var(--gp-surface-alt)] text-[var(--gp-accent)]"
                                  : "text-[var(--gp-ink)] hover:bg-[var(--gp-surface-alt)]"
                              }`}
                            >
                              <span className="flex min-w-0 items-start gap-2.5">
                                <MapPin
                                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-accent)]"
                                  aria-hidden="true"
                                />
                                <span className="min-w-0">
                                  <span className="block truncate font-medium">
                                    {item.addressLabel}
                                  </span>
                                  {subLabel ? (
                                    <span className="block truncate text-xs text-[var(--gp-ink-muted)]">
                                      {subLabel}
                                    </span>
                                  ) : null}
                                </span>
                              </span>
                              <span className="shrink-0 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-alt)]/50 px-2.5 py-0.5 text-[11px] font-medium text-[var(--gp-ink-muted)]">
                                {kindLabel}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {resolving && (
              <div className="flex items-center gap-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-alt)]/60 px-4 py-3 text-sm text-[var(--gp-ink-muted)]">
                <Loader2
                  className="h-4 w-4 animate-spin text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                <span>Pridobivamo parcelo za izbrani naslov...</span>
              </div>
            )}

            {houseNumberHint && (
              <p
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 rounded-xl border border-[var(--gp-accent)]/30 bg-[var(--gp-accent-soft)] px-4 py-2.5 text-xs font-medium text-[var(--gp-ink)]"
              >
                <MapPin
                  className="h-3.5 w-3.5 shrink-0 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                <span>{houseNumberHint}</span>
              </p>
            )}

            {resolveError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[var(--gp-status-err)]/30 bg-[var(--gp-status-err)]/10 px-4 py-3 text-sm text-[var(--gp-status-err)]"
              >
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{resolveError}</span>
              </div>
            )}

            {selectedParcel && (
              <div className="umami-block flex flex-col gap-3 rounded-xl border border-[var(--gp-status-ok)]/30 bg-[var(--gp-status-ok)]/10 px-4 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-2.5 text-[var(--gp-ink)]">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-status-ok)]"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="font-semibold">
                      k.o. {selectedParcel.koName ?? selectedParcel.koId} (
                      {selectedParcel.koId}) / {selectedParcel.parcelNumber}
                    </p>
                    <p className="truncate text-xs text-[var(--gp-ink-muted)]">
                      {selectedParcel.label}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetParcel}
                    className="min-h-[40px] rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-alt)]"
                  >
                    Spremeni
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      trackUmamiEvent("legalizacija_wizard_step1_complete")
                      goToStep(2)
                    }}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--gp-accent)] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
                  >
                    Naprej
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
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
                    className={`min-h-[44px] rounded-xl border p-3.5 text-left transition ${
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
                onClick={() => goToStep(1)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--gp-line)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-alt)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Nazaj
              </button>
              <button
                type="button"
                onClick={() => goToStep(3)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--gp-accent)] px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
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

            <div className="flex flex-col-reverse gap-2.5 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[var(--gp-line)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-alt)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Nazaj
              </button>
              <button
                type="button"
                onClick={runPrecheck}
                disabled={loading || !selectedParcel}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--gp-accent)] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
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
          ref={resultRef}
          aria-label="Rezultat brezplačnega predpreverjanja"
          className="scroll-mt-24 space-y-5 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-xs sm:p-6"
        >
          <div className="umami-block flex flex-wrap items-start justify-between gap-3 border-b border-[var(--gp-line)] pb-4">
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

          <div className="flex flex-col items-stretch justify-between gap-4 rounded-xl border border-[var(--gp-accent)]/30 bg-[var(--gp-surface-alt)] p-5 sm:flex-row sm:items-center">
            <div className="space-y-1.5">
              <p className="text-base font-bold text-[var(--gp-ink)]">
                Odklenite celotno analizo parcele
              </p>
              <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                Celotno poročilo <strong>PDF + DXF (19,90 €)</strong> poleg te
                trijaže doda podrobno <strong>namensko rabo</strong>,{" "}
                <strong>varovalne pasove</strong>,{" "}
                <strong>infrastrukturo (GJI)</strong> ter uradne{" "}
                <strong>GURS sloje</strong> in{" "}
                <abbr title="CAD datoteka za projektanta ali geodeta">DXF</abbr>{" "}
                podlage (EPSG:3794) za projektanta ali geodeta.
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
              <Link
                href={analizaHref}
                onClick={() => {
                  trackUmamiEvent("legalizacija_to_analiza_click")
                }}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--gp-accent)] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-90"
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
                Celotna analiza in PDF + DXF
              </Link>
              <Link
                href="/povzetek/1723/699"
                target="_blank"
                rel="noopener noreferrer"
                className="text-center text-xs font-medium text-[var(--gp-ink-muted)] transition hover:text-[var(--gp-accent)] hover:underline sm:text-right"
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
