"use client"

import { useCallback, useEffect, useMemo, useState } from "react"

export interface PreemptionDecreeRow {
  obcina_sifra: string
  obcina_name: string
  has_decree: boolean
  decree_title: string | null
  uradni_list_ref: string | null
  response_days: number
  scope_summary_sl: string
  exempts_etazna_lastnina: boolean
  reviewed_by: string | null
  as_of: string | null
}

export interface CodelistsOverviewPayload {
  nrpClasses: {
    code: string
    label_sl: string
    group_code: string
    is_buildable: boolean
    is_agricultural: boolean
    is_forest: boolean
  }[]
  preemptionDecrees: PreemptionDecreeRow[]
  totalMunicipalities: number
  opnNeedsReview: {
    municipality_code: string
    municipality_name: string
    eup_code: string
    nrp_code: string
    status: string
    last_hash_checked_at: string | null
  }[]
  archetypeBreakdown: {
    archetype: string
    cnt: number
  }[]
}

type StatusFilter = "all" | "verified" | "pending" | "unverified"

function classifyMunicipalityStatus(row: PreemptionDecreeRow): StatusFilter {
  const rb = row.reviewed_by ?? ""
  if (rb.startsWith("verified_")) return "verified"
  if (rb === "pending_verification") return "pending"

  return "unverified"
}

export function useCodelistsOverview() {
  const [data, setData] = useState<CodelistsOverviewPayload | null>(null)
  const [version, setVersion] = useState(0)

  const refresh = useCallback(() => {
    setVersion((v) => v + 1)
  }, [])

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const res = await fetch("/api/ops/codelists")
        if (!res.ok) return
        const json = (await res.json()) as CodelistsOverviewPayload
        if (active) setData(json)
      } catch {
        // Non-fatal
      }
    }
    void load()

    return () => {
      active = false
    }
  }, [version])

  return { data, refresh }
}

export function CodelistsOverviewCard({
  data,
  onUpdated,
}: {
  data: CodelistsOverviewPayload | null
  onUpdated?: () => void
}) {
  if (!data) return null

  return <CodelistsOverviewCardInner data={data} onUpdated={onUpdated} />
}

