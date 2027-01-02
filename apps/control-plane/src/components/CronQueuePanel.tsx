"use client"

import { useCallback, useEffect, useState } from "react"

import { formatDateTimeSl, formatRelativeTimeSl } from "@/lib/sl-formatters"

const EXTRA_CRON_LABELS: Record<
  string,
  { label: string; description: string }
> = {
  "billing.dunning_tick": {
    label: "Opomini za neplačane naročnine",
    description:
      "Preveri zapadle naročnine in pošlje opomnike za neplačane račune.",
  },
}

function CronTimestampCell({
  value,
  showStatusDot = false,
}: {
  value: string | null | undefined
  showStatusDot?: boolean
}) {
  if (!value) {
    return (
      <span className="inline-flex items-center gap-2 text-[var(--cp-text-muted)]">
        {showStatusDot ? (
          <span
            aria-label="Še ni bilo zagnano"
            title="Še ni bilo zagnano"
            className="h-2 w-2 shrink-0 rounded-full bg-[var(--cp-border-strong)]"
          />
        ) : null}
        <span>—</span>
      </span>
    )
  }
  const relative = formatRelativeTimeSl(value)

  return (
    <div className="cp-num flex items-start gap-2 font-mono text-xs whitespace-nowrap">
      {showStatusDot ? (
        <span
          aria-label="Uspešno zagnano"
          title="Zabeležen zagon"
          className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--cp-ok)]"
        />
      ) : null}
      <div>
        <div className="text-[var(--cp-text-secondary)]">
          {formatDateTimeSl(value)}
        </div>
        {relative ? (
          <div className="text-[11px] text-[var(--cp-text-muted)]">
            {relative}
          </div>
        ) : null}
      </div>
    </div>
  )
}

interface CronStateRow {
  job_key: string
  last_run_at: string | null
  next_run_at: string | null
}

interface JobQueueRow {
  id: string
  queue: string
  dedupe_key: string | null
  attempts: number
  max_attempts: number
  last_error: string | null
  run_at: string
  locked_until: string | null
  created_at: string
  job_status: "pending" | "processing" | "retrying" | "dead_letter"
}

interface AllowlistedJobDef {
  key: string
  queue: string
  label: string
  description: string
  category: "cron" | "etl"
}

interface CronApiPayload {
  cronState: CronStateRow[]
  jobs: JobQueueRow[]
  summary: {
    pending: number
    processing: number
    retrying: number
    deadLetter: number
  }
  allowlistedCron: AllowlistedJobDef[]
}

const JOB_STATUS_BADGE: Record<JobQueueRow["job_status"], string> = {
  pending: "cp-badge-info",
  processing: "cp-badge-purple",
  retrying: "cp-badge-warn",
  dead_letter: "cp-badge-err",
}

const JOB_STATUS_LABEL: Record<JobQueueRow["job_status"], string> = {
  pending: "V vrsti",
  processing: "V teku",
  retrying: "Ponovni poskus",
  dead_letter: "Trajna napaka",
}

