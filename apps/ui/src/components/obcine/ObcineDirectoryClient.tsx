"use client"

import { Search } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { trackUmamiEvent } from "@/lib/analytics"
import { Link } from "@/lib/navigation"

export interface ObcineDirectoryItem {
  obcinaSifra: string
  obcinaName: string
  slug: string
  isMestna: boolean
  uradniListRef: string | null
  responseDays: number
}

export interface ObcineDirectoryClientProps {
  municipalities: ObcineDirectoryItem[]
}

function normalizeSearch(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replaceAll(/[\u{0300}-\u{036F}]/gu, "")
}

export function ObcineDirectoryClient({
  municipalities,
}: ObcineDirectoryClientProps) {
  const [query, setQuery] = useState("")
  const lastTrackedQueryRef = useRef("")

  const { mestne, ostale, totalMatches } = useMemo(() => {
    const q = normalizeSearch(query)
    const filtered = q
      ? municipalities.filter((m) => normalizeSearch(m.obcinaName).includes(q))
      : municipalities

    return {
      mestne: filtered.filter((m) => m.isMestna),
      ostale: filtered.filter((m) => !m.isMestna),
      totalMatches: filtered.length,
    }
  }, [municipalities, query])

  useEffect(() => {
    const normalized = normalizeSearch(query)
    if (normalized.length < 2 || normalized === lastTrackedQueryRef.current) {
      return
    }
    const timer = setTimeout(() => {
      lastTrackedQueryRef.current = normalized
      trackUmamiEvent("obcina_directory_search", {
        has_results: totalMatches > 0,
      })
    }, 500)

    return () => clearTimeout(timer)
  }, [query, totalMatches])

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 sm:p-5">
        <label htmlFor="obcine-filter-input" className="sr-only">
          Poišči občino
        </label>
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-3.5 h-4 w-4 text-[var(--gp-ink-muted)]"
            aria-hidden="true"
          />
          <input
            id="obcine-filter-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Poišči občino..."
            className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] py-2.5 pr-4 pl-10 text-sm text-[var(--gp-ink)] placeholder:text-[var(--gp-ink-muted)] focus:border-[var(--gp-accent)] focus:outline-none"
          />
        </div>
        {query.trim().length > 0 ? (
          <p className="mt-2 text-xs text-[var(--gp-ink-muted)]">
            Najdenih občin:{" "}
            <span className="gp-num font-semibold text-[var(--gp-ink)]">
              {String(totalMatches)}
            </span>{" "}
            od {String(municipalities.length)}
          </p>
        ) : null}
      </div>

      {totalMatches === 0 ? (
        <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-8 text-center">
          <p className="text-sm font-semibold text-[var(--gp-ink)]">
            Za iskalni pojem »{query.trim()}« ni najdene občine.
          </p>
          <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
            Poskusite z drugim imenom občine ali počistite filter.
          </p>
        </div>
      ) : null}

      {mestne.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold tracking-tight text-[var(--gp-ink)]">
            {query.trim().length > 0
              ? `Mestne občine (${String(mestne.length)})`
              : "12 mestnih občin (podrobni prostorski pogoji in odloki)"}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {mestne.map((m) => (
              <Link
                key={m.obcinaSifra}
                href={`/obcine/${m.slug}`}
                className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 transition hover:border-[var(--gp-accent)]/60"
              >
                <p className="font-semibold text-[var(--gp-ink)]">
                  Mestna občina {m.obcinaName}
                </p>
                <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                  {m.uradniListRef ?? "Odlok ZUreP-3"} · rok{" "}
                  {String(m.responseDays)} dni
                </p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {ostale.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-bold tracking-tight text-[var(--gp-ink)]">
            Ostale občine ({String(ostale.length)})
          </h2>
          <div className="grid gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {ostale.map((m) => (
              <Link
                key={m.obcinaSifra}
                href={`/obcine/${m.slug}`}
                className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]/60"
              >
                {m.obcinaName}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
