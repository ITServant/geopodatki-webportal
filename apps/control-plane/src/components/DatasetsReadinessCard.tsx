"use client"

import { useEffect, useState } from "react"

interface DatasetSnapshotItem {
  dataset_key: string
  source: string | null
  as_of: string | null
  cadence_days: number | null
  row_count: number
  updated_at: string | null
  status: "full" | "sample"
}

interface CronStateItem {
  job_key: string
  last_run_at: string | null
  next_run_at?: string | null
  last_status: string | null
  last_error: string | null
  updated_at: string | null
}

interface DatasetsReadinessPayload {
  snapshots: DatasetSnapshotItem[]
  liveCounts: {
    opnEupZones: number
    parcelPublicView: number
    etnSalesTotal: number
    etnSalesPriced: number
    etnMunicipalitiesWith5Plus: number
  }
  cronState: CronStateItem[]
  ingestConfigured?: boolean
  thresholds: {
    etnFullMinRows: number
    defaultFullMinRows: number
  }
}

const SL_INT = new Intl.NumberFormat("sl-SI", {
  maximumFractionDigits: 0,
  useGrouping: "always",
} as unknown as Intl.NumberFormatOptions)

function fmtInt(value: number): string {
  return SL_INT.format(value)
}

export function DatasetsReadinessCard() {
  const [data, setData] = useState<DatasetsReadinessPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [triggering, setTriggering] = useState(false)
  const [triggerMessage, setTriggerMessage] = useState<string | null>(null)

  async function handleTriggerEtnIngest() {
    setTriggering(true)
    setTriggerMessage(null)
    setError(null)
    try {
      const res = await fetch("/api/ops/datasets/ingest-etn", {
        method: "POST",
      })
      const json = (await res.json()) as { message?: string; error?: string }
      if (!res.ok) {
        setError(json.error ?? "Sprožitev uvoza ETN ni uspela.")

        return
      }
      setTriggerMessage(
        json.message ?? "Uvoz GURS ETN je bil dodan v čakalno vrsto."
      )
    } catch {
      setError("Omrežna napaka pri sprožitvi uvoza ETN.")
    } finally {
      setTriggering(false)
    }
  }

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const res = await fetch("/api/ops/datasets")
        if (!res.ok) {
          if (active) setError("Napaka pri branju stanja registrov.")

          return
        }
        const json = (await res.json()) as DatasetsReadinessPayload
        if (active) setData(json)
      } catch {
        if (active) setError("Omrežna napaka pri branju stanja registrov.")
      }
    }
    void load()

    return () => {
      active = false
    }
  }, [])

  return (
    <div className="space-y-4 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
          Stanje registrov in pokritost (GURS / ETN / OPN)
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {data ? (
            <span className="font-mono text-[var(--gp-ink-muted)]">
              Prag ETN: {fmtInt(data.thresholds.etnFullMinRows)} · Privzeti
              prag: {fmtInt(data.thresholds.defaultFullMinRows)}
            </span>
          ) : null}
          <button
            type="button"
            disabled={!data?.ingestConfigured || triggering}
            title={
              data?.ingestConfigured
                ? "Dodaj nalogo s51.etn_transactions_ingest v čakalno vrsto"
                : "Onemogočeno: okoljska spremenljivka GURS_ETN_ZIP_URL ni nastavljena"
            }
            onClick={() => void handleTriggerEtnIngest()}
            className="rounded-md border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {triggering ? "Dodajam..." : "Sproži uvoz ETN"}
          </button>
        </div>
      </div>

      {triggerMessage ? (
        <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-emerald-900">
          {triggerMessage}
        </p>
      ) : null}

      {error ? (
        <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-900">
          {error}
        </p>
      ) : null}

      {!data && !error ? (
        <p className="text-[var(--gp-ink-muted)]">
          Nalagam stanje registrov...
        </p>
      ) : null}

      {data ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-2.5">
              <div className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                opn_eup_zones
              </div>
              <div className="mt-0.5 font-mono text-base font-semibold">
                {fmtInt(data.liveCounts.opnEupZones)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-2.5">
              <div className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                parcel_public_view
              </div>
              <div className="mt-0.5 font-mono text-base font-semibold">
                {fmtInt(data.liveCounts.parcelPublicView)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-2.5">
              <div className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                etn_sales (vse)
              </div>
              <div className="mt-0.5 font-mono text-base font-semibold">
                {fmtInt(data.liveCounts.etnSalesTotal)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-2.5">
              <div className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                etn_sales (s ceno)
              </div>
              <div className="mt-0.5 font-mono text-base font-semibold">
                {fmtInt(data.liveCounts.etnSalesPriced)}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-2.5">
              <div className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                Občine z ETN (n ≥ 5)
              </div>
              <div className="mt-0.5 font-mono text-base font-semibold">
                {fmtInt(data.liveCounts.etnMunicipalitiesWith5Plus)}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-3">
            <p className="mb-2 font-mono font-semibold text-[var(--gp-ink-muted)]">
              cadastre.dataset_snapshot ({String(data.snapshots.length)})
            </p>
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="text-[var(--gp-ink-muted)]">
                <tr className="border-b border-[var(--gp-border)]">
                  <th className="py-1 pr-2 font-mono">dataset_key</th>
                  <th className="py-1 pr-2">Vir</th>
                  <th className="py-1 pr-2 font-mono">Stanje (as_of)</th>
                  <th className="py-1 pr-2 text-right font-mono">Vrstice</th>
                  <th className="py-1 text-right font-mono">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gp-border)]">
                {data.snapshots.map((row) => (
                  <tr key={row.dataset_key}>
                    <td className="py-1 pr-2 font-mono font-semibold">
                      {row.dataset_key}
                    </td>
                    <td className="py-1 pr-2 text-[var(--gp-ink-muted)]">
                      {row.source ?? "—"}
                    </td>
                    <td className="py-1 pr-2 font-mono text-[var(--gp-ink-muted)]">
                      {row.as_of ?? "—"}
                    </td>
                    <td className="py-1 pr-2 text-right font-mono">
                      {fmtInt(row.row_count)}
                    </td>
                    <td className="py-1 text-right font-mono">
                      <span
                        className={
                          row.status === "full"
                            ? "text-emerald-700"
                            : "text-amber-700"
                        }
                      >
                        {row.status === "full" ? "full" : "sample"}
                      </span>
                    </td>
                  </tr>
                ))}
                {data.snapshots.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-3 text-center text-[var(--gp-ink-muted)]"
                    >
                      Ni vnosov v cadastre.dataset_snapshot.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          {data.cronState.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-3">
              <p className="mb-2 font-mono font-semibold text-[var(--gp-ink-muted)]">
                core.cron_state ({String(data.cronState.length)})
              </p>
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="text-[var(--gp-ink-muted)]">
                  <tr className="border-b border-[var(--gp-border)]">
                    <th className="py-1 pr-2 font-mono">job_key</th>
                    <th className="py-1 pr-2 font-mono">Zadnji zagon</th>
                    <th className="py-1 pr-2 font-mono">Naslednji zagon</th>
                    <th className="py-1 pr-2 font-mono">Status</th>
                    <th className="py-1">Napaka</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--gp-border)]">
                  {data.cronState.map((c) => (
                    <tr key={c.job_key}>
                      <td className="py-1 pr-2 font-mono font-semibold">
                        {c.job_key}
                      </td>
                      <td className="py-1 pr-2 font-mono text-[var(--gp-ink-muted)]">
                        {c.last_run_at ?? c.updated_at ?? "—"}
                      </td>
                      <td className="py-1 pr-2 font-mono text-[var(--gp-ink-muted)]">
                        {c.next_run_at ?? "—"}
                      </td>
                      <td className="py-1 pr-2 font-mono">
                        {c.last_status ?? "—"}
                      </td>
                      <td className="max-w-[260px] truncate py-1 text-[var(--gp-ink-muted)]">
                        {c.last_error ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