export function CronQueuePanel() {
  const [data, setData] = useState<CronApiPayload | null>(null)
  const [statusFilter, setStatusFilter] = useState("all")
  const [loading, setLoading] = useState(true)
  const [triggeringKey, setTriggeringKey] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    async (filter = statusFilter) => {
      setLoading(true)
      try {
        const res = await fetch(
          `/api/ops/cron?status=${encodeURIComponent(filter)}`,
          { cache: "no-store" }
        )
        if (!res.ok) {
          setError("Napaka pri branju urnikov in čakalne vrste opravil.")

          return
        }
        setData((await res.json()) as CronApiPayload)
      } catch {
        setError("Omrežna napaka pri nalaganju čakalne vrste.")
      } finally {
        setLoading(false)
      }
    },
    [statusFilter]
  )

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const res = await fetch(
          `/api/ops/cron?status=${encodeURIComponent(statusFilter)}`,
          { cache: "no-store" }
        )
        if (active) {
          if (!res.ok) {
            setError("Napaka pri branju urnikov in čakalne vrste opravil.")
          } else {
            setData((await res.json()) as CronApiPayload)
          }
        }
      } catch {
        if (active) setError("Omrežna napaka pri nalaganju čakalne vrste.")
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [statusFilter])

  async function triggerCron(jobKey: string) {
    setTriggeringKey(jobKey)
    setFeedback(null)
    setError(null)
    try {
      const res = await fetch("/api/ops/cron", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "trigger_cron", jobKey }),
      })
      const json = (await res.json()) as { message?: string; error?: string }
      if (!res.ok) {
        setError(json.error ?? "Sprožitev cron naloge ni uspela.")

        return
      }
      setFeedback(json.message ?? `Naloga ${jobKey} dodana v vrsto.`)
      await load(statusFilter)
    } catch {
      setError("Omrežna napaka pri sprožitvi cron naloge.")
    } finally {
      setTriggeringKey(null)
    }
  }

  async function retryJob(jobId: string) {
    setTriggeringKey(jobId)
    setFeedback(null)
    setError(null)
    try {
      const res = await fetch("/api/ops/cron", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "retry_job", jobId }),
      })
      const json = (await res.json()) as { message?: string; error?: string }
      if (!res.ok) {
        setError(json.error ?? "Ponovni zagon naloge ni uspel.")

        return
      }
      setFeedback(json.message ?? "Naloga bo ponovno obdelana.")
      await load(statusFilter)
    } finally {
      setTriggeringKey(null)
    }
  }

  const cronMap = new Map((data?.cronState ?? []).map((r) => [r.job_key, r]))

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--cp-text)]">
            Čakalna vrsta in Cron
          </h2>
          <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
            Stanje urnikov in delovna vrsta opravil z varnim 1-klik zagonom
            dovoljenih nalog.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(statusFilter)}
          className="cp-btn cp-btn-ghost"
        >
          Osveži
        </button>
      </div>

      {feedback ? (
        <div
          role="status"
          className="rounded-xl border border-[var(--cp-ok-border)] bg-[var(--cp-ok-soft)] px-4 py-3 text-sm text-[var(--cp-ok)]"
        >
          {feedback}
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="cp-card p-4">
          <div className="text-xs text-[var(--cp-text-muted)]">
            Čaka v vrsti
          </div>
          <div className="cp-num mt-1 font-mono text-2xl font-bold text-[var(--cp-info)]">
            {data?.summary.pending ?? 0}
          </div>
        </div>
        <div className="cp-card p-4">
          <div className="text-xs text-[var(--cp-text-muted)]">V obdelavi</div>
          <div className="cp-num mt-1 font-mono text-2xl font-bold text-[var(--cp-purple)]">
            {data?.summary.processing ?? 0}
          </div>
        </div>
        <div className="cp-card p-4">
          <div className="text-xs text-[var(--cp-text-muted)]">
            Ponovni poskusi
          </div>
          <div className="cp-num mt-1 font-mono text-2xl font-bold text-[var(--cp-warn)]">
            {data?.summary.retrying ?? 0}
          </div>
        </div>
        <div className="cp-card p-4">
          <div className="text-xs text-[var(--cp-text-muted)]">
            Trajna napaka
          </div>
          <div className="cp-num mt-1 font-mono text-2xl font-bold text-[var(--cp-err)]">
            {data?.summary.deadLetter ?? 0}
          </div>
        </div>
      </div>

      <section className="cp-table-wrap">
        <div className="border-b border-[var(--cp-border)] px-4 py-3">
          <h3 className="text-xs font-semibold text-[var(--cp-text-secondary)]">
            Dovoljeni periodični opravki
          </h3>
        </div>
        <table className="cp-table">
          <thead>
            <tr>
              <th>Opravilo</th>
              <th>Opis</th>
              <th>Zadnji zagon</th>
              <th>Naslednji zagon</th>
              <th className="text-right">Dejanje</th>
            </tr>
          </thead>
          <tbody>
            {(data?.allowlistedCron ?? []).map((def) => {
              const row = cronMap.get(def.key)

              return (
                <tr key={def.key}>
                  <td>
                    <div className="font-semibold text-[var(--cp-text)]">
                      {def.label}
                    </div>
                    <div className="font-mono text-xs text-[var(--cp-text-muted)]">
                      {def.key}
                    </div>
                  </td>
                  <td className="text-xs text-[var(--cp-text-secondary)]">
                    {def.description}
                  </td>
                  <td>
                    <CronTimestampCell value={row?.last_run_at} showStatusDot />
                  </td>
                  <td>
                    <CronTimestampCell value={row?.next_run_at} />
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      disabled={triggeringKey === def.key}
                      onClick={() => void triggerCron(def.key)}
                      className="cp-btn-sm cp-btn-warn"
                    >
                      {triggeringKey === def.key ? "Dodajam..." : "Zaženi zdaj"}
                    </button>
                  </td>
                </tr>
              )
            })}
            {(data?.cronState ?? [])
              .filter((r) =>
                (data?.allowlistedCron ?? []).every((a) => a.key !== r.job_key)
              )
              .map((extra) => {
                const meta = EXTRA_CRON_LABELS[extra.job_key]

                return (
                  <tr key={extra.job_key}>
                    <td>
                      {meta ? (
                        <>
                          <div className="font-semibold text-[var(--cp-text)]">
                            {meta.label}
                          </div>
                          <div className="font-mono text-xs text-[var(--cp-text-muted)]">
                            {extra.job_key}
                          </div>
                        </>
                      ) : (
                        <div className="font-mono text-xs font-semibold text-[var(--cp-text)]">
                          {extra.job_key}
                        </div>
                      )}
                    </td>
                    <td className="text-xs text-[var(--cp-text-muted)]">
                      {meta?.description ??
                        "Sistemski urnik (brez ročnega gumba)"}
                    </td>
                    <td>
                      <CronTimestampCell
                        value={extra.last_run_at}
                        showStatusDot
                      />
                    </td>
                    <td>
                      <CronTimestampCell value={extra.next_run_at} />
                    </td>
                    <td className="text-right font-mono text-xs text-[var(--cp-text-muted)]">
                      Samodejno
                    </td>
                  </tr>
                )
              })}
          </tbody>
        </table>
      </section>

      <section className="cp-table-wrap">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cp-border)] px-4 py-3">
          <h3 className="text-xs font-semibold text-[var(--cp-text-secondary)]">
            Čakalna vrsta opravil ({data?.jobs.length ?? 0})
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "Vse"],
                ["dead_letter", "Napake"],
                ["retrying", "Ponovni"],
                ["processing", "V teku"],
                ["pending", "V vrsti"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`cp-btn-sm ${
                  statusFilter === val ? "cp-btn-primary" : "cp-btn-secondary"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <table className="cp-table">
          <thead>
            <tr>
              <th>Čakalna vrsta</th>
              <th>Status</th>
              <th className="text-right">Poskusi</th>
              <th>Napaka</th>
              <th>Zagon</th>
              <th className="text-right">Dejanje</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td
                  colSpan={6}
                  className="py-6 text-center text-sm text-[var(--cp-text-muted)]"
                >
                  Nalagam čakalno vrsto...
                </td>
              </tr>
            ) : (data?.jobs ?? []).length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="py-6 text-center text-sm text-[var(--cp-text-muted)]"
                >
                  Čakalna vrsta je prazna za izbrani filter.
                </td>
              </tr>
            ) : (
              (data?.jobs ?? []).map((job) => (
                <tr key={job.id}>
                  <td>
                    <div className="font-mono text-xs font-semibold text-[var(--cp-text)]">
                      {job.queue}
                    </div>
                    {job.dedupe_key ? (
                      <div className="font-mono text-[11px] text-[var(--cp-text-muted)]">
                        {job.dedupe_key}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <span
                      className={`cp-badge ${JOB_STATUS_BADGE[job.job_status]}`}
                    >
                      {JOB_STATUS_LABEL[job.job_status]}
                    </span>
                  </td>
                  <td className="cp-num text-right font-mono text-xs">
                    {job.attempts}/{job.max_attempts}
                  </td>
                  <td className="max-w-[300px] truncate font-mono text-xs text-[var(--cp-err)]">
                    {job.last_error ?? "—"}
                  </td>
                  <td className="cp-num font-mono text-xs whitespace-nowrap text-[var(--cp-text-muted)]">
                    {formatDateTimeSl(job.run_at)}
                  </td>
                  <td className="text-right">
                    {job.job_status === "dead_letter" ||
                    job.job_status === "retrying" ? (
                      <button
                        type="button"
                        disabled={triggeringKey === job.id}
                        onClick={() => void retryJob(job.id)}
                        className="cp-btn-sm cp-btn-warn"
                      >
                        Ponovi
                      </button>
                    ) : (
                      <span className="text-xs text-[var(--cp-text-muted)]">
                        —
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  )
}
