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
    <section className="cp-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[var(--cp-text)]">
            GZ-1C Obvestila
          </h3>
          <p className="text-xs text-[var(--cp-text-muted)]">
            Aktivni naročniki (brez naslovov na seznamu zavrnitev{" "}
            <code className="font-mono">ops.email_suppressions</code>):{" "}
            <strong className="cp-num text-[var(--cp-text)]">
              {totalOptedIn}
            </strong>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="cp-btn-sm cp-btn-secondary"
          >
            Osveži
          </button>
          <a
            href="/api/ops/gz1c-alerts?format=csv"
            className="cp-btn-sm cp-btn-primary"
          >
            Izvozi CSV
          </a>
        </div>
      </div>

      {error ? (
        <p className="mt-3 text-sm text-[var(--cp-err)]">{error}</p>
      ) : loading ? (
        <p className="mt-3 text-sm text-[var(--cp-text-muted)]">Nalaganje…</p>
      ) : subscribers.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--cp-text-muted)]">
          Trenutno ni aktivnih prijav za obvestilo ob uveljavitvi uredbe GZ-1C.
        </p>
      ) : (
        <div className="cp-table-wrap mt-4">
          <table className="cp-table">
            <thead>
              <tr>
                <th>E-pošta</th>
                <th>k.o. / parcela</th>
                <th>Soglasje (audit)</th>
                <th>Prijava</th>
              </tr>
            </thead>
            <tbody>
              {subscribers.slice(0, 25).map((sub) => (
                <tr key={sub.contact_id}>
                  <td className="font-mono text-xs text-[var(--cp-text)]">
                    {sub.email}
                  </td>
                  <td className="cp-num text-xs text-[var(--cp-text-secondary)]">
                    {sub.ko_id && sub.parcel_number
                      ? `${sub.ko_id} / ${sub.parcel_number}`
                      : "—"}
                  </td>
                  <td className="font-mono text-xs text-[var(--cp-text-muted)]">
                    {sub.consent_audit_id ?? "—"}
                  </td>
                  <td className="cp-num text-xs text-[var(--cp-text-muted)]">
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
