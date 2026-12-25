"use client"

import { useCallback, useEffect, useState } from "react"

import { formatDateSl } from "@/lib/sl-formatters"

interface Gz1cAlertSubscriber {
  contact_id: string
  email: string
  full_name: string
  consent_audit_id: string | null
  created_at: string
  ko_id: number | null
  parcel_number: string | null
}

export function Gz1cAlertsPanel() {
  const [totalOptedIn, setTotalOptedIn] = useState<number>(0)
  const [subscribers, setSubscribers] = useState<Gz1cAlertSubscriber[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/ops/gz1c-alerts", { cache: "no-store" })
      if (!res.ok) {
        setError(`Napaka pri nalaganju (HTTP ${String(res.status)}).`)

        return
      }
      const data = (await res.json()) as {
        totalOptedIn?: number
        subscribers?: Gz1cAlertSubscriber[]
      }
      setTotalOptedIn(data.totalOptedIn ?? 0)
      setSubscribers(data.subscribers ?? [])
    } catch {
      setError("Napaka pri povezavi s strežnikom.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const res = await fetch("/api/ops/gz1c-alerts", { cache: "no-store" })
        if (active) {
          if (!res.ok) {
            setError(`Napaka pri nalaganju (HTTP ${String(res.status)}).`)
          } else {
            const data = (await res.json()) as {
              totalOptedIn?: number
              subscribers?: Gz1cAlertSubscriber[]
            }
            if (active) {
              setTotalOptedIn(data.totalOptedIn ?? 0)
              setSubscribers(data.subscribers ?? [])
            }
          }
        }
      } catch {
        if (active) {
          setError("Napaka pri povezavi s strežnikom.")
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    })()

    return () => {
      active = false
    }
  }, [])

  return (
    <section className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[var(--gp-ink)]">
            GZ-1C Obvestila
          </h3>
          <p className="text-xs text-[var(--gp-ink-muted)]">
            Aktivni naročniki (brez naslovov na seznamu zavrnitev{" "}
            <code className="font-mono">ops.email_suppressions</code>):{" "}
            <strong className="text-[var(--gp-ink)]">{totalOptedIn}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-[var(--gp-border)] px-3 py-1.5 text-xs font-medium text-[var(--gp-ink)] transition hover:bg-[var(--gp-surface-alt)]"
          >
            Osveži
          </button>
          <a
            href="/api/ops/gz1c-alerts?format=csv"
            className="rounded-lg bg-[var(--gp-accent)] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-90"
          >
            Izvozi CSV
          </a>
        </div>
      </div>

      {error ? (
        <p className="mt-3 text-xs text-red-600">{error}</p>
      ) : loading ? (
        <p className="mt-3 text-xs text-[var(--gp-ink-muted)]">Nalaganje…</p>
      ) : subscribers.length === 0 ? (
        <p className="mt-3 text-xs text-[var(--gp-ink-muted)]">
          Trenutno ni aktivnih prijav za obvestilo ob uveljavitvi uredbe GZ-1C.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--gp-border)] text-[var(--gp-ink-muted)]">
                <th className="py-1.5 pr-3 font-semibold">E-pošta</th>
                <th className="py-1.5 pr-3 font-semibold">k.o. / parcela</th>
                <th className="py-1.5 pr-3 font-semibold">Soglasje (audit)</th>
                <th className="py-1.5 font-semibold">Prijava</th>
              </tr>
            </thead>
            <tbody>
              {subscribers.slice(0, 25).map((sub) => (
                <tr
                  key={sub.contact_id}
                  className="border-b border-[var(--gp-border)]/60 last:border-b-0"
                >
                  <td className="py-1.5 pr-3 font-mono text-[var(--gp-ink)]">
                    {sub.email}
                  </td>
                  <td className="py-1.5 pr-3 text-[var(--gp-ink-muted)]">
                    {sub.ko_id && sub.parcel_number
                      ? `${sub.ko_id} / ${sub.parcel_number}`
                      : "—"}
                  </td>
                  <td className="py-1.5 pr-3 font-mono text-[var(--gp-ink-muted)]">
                    {sub.consent_audit_id ?? "—"}
                  </td>
                  <td className="py-1.5 text-[var(--gp-ink-muted)]">
                    {formatDateSl(sub.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
