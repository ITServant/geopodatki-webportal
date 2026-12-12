"use client"

import { Search, X } from "lucide-react"
import { useMemo, useState } from "react"

import { Link } from "@/lib/navigation"
import {
  SLOVAR_CATEGORIES,
  SLOVAR_TERMS,
  type SlovarCategory,
} from "@/lib/slovar-terms"

export function SlovarClient() {
  const [query, setQuery] = useState("")
  const [activeCategory, setActiveCategory] = useState<SlovarCategory | "Vse">(
    "Vse"
  )

  const filteredTerms = useMemo(() => {
    const q = query.trim().toLowerCase()

    return SLOVAR_TERMS.filter((item) => {
      if (activeCategory !== "Vse" && item.category !== activeCategory) {
        return false
      }
      if (!q) return true

      return (
        item.term.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        (item.example?.toLowerCase().includes(q) ?? false)
      )
    })
  }, [query, activeCategory])

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 sm:p-5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--gp-ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Iščite po kratici ali pojmu (npr. FZ, OPN, ZKatN, GZ-1C, DRSV, eZK ...)"
            aria-label="Iskanje po slovarju pojmov"
            className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] py-2.5 pr-10 pl-10 text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:border-[var(--gp-accent)] focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Počisti iskanje"
              className="absolute top-1/2 right-3 -translate-y-1/2 rounded p-1 text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveCategory("Vse")}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
              activeCategory === "Vse"
                ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                : "border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)] hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)]"
            }`}
          >
            Vsi pojmi ({SLOVAR_TERMS.length})
          </button>
          {SLOVAR_CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => setActiveCategory(category)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                activeCategory === category
                  ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                  : "border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)] hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)]"
              }`}
            >
              {category}
            </button>
          ))}
        </div>
      </div>

      {filteredTerms.length === 0 ? (
        <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-8 text-center">
          <p className="text-sm font-medium text-[var(--gp-ink)]">
            Za iskalni niz &ldquo;{query}&rdquo; ni najdenega pojma.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("")
              setActiveCategory("Vse")
            }}
            className="mt-3 text-xs font-semibold text-[var(--gp-accent)] hover:underline"
          >
            Prikaži vse pojme
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredTerms.map((item) => (
            <article
              key={item.id}
              id={item.id}
              className="flex flex-col justify-between rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-sm"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-md bg-[var(--gp-surface-muted)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--gp-accent)]">
                    {item.term}
                  </span>
                  <span className="text-[11px] font-medium text-[var(--gp-ink-muted)]">
                    {item.category}
                  </span>
                </div>
                <h2 className="text-base font-bold text-[var(--gp-ink)]">
                  {item.title}
                </h2>
                <p className="text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                  {item.summary}
                </p>
                {item.example ? (
                  <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-3 py-2 text-xs text-[var(--gp-ink)]">
                    <strong>Primer:</strong> {item.example}
                  </p>
                ) : null}
              </div>

              {item.relatedLink ? (
                <div className="mt-4 pt-2">
                  <Link
                    href={item.relatedLink.href}
                    className="text-xs font-semibold text-[var(--gp-accent)] hover:underline"
                  >
                    {item.relatedLink.label} →
                  </Link>
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
