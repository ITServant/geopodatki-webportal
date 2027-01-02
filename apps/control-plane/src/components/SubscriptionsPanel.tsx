"use client"

import { useCallback, useEffect, useState } from "react"

import { Drawer } from "@/components/Drawer"
import { formatSkuLabelSl } from "@/lib/sl-formatters"

type ModeFilter = "live" | "test" | "all"

interface SubscriptionRow {
  id: string
  user_id: string
  user_email: string | null
  user_name: string | null
  billing_company_id: string | null
  billing_company_name: string | null
  billing_company_tax_number: string | null
  stripe_subscription_id: string | null
  sku: string
  pending_sku: string | null
  scheduled_change_at: string | null
  status: "active" | "past_due" | "canceled" | "incomplete" | "trialing"
  current_period_end: string | null
  cancel_at_period_end: boolean
  is_test_mode: boolean
  seats_limit: number
  seats_used: number
}

const STATUS_BADGE: Record<SubscriptionRow["status"], string> = {
  active: "cp-badge-ok",
  trialing: "cp-badge-info",
  past_due: "cp-badge-warn",
  incomplete: "cp-badge-warn",
  canceled: "cp-badge-err",
}

const STATUS_LABEL: Record<SubscriptionRow["status"], string> = {
  active: "Aktivna",
  trialing: "Preizkusna",
  past_due: "Zapadla (past_due)",
  incomplete: "Začasno ustavljena",
  canceled: "Preklicana",
}

type ActionKind =
  | "suspend"
  | "reactivate"
  | "extend_period"
  | "cancel_at_period_end"
  | "cancel_now"
  | "send_reminder"

const ACTION_LABELS_SL: Record<ActionKind, string> = {
  suspend: "Začasna ustavitev",
  reactivate: "Ponovna aktivacija",
  extend_period: "Podaljšanje obdobja",
  cancel_at_period_end: "Preklic ob koncu obdobja",
  cancel_now: "Takojšnji preklic",
  send_reminder: "Pošlji opomnik",
}

function formatDateSl(raw: string | null): string {
  if (!raw) return "—"
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return "—"

  return d.toLocaleDateString("sl-SI")
}

