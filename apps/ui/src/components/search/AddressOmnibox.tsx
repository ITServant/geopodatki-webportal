"use client"

import { ArrowRight, MapPin, Search, X } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"

import { useRouter } from "@/lib/navigation"

export interface OmniboxSuggestion {
  source: "gurs" | "photon"
  kind?: "house" | "street" | "settlement" | "parcel"
  street?: string | null
  settlement?: string | null
  postalCode?: string | null
  housenumber?: string | null
  stavbaEid?: string | null
  stStavbe?: string | null
  eid: string | null
  koId: number | null
  koName: string | null
  parcelNumber: string | null
  addressLabel: string
  centroid: [number, number] | null
}

function classifySuggestion(item: OmniboxSuggestion): {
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

export function buildZemljevidUrl(
  query: string,
  suggestion?: OmniboxSuggestion
): string {
  const params = new URLSearchParams()
  const qVal = (suggestion?.addressLabel ?? query).trim()
  if (qVal) {
    params.set("q", qVal)
  }
  if (suggestion?.centroid) {
    params.set("lon", String(suggestion.centroid[0]))
    params.set("lat", String(suggestion.centroid[1]))
  }
  if (suggestion?.koId !== null && suggestion?.koId !== undefined) {
    params.set("ko", String(suggestion.koId))
  }
  if (suggestion?.parcelNumber) {
    params.set("st", suggestion.parcelNumber)
  }

  const qs = params.toString()

  return qs ? `/zemljevid?${qs}` : "/zemljevid"
}

export function AddressOmnibox({
  mode,
  initialQuery = "",
  onSelectSuggestion,
  onSubmitQuery,
  className = "",
}: {
  readonly mode: "hero" | "map"
  readonly initialQuery?: string
  readonly onSelectSuggestion?: (suggestion: OmniboxSuggestion) => void
  readonly onSubmitQuery?: (query: string) => void
  readonly className?: string
}) {
  const router = useRouter()
  const inputId = useId()
  const listboxId = useId()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const [prevInitialQuery, setPrevInitialQuery] = useState(initialQuery)
  const [query, setQuery] = useState(initialQuery)
  const [settledQuery, setSettledQuery] = useState("")
  const [suggestions, setSuggestions] = useState<OmniboxSuggestion[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const requestSeqRef = useRef(0)

  if (prevInitialQuery !== initialQuery) {
    setPrevInitialQuery(initialQuery)
    setQuery(initialQuery)
    setIsOpen(false)
    setActiveIndex(-1)
  }

  useEffect(() => {
    const trimmed = query.trim()
    if (!isOpen || trimmed.length < 2) {
      return
    }

    let cancelled = false
    const seq = ++requestSeqRef.current
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setIsLoading(true)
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
            }

            return
          }
          const data = (await res.json()) as {
            suggestions?: OmniboxSuggestion[]
          }
          if (!cancelled && seq === requestSeqRef.current) {
            setSuggestions(data.suggestions ?? [])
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
          }
        } finally {
          if (!cancelled && seq === requestSeqRef.current) {
            setIsLoading(false)
          }
        }
      }
      void load()
    }, 180)

    return () => {
      cancelled = true
      controller.abort()
      clearTimeout(timer)
    }
  }, [isOpen, query])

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

  const handleSelect = useCallback(
    (item: OmniboxSuggestion) => {
      setQuery(item.addressLabel)
      setIsOpen(false)
      setActiveIndex(-1)
      if (mode === "hero") {
        router.push(buildZemljevidUrl(item.addressLabel, item))

        return
      }
      onSelectSuggestion?.(item)
    },
    [mode, onSelectSuggestion, router]
  )

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      const highlighted =
        activeIndex >= 0 ? suggestions.at(activeIndex) : undefined
      if (highlighted) {
        handleSelect(highlighted)

        return
      }
      const trimmed = query.trim()
      if (!trimmed) return
      setIsOpen(false)
      if (settledQuery === trimmed && suggestions[0]) {
        handleSelect(suggestions[0])

        return
      }
      if (mode === "hero") {
        router.push(buildZemljevidUrl(trimmed))

        return
      }
      onSubmitQuery?.(trimmed)
    },
    [
      activeIndex,
      handleSelect,
      mode,
      onSubmitQuery,
      query,
      router,
      settledQuery,
      suggestions,
    ]
  )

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
    }
  }

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <form
        onSubmit={handleSubmit}
        role="search"
        className="flex min-h-[48px] w-full items-center gap-2 rounded-2xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3.5 py-1.5 shadow-sm transition focus-within:border-[var(--gp-accent)] focus-within:ring-2 focus-within:ring-[var(--gp-accent)]/20"
      >
        <label htmlFor={inputId} className="sr-only">
          Iskanje po naslovu, kraju ali številki parcele
        </label>
        <Search
          className="h-5 w-5 shrink-0 text-[var(--gp-ink-muted)]"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          inputMode="search"
          autoComplete="off"
          role="combobox"
          aria-expanded={isOpen && suggestions.length > 0}
          aria-controls={listboxId}
          aria-activedescendant={
            activeIndex >= 0
              ? `${listboxId}-opt-${String(activeIndex)}`
              : undefined
          }
          value={query}
          onFocus={() => {
            if (suggestions.length > 0) {
              setIsOpen(true)
            }
          }}
          onChange={(e) => {
            const next = e.target.value
            setQuery(next)
            if (next.trim().length < 2) {
              setSuggestions([])
              setSettledQuery("")
              setIsLoading(false)
              setActiveIndex(-1)
              setIsOpen(false)
            } else {
              setIsLoading(true)
              setIsOpen(true)
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder="Vnesite naslov, kraj ali št. parcele..."
          className="min-h-[44px] w-full min-w-0 bg-transparent pr-1 text-[14px] leading-snug text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:outline-none sm:text-[15px]"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("")
              setSuggestions([])
              setIsOpen(false)
              setActiveIndex(-1)
              inputRef.current?.focus()
            }}
            aria-label="Počistite iskalno polje"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--gp-ink-muted)] transition hover:bg-[var(--gp-surface-muted)] hover:text-[var(--gp-ink)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
        {mode === "hero" ? (
          <button
            type="submit"
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
          >
            <span className="hidden sm:inline">Odprite zemljevid</span>
            <span className="sm:hidden">Išči</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </form>

      {isOpen && query.trim().length >= 2 ? (
        <div className="absolute right-0 left-0 z-50 mt-2 overflow-hidden rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] shadow-xl">
          {(isLoading || settledQuery !== query.trim()) &&
          suggestions.length === 0 ? (
            <p className="px-4 py-3 text-sm text-[var(--gp-ink-muted)]">
              Iščemo naslove in parcele...
            </p>
          ) : suggestions.length === 0 ? (
            <p className="px-4 py-3 text-sm text-[var(--gp-ink-muted)]">
              Ni najdenih zadetkov. Poskusite z drugim naslovom ali kliknite na
              zemljevid.
            </p>
          ) : (
            <ul
              id={listboxId}
              role="listbox"
              aria-label="Predlogi naslovov in parcel"
              className="max-h-72 list-none divide-y divide-[var(--gp-line)] overflow-y-auto"
            >
              {suggestions.map((item, idx) => {
                const { kindLabel, subLabel } = classifySuggestion(item)
                const isActive = idx === activeIndex

                return (
                  <li
                    key={`${item.source}-${item.eid ?? item.addressLabel}-${String(idx)}`}
                    id={`${listboxId}-opt-${String(idx)}`}
                    role="option"
                    aria-selected={isActive}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        handleSelect(item)
                      }}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition ${
                        isActive
                          ? "bg-[var(--gp-surface-muted)] text-[var(--gp-accent)]"
                          : "text-[var(--gp-ink)] hover:bg-[var(--gp-surface-muted)]"
                      }`}
                    >
                      <span className="flex min-w-0 items-start gap-2.5">
                        <MapPin
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-accent)]"
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {item.addressLabel}
                          </span>
                          {subLabel ? (
                            <span className="gp-num block truncate font-mono text-xs text-[var(--gp-ink-muted)]">
                              {subLabel}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full border border-[var(--gp-line)] bg-[var(--gp-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--gp-ink-muted)]">
                        {kindLabel}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}
