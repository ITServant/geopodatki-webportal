"use client"

import { useEffect, useState } from "react"

interface ContactMessageItem {
  id: string
  category: string
  status: "new" | "in_progress" | "resolved" | "archived"
  full_name: string
  email: string
  phone: string | null
  company_name: string | null
  subject: string
  message: string
  ko_id: number | null
  parcel_number: string | null
  source_path: string | null
  assigned_to: string | null
  internal_notes: string | null
  replied_at: string | null
  created_at: string
  updated_at: string
}

export function OpsConsolePanel() {
  const [tab, setTab] = useState<
    "commands" | "companies" | "orders" | "contacts" | "opn_rules" | "sql"
  >("commands")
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

  const [contacts, setContacts] = useState<ContactMessageItem[]>([])
  const [unreadContactsCount, setUnreadContactsCount] = useState(0)
  const [contactStatusFilter, setContactStatusFilter] = useState("all")
  const [contactCategoryFilter, setContactCategoryFilter] = useState("all")
  const [contactSearch, setContactSearch] = useState("")
  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    null
  )
  const [contactNotesDraft, setContactNotesDraft] = useState("")
  const [contactStatusDraft, setContactStatusDraft] =
    useState<ContactMessageItem["status"]>("new")
  const [savingContact, setSavingContact] = useState(false)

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

  async function loadContacts(
    status = contactStatusFilter,
    category = contactCategoryFilter,
    q = contactSearch
  ) {
    const params = new URLSearchParams()
    if (status) params.set("status", status)
    if (category) params.set("category", category)
    if (q.trim()) params.set("q", q.trim())

    const res = await fetch(`/api/ops/contacts?${params.toString()}`)
    if (res.ok) {
      const data = (await res.json()) as {
        contacts?: ContactMessageItem[]
        unreadCount?: number
      }
      const list = data.contacts ?? []
      setContacts(list)
      setUnreadContactsCount(data.unreadCount ?? 0)
      if (list.length > 0 && list.every((c) => c.id !== selectedContactId)) {
        const first = list[0]
        if (first) {
          setSelectedContactId(first.id)
          setContactNotesDraft(first.internal_notes ?? "")
          setContactStatusDraft(first.status)
        }
      }
    }
  }

  async function saveContactUpdate(markReplied = false) {
    if (!selectedContactId) return
    setSavingContact(true)
    try {
      const res = await fetch("/api/ops/contacts", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: selectedContactId,
          status: contactStatusDraft,
          internalNotes: contactNotesDraft,
          markReplied,
        }),
      })
      if (res.ok) {
        await loadContacts()
      }
    } finally {
      setSavingContact(false)
    }
  }

  useEffect(() => {
    let active = true
    async function fetchInitialContacts() {
      try {
        const res = await fetch("/api/ops/contacts?status=all&category=all")
        if (!res.ok || !active) return
        const data = (await res.json()) as {
          contacts?: ContactMessageItem[]
          unreadCount?: number
        }
        if (active) {
          const list = data.contacts ?? []
          setContacts(list)
          setUnreadContactsCount(data.unreadCount ?? 0)
          const first = list[0]
          if (first) {
            setSelectedContactId(first.id)
            setContactNotesDraft(first.internal_notes ?? "")
            setContactStatusDraft(first.status)
          }
        }
      } catch {
        // Ignore network errors on initial load
      }
    }
    void fetchInitialContacts()

    return () => {
      active = false
    }
  }, [])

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
        <div className="flex flex-wrap gap-2 text-xs">
          {(
            [
              "commands",
              "companies",
              "orders",
              "contacts",
              "opn_rules",
              "sql",
            ] as const
          ).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTab(t)
                if (t === "orders") void loadOrders()
                if (t === "contacts") void loadContacts()
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-mono ${
                tab === t
                  ? "bg-orange-500 text-zinc-950"
                  : "bg-zinc-800 text-zinc-300"
              }`}
            >
              <span>
                {t === "opn_rules"
                  ? "OPN Pravila"
                  : t === "contacts"
                    ? "Sporočila"
                    : t}
              </span>
              {t === "contacts" && unreadContactsCount > 0 ? (
                <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {unreadContactsCount}
                </span>
              ) : null}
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

      {tab === "contacts" ? (
        <div className="mt-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={contactStatusFilter}
              onChange={(e) => {
                const v = e.target.value
                setContactStatusFilter(v)
                void loadContacts(v, contactCategoryFilter, contactSearch)
              }}
              className="rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono"
            >
              <option value="all">Vsi statusi</option>
              <option value="new">Novo</option>
              <option value="in_progress">V obdelavi</option>
              <option value="resolved">Rešeno</option>
              <option value="archived">Arhivirano</option>
            </select>
            <select
              value={contactCategoryFilter}
              onChange={(e) => {
                const v = e.target.value
                setContactCategoryFilter(v)
                void loadContacts(contactStatusFilter, v, contactSearch)
              }}
              className="rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono"
            >
              <option value="all">Vse kategorije</option>
              <option value="splosno">Splošno</option>
              <option value="narocilo">Naročilo</option>
              <option value="b2b_ponudba">B2B ponudba</option>
              <option value="podatki_opn">Podatki / OPN</option>
              <option value="pravno_gdpr">Pravno / GDPR</option>
              <option value="tehnicno">Tehnično</option>
            </select>
            <input
              type="search"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Išči po imenu, e-pošti, zadevi..."
              className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5"
            />
            <button
              type="button"
              onClick={() => void loadContacts()}
              className="rounded bg-zinc-700 px-3 py-1.5 font-mono"
            >
              Osveži
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
              {contacts.length === 0 ? (
                <p className="rounded bg-zinc-900 p-4 text-zinc-400">
                  Ni sporočil za izbrani filter.
                </p>
              ) : (
                contacts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedContactId(c.id)
                      setContactStatusDraft(c.status)
                      setContactNotesDraft(c.internal_notes ?? "")
                    }}
                    className={`w-full rounded border p-3 text-left transition ${
                      selectedContactId === c.id
                        ? "border-orange-500 bg-zinc-900"
                        : "border-white/[0.06] bg-zinc-900/60 hover:bg-zinc-900"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-100">
                        {c.full_name}
                      </span>
                      <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[10px] uppercase">
                        {c.status}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-medium text-zinc-300">
                      {c.subject}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
                      {c.email} · {c.category}
                    </p>
                  </button>
                ))
              )}
            </div>

            {(() => {
              const active = contacts.find((c) => c.id === selectedContactId)
              if (!active) {
                return (
                  <div className="rounded border border-white/[0.06] bg-zinc-900/40 p-4 text-zinc-400">
                    Izberite sporočilo na levi za podrobnosti.
                  </div>
                )
              }

              return (
                <div className="space-y-3 rounded border border-white/[0.08] bg-zinc-900 p-4">
                  <div className="flex items-start justify-between gap-2 border-b border-white/[0.08] pb-2">
                    <div>
                      <h3 className="text-sm font-bold text-zinc-100">
                        {active.subject}
                      </h3>
                      <p className="font-mono text-[11px] text-zinc-400">
                        {active.full_name} &lt;{active.email}&gt;
                        {active.phone ? ` · ${active.phone}` : ""}
                        {active.company_name ? ` · ${active.company_name}` : ""}
                      </p>
                      {active.ko_id && active.parcel_number ? (
                        <p className="mt-0.5 font-mono text-[11px] text-orange-400">
                          Parcela: k.o. {active.ko_id} / {active.parcel_number}
                        </p>
                      ) : null}
                    </div>
                    <a
                      href={`mailto:${active.email}?subject=${encodeURIComponent(`Re: ${active.subject}`)}`}
                      className="shrink-0 rounded bg-zinc-800 px-2.5 py-1 font-mono text-[11px] text-zinc-200 hover:bg-zinc-700"
                    >
                      Odgovori
                    </a>
                  </div>

                  <p className="rounded bg-zinc-950 p-3 text-xs leading-relaxed whitespace-pre-wrap text-zinc-200">
                    {active.message}
                  </p>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="block font-mono text-[11px] text-zinc-400">
                        Status
                      </label>
                      <select
                        value={contactStatusDraft}
                        onChange={(e) =>
                          setContactStatusDraft(
                            e.target.value as ContactMessageItem["status"]
                          )
                        }
                        className="mt-1 w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono"
                      >
                        <option value="new">new</option>
                        <option value="in_progress">in_progress</option>
                        <option value="resolved">resolved</option>
                        <option value="archived">archived</option>
                      </select>
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        disabled={savingContact}
                        onClick={() => void saveContactUpdate(true)}
                        className="w-full rounded bg-orange-500 px-3 py-1.5 font-mono font-semibold text-zinc-950 disabled:opacity-60"
                      >
                        {savingContact
                          ? "Shranjevanje..."
                          : "Shrani in označi odgovor"}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block font-mono text-[11px] text-zinc-400">
                      Interne opombe operaterja
                    </label>
                    <textarea
                      rows={3}
                      value={contactNotesDraft}
                      onChange={(e) => setContactNotesDraft(e.target.value)}
                      placeholder="Interni zapis obdelave..."
                      className="mt-1 w-full rounded border border-zinc-700 bg-zinc-950 p-2 font-mono text-xs"
                    />
                  </div>
                </div>
              )
            })()}
          </div>
        </div>
      ) : null}

      {tab === "opn_rules" ? <OpnRulesTabPanel /> : null}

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