export function SubscriptionsPanel({
  mode,
  onToast,
}: {
  mode: ModeFilter
  onToast: (tone: "ok" | "err", text: string) => void
}) {
  const [rows, setRows] = useState<SubscriptionRow[]>([])
  const [stripeConfigured, setStripeConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState<SubscriptionRow | null>(null)
  const [actionKind, setActionKind] = useState<ActionKind>("extend_period")
  const [days, setDays] = useState("7")
  const [reason, setReason] = useState("")
  const [customNote, setCustomNote] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const loadSubscriptions = useCallback(
    async (query: string) => {
      try {
        const params = new URLSearchParams({ mode })
        if (query.trim()) params.set("q", query.trim())
        const res = await fetch(`/api/ops/subscriptions?${params.toString()}`)
        const data = (await res.json()) as {
          subscriptions?: SubscriptionRow[]
          stripeConfigured?: boolean
          error?: string
        }
        if (!res.ok) {
          onToast("err", data.error ?? "Napaka pri nalaganju naročnin.")
          setRows([])

          return
        }
        setRows(data.subscriptions ?? [])
        setStripeConfigured(Boolean(data.stripeConfigured))
      } catch {
        onToast("err", "Omrežna napaka pri nalaganju naročnin.")
      } finally {
        setLoading(false)
      }
    },
    [mode, onToast]
  )

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const res = await fetch(
          `/api/ops/subscriptions?mode=${encodeURIComponent(mode)}`
        )
        if (active) {
          if (!res.ok) {
            const errData = (await res.json()) as { error?: string }
            onToast("err", errData.error ?? "Napaka pri nalaganju naročnin.")
            setRows([])
          } else {
            const data = (await res.json()) as {
              subscriptions?: SubscriptionRow[]
              stripeConfigured?: boolean
            }
            setRows(data.subscriptions ?? [])
            setStripeConfigured(Boolean(data.stripeConfigured))
          }
        }
      } catch {
        if (active) {
          onToast("err", "Omrežna napaka pri nalaganju naročnin.")
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [mode, onToast])

  const openActionDrawer = (row: SubscriptionRow, kind: ActionKind) => {
    setSelected(row)
    setActionKind(kind)
    setDays("7")
    setReason("")
    setCustomNote("")
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected) return
    setSubmitting(true)
    try {
      const payload =
        actionKind === "extend_period"
          ? {
              action: "extend_period",
              subscriptionId: selected.id,
              days: Number(days),
              reason: reason.trim(),
            }
          : actionKind === "send_reminder"
            ? {
                action: "send_reminder",
                subscriptionId: selected.id,
                customNote: customNote.trim() || undefined,
              }
            : actionKind === "cancel_at_period_end"
              ? {
                  action: "cancel_at_period_end",
                  subscriptionId: selected.id,
                  enabled: !selected.cancel_at_period_end,
                  reason: reason.trim() || undefined,
                }
              : {
                  action: actionKind,
                  subscriptionId: selected.id,
                  reason: reason.trim(),
                }

      const res = await fetch("/api/ops/subscriptions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = (await res.json()) as {
        error?: string
        stripeSynced?: boolean
        localOverride?: boolean
      }
      if (!res.ok) {
        onToast("err", data.error ?? "Dejanje nad naročnino ni uspelo.")

        return
      }
      const syncHint = data.stripeSynced
        ? " (usklajeno s Stripe)"
        : data.localOverride
          ? " (lokalni poseg — brez Stripe sinhronizacije)"
          : ""
      onToast("ok", `Naročnina uspešno posodobljena${syncHint}.`)
      setSelected(null)
      await loadSubscriptions(search)
    } catch {
      onToast("err", "Omrežna napaka pri shranjevanju.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void loadSubscriptions(search)
            }}
            placeholder="Išči po e-naslovu, podjetju, paketu ali Stripe ID..."
            className="cp-input max-w-md flex-1 text-sm"
          />
          <button
            type="button"
            onClick={() => void loadSubscriptions(search)}
            className="cp-btn-sm cp-btn-secondary"
          >
            Osveži
          </button>
        </div>
        <span
          className={`cp-badge ${stripeConfigured ? "cp-badge-ok" : "cp-badge-warn"}`}
        >
          {stripeConfigured
            ? "Stripe API povezan"
            : "Samo lokalni posegi (brez STRIPE_SECRET_KEY)"}
        </span>
      </div>

      {loading ? (
        <div className="cp-card-muted p-6 text-sm text-[var(--cp-text-muted)]">
          Nalaganje naročnin...
        </div>
      ) : rows.length === 0 ? (
        <div className="cp-card-muted p-6 text-sm text-[var(--cp-text-muted)]">
          Ni naročnin za izbrani filter.
        </div>
      ) : (
        <div className="cp-card overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--cp-border)] text-[var(--cp-text-muted)]">
                <th className="px-4 py-3 font-medium">Uporabnik / Podjetje</th>
                <th className="px-4 py-3 font-medium">Paket</th>
                <th className="px-4 py-3 font-medium">Stanje</th>
                <th className="px-4 py-3 font-medium">Obdobje do</th>
                <th className="px-4 py-3 font-medium">Sedeži</th>
                <th className="px-4 py-3 font-medium">ID Stripe</th>
                <th className="px-4 py-3 text-right font-medium">Dejanja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cp-border)]">
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-[var(--cp-surface-2)]">
                  <td className="px-4 py-3">
                    <div className="font-medium text-[var(--cp-text)]">
                      {row.user_email ?? row.user_id.slice(0, 14)}
                    </div>
                    <div className="text-[11px] text-[var(--cp-text-muted)]">
                      {row.billing_company_name ?? "Fizična oseba (B2C)"}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5 text-[var(--cp-text)]">
                      <span>{formatSkuLabelSl(row.sku)}</span>
                      {row.is_test_mode ? (
                        <span className="cp-badge cp-badge-warn">TEST</span>
                      ) : null}
                    </div>
                    {row.pending_sku ? (
                      <div className="text-[11px] text-[var(--cp-text-muted)]">
                        Sprememba: {formatSkuLabelSl(row.pending_sku)}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`cp-badge ${STATUS_BADGE[row.status]}`}>
                      {STATUS_LABEL[row.status]}
                    </span>
                    {row.cancel_at_period_end ? (
                      <div className="mt-1 text-[11px] text-[var(--cp-warn)]">
                        Preklic ob koncu obdobja
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 font-mono text-[var(--cp-text)]">
                    {formatDateSl(row.current_period_end)}
                  </td>
                  <td className="px-4 py-3 font-mono text-[var(--cp-text)]">
                    {row.seats_used} / {row.seats_limit}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px]">
                    {row.stripe_subscription_id ? (
                      <a
                        href={`https://dashboard.stripe.com/${row.is_test_mode ? "test/" : ""}subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[var(--cp-accent)] underline"
                      >
                        {row.stripe_subscription_id.slice(0, 14)}…
                      </a>
                    ) : (
                      <span className="text-[var(--cp-text-muted)]">
                        SEPA / lokalno
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {row.status === "active" || row.status === "trialing" ? (
                        <button
                          type="button"
                          onClick={() => openActionDrawer(row, "suspend")}
                          className="cp-btn-sm cp-btn-warn"
                        >
                          Ustavi
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openActionDrawer(row, "reactivate")}
                          className="cp-btn-sm cp-btn-success"
                        >
                          Aktiviraj
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openActionDrawer(row, "extend_period")}
                        className="cp-btn-sm cp-btn-secondary"
                      >
                        +Dni
                      </button>
                      <button
                        type="button"
                        onClick={() => openActionDrawer(row, "send_reminder")}
                        className="cp-btn-sm cp-btn-secondary"
                      >
                        Opomnik
                      </button>
                      {row.status !== "canceled" ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              openActionDrawer(row, "cancel_at_period_end")
                            }
                            className="cp-btn-sm cp-btn-ghost"
                          >
                            {row.cancel_at_period_end ? "Obdrži" : "Ob koncu"}
                          </button>
                          <button
                            type="button"
                            onClick={() => openActionDrawer(row, "cancel_now")}
                            className="cp-btn-sm cp-btn-danger"
                          >
                            Prekliči
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Upravljanje naročnine"
        subtitle={
          selected
            ? `${selected.user_email ?? selected.user_id} · ${formatSkuLabelSl(selected.sku)}`
            : undefined
        }
      >
        {selected ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="cp-card-muted space-y-1 p-3 text-xs">
              <div className="text-[var(--cp-text)]">
                Dejanje:{" "}
                <strong className="font-semibold">
                  {ACTION_LABELS_SL[actionKind]}
                </strong>
              </div>
              <div className="text-[var(--cp-text-muted)]">
                {selected.stripe_subscription_id && stripeConfigured
                  ? `Usklajevanje s Stripe (${selected.stripe_subscription_id}).`
                  : "Lokalni poseg (Stripe sinhronizacija ni na voljo za to naročnino)."}
              </div>
            </div>

            {actionKind === "extend_period" ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--cp-text)]">
                  Podaljšanje obdobja (št. dni)
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  required
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="cp-input w-full text-sm"
                />
              </div>
            ) : null}

            {actionKind === "send_reminder" ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--cp-text)]">
                  Dodatna opomba v e-pošti (neobvezno)
                </label>
                <textarea
                  rows={4}
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="Npr. Prosimo preverite kartico ali poravnajte SEPA predračun."
                  className="cp-input w-full text-sm"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--cp-text)]">
                  Razlog (revizijska sled)
                </label>
                <textarea
                  rows={3}
                  required={["suspend", "extend_period", "cancel_now"].includes(
                    actionKind
                  )}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Kratek opis razloga za poseg..."
                  className="cp-input w-full text-sm"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="cp-btn-sm cp-btn-secondary"
              >
                Prekliči
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={`cp-btn-sm ${
                  actionKind === "cancel_now"
                    ? "cp-btn-danger"
                    : actionKind === "suspend"
                      ? "cp-btn-warn"
                      : actionKind === "reactivate"
                        ? "cp-btn-success"
                        : "cp-btn-primary"
                }`}
              >
                {submitting ? "Shranjevanje..." : "Potrdi dejanje"}
              </button>
            </div>
          </form>
        ) : null}
      </Drawer>
    </div>
  )
}