function CodelistsOverviewCardInner({
  data,
  onUpdated,
}: {
  data: CodelistsOverviewPayload
  onUpdated?: () => void
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<PreemptionDecreeRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)

  const counts = useMemo(() => {
    const rows = data.preemptionDecrees
    let verified = 0
    let pending = 0
    let unverified = 0
    for (const row of rows) {
      const st = classifyMunicipalityStatus(row)
      if (st === "verified") verified += 1
      else if (st === "pending") pending += 1
      else unverified += 1
    }

    return {
      all: rows.length,
      verified,
      pending,
      unverified,
    }
  }, [data])

  const filtered = useMemo(() => {
    const rows = data.preemptionDecrees

    return rows.filter((row) => {
      if (
        statusFilter !== "all" &&
        classifyMunicipalityStatus(row) !== statusFilter
      ) {
        return false
      }
      const q = search.trim().toLowerCase()
      if (q.length > 0) {
        const haystack =
          `${row.obcina_name} ${row.obcina_sifra} ${row.uradni_list_ref ?? ""}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }

      return true
    })
  }, [data, statusFilter, search])

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!editing) return
    setSaving(true)
    setFeedback(null)

    try {
      const res = await fetch("/api/ops/codelists", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          obcina_sifra: editing.obcina_sifra,
          has_decree: editing.has_decree,
          decree_title: editing.decree_title?.trim() || null,
          uradni_list_ref: editing.uradni_list_ref?.trim() || null,
          response_days: Number(editing.response_days),
          scope_summary_sl: editing.scope_summary_sl.trim(),
          exempts_etazna_lastnina: editing.exempts_etazna_lastnina,
          reviewed_by: editing.reviewed_by?.trim() || "unverified_seed",
        }),
      })
      const json = (await res.json()) as {
        ok?: boolean
        error?: string
        issues?: { message: string }[]
      }
      if (!res.ok) {
        const detail = json.issues?.[0]?.message
        setFeedback(detail ?? json.error ?? "Napaka pri shranjevanju odloka.")

        return
      }
      setEditing(null)
      setFeedback(
        `Občina ${editing.obcina_name} (${editing.obcina_sifra}) je bila posodobljena.`
      )
      onUpdated?.()
    } catch {
      setFeedback("Omrežna napaka pri shranjevanju odloka.")
    } finally {
      setSaving(false)
    }
  }

  const tabs: { id: StatusFilter; label: string; count: number }[] = [
    { id: "all", label: "Vse", count: counts.all },
    { id: "verified", label: "Verificirane", count: counts.verified },
    { id: "pending", label: "V preverbi", count: counts.pending },
    { id: "unverified", label: "Neverificirane", count: counts.unverified },
  ]

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
          Šifranti in občinski odloki o predkupni pravici
        </h3>
        <span className="font-mono text-[var(--gp-ink-muted)]">
          NRP: {String(data.nrpClasses.length)} · Verificirane:{" "}
          {String(counts.verified)}/{String(data.totalMunicipalities)} · OPN
          opozorila: {String(data.opnNeedsReview.length)}
        </span>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-3 py-2 text-[var(--gp-ink)]">
          {feedback}
        </div>
      ) : null}

      {data.opnNeedsReview.length > 0 ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
          <p className="font-semibold">
            OPN EUP zaznana sprememba poligonov (needs_review):{" "}
            {String(data.opnNeedsReview.length)}
          </p>
          <p className="mt-1">
            {data.opnNeedsReview
              .slice(0, 5)
              .map((z) => `${z.municipality_name} (${z.eup_code})`)
              .join(", ")}
          </p>
        </div>
      ) : (
        <div className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-3 py-2 text-[var(--gp-ink-muted)]">
          Vsi OPN EUP poligoni so preverjeni (0 statusov needs_review).
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="max-h-80 min-w-0 overflow-y-auto rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface)] p-3">
          <p className="mb-2 font-mono font-semibold text-[var(--cp-text-muted)]">
            cadastre.nrp_class ({String(data.nrpClasses.length)})
          </p>
          <ul className="space-y-1">
            {data.nrpClasses.slice(0, 20).map((n) => (
              <li key={n.code} className="flex justify-between gap-2">
                <span className="font-mono font-semibold">{n.code}</span>
                <span className="truncate text-[var(--cp-text-muted)]">
                  {n.label_sl}
                </span>
                <span className="shrink-0 font-mono">
                  {n.is_buildable
                    ? "ZAZ"
                    : n.is_agricultural
                      ? "KMET"
                      : n.is_forest
                        ? "GOZD"
                        : "OST"}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface)] p-3 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 font-mono font-semibold text-[var(--cp-text-muted)]">
              cadastre.municipality_preemption (
              {String(data.totalMunicipalities)} občin)
            </p>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Išči občino, šifro ali Uradni list..."
              className="w-full max-w-full min-w-0 rounded-md border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1 text-xs text-[var(--cp-text)] sm:w-64"
            />
          </div>

          <div className="mb-3 flex flex-wrap gap-1.5">
            {tabs.map((tab) => {
              const active = statusFilter === tab.id

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium transition ${
                    active
                      ? "border-[var(--gp-accent)] bg-[var(--gp-accent)] text-[var(--gp-accent-contrast)]"
                      : "border-[var(--gp-border)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                  }`}
                >
                  {tab.label} ({String(tab.count)})
                </button>
              )
            })}
          </div>

          <div className="max-h-72 overflow-auto">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="sticky top-0 bg-[var(--gp-surface)] text-[var(--gp-ink-muted)]">
                <tr className="border-b border-[var(--gp-border)]">
                  <th className="py-1.5 pr-2 font-mono">Šifra</th>
                  <th className="py-1.5 pr-2">Občina</th>
                  <th className="py-1.5 pr-2">Status</th>
                  <th className="py-1.5 pr-2">Uradni list</th>
                  <th className="py-1.5 pr-2 text-right">Rok</th>
                  <th className="py-1.5 text-right">Uredi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gp-border)]">
                {filtered.map((d) => {
                  const st = classifyMunicipalityStatus(d)
                  const badgeLabel =
                    st === "verified"
                      ? "Verificirana"
                      : st === "pending"
                        ? "V preverbi"
                        : "Neverificirana"

                  return (
                    <tr key={d.obcina_sifra}>
                      <td className="py-1.5 pr-2 font-mono text-[var(--gp-ink-muted)]">
                        {d.obcina_sifra}
                      </td>
                      <td className="py-1.5 pr-2 font-medium text-[var(--gp-ink)]">
                        {d.obcina_name}
                      </td>
                      <td className="py-1.5 pr-2 font-mono">
                        <span
                          className={
                            st === "verified"
                              ? "text-emerald-700"
                              : st === "pending"
                                ? "text-amber-700"
                                : "text-[var(--gp-ink-muted)]"
                          }
                        >
                          {badgeLabel}
                        </span>
                      </td>
                      <td className="max-w-[200px] truncate py-1.5 pr-2 text-[var(--gp-ink-muted)]">
                        {d.uradni_list_ref ?? "—"}
                      </td>
                      <td className="py-1.5 pr-2 text-right font-mono">
                        {String(d.response_days)} d
                      </td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setFeedback(null)
                            setEditing({ ...d })
                          }}
                          className="rounded border border-[var(--gp-border)] px-2 py-0.5 font-mono text-[10px] hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)]"
                        >
                          Uredi
                        </button>
                      </td>
                    </tr>
                  )
                })}
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-4 text-center text-[var(--gp-ink-muted)]"
                    >
                      Ni občin za izbrani filter.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {editing ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="preemption-edit-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg space-y-3 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h4
                id="preemption-edit-title"
                className="text-sm font-semibold text-[var(--gp-ink)]"
              >
                Uredi / verificiraj odlok: {editing.obcina_name} (
                {editing.obcina_sifra})
              </h4>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded border border-[var(--gp-border)] px-2 py-1 font-mono text-[10px]"
              >
                Zapri
              </button>
            </div>

            {feedback ? (
              <p className="rounded-md border border-red-300 bg-red-50 px-2.5 py-1.5 text-red-900">
                {feedback}
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editing.has_decree}
                  onChange={(e) =>
                    setEditing({ ...editing, has_decree: e.target.checked })
                  }
                  className="accent-[var(--gp-accent)]"
                />
                <span>Veljaven odlok (has_decree)</span>
              </label>

              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editing.exempts_etazna_lastnina}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      exempts_etazna_lastnina: e.target.checked,
                    })
                  }
                  className="accent-[var(--gp-accent)]"
                />
                <span>Izjema za etažno lastnino</span>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                Naslov odloka (decree_title)
              </span>
              <input
                type="text"
                maxLength={240}
                value={editing.decree_title ?? ""}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    decree_title: e.target.value || null,
                  })
                }
                className="w-full rounded-md border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                Uradni list referenca (obvezno pri verified_*)
              </span>
              <input
                type="text"
                maxLength={240}
                value={editing.uradni_list_ref ?? ""}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    uradni_list_ref: e.target.value || null,
                  })
                }
                placeholder="npr. Uradni list RS, št. 75/23"
                className="w-full rounded-md border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                  Odzivni rok (dni, 1–90)
                </span>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={editing.response_days}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      response_days: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-md border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                  reviewed_by (npr. verified_2026-12-25)
                </span>
                <input
                  type="text"
                  maxLength={80}
                  value={editing.reviewed_by ?? ""}
                  onChange={(e) =>
                    setEditing({ ...editing, reviewed_by: e.target.value })
                  }
                  className="w-full rounded-md border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                Povzetek obsega (scope_summary_sl)
              </span>
              <textarea
                rows={3}
                maxLength={600}
                value={editing.scope_summary_sl}
                onChange={(e) =>
                  setEditing({ ...editing, scope_summary_sl: e.target.value })
                }
                className="w-full rounded-md border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-md border border-[var(--gp-border)] px-3 py-1.5 font-medium"
              >
                Prekliči
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-[var(--gp-accent)] px-3 py-1.5 font-semibold text-[var(--gp-accent-contrast)] disabled:opacity-50"
              >
                {saving ? "Shranjujem..." : "Shrani"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}
