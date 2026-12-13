"use client"

import { useCallback, useEffect, useState } from "react"

import type {
  LegalizationRegimeDto,
  LegalizationRegimeStatus,
} from "@/lib/legalization-regimes"
import { formatDateSl, parseDateSl } from "@/lib/sl-formatters"

interface RegimesResponse {
  regimes: LegalizationRegimeDto[]
  rulesSha256: string | null
  shortHash: string | null
  lastVerifiedAt: string | null
  lastVerifiedBy: string | null
  pisrsCheckedAt: string | null
  pisrsDiffAlert: string | null
  unreviewedCount: number
}

const STATUS_LABELS: Record<LegalizationRegimeStatus, string> = {
  enacted: "Uveljavljen",
  proposed: "Predlog",
  repealed: "Razveljavljen",
}

export function LegalizationRegimesPanel() {
  const [data, setData] = useState<RegimesResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [restamping, setRestamping] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [cutoffDate, setCutoffDate] = useState("")
  const [filingDeadlineDate, setFilingDeadlineDate] = useState("")
  const [effectiveFrom, setEffectiveFrom] = useState("")
  const [repealedAt, setRepealedAt] = useState("")
  const [status, setStatus] = useState<LegalizationRegimeStatus>("enacted")
  const [explanationTemplateSl, setExplanationTemplateSl] = useState("")
  const [restampOnSave, setRestampOnSave] = useState(true)

  const loadRegimes = useCallback(async () => {
    const res = await fetch("/api/ops/regimes")
    if (res.ok) {
      const json = (await res.json()) as RegimesResponse
      setData(json)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => {
      const res = await fetch("/api/ops/regimes")
      if (active && res.ok) {
        const json = (await res.json()) as RegimesResponse
        setData(json)
      }
      if (active) setLoading(false)
    }
    void run()

    return () => {
      active = false
    }
  }, [])

  function startEdit(regime: LegalizationRegimeDto) {
    setEditingId(regime.id)
    setCutoffDate(regime.cutoffDate ? formatDateSl(regime.cutoffDate) : "")
    setFilingDeadlineDate(
      regime.filingDeadlineDate ? formatDateSl(regime.filingDeadlineDate) : ""
    )
    setEffectiveFrom(
      regime.effectiveFrom ? formatDateSl(regime.effectiveFrom) : ""
    )
    setRepealedAt(regime.repealedAt ? formatDateSl(regime.repealedAt) : "")
    setStatus(regime.status)
    setExplanationTemplateSl(regime.explanationTemplateSl)
    setRestampOnSave(true)
    setFeedback(null)
  }

  async function saveEdit() {
    if (!editingId) return
    const parsedCutoff = parseDateSl(cutoffDate)
    if (!parsedCutoff) {
      setFeedback(
        "Presečni datum mora biti v slovenski obliki dd. mm. llll (npr. 31. 12. 2004)."
      )

      return
    }
    const parsedFiling = filingDeadlineDate.trim()
      ? parseDateSl(filingDeadlineDate)
      : null
    if (filingDeadlineDate.trim() && !parsedFiling) {
      setFeedback(
        "Rok vložitve mora biti v slovenski obliki dd. mm. llll (npr. 31. 05. 2025)."
      )

      return
    }
    const parsedEffective = effectiveFrom.trim()
      ? parseDateSl(effectiveFrom)
      : null
    if (effectiveFrom.trim() && !parsedEffective) {
      setFeedback("Datum »Velja od« mora biti v obliki dd. mm. llll.")

      return
    }
    const parsedRepealed = repealedAt.trim() ? parseDateSl(repealedAt) : null
    if (repealedAt.trim() && !parsedRepealed) {
      setFeedback("Datum razveljavitve mora biti v obliki dd. mm. llll.")

      return
    }

    setSaving(true)
    setFeedback(null)
    try {
      const res = await fetch(
        `/api/ops/regimes/${encodeURIComponent(editingId)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            cutoffDate: parsedCutoff,
            filingDeadlineDate: parsedFiling,
            effectiveFrom: parsedEffective,
            repealedAt: parsedRepealed,
            status,
            explanationTemplateSl,
            restamp: restampOnSave,
          }),
        }
      )
      const json = (await res.json()) as {
        ok?: boolean
        shortHash?: string
        purgedCacheRows?: number
        error?: string
      }
      if (!res.ok) {
        setFeedback(json.error ?? "Shranjevanje ni uspelo.")

        return
      }
      setFeedback(
        `Režim posodobljen. Prstni odtis: ${json.shortHash ?? "—"} · Počiščeno iz predpomnilnika: ${json.purgedCacheRows ?? 0} poročil.`
      )
      setEditingId(null)
      await loadRegimes()
    } finally {
      setSaving(false)
    }
  }

  async function handleRestampAll() {
    setRestamping(true)
    setFeedback(null)
    try {
      const res = await fetch("/api/ops/regimes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "restamp" }),
      })
      const json = (await res.json()) as {
        ok?: boolean
        shortHash?: string
        purgedCacheRows?: number
        error?: string
      }
      if (!res.ok) {
        setFeedback(json.error ?? "Potrditev pravil ni uspela.")

        return
      }
      setFeedback(
        `Pravila potrjena (re-stamp). Prstni odtis: ${json.shortHash ?? "—"} · Počiščeno iz predpomnilnika: ${json.purgedCacheRows ?? 0} poročil.`
      )
      await loadRegimes()
    } finally {
      setRestamping(false)
    }
  }

  if (loading && !data) {
    return (
      <p className="text-xs text-[var(--gp-ink-muted)]">
        Nalagam režime legalizacije...
      </p>
    )
  }

  const regimes = data?.regimes ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3.5 text-xs">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--gp-ink)]">
              Režimi legalizacije (GZ-1 / GZ-1B / GZ-1C)
            </span>
            {data?.shortHash ? (
              <span className="rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--gp-accent)]">
                SHA-256: {data.shortHash}
              </span>
            ) : null}
            {(data?.unreviewedCount ?? 0) > 0 ? (
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                Nepregledano: {data?.unreviewedCount}
              </span>
            ) : null}
          </div>
          <p className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
            Zadnji pregled: {formatDateSl(data?.lastVerifiedAt)}
            {data?.lastVerifiedBy ? ` (${data.lastVerifiedBy})` : ""} · Zadnje
            preverjanje PISRS: {formatDateSl(data?.pisrsCheckedAt)}
          </p>
          {data?.pisrsDiffAlert ? (
            <p className="font-mono text-[11px] text-amber-300">
              PISRS opozorilo: {data.pisrsDiffAlert}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          disabled={restamping}
          onClick={() => void handleRestampAll()}
          className="rounded-lg bg-[var(--gp-accent)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent-strong)] disabled:opacity-50"
        >
          {restamping ? "Potrjujem..." : "Potrdi pregled pravil (Re-stamp)"}
        </button>
      </div>

      {feedback ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-mono text-[11px] text-emerald-300">
          {feedback}
        </div>
      ) : null}

      {regimes.length === 0 ? (
        <p className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-xs text-[var(--gp-ink-muted)]">
          Tabela cadastre_meta.legalization_regime nima vnosov ali geo baza ni
          povezana.
        </p>
      ) : (
        <div className="space-y-2.5">
          {regimes.map((regime) => (
            <div
              key={regime.id}
              className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-[var(--gp-ink)]">
                      {regime.act} · {regime.article}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                        regime.status === "enacted"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                          : regime.status === "proposed"
                            ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                            : "border-zinc-700 bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {STATUS_LABELS[regime.status]}
                    </span>
                    {!regime.reviewedBy && regime.status !== "repealed" ? (
                      <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                        Čaka na pregled
                      </span>
                    ) : null}
                  </div>
                  <h4 className="mt-1 font-medium text-[var(--gp-ink)]">
                    {regime.titleSl}
                  </h4>
                  <p className="mt-0.5 text-[11px] text-[var(--gp-ink-muted)]">
                    Presečni datum: {formatDateSl(regime.cutoffDate)} · Velja
                    od: {formatDateSl(regime.effectiveFrom)} · Rok vložitve:{" "}
                    {formatDateSl(regime.filingDeadlineDate)}
                    {regime.repealedAt
                      ? ` · Razveljavljeno: ${formatDateSl(regime.repealedAt)}`
                      : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {regime.legalBasisUrl ? (
                    <a
                      href={regime.legalBasisUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded border border-[var(--gp-border)] px-2.5 py-1 font-mono text-[11px] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                    >
                      PISRS ↗
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() =>
                      editingId === regime.id
                        ? setEditingId(null)
                        : startEdit(regime)
                    }
                    className="rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                  >
                    {editingId === regime.id ? "Prekliči" : "Uredi"}
                  </button>
                </div>
              </div>

              {editingId === regime.id ? (
                <div className="mt-3 space-y-3 border-t border-[var(--gp-border)] pt-3">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                        Presečni datum (dd. mm. llll)
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="31. 12. 2004"
                        value={cutoffDate}
                        onChange={(e) => setCutoffDate(e.target.value)}
                        className="w-full rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                        Rok vložitve (neobvezno)
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="31. 05. 2025"
                        value={filingDeadlineDate}
                        onChange={(e) => setFilingDeadlineDate(e.target.value)}
                        className="w-full rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                        Velja od
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="31. 12. 2004"
                        value={effectiveFrom}
                        onChange={(e) => setEffectiveFrom(e.target.value)}
                        className="w-full rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                        Razveljavljeno dne
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="dd. mm. llll"
                        value={repealedAt}
                        onChange={(e) => setRepealedAt(e.target.value)}
                        className="w-full rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                        Status režima
                      </span>
                      <select
                        value={status}
                        onChange={(e) =>
                          setStatus(e.target.value as LegalizationRegimeStatus)
                        }
                        className="w-full rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono text-xs"
                      >
                        <option value="enacted">Uveljavljen (enacted)</option>
                        <option value="proposed">Predlog (proposed)</option>
                        <option value="repealed">
                          Razveljavljen (repealed)
                        </option>
                      </select>
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                      Predloga obrazložitve v poročilu (slovenščina)
                    </span>
                    <textarea
                      rows={3}
                      value={explanationTemplateSl}
                      onChange={(e) => setExplanationTemplateSl(e.target.value)}
                      className="w-full rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] p-2.5 text-xs"
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-[11px] text-[var(--gp-ink-muted)]">
                      <input
                        type="checkbox"
                        checked={restampOnSave}
                        onChange={(e) => setRestampOnSave(e.target.checked)}
                      />
                      <span>
                        Ob shranjevanju potrdi pregled (re-stamp) in počisti
                        predpomnilnik poročil
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void saveEdit()}
                      className="rounded-lg bg-[var(--gp-accent)] px-4 py-1.5 font-mono text-xs font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent-strong)] disabled:opacity-50"
                    >
                      {saving ? "Shranjevanje..." : "Shrani spremembe"}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
