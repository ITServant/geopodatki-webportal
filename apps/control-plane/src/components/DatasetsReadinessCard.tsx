"use client"

import { useCallback, useEffect, useState } from "react"

interface PipelineRunSummary {
  id: string
  dataset_key: string
  source_register: string
  datum_stanja: string | null
  started_at: string
  finished_at: string | null
  row_count: number | null
  prev_row_count: number | null
  status: "running" | "swapped" | "aborted_drop" | "failed"
  error_text: string | null
}

interface DatasetSnapshotItem {
  dataset_key: string
  source: string | null
  as_of: string | null
  cadence_days: number | null
  row_count: number
  updated_at: string | null
  status: "full" | "sample"
  freshness?: "fresh" | "warn" | "stale"
  age_days?: number | null
  latestRun?: PipelineRunSummary | null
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
  pipelineRuns?: PipelineRunSummary[]
  liveCounts: {
    opnEupZones: number
    parcelPublicView: number
    etnSalesTotal: number
    etnSalesPriced: number
    etnMunicipalitiesWith5Plus: number
  }
  parcelCountMeta?: {
    source: string
    note: string
  }
  cronState: CronStateItem[]
  geoDbConnected?: boolean
  ingestConfigured?: boolean
  thresholds: {
    etnFullMinRows: number
    defaultFullMinRows: number
  }
}

interface EtlJobButton {
  key: string
  label: string
  description: string
  requiresEtnEnv?: boolean
}

const ETL_JOB_BUTTONS: EtlJobButton[] = [
  {
    key: "s51.etn_transactions_ingest",
    label: "Uvoz GURS ETN",
    description: "cadastre.etn_sales (potrebuje GURS_ETN_ZIP_URL)",
    requiresEtnEnv: true,
  },
  {
    key: "s51.opn_eup_hash_guard",
    label: "OPN EUP hash guard",
    description: "Preveri spremembe poligonov OPN",
  },
  {
    key: "s51.evrd_rnpd_ingest",
    label: "EVRD / RNPD režimi",
    description: "Varstveni režimi dediščine in narave",
  },
  {
    key: "s51.deli_stavb_prostori_ingest",
    label: "Deli stavb / prostori",
    description: "GURS WFS deli stavb in prostori",
  },
  {
    key: "s51.dmr_urban_terrain",
    label: "DMR urbani teren",
    description: "Predizračun naklonov in reliefa",
  },
  {
    key: "gurs.incremental_sync",
    label: "GURS inkrem. sync",
    description: "Inkrementalna posodobitev katastra",
  },
  {
    key: "gurs.monthly_reconcile",
    label: "GURS mesečni reconcile",
    description: "Mesečna uskladitev števila vrstic",
  },
]

const SL_INT = new Intl.NumberFormat("sl-SI", {
  maximumFractionDigits: 0,
  useGrouping: "always",
} as unknown as Intl.NumberFormatOptions)

function fmtInt(value: number): string {
  return SL_INT.format(value)
}

function renderFreshnessBadge(row: DatasetSnapshotItem) {
  if (row.status === "sample") {
    return (
      <span className="cp-badge cp-badge-warn">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--cp-warn)]" />
        Vzorec{row.age_days != null ? ` (${row.age_days} d)` : ""}
      </span>
    )
  }

  const f = row.freshness ?? "stale"
  if (f === "fresh") {
    return (
      <span className="cp-badge cp-badge-ok">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--cp-ok)]" />
        Sveže{row.age_days != null ? ` (${row.age_days} d)` : ""}
      </span>
    )
  }
  if (f === "warn") {
    return (
      <span className="cp-badge cp-badge-warn">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--cp-warn)]" />
        Opozorilo{row.age_days != null ? ` (${row.age_days} d)` : ""}
      </span>
    )
  }

  return (
    <span className="cp-badge cp-badge-err">
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--cp-err)]" />
      Zastarelo{row.age_days != null ? ` (${row.age_days} d)` : ""}
    </span>
  )
}