function OpnRulesTabPanel() {
  const [ruleId, setRuleId] = useState("LJU-SS-FZ-01")
  const [municipalityId, setMunicipalityId] = useState("Ljubljana")
  const [eupCode, setEupCode] = useState("EUP-VI-04")
  const [nrpCode, setNrpCode] = useState("SS")
  const [parameter, setParameter] = useState("FZ_MAX")
  const [value, setValue] = useState("0.40")
  const [sourceAct, setSourceAct] = useState("OPN MOL")
  const [citationLocator, setCitationLocator] = useState("42. člen")
  const [confidence, setConfidence] = useState<
    "verbatim" | "derived" | "curated" | "unverified"
  >("curated")
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [evidenceDist, setEvidenceDist] = useState({
    A: 0,
    B: 0,
    C: 0,
    D: 0,
  })
  const [coverageRows, setCoverageRows] = useState<
    {
      municipality_code: string
      municipality_name: string
      eup_zones_count: number
      articles_count: number
    }[]
  >([])

  async function publishRule() {
    const res = await fetch("/api/ops/opn-rules", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ruleId,
        municipalityId,
        eupCode,
        nrpCode,
        parameter,
        value,
        sourceAct,
        citationLocator,
        confidence,
      }),
    })
    setStatusMsg(await res.text())
  }

  async function refreshTelemetry() {
    const res = await fetch("/api/ops/opn-rules")
    if (res.ok) {
      const data = (await res.json()) as {
        evidenceDistributionPct?: { A: number; B: number; C: number; D: number }
        coverageByMunicipality?: {
          municipality_code: string
          municipality_name: string
          eup_zones_count: number
          articles_count: number
        }[]
      }
      if (data.evidenceDistributionPct) {
        setEvidenceDist(data.evidenceDistributionPct)
      }
      if (data.coverageByMunicipality) {
        setCoverageRows(data.coverageByMunicipality)
      }
    }
  }

  return (
    <div className="mt-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-zinc-900 p-3 font-mono">
        <span>
          Zanesljivost OPN pravil (A/B/C/D): A: {evidenceDist.A}%, B:{" "}
          {evidenceDist.B}%, C: {evidenceDist.C}%, D: {evidenceDist.D}% · Mestne
          občine z globinskim OPN: {coverageRows.length}
        </span>
        <button
          type="button"
          onClick={() => {
            void refreshTelemetry()
          }}
          className="rounded bg-zinc-800 px-2.5 py-1 text-zinc-200"
        >
          Osveži telemetrijo
        </button>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <input
          value={ruleId}
          onChange={(e) => {
            setRuleId(e.target.value)
          }}
          placeholder="rule_id"
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
        />
        <input
          value={municipalityId}
          onChange={(e) => {
            setMunicipalityId(e.target.value)
          }}
          placeholder="municipality_id"
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
        />
        <input
          value={eupCode}
          onChange={(e) => {
            setEupCode(e.target.value)
          }}
          placeholder="eup_code"
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
        />
        <input
          value={nrpCode}
          onChange={(e) => {
            setNrpCode(e.target.value)
          }}
          placeholder="nrp_code"
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
        />
        <input
          value={parameter}
          onChange={(e) => {
            setParameter(e.target.value)
          }}
          placeholder="parameter"
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
        />
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
          }}
          placeholder="value"
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
        />
        <input
          value={sourceAct}
          onChange={(e) => {
            setSourceAct(e.target.value)
          }}
          placeholder="source_act"
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
        />
        <input
          value={citationLocator}
          onChange={(e) => {
            setCitationLocator(e.target.value)
          }}
          placeholder="citation_locator"
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
        />
        <select
          value={confidence}
          onChange={(e) => {
            setConfidence(
              e.target.value as
                | "verbatim"
                | "derived"
                | "curated"
                | "unverified"
            )
          }}
          className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono"
        >
          <option value="verbatim">verbatim</option>
          <option value="derived">derived</option>
          <option value="curated">curated</option>
          <option value="unverified">unverified</option>
        </select>
      </div>

      <button
        type="button"
        onClick={() => {
          void publishRule()
        }}
        className="rounded bg-orange-500 px-4 py-1.5 font-mono font-semibold text-zinc-950"
      >
        Publish OPN Rule (opn_rule.publish)
      </button>

      {statusMsg ? (
        <pre className="overflow-x-auto rounded bg-zinc-950 p-3 font-mono text-[11px] text-zinc-300">
          {statusMsg}
        </pre>
      ) : null}
    </div>
  )
}
