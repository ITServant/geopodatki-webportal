"use client"

import { Search } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"

import { formatParcelUrlSlug } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

interface SuggestItem {
  eid: string | null
  koId: number | null
  koName: string | null
  parcelNumber: string | null
  addressLabel: string
}

interface MunicipalityParcelSearchProps {
  municipalityName: string
}

export function MunicipalityParcelSearch({
  municipalityName,
}: MunicipalityParcelSearchProps) {
  const inputId = useId()
  const listboxId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState("")
  const [items, setItems] = useState<SuggestItem[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handleOutsideClick)

    return () => document.removeEventListener("mousedown", handleOutsideClick)
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      return
    }

    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const lowerQuery = trimmed.toLowerCase()
        const lowerMuni = municipalityName.toLowerCase()
        const scopedQuery = lowerQuery.includes(lowerMuni)
          ? trimmed
          : `${trimmed} ${municipalityName}`
        const res = await fetch(
          `/api/parcels/suggest?q=${encodeURIComponent(scopedQuery)}&limit=6`,
          { signal: controller.signal }
        )
        if (!res.ok) {
          setItems([])

          return
        }
        const data = (await res.json()) as {
          suggestions?: SuggestItem[]
          items?: SuggestItem[]
        }
        const list = data.suggestions ?? data.items ?? []
        setItems(list)
        setOpen(true)
      } catch {
        if (!controller.signal.aborted) {
          setItems([])
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }, 250)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, municipalityName])

  return (
    <div ref={containerRef} className="relative mt-5 max-w-xl">
      <label htmlFor={inputId} className="sr-only">
        Iskanje parcele ali naslova v občini {municipalityName}
      </label>
      <div className="relative flex items-center">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--gp-ink-muted)]"
        />
        <input
          id={inputId}
          type="search"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && items.length > 0}
          aria-controls={listboxId}
          value={query}
          onChange={(e) => {
            const next = e.target.value
            setQuery(next)
            if (next.trim().length < 2) {
              setItems([])
              setLoading(false)
              setOpen(false)
            }
          }}
          onFocus={() => {
            if (items.length > 0) setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false)
          }}
          placeholder={`Išči parcelo ali naslov v občini ${municipalityName}...`}
          className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] py-2.5 pr-4 pl-10 text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:border-[var(--gp-accent-strong)] focus:outline-none"
        />
      </div>

      {open && query.trim().length >= 2 && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute right-0 left-0 z-20 mt-1.5 overflow-hidden rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] shadow-lg"
        >
          {loading && items.length === 0 ? (
            <p className="px-4 py-3 text-xs text-[var(--gp-ink-muted)]">
              Iščem predloge ...
            </p>
          ) : items.length === 0 ? (
            <p className="px-4 py-3 text-xs text-[var(--gp-ink-muted)]">
              Ni najdenih predlogov za občino {municipalityName}.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--gp-line)]">
              {items.map((item, idx) => {
                const hasParcelTarget =
                  item.koId !== null && Boolean(item.parcelNumber)
                const href = hasParcelTarget
                  ? `/povzetek/${String(item.koId)}/${encodeURIComponent(formatParcelUrlSlug(item.parcelNumber!))}`
                  : `/zemljevid?q=${encodeURIComponent(item.addressLabel)}`

                return (
                  <li key={`${item.eid ?? item.addressLabel}-${String(idx)}`}>
                    <Link
                      href={href}
                      onClick={() => setOpen(false)}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-black/5"
                    >
                      <span className="truncate font-medium text-[var(--gp-ink)]">
                        {item.addressLabel}
                      </span>
                      {hasParcelTarget && (
                        <span className="shrink-0 font-mono text-xs text-[var(--gp-ink-muted)]">
                          k.o. {String(item.koId)} · {item.parcelNumber}
                        </span>
                      )}
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
