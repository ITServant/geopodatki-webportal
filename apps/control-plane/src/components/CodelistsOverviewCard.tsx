"use client"

import { useEffect, useState } from "react"

export interface CodelistsOverviewPayload {
  nrpClasses: {
    code: string
    label_sl: string
    group_code: string
    is_buildable: boolean
    is_agricultural: boolean
    is_forest: boolean
  }[]
  preemptionDecrees: {
    obcina_sifra: string
    obcina_name: string
    has_decree: boolean
    uradni_list_ref: string | null
    response_days: number
    exempts_etazna_lastnina: boolean
  }[]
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

export function useCodelistsOverview() {
  const [data, setData] = useState<CodelistsOverviewPayload | null>(null)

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
  }, [])

  return data
}

export function CodelistsOverviewCard({
  data,
}: {
  data: CodelistsOverviewPayload | null
}) {
  if (!data) return null

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
          Šifranti in pregled (S54.4)
        </h3>
        <span className="font-mono text-[var(--gp-ink-muted)]">
          NRP: {String(data.nrpClasses.length)} · Občine:{" "}
          {String(data.preemptionDecrees.length)}/
          {String(data.totalMunicipalities)} odlokov · OPN opozorila:{" "}
          {String(data.opnNeedsReview.length)}
        </span>
      </div>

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

      <div className="grid gap-4 md:grid-cols-2">
        <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-3">
          <p className="mb-2 font-mono font-semibold text-[var(--gp-ink-muted)]">
            cadastre.nrp_class ({String(data.nrpClasses.length)})
          </p>
          <ul className="space-y-1">
            {data.nrpClasses.slice(0, 20).map((n) => (
              <li key={n.code} className="flex justify-between gap-2">
                <span className="font-mono font-semibold">{n.code}</span>
                <span className="truncate text-[var(--gp-ink-muted)]">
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

        <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-3">
          <p className="mb-2 font-mono font-semibold text-[var(--gp-ink-muted)]">
            cadastre.municipality_preemption (12 mestnih občin)
          </p>
          <ul className="space-y-1">
            {data.preemptionDecrees.map((d) => (
              <li key={d.obcina_sifra} className="flex justify-between gap-2">
                <span className="font-semibold">{d.obcina_name}</span>
                <span className="truncate text-[var(--gp-ink-muted)]">
                  {d.uradni_list_ref ?? "ZUreP-3"}
                </span>
                <span className="shrink-0 font-mono">
                  {String(d.response_days)} d
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
