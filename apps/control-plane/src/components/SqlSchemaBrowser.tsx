"use client"

import { useCallback, useEffect, useState } from "react"

import {
  buildColumnSnippet,
  buildTableSelectSnippet,
  filterSchemasByQuery,
  type SqlSchemaInfo,
} from "@/lib/sql-schema"

export function SqlSchemaBrowser({
  onSelectTable,
  onInsertColumn,
}: {
  onSelectTable: (snippet: string) => void
  onInsertColumn: (snippet: string) => void
}) {
  const [open, setOpen] = useState(true)
  const [schemas, setSchemas] = useState<SqlSchemaInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [expandedSchemas, setExpandedSchemas] = useState<Set<string>>(
    () => new Set(["ops", "cadastre", "core"])
  )
  const [expandedTables, setExpandedTables] = useState<Set<string>>(
    () => new Set()
  )
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const loadSchema = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/ops/sql", { cache: "no-store" })
      if (!res.ok) {
        setError(`Nalaganje sheme ni uspelo (HTTP ${res.status}).`)

        return
      }
      const data = (await res.json()) as { schemas?: SqlSchemaInfo[] }
      const loaded = data.schemas ?? []
      setSchemas(loaded)
      if (loaded.length > 0) {
        setExpandedSchemas((prev) => {
          if (prev.size > 0) return prev
          const first = loaded[0]

          return first ? new Set([first.name]) : prev
        })
      }
    } catch {
      setError("Omrežna napaka pri nalaganju sheme baze.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        // eslint-disable-next-line unicorn/no-declarations-before-early-exit -- active flag checked after await
        const res = await fetch("/api/ops/sql", { cache: "no-store" })
        if (!active) return
        if (!res.ok) {
          setError(`Nalaganje sheme ni uspelo (HTTP ${res.status}).`)

          return
        }
        const data = (await res.json()) as { schemas?: SqlSchemaInfo[] }
        const loaded = data.schemas ?? []
        setSchemas(loaded)
      } catch {
        if (active) setError("Omrežna napaka pri nalaganju sheme baze.")
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [])

  if (!open) {
    return (
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="cp-btn-sm cp-btn-secondary"
        >
          Prikaži shemo baze
        </button>
      </div>
    )
  }

  const filtered = filterSchemasByQuery(schemas, search)
  const hasSearch = search.trim().length > 0

  const toggleSchema = (name: string) => {
    setExpandedSchemas((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)

      return next
    })
  }

  const toggleTable = (key: string) => {
    setExpandedTables((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)

      return next
    })
  }

  const flashCopied = (id: string) => {
    setCopiedId(id)
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev))
    }, 1400)
  }

  return (
    <aside
      aria-label="Brskalnik sheme podatkovne baze"
      className="flex max-h-[540px] flex-col rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--cp-border)] px-3.5 py-2.5">
        <h3 className="text-xs font-semibold text-[var(--cp-text)]">
          Shema baze
        </h3>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadSchema()}
            className="rounded-md border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] px-2 py-1 text-[11px] font-medium text-[var(--cp-text-secondary)] transition hover:border-[var(--cp-accent-border)] hover:text-[var(--cp-text)] disabled:opacity-60"
          >
            {loading ? "Osvežujem..." : "Osveži shemo"}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Strni brskalnik sheme"
            className="rounded-md border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] px-2 py-1 text-[11px] font-medium text-[var(--cp-text-muted)] transition hover:text-[var(--cp-text)]"
          >
            Strni
          </button>
        </div>
      </div>

      <div className="border-b border-[var(--cp-border)] p-2.5">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Išči shemo, tabelo ali stolpec..."
          aria-label="Išči po shemi baze"
          className="cp-input w-full text-xs"
        />
      </div>

      <div className="flex-1 overflow-y-auto p-2 text-xs">
        {loading && schemas.length === 0 ? (
          <p className="p-3 text-center text-[var(--cp-text-muted)]">
            Nalagam shemo...
          </p>
        ) : error ? (
          <div className="rounded-lg border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] p-3 text-[var(--cp-err)]">
            {error}
          </div>
        ) : filtered.length === 0 ? (
          <p className="p-3 text-center text-[var(--cp-text-muted)]">
            {hasSearch
              ? "Ni zadetkov za iskalni niz."
              : "Ni najdenih shem ali tabel."}
          </p>
        ) : (
          <ul className="space-y-1">
            {filtered.map((schema) => {
              const isSchemaOpen = hasSearch || expandedSchemas.has(schema.name)

              return (
                <li key={schema.name}>
                  <button
                    type="button"
                    aria-expanded={isSchemaOpen}
                    onClick={() => toggleSchema(schema.name)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left font-mono font-semibold text-[var(--cp-text)] transition hover:bg-[var(--cp-surface-hover)]"
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <span
                        aria-hidden="true"
                        className="text-[10px] text-[var(--cp-text-muted)]"
                      >
                        {isSchemaOpen ? "▾" : "▸"}
                      </span>
                      <span>{schema.name}</span>
                    </span>
                    <span className="text-[10px] font-normal text-[var(--cp-text-muted)]">
                      {schema.tables.length}
                    </span>
                  </button>

                  {isSchemaOpen ? (
                    <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-[var(--cp-border)] pl-2">
                      {schema.tables.map((table) => {
                        const tableKey = `${schema.name}.${table.name}`
                        const isTableOpen =
                          hasSearch || expandedTables.has(tableKey)

                        return (
                          <li key={tableKey}>
                            <div className="flex items-center justify-between gap-1 rounded-md px-1.5 py-1 hover:bg-[var(--cp-surface-hover)]">
                              <button
                                type="button"
                                aria-expanded={isTableOpen}
                                onClick={() => toggleTable(tableKey)}
                                className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-mono text-[11px] text-[var(--cp-text-secondary)] hover:text-[var(--cp-text)]"
                              >
                                <span
                                  aria-hidden="true"
                                  className="text-[10px] text-[var(--cp-text-muted)]"
                                >
                                  {isTableOpen ? "▾" : "▸"}
                                </span>
                                <span className="truncate">{table.name}</span>
                                <span className="shrink-0 rounded bg-[var(--cp-surface)] px-1 py-0.25 font-sans text-[9px] text-[var(--cp-text-muted)]">
                                  {table.type === "view" ? "Pogled" : "Tabela"}
                                </span>
                              </button>
                              <button
                                type="button"
                                title={`Vstavi SELECT za ${tableKey}`}
                                onClick={() => {
                                  onSelectTable(
                                    buildTableSelectSnippet(
                                      schema.name,
                                      table.name
                                    )
                                  )
                                  flashCopied(tableKey)
                                }}
                                className="shrink-0 rounded border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] px-1.5 py-0.5 font-sans text-[10px] font-medium text-[var(--cp-accent)] transition hover:border-[var(--cp-accent-border)]"
                              >
                                {copiedId === tableKey
                                  ? "Vstavljeno"
                                  : "Vstavi"}
                              </button>
                            </div>

                            {isTableOpen ? (
                              <ul className="mt-0.5 ml-4 space-y-0.5 border-l border-[var(--cp-border)] pl-2">
                                {table.columns.map((col) => {
                                  const colKey = `${tableKey}.${col.name}`

                                  return (
                                    <li key={colKey}>
                                      <button
                                        type="button"
                                        title={`Vstavi stolpec ${col.name}`}
                                        onClick={() => {
                                          onInsertColumn(
                                            buildColumnSnippet(col.name)
                                          )
                                          flashCopied(colKey)
                                        }}
                                        className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-0.5 text-left font-mono text-[11px] transition hover:bg-[var(--cp-surface-hover)]"
                                      >
                                        <span className="truncate text-[var(--cp-text)]">
                                          {col.name}
                                        </span>
                                        <span className="shrink-0 text-[10px] text-[var(--cp-text-muted)]">
                                          {copiedId === colKey
                                            ? "Vstavljeno"
                                            : col.dataType}
                                        </span>
                                      </button>
                                    </li>
                                  )
                                })}
                              </ul>
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}
