"use client"

import { useState } from "react"

export function OpsConsolePanel() {
  const [tab, setTab] = useState<"commands" | "companies" | "orders" | "sql">(
    "commands"
  )
  const [commandName, setCommandName] = useState("company.verify")
  const [reason, setReason] = useState("")
  const [confirmDestructive, setConfirmDestructive] = useState("")
  const [commandOutput, setCommandOutput] = useState<string | null>(null)

  const [companyQuery, setCompanyQuery] = useState("")
  const [companies, setCompanies] = useState<
    {
      id: string
      legal_name: string
      tax_number: string | null
      status: string
    }[]
  >([])
  const [offerSku, setOfferSku] = useState("b2b_studio_monthly")
  const [offerUrl, setOfferUrl] = useState<string | null>(null)

  const [ordersData, setOrdersData] = useState<null | {
    ytdEur: number
    vatThresholdEur: number
    alertPct: number
    alertTriggered: boolean
    orders: {
      order_id: string
      payment_method: string
      payment_state: string
    }[]
  }>(null)

  const [sqlQuery, setSqlQuery] = useState("SELECT key, value FROM ops.policy")
  const [sqlResult, setSqlResult] = useState<string | null>(null)

  const isDestructive = [
    "order.refund",
    "invoice.void_and_credit",
    "tax_regime.switch",
  ].includes(commandName)

  async function runCommand() {
    if (isDestructive && confirmDestructive !== commandName) {
      setCommandOutput(`Type "${commandName}" to confirm execution.`)

      return
    }
    const idempotencyKey = `ui-${commandName}-${String(Date.now())}`
    const res = await fetch("/api/ops/commands", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        commandName,
        idempotencyKey,
        reason,
        payload: {},
      }),
    })
    setCommandOutput(await res.text())
  }

  async function searchCompanies() {
    const res = await fetch(
      `/api/ops/companies?q=${encodeURIComponent(companyQuery)}`
    )
    if (res.ok) {
      const data = (await res.json()) as {
        companies?: {
          id: string
          legal_name: string
          tax_number: string | null
          status: string
        }[]
      }
      setCompanies(data.companies ?? [])
    }
  }

  async function createOffer() {
    const res = await fetch("/api/ops/offers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sku: offerSku, quantity: 1 }),
    })
    if (res.ok) {
      const data = (await res.json()) as { offerUrl?: string }
      setOfferUrl(data.offerUrl ?? null)
    }
  }

  async function loadOrders() {
    const res = await fetch("/api/ops/orders")
    if (res.ok) {
      setOrdersData(await res.json())
    }
  }

  async function runReadOnlySql() {
    const res = await fetch("/api/ops/sql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sql: sqlQuery }),
    })
    setSqlResult(await res.text())
  }

  return (
    <section className="mx-auto mt-6 max-w-6xl rounded-xl border border-white/[0.08] bg-[#131519] p-5 text-zinc-100">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-zinc-100 uppercase">
            geopodatki.si · mod-ops Operator Console
          </h2>
          <p className="font-mono text-xs text-zinc-400">
            ops.* / pricing.* · Single Write Path (ADR-0002)
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          {(["commands", "companies", "orders", "sql"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTab(t)
                if (t === "orders") void loadOrders()
              }}
              className={`rounded-md px-3 py-1.5 font-mono ${
                tab === t
                  ? "bg-orange-500 text-zinc-950"
                  : "bg-zinc-800 text-zinc-300"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {tab === "commands" ? (
        <div className="mt-4 space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={commandName}
              onChange={(e) => {
                setCommandName(e.target.value)
              }}
              className="rounded border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono"
            >
              <option value="company.verify">company.verify</option>
              <option value="order.mark_bank_paid">order.mark_bank_paid</option>
              <option value="opn_rule.publish">opn_rule.publish</option>
              <option value="order.refund">order.refund (approval)</option>
              <option value="invoice.void_and_credit">
                invoice.void_and_credit (approval)
              </option>
              <option value="tax_regime.switch">
                tax_regime.switch (approval)
              </option>
            </select>
            <input
              type="text"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
              }}
              placeholder="Mandatory reason (solo-safe approval)"
              className="rounded border border-zinc-700 bg-zinc-900 px-3 py-2"
            />
            {isDestructive ? (
              <input
                type="text"
                value={confirmDestructive}
                onChange={(e) => {
                  setConfirmDestructive(e.target.value)
                }}
                placeholder={`Type ${commandName} to confirm`}
                className="rounded border border-red-500/60 bg-zinc-900 px-3 py-2 font-mono"
              />
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              void runCommand()
            }}
            className="rounded bg-orange-500 px-4 py-1.5 font-mono font-semibold text-zinc-950"
          >
            Execute Command
          </button>
          {commandOutput ? (
            <pre className="overflow-x-auto rounded bg-zinc-950 p-3 font-mono text-[11px] text-zinc-300">
              {commandOutput}
            </pre>
          ) : null}
        </div>
      ) : null}

      {tab === "companies" ? (
        <div className="mt-4 space-y-4 text-xs">
          <div className="flex gap-2">
            <input
              type="search"
              value={companyQuery}
              onChange={(e) => {
                setCompanyQuery(e.target.value)
              }}
              placeholder="Search ops.company (trigram / SI tax_number)"
              className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-3 py-2"
            />
            <button
              type="button"
              onClick={() => {
                void searchCompanies()
              }}
              className="rounded bg-zinc-700 px-4 py-2 font-mono"
            >
              Search
            </button>
          </div>
          <ul className="space-y-1 font-mono">
            {companies.map((c) => (
              <li
                key={c.id}
                className="flex justify-between rounded bg-zinc-900 px-3 py-2"
              >
                <span>
                  {c.legal_name} ({c.tax_number ?? "no tax"})
                </span>
                <span>{c.status}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-3">
            <select
              value={offerSku}
              onChange={(e) => {
                setOfferSku(e.target.value)
              }}
              className="rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono"
            >
              <option value="b2b_pro_monthly">b2b_pro_monthly</option>
              <option value="b2b_pro_plus_monthly">b2b_pro_plus_monthly</option>
              <option value="b2b_studio_monthly">b2b_studio_monthly</option>
            </select>
            <button
              type="button"
              onClick={() => {
                void createOffer()
              }}
              className="rounded bg-orange-500 px-3 py-1.5 font-mono font-semibold text-zinc-950"
            >
              Create /ponudba/[token]
            </button>
            {offerUrl ? (
              <span className="font-mono text-emerald-400">{offerUrl}</span>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === "orders" ? (
        <div className="mt-4 space-y-3 text-xs">
          {ordersData ? (
            <div className="rounded bg-zinc-900 p-3 font-mono">
              YTD Revenue: {ordersData.ytdEur.toFixed(2)} € /{" "}
              {ordersData.vatThresholdEur} € (preveriti pri računovodji) · Alert
              at {ordersData.alertPct}%:{" "}
              {ordersData.alertTriggered ? "TRIGGERED" : "OK"}
            </div>
          ) : (
            <p className="text-zinc-400">Loading orders...</p>
          )}
        </div>
      ) : null}

      {tab === "sql" ? (
        <div className="mt-4 space-y-3 text-xs">
          <textarea
            rows={3}
            value={sqlQuery}
            onChange={(e) => {
              setSqlQuery(e.target.value)
            }}
            className="w-full rounded border border-zinc-700 bg-zinc-900 p-3 font-mono"
          />
          <button
            type="button"
            onClick={() => {
              void runReadOnlySql()
            }}
            className="rounded bg-orange-500 px-4 py-1.5 font-mono font-semibold text-zinc-950"
          >
            Run Read-Only SELECT (5s / 1000 cap)
          </button>
          {sqlResult ? (
            <pre className="overflow-x-auto rounded bg-zinc-950 p-3 font-mono text-[11px] text-zinc-300">
              {sqlResult}
            </pre>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
