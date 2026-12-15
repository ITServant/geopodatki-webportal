"use client"

import { Building2, Loader2, Search } from "lucide-react"
import { useEffect, useRef, useState } from "react"

export interface CompanyCandidate {
  id?: string
  taxId: string
  registrationNo: string | null
  name: string
  address: string | null
  postalCode: string | null
  city: string | null
  legalForm: string | null
  isVatPayer: boolean
  source: "ops_company" | "furs_registry" | "eu_vies"
}

async function readErrorMessage(
  res: Response,
  fallback: string
): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string }

    return data.error ?? fallback
  } catch {
    return fallback
  }
}

export function CompanyAutocomplete({
  onSelect,
  placeholder = "Vnesite naziv podjetja ali 8-mestno davčno številko...",
  initialQuery = "",
  label = "Poiščite podjetje (FURS / VIES)",
  value,
  onValueChange,
  hideLabel = false,
  ariaLabel,
  inputClassName,
}: {
  readonly onSelect: (company: CompanyCandidate) => void
  readonly placeholder?: string
  readonly initialQuery?: string
  readonly label?: string
  readonly value?: string
  readonly onValueChange?: (val: string) => void
  readonly hideLabel?: boolean
  readonly ariaLabel?: string
  readonly inputClassName?: string
}) {
  const [internalQuery, setInternalQuery] = useState(initialQuery)
  const query = value ?? internalQuery
  const [results, setResults] = useState<CompanyCandidate[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const selectedNameRef = useRef<string | null>(initialQuery.trim() || null)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)

    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 3 && !/^(?:SI)?\s*\d{8}$/i.test(trimmed)) {
      return
    }
    if (selectedNameRef.current === trimmed) {
      return
    }

    const controller = new AbortController()
    const timer = setTimeout(() => {
      void (async () => {
        setLoading(true)
        setErrorMsg(null)
        try {
          const taxMatch = /^(?:SI)?\s*(\d{8})$/i.exec(trimmed)
          if (taxMatch) {
            const res = await fetch(
              `/api/company/by-tax-id/${encodeURIComponent(taxMatch[1]!)}`,
              { signal: controller.signal }
            )
            if (res.ok) {
              const data = (await res.json()) as {
                company?: CompanyCandidate
              }
              setResults(data.company ? [data.company] : [])
              setOpen(true)
            } else if (res.status === 404) {
              setResults([])
              setOpen(true)
            } else if (res.status === 503) {
              setErrorMsg(
                await readErrorMessage(
                  res,
                  "Register trenutno ni dosegljiv. Izpolnite podatke ročno spodaj."
                )
              )
              setResults([])
              setOpen(true)
            } else {
              setErrorMsg(await readErrorMessage(res, "Iskanje ni uspelo."))
              setResults([])
              setOpen(true)
            }
          } else {
            const res = await fetch(
              `/api/company/search?q=${encodeURIComponent(trimmed)}`,
              { signal: controller.signal }
            )
            if (res.ok) {
              const data = (await res.json()) as {
                results?: CompanyCandidate[]
              }
              setResults(data.results ?? [])
              setOpen(true)
            } else if (res.status === 503) {
              setErrorMsg(
                await readErrorMessage(
                  res,
                  "Register trenutno ni dosegljiv. Izpolnite podatke ročno spodaj."
                )
              )
              setResults([])
              setOpen(true)
            } else {
              setErrorMsg(await readErrorMessage(res, "Iskanje ni uspelo."))
              setResults([])
              setOpen(true)
            }
          }
        } catch (err) {
          if (err instanceof Error && err.name === "AbortError") return
          setErrorMsg(
            "Register trenutno ni dosegljiv. Izpolnite podatke ročno spodaj."
          )
          setResults([])
          setOpen(true)
        } finally {
          setLoading(false)
        }
      })()
    }, 250)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  return (
    <div ref={containerRef} className="relative space-y-1">
      {!hideLabel ? (
        <label className="block text-xs font-medium text-[var(--gp-ink-muted)]">
          {label}
        </label>
      ) : null}
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[var(--gp-ink-muted)]"
          aria-hidden="true"
        />
        <input
          type="text"
          value={query}
          aria-label={ariaLabel ?? label}
          onChange={(e) => {
            const next = e.target.value
            selectedNameRef.current = null
            setInternalQuery(next)
            onValueChange?.(next)
            if (next.trim().length < 2) {
              setResults([])
              setErrorMsg(null)
            }
            setOpen(true)
          }}
          onFocus={() => {
            if (results.length > 0) setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") {
              return
            }

            e.preventDefault()
            setOpen(false)
          }}
          placeholder={placeholder}
          className={
            inputClassName ??
            "w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] py-2 pr-9 pl-9 text-sm text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
          }
        />
        {loading ? (
          <Loader2
            className="absolute top-2.5 right-3 h-4 w-4 animate-spin text-[var(--gp-accent)]"
            aria-hidden="true"
          />
        ) : null}
      </div>
      {errorMsg ? (
        <p className="text-xs text-[var(--gp-status-warn)]">{errorMsg}</p>
      ) : null}

      {open && query.trim().length >= 2 && (loading || !errorMsg) ? (
        <div className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-1 shadow-lg">
          {loading ? (
            <p className="px-3 py-2 text-xs text-[var(--gp-ink-muted)]">
              Iščem v registru FURS...
            </p>
          ) : results.length === 0 ? (
            <p className="px-3 py-2 text-xs text-[var(--gp-ink-muted)]">
              Ni zadetkov v registru FURS. Za s.p. vnesite natančno 8-mestno
              davčno številko ali izpolnite polja ročno spodaj.
            </p>
          ) : (
            results.map((item) => (
              <button
                key={`${item.source}-${item.taxId}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault()
                }}
                onClick={() => {
                  selectedNameRef.current = item.name.trim()
                  setResults([])
                  setOpen(false)
                  setInternalQuery(item.name)
                  onValueChange?.(item.name)
                  onSelect(item)
                }}
                className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-xs transition hover:bg-[var(--gp-surface-muted)]"
              >
                <Building2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-accent)]"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[var(--gp-ink)]">
                      {item.name}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                      {item.isVatPayer ? `SI${item.taxId}` : item.taxId}
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-[var(--gp-ink-muted)]">
                    {[item.address, item.postalCode, item.city]
                      .filter(Boolean)
                      .join(", ") || "Naslov ni naveden"}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