export function DatasetsReadinessCard() {
  const [data, setData] = useState<DatasetsReadinessPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [triggeringKey, setTriggeringKey] = useState<string | null>(null)
  const [triggerMessage, setTriggerMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ops/datasets", { cache: "no-store" })
      if (!res.ok) {
        setError("Napaka pri branju stanja registrov.")

        return
      }
      const json = (await res.json()) as DatasetsReadinessPayload
      setData(json)
    } catch {
      setError("Omrežna napaka pri branju stanja registrov.")
    }
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const res = await fetch("/api/ops/datasets", { cache: "no-store" })
        if (active) {
          if (!res.ok) {
            setError("Napaka pri branju stanja registrov.")
          } else {
            const json = (await res.json()) as DatasetsReadinessPayload
            setData(json)
          }
        }
      } catch {
        if (active) setError("Omrežna napaka pri branju stanja registrov.")
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [])

  async function handleTriggerEtl(jobKey: string) {
    setTriggeringKey(jobKey)
    setTriggerMessage(null)
    setError(null)
    try {
      const endpoint =
        jobKey === "s51.etn_transactions_ingest"
          ? "/api/ops/datasets/ingest-etn"
          : "/api/ops/cron"
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body:
          endpoint === "/api/ops/cron"
            ? JSON.stringify({ action: "trigger_etl", jobKey })
            : undefined,
      })
      const json = (await res.json()) as { message?: string; error?: string }
      if (!res.ok) {
        setError(json.error ?? `Sprožitev naloge ${jobKey} ni uspela.`)

        return
      }
      setTriggerMessage(
        json.message ?? `Naloga ${jobKey} je bila dodana v čakalno vrsto.`
      )
    } catch {
      setError(`Omrežna napaka pri sprožitvi naloge ${jobKey}.`)
    } finally {
      setTriggeringKey(null)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--cp-text)]">
            Registri in ETL (GURS / ETN / OPN)
          </h2>
          <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
            Svežina javnih registrov, dejansko število vrstic v Geo DB in ročni
            zagon podprtih worker ETL nalog.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data ? (
            <span className="cp-badge cp-num font-mono">
              Prag ETN: {fmtInt(data.thresholds.etnFullMinRows)} · Privzeti:{" "}
              {fmtInt(data.thresholds.defaultFullMinRows)}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void load()}
            className="cp-btn cp-btn-ghost"
          >
            Osveži stanje
          </button>
        </div>
      </div>

      {triggerMessage ? (
        <div
          role="status"
          className="rounded-xl border border-[var(--cp-ok-border)] bg-[var(--cp-ok-soft)] px-4 py-3 text-sm text-[var(--cp-ok)]"
        >
          {triggerMessage}
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] px-4 py-3 text-sm text-[var(--cp-err)]"
        >
          {error}
        </div>
      ) : null}

      {!data && !error ? (
        <div className="cp-card p-6 text-sm text-[var(--cp-text-muted)]">
          Nalagam stanje registrov...
        </div>
      ) : null}

      {data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="cp-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-[var(--cp-text-muted)]">
                  opn_eup_zones
                </span>
                <span className="cp-badge text-[10px]">Live count</span>
              </div>
              <div className="cp-num mt-1.5 font-mono text-2xl font-bold text-[var(--cp-text)]">
                {fmtInt(data.liveCounts.opnEupZones)}
              </div>
            </div>
            <div className="cp-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-[var(--cp-text-muted)]">
                  parcel_public_view
                </span>
                <span
                  className={`cp-badge text-[10px] ${
                    data.liveCounts.parcelPublicView < 1000
                      ? "cp-badge-warn"
                      : "cp-badge-ok"
                  }`}
                >
                  {data.geoDbConnected === false
                    ? "Brez Geo DB"
                    : data.liveCounts.parcelPublicView < 1000
                      ? "Vzorec"
                      : "Geo DB"}
                </span>
              </div>
              <div className="cp-num mt-1.5 font-mono text-2xl font-bold text-[var(--cp-text)]">
                {fmtInt(data.liveCounts.parcelPublicView)}
              </div>
            </div>
            <div className="cp-card p-4">
              <div className="font-mono text-xs text-[var(--cp-text-muted)]">
                etn_sales (vse)
              </div>
              <div className="cp-num mt-1.5 font-mono text-2xl font-bold text-[var(--cp-text)]">
                {fmtInt(data.liveCounts.etnSalesTotal)}
              </div>
            </div>
            <div className="cp-card p-4">
              <div className="font-mono text-xs text-[var(--cp-text-muted)]">
                etn_sales (s ceno)
              </div>
              <div className="cp-num mt-1.5 font-mono text-2xl font-bold text-[var(--cp-text)]">
                {fmtInt(data.liveCounts.etnSalesPriced)}
              </div>
            </div>
            <div className="cp-card p-4">
              <div className="font-mono text-xs text-[var(--cp-text-muted)]">
                Občine z ETN (n ≥ 5)
              </div>
              <div className="cp-num mt-1.5 font-mono text-2xl font-bold text-[var(--cp-text)]">
                {fmtInt(data.liveCounts.etnMunicipalitiesWith5Plus)}
              </div>
            </div>
          </div>

          {(() => {
            const opnSnapshot = data.snapshots.find(
              (s) => s.dataset_key === "opn_eup_zones"
            )
            const hasMismatch =
              data.geoDbConnected !== false &&
              opnSnapshot &&
              opnSnapshot.row_count !== data.liveCounts.opnEupZones
            const isMissingSnapshot =
              data.geoDbConnected !== false &&
              data.liveCounts.opnEupZones > 0 &&
              !opnSnapshot

            if (!hasMismatch && !isMissingSnapshot) return null

            return (
              <div className="rounded-xl border border-[var(--cp-warn-border)] bg-[var(--cp-warn-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--cp-text-secondary)]">
                <strong className="text-[var(--cp-warn)]">
                  Razlika opn_eup_zones vs. dataset_snapshot:
                </strong>{" "}
                {isMissingSnapshot || !opnSnapshot
                  ? `Tabela cadastre.opn_eup_zones ima ${fmtInt(data.liveCounts.opnEupZones)} vrstic, vendar ni vnosa v cadastre.dataset_snapshot.`
                  : `Live tabela ima ${fmtInt(data.liveCounts.opnEupZones)} vrstic, medtem ko dataset_snapshot beleži ${fmtInt(opnSnapshot.row_count)} vrstic.`}
              </div>
            )
          })()}

          {data.parcelCountMeta?.note ? (
            <div className="rounded-xl border border-[var(--cp-info-border)] bg-[var(--cp-info-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--cp-text-secondary)]">
              <strong className="text-[var(--cp-info)]">
                Vir parcel_public_view:
              </strong>{" "}
              {data.parcelCountMeta.note}
            </div>
          ) : null}

          <section className="cp-card p-5">
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-[var(--cp-text)]">
                Ročni zagon podprtih ETL / uvoznih nalog
              </h3>
              <p className="text-xs text-[var(--cp-text-muted)]">
                Vsak gumb doda idempotentno nalogo v{" "}
                <code className="font-mono">core.job_queue</code> za workerja
                (brez duplikatov).
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {ETL_JOB_BUTTONS.map((btn) => {
                const disabled =
                  triggeringKey === btn.key ||
                  (btn.requiresEtnEnv && !data.ingestConfigured)

                return (
                  <div
                    key={btn.key}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] p-3.5"
                  >
                    <div>
                      <div className="text-sm font-semibold text-[var(--cp-text)]">
                        {btn.label}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--cp-text-muted)]">
                        {btn.description}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => void handleTriggerEtl(btn.key)}
                      title={
                        btn.requiresEtnEnv && !data.ingestConfigured
                          ? "Onemogočeno: GURS_ETN_ZIP_URL ni nastavljen"
                          : `Dodaj ${btn.key} v čakalno vrsto`
                      }
                      className="cp-btn-sm cp-btn-warn w-full font-mono text-xs"
                    >
                      {triggeringKey === btn.key
                        ? "Dodajam..."
                        : "Sproži nalogo"}
                    </button>
                  </div>
                )
              })}
            </div>
          </section>

          <div className="cp-table-wrap">
            <div className="flex items-center justify-between border-b border-[var(--cp-border)] px-4 py-3">
              <h3 className="font-mono text-xs font-semibold text-[var(--cp-text-secondary)]">
                cadastre.dataset_snapshot ({String(data.snapshots.length)})
              </h3>
            </div>
            <table className="cp-table">
              <thead>
                <tr>
                  <th>Register (dataset_key)</th>
                  <th>Vir</th>
                  <th>Stanje (as_of)</th>
                  <th className="text-right">Vrstice</th>
                  <th>Zadnji zagon</th>
                  <th className="text-right">Svežina</th>
                </tr>
              </thead>
              <tbody>
                {data.snapshots.map((row) => (
                  <tr key={row.dataset_key}>
                    <td className="font-mono font-semibold text-[var(--cp-text)]">
                      {row.dataset_key}
                    </td>
                    <td className="text-[var(--cp-text-secondary)]">
                      {row.source ?? "—"}
                    </td>
                    <td className="cp-num font-mono text-[var(--cp-text-muted)]">
                      {row.as_of ?? "—"}
                    </td>
                    <td className="cp-num text-right font-mono font-semibold">
                      {fmtInt(row.row_count)}
                    </td>
                    <td className="font-mono text-xs text-[var(--cp-text-muted)]">
                      {row.latestRun ? (
                        <span
                          className={`cp-badge ${
                            row.latestRun.status === "swapped"
                              ? "cp-badge-ok"
                              : row.latestRun.status === "failed" ||
                                  row.latestRun.status === "aborted_drop"
                                ? "cp-badge-err"
                                : "cp-badge-info"
                          }`}
                        >
                          {row.latestRun.status}
                        </span>
                      ) : (
                        <span
                          title="Ni zabeleženega zagona v cadastre.pipeline_run"
                          className="text-[11px] text-[var(--cp-text-muted)]"
                        >
                          Ni zagona
                        </span>
                      )}
                    </td>
                    <td className="text-right">{renderFreshnessBadge(row)}</td>
                  </tr>
                ))}
                {data.snapshots.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-8 text-center text-sm text-[var(--cp-text-muted)]"
                    >
                      Ni vnosov v cadastre.dataset_snapshot.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  )
}
