"use client"

import { useCallback, useEffect, useState } from "react"

import type { TenantRow } from "@/components/CommandCenterClient"
import { LegalizationRegimesPanel } from "@/components/LegalizationRegimesPanel"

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

interface BillingSnapshotSummary {
  legalName?: string
  taxId?: string | null
}

interface OrderRowItem {
  order_id: string
  tax_regime: string
  payment_method: string
  payment_state: string
  subscription_status?: string | null
  revolut_tx_id?: string | null
  paid_at?: string | null
  proforma_status?: string | null
  billing_company_id?: string | null
  billing_company_name?: string | null
  billing_company_tax_number?: string | null
  billing_snapshot_json?: BillingSnapshotSummary | null
  is_test_mode?: boolean
  created_at: string
  buyer_email?: string | null
  sku?: string | null
  unit_amount_cents?: number | string | null
  minimax_status?: string | null
  minimax_invoice_number?: string | null
}

interface CompanyRowItem {
  id: string
  legal_name: string
  tax_number: string | null
  is_vat_payer: boolean
  country_code: string
  status: string
  city: string | null
}

interface SubscriptionRowItem {
  id: string
  user_id: string
  sku: string
  status: string
  current_period_end: string | null
  cancel_at_period_end: boolean
  billing_company_id: string | null
  billing_company_name: string | null
  billing_company_tax_number: string | null
  is_test_mode: boolean
}

interface UmamiAnalyticsData {
  available: boolean
  windowDays: number
  visitors: number
  pageviews: number
  bounceRate: number
  topPages: { x: string; y: number }[]
  referrers: { x: string; y: number }[]
}

interface AccountingOutboxItem {
  id: string
  order_id: string
  idempotency_key: string
  invoice_number: string | null
  payment_method: string
  amount_eur: string | number
  sync_tier: string
  eor_code: string | null
  revolut_tx_id: string | null
  status: string
  attempts: number
  last_error: string | null
  created_at: string
}

interface AccountingData {
  items: AccountingOutboxItem[]
  counts: Record<string, number>
  nonVatClause: string
  sandboxMode: boolean
}

type ConsoleTab =
  | "orders"
  | "companies"
  | "contacts"
  | "accounting"
  | "opn_rules"
  | "analytics"
  | "commands"
  | "sql"
  | "services"

function formatEur(amount: number): string {
  return `${amount.toLocaleString("sl-SI", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`
}

function formatSlDate(iso: string | null | undefined): string {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso

  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`
}

const CONTACT_STATUS_LABELS: Record<ContactMessageItem["status"], string> = {
  new: "Novo",
  in_progress: "V obdelavi",
  resolved: "Rešeno",
  archived: "Arhivirano",
}

async function fetchInitialConsoleSnapshot() {
  const [ordersRes, companiesRes, contactsRes, analyticsRes] =
    await Promise.all([
      fetch("/api/ops/orders?include_test=false"),
      fetch("/api/ops/companies"),
      fetch("/api/ops/contacts?status=all&category=all"),
      fetch("/api/ops/analytics?range=30d"),
    ])

  const orders = ordersRes.ok
    ? ((await ordersRes.json()) as {
        orders?: OrderRowItem[]
        ytdEur?: number
        vatThresholdEur?: number
        alertPct?: number
        alertTriggered?: boolean
        criticalAlertTriggered?: boolean
      })
    : null

  const companies = companiesRes.ok
    ? ((await companiesRes.json()) as {
        companies?: CompanyRowItem[]
        subscriptions?: SubscriptionRowItem[]
      })
    : null

  const contacts = contactsRes.ok
    ? ((await contactsRes.json()) as {
        contacts?: ContactMessageItem[]
        unreadCount?: number
      })
    : null

  const analytics = analyticsRes.ok
    ? ((await analyticsRes.json()) as UmamiAnalyticsData)
    : null

  return { orders, companies, contacts, analytics }
}

function normalizeOrdersPayload(json: {
  orders?: OrderRowItem[]
  ytdEur?: number
  vatThresholdEur?: number
  alertPct?: number
  alertTriggered?: boolean
  criticalAlertTriggered?: boolean
}) {
  return {
    orders: json.orders ?? [],
    ytdEur: Number(json.ytdEur ?? 0),
    vatThresholdEur: Number(json.vatThresholdEur ?? 60_000),
    alertPct: Number(json.alertPct ?? 80),
    alertTriggered: Boolean(json.alertTriggered),
    criticalAlertTriggered: Boolean(json.criticalAlertTriggered),
  }
}

export function OpsConsolePanel({
  tenants = [],
  initialVisitors30d = 0,
  paymentMode = "test",
}: {
  tenants?: TenantRow[]
  initialVisitors30d?: number
  paymentMode?: "live" | "test"
}) {
  const [tab, setTab] = useState<ConsoleTab>("orders")
  const [advancedMenuOpen, setAdvancedMenuOpen] = useState(false)

  // Commands & SQL
  const [commands, setCommands] = useState<
    {
      id: string
      command_name: string
      actor_id: string
      status: string
      created_at: string
    }[]
  >([])
  const [commandName, setCommandName] = useState("price_version.publish")
  const [reason, setReason] = useState("")
  const [sqlQuery, setSqlQuery] = useState(
    "SELECT order_id, payment_method, payment_state, is_test_mode, created_at FROM ops.order_ext ORDER BY created_at DESC LIMIT 20"
  )
  const [sqlResult, setSqlResult] = useState<string>("")

  // Companies & 3-level billing
  const [companyQuery, setCompanyQuery] = useState("")
  const [companies, setCompanies] = useState<CompanyRowItem[]>([])
  const [subscriptions, setSubscriptions] = useState<SubscriptionRowItem[]>([])
  const [offerSku, setOfferSku] = useState("b2b_pro_monthly")
  const [offerUrl, setOfferUrl] = useState<string | null>(null)
  const [billingFeedback, setBillingFeedback] = useState<string | null>(null)

  // Orders & Sandbox toggle
  const [includeTestOrders, setIncludeTestOrders] = useState(false)
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [ordersData, setOrdersData] = useState<{
    orders: OrderRowItem[]
    ytdEur: number
    vatThresholdEur: number
    alertPct: number
    alertTriggered: boolean
    criticalAlertTriggered?: boolean
  }>({
    orders: [],
    ytdEur: 0,
    vatThresholdEur: 60_000,
    alertPct: 80,
    alertTriggered: false,
    criticalAlertTriggered: false,
  })
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(
    null
  )
  const [attachCompanyByOrder, setAttachCompanyByOrder] = useState<
    Record<string, string>
  >({})
  const [stornoOrderId, setStornoOrderId] = useState<string | null>(null)
  const [stornoReason, setStornoReason] = useState("")
  const [stornoNewCompanyId, setStornoNewCompanyId] = useState("")
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null)

  // Contacts
  const [contacts, setContacts] = useState<ContactMessageItem[]>([])
  const [unreadContactsCount, setUnreadContactsCount] = useState<number>(0)
  const [contactStatusFilter, setContactStatusFilter] = useState<string>("all")
  const [contactCategoryFilter, setContactCategoryFilter] =
    useState<string>("all")
  const [contactSearch, setContactSearch] = useState<string>("")
  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    null
  )
  const [contactNotesDraft, setContactNotesDraft] = useState<string>("")
  const [contactStatusDraft, setContactStatusDraft] =
    useState<ContactMessageItem["status"]>("new")
  const [savingContact, setSavingContact] = useState<boolean>(false)

  // Analytics & Accounting
  const [analyticsRange, setAnalyticsRange] = useState<"7d" | "30d">("30d")
  const [analyticsData, setAnalyticsData] = useState<UmamiAnalyticsData | null>(
    null
  )
  const [visitors30dKpi, setVisitors30dKpi] =
    useState<number>(initialVisitors30d)
  const [accountingData, setAccountingData] = useState<AccountingData | null>(
    null
  )
  const [eorInputs, setEorInputs] = useState<Record<string, string>>({})

  const loadOrders = useCallback(
    async (includeTest = includeTestOrders) => {
      const res = await fetch(
        `/api/ops/orders?include_test=${String(includeTest)}`
      )
      if (res.ok) {
        const json = (await res.json()) as {
          orders?: OrderRowItem[]
          ytdEur?: number
          vatThresholdEur?: number
          alertPct?: number
          alertTriggered?: boolean
          criticalAlertTriggered?: boolean
        }
        setOrdersData({
          orders: json.orders ?? [],
          ytdEur: Number(json.ytdEur ?? 0),
          vatThresholdEur: Number(json.vatThresholdEur ?? 60_000),
          alertPct: Number(json.alertPct ?? 80),
          alertTriggered: Boolean(json.alertTriggered),
          criticalAlertTriggered: Boolean(json.criticalAlertTriggered),
        })
      }
      setOrdersLoading(false)
    },
    [includeTestOrders]
  )

  const loadCompanies = useCallback(
    async (q = companyQuery, includeTest = includeTestOrders) => {
      const params = new URLSearchParams()
      if (q.trim()) params.set("q", q.trim())
      if (includeTest) params.set("include_test", "true")
      const res = await fetch(`/api/ops/companies?${params.toString()}`)
      if (res.ok) {
        const data = (await res.json()) as {
          companies?: CompanyRowItem[]
          subscriptions?: SubscriptionRowItem[]
        }
        setCompanies(data.companies ?? [])
        setSubscriptions(data.subscriptions ?? [])
      }
    },
    [companyQuery, includeTestOrders]
  )

  const loadCommands = useCallback(async () => {
    const res = await fetch("/api/ops/commands")
    if (res.ok) {
      const data = (await res.json()) as {
        commands?: {
          id: string
          command_name: string
          actor_id: string
          status: string
          created_at: string
        }[]
      }
      setCommands(data.commands ?? [])
    }
  }, [])

  const loadAnalytics = useCallback(async (range: "7d" | "30d" = "30d") => {
    const res = await fetch(`/api/ops/analytics?range=${range}`)
    if (res.ok) {
      const json = (await res.json()) as UmamiAnalyticsData
      setAnalyticsData(json)
      if (range === "30d") {
        setVisitors30dKpi(Number(json.visitors ?? 0))
      }
    }
  }, [])

  const loadAccounting = useCallback(async () => {
    const res = await fetch("/api/ops/accounting")
    if (res.ok) {
      setAccountingData((await res.json()) as AccountingData)
    }
  }, [])

  const loadContacts = useCallback(
    async (
      status = contactStatusFilter,
      category = contactCategoryFilter,
      q = contactSearch
    ) => {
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
    },
    [
      contactCategoryFilter,
      contactSearch,
      contactStatusFilter,
      selectedContactId,
    ]
  )

  useEffect(() => {
    let active = true
    const run = async () => {
      const res = await fetchInitialConsoleSnapshot()
      if (active) {
        if (res.orders) {
          setOrdersData(normalizeOrdersPayload(res.orders))
        }
        setOrdersLoading(false)

        if (res.companies) {
          setCompanies(res.companies.companies ?? [])
          setSubscriptions(res.companies.subscriptions ?? [])
        }

        if (res.contacts) {
          const list = res.contacts.contacts ?? []
          setContacts(list)
          setUnreadContactsCount(res.contacts.unreadCount ?? 0)
          if (list[0]) {
            setSelectedContactId(list[0].id)
            setContactNotesDraft(list[0].internal_notes ?? "")
            setContactStatusDraft(list[0].status)
          }
        }

        if (res.analytics) {
          setAnalyticsData(res.analytics)
          setVisitors30dKpi(res.analytics.visitors)
        }
      }
    }
    run()

    return () => {
      active = false
    }
  }, [])

  async function submitCommand() {
    const idempotencyKey = `ui:${commandName}:${String(Date.now())}`
    const res = await fetch("/api/ops/commands", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        commandName,
        idempotencyKey,
        reason: reason || undefined,
        payload: { source: "control-plane" },
      }),
    })
    if (res.ok) {
      setReason("")
      await loadCommands()
    }
  }

  async function confirmSepaOrder(orderId: string) {
    setConfirmingOrderId(orderId)
    setOrderFeedback(null)
    try {
      const res = await fetch("/api/ops/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "mark_bank_paid", orderId }),
      })
      if (res.ok) {
        setOrderFeedback("SEPA nakazilo na račun podjetja je potrjeno.")
        await loadOrders()
      }
    } finally {
      setConfirmingOrderId(null)
    }
  }

  async function attachBillingCompany(orderId: string) {
    const companyId = attachCompanyByOrder[orderId] || null
    setOrderFeedback(null)
    const res = await fetch("/api/ops/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "attach_billing",
        orderId,
        billingCompanyId: companyId,
      }),
    })
    const json = (await res.json()) as { error?: string }
    if (!res.ok) {
      setOrderFeedback(json.error ?? "Pripis podjetja ni uspel.")

      return
    }
    setOrderFeedback("Podatki podjetja za račun so posodobljeni.")
    await loadOrders()
  }

  async function submitStornoAndReissue() {
    if (!stornoOrderId || stornoReason.trim().length < 3) return
    setOrderFeedback(null)
    const res = await fetch("/api/ops/orders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "void_and_reissue",
        orderId: stornoOrderId,
        reason: stornoReason.trim(),
        newBillingCompanyId: stornoNewCompanyId || null,
      }),
    })
    const json = (await res.json()) as { error?: string }
    if (!res.ok) {
      setOrderFeedback(json.error ?? "Storno / Dobropis ni uspel.")

      return
    }
    setOrderFeedback(
      "Storno / Dobropis (copytocreditnote) in zahteva za ponovno izdajo sta zabeležena."
    )
    setStornoOrderId(null)
    setStornoReason("")
    setStornoNewCompanyId("")
    await loadOrders()
  }

  async function updateSubscriptionBilling(
    subscriptionId: string,
    billingCompanyId: string | null
  ) {
    setBillingFeedback(null)
    const res = await fetch("/api/ops/companies", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "subscription.set_billing_company",
        subscriptionId,
        billingCompanyId,
      }),
    })
    if (res.ok) {
      setBillingFeedback(
        "Podjetje za prihodnja podaljšanja naročnine je posodobljeno."
      )
      await loadCompanies()
    }
  }

  async function createOffer() {
    const res = await fetch("/api/ops/offers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sku: offerSku,
        paymentMethod: "bank_transfer",
      }),
    })
    if (res.ok) {
      const data = (await res.json()) as { offerPath: string }
      setOfferUrl(data.offerPath)
    }
  }

  async function retryAccounting(outboxId: string) {
    const res = await fetch("/api/ops/accounting", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "retry", outboxId }),
    })
    if (res.ok) {
      await loadAccounting()
    }
  }

  async function saveAccountingEor(outboxId: string) {
    const eorCode = eorInputs[outboxId]?.trim()
    if (!eorCode) return
    const res = await fetch("/api/ops/accounting", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "set_eor", outboxId, eorCode }),
    })
    if (res.ok) {
      await loadAccounting()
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

  const pendingSepaCount = ordersData.orders.filter(
    (o) =>
      o.payment_method === "bank_transfer" &&
      o.payment_state === "awaiting_bank_transfer"
  ).length
  const activeSubsCount = (
    subscriptions.length > 0
      ? subscriptions.filter((s) => s.status === "active")
      : ordersData.orders.filter((o) => o.subscription_status === "active")
  ).length
  const refundsCount = ordersData.orders.filter(
    (o) => o.payment_state === "refunded"
  ).length
  const ytdPct =
    ordersData.vatThresholdEur > 0
      ? Math.min(100, (ordersData.ytdEur / ordersData.vatThresholdEur) * 100)
      : 0

  const activeContact = contacts.find((c) => c.id === selectedContactId) ?? null

  const mainTabs: { id: ConsoleTab; label: string; badge?: number }[] = [
    { id: "orders", label: "Naročila & Računi", badge: pendingSepaCount },
    { id: "companies", label: "Podjetja & Stranke" },
    { id: "contacts", label: "Sporočila", badge: unreadContactsCount },
    { id: "accounting", label: "Računovodstvo (Minimax)" },
    { id: "opn_rules", label: "OPN & Zakonodaja" },
    { id: "analytics", label: "Analitika" },
  ]

  const selectTab = (next: ConsoleTab) => {
    setTab(next)
    setAdvancedMenuOpen(false)
    if (next === "orders") void loadOrders()
    if (next === "companies") void loadCompanies()
    if (next === "contacts") void loadContacts()
    if (next === "accounting") void loadAccounting()
    if (next === "analytics") void loadAnalytics(analyticsRange)
    if (next === "commands") void loadCommands()
  }

  return (
    <section className="mt-4 space-y-5">
      {/* 5 KPI Cards directly above the fold */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-4">
          <p className="text-[11px] font-medium text-[var(--gp-ink-muted)]">
            Naročila
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-[var(--gp-ink)]">
            {ordersLoading && ordersData.orders.length === 0
              ? "0"
              : ordersData.orders.length}
          </p>
          {pendingSepaCount > 0 ? (
            <p className="mt-1 font-mono text-[10px] text-amber-300">
              Čaka SEPA potrditev: {pendingSepaCount}
            </p>
          ) : (
            <p className="mt-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
              {includeTestOrders ? "Vključno s testnimi" : "Samo produkcija"}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-4">
          <p className="text-[11px] font-medium text-[var(--gp-ink-muted)]">
            Naročnine
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-[var(--gp-ink)]">
            {activeSubsCount}
          </p>
          <p className="mt-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            Aktivne B2B naročnine
          </p>
        </div>

        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-4">
          <p className="text-[11px] font-medium text-[var(--gp-ink-muted)]">
            Vračila
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-[var(--gp-ink)]">
            {refundsCount}
          </p>
          <p className="mt-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            Stornirani in dobropisi
          </p>
        </div>

        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-4">
          <p className="text-[11px] font-medium text-[var(--gp-ink-muted)]">
            Prihodki (YTD)
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-[var(--gp-ink)]">
            {formatEur(ordersData.ytdEur)}
          </p>
          <p
            className={`mt-1 font-mono text-[10px] ${
              ordersData.criticalAlertTriggered
                ? "text-red-400"
                : ordersData.alertTriggered
                  ? "text-amber-300"
                  : "text-[var(--gp-ink-muted)]"
            }`}
          >
            {ytdPct.toFixed(1).replace(".", ",")} % od 60.000,00 € (94. čl.
            ZDDV-1)
          </p>
        </div>

        <div className="col-span-2 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-4 lg:col-span-1">
          <p className="text-[11px] font-medium text-[var(--gp-ink-muted)]">
            Obiskovalci (30 dni)
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-[var(--gp-ink)]">
            {visitors30dKpi.toLocaleString("sl-SI")}
          </p>
          <p className="mt-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            Umami spletna analitika
          </p>
        </div>
      </div>

      {/* Main Console Container with 6 Consolidated Slovenian Tabs + Napredno dropdown */}
      <div className="rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gp-border)] pb-3">
          <div className="flex flex-wrap gap-1.5">
            {mainTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => selectTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                  tab === t.id
                    ? "bg-[var(--gp-accent)] font-semibold text-[var(--gp-accent-contrast)]"
                    : "bg-[var(--gp-bg)] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                }`}
              >
                <span>{t.label}</span>
                {t.badge && t.badge > 0 ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      tab === t.id
                        ? "bg-zinc-950/20 text-zinc-950"
                        : "bg-amber-500/20 text-amber-300"
                    }`}
                  >
                    {t.badge}
                  </span>
                ) : null}
              </button>
            ))}

            {/* Napredno dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setAdvancedMenuOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                  ["commands", "sql", "services"].includes(tab)
                    ? "bg-[var(--gp-accent)] font-semibold text-[var(--gp-accent-contrast)]"
                    : "bg-[var(--gp-bg)] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                }`}
              >
                Napredno ▾
              </button>
              {advancedMenuOpen ? (
                <div className="absolute right-0 z-30 mt-1.5 w-48 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-1.5 shadow-lg">
                  <button
                    type="button"
                    onClick={() => selectTab("commands")}
                    className="block w-full rounded-lg px-3 py-2 text-left font-mono text-xs text-[var(--gp-ink)] hover:bg-[var(--gp-bg)]"
                  >
                    Ukazi (Revizijska sled)
                  </button>
                  <button
                    type="button"
                    onClick={() => selectTab("sql")}
                    className="block w-full rounded-lg px-3 py-2 text-left font-mono text-xs text-[var(--gp-ink)] hover:bg-[var(--gp-bg)]"
                  >
                    SQL (Samo za branje)
                  </button>
                  <button
                    type="button"
                    onClick={() => selectTab("services")}
                    className="block w-full rounded-lg px-3 py-2 text-left font-mono text-xs text-[var(--gp-ink)] hover:bg-[var(--gp-bg)]"
                  >
                    Status storitev
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
            {paymentMode === "live" ? "Produkcija" : "Stripe Sandbox"}
          </span>
        </div>

        {/* TAB 1: Naročila & Računi */}
        {tab === "orders" ? (
          <div className="mt-4 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono">
              <div>
                <span>
                  Prihodki (YTD): {formatEur(ordersData.ytdEur)} /{" "}
                  {formatEur(ordersData.vatThresholdEur)} (94. člen ZDDV-1) ·
                  Opozorilo pri {ordersData.alertPct} %:{" "}
                </span>
                <span
                  className={
                    ordersData.alertTriggered
                      ? "font-semibold text-amber-300"
                      : "text-emerald-400"
                  }
                >
                  {ordersData.alertTriggered ? "SPROŽENO" : "V REDU"}
                </span>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--gp-ink-muted)]">
                <input
                  type="checkbox"
                  checked={includeTestOrders}
                  onChange={(e) => {
                    const next = e.target.checked
                    setIncludeTestOrders(next)
                    void loadOrders(next)
                  }}
                />
                <span>Prikaži testna naročila (Sandbox)</span>
              </label>
            </div>

            {orderFeedback ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-mono text-[11px] text-emerald-300">
                {orderFeedback}
              </div>
            ) : null}

            {stornoOrderId ? (
              <div className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-mono text-xs font-semibold text-amber-300">
                    Storno / Dobropis (copytocreditnote) in ponovna izdaja ·{" "}
                    {stornoOrderId.slice(0, 8)}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setStornoOrderId(null)}
                    className="font-mono text-[11px] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                  >
                    Prekliči
                  </button>
                </div>
                <p className="text-[11px] text-[var(--gp-ink-muted)]">
                  ZDDV-1 in ZDavPR prepovedujeta naknadno spreminjanje plačanih
                  in davčno potrjenih računov. Ta akcija bo zabeležila zahtevo
                  za dobropis in pripravila ponovno izdajo.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={stornoReason}
                    onChange={(e) => setStornoReason(e.target.value)}
                    placeholder="Obvezen razlog stornacije (npr. napačna davčna številka)"
                    className="rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs"
                  />
                  <select
                    value={stornoNewCompanyId}
                    onChange={(e) => setStornoNewCompanyId(e.target.value)}
                    className="rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-3 py-1.5 font-mono text-xs"
                  >
                    <option value="">
                      Ponovna izdaja brez spremembe podjetja
                    </option>
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.legal_name} ({c.tax_number ?? "brez DŠ"})
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={stornoReason.trim().length < 3}
                  onClick={() => void submitStornoAndReissue()}
                  className="rounded-lg bg-amber-500 px-3 py-1.5 font-mono text-xs font-semibold text-zinc-950 disabled:opacity-50"
                >
                  Potrdi storno in ponovno izdajo
                </button>
              </div>
            ) : null}

            {ordersData.orders.length === 0 ? (
              <p className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-[var(--gp-ink-muted)]">
                {ordersLoading
                  ? "Osvežujem seznam naročil..."
                  : "Ni zabeleženih naročil za izbrani filter."}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--gp-border)]">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="border-b border-[var(--gp-border)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]">
                    <tr>
                      <th className="px-3 py-2">ID / SI00</th>
                      <th className="px-3 py-2">Kupec &amp; Podjetje</th>
                      <th className="px-3 py-2">Paket</th>
                      <th className="px-3 py-2">Znesek</th>
                      <th className="px-3 py-2">Plačilo</th>
                      <th className="px-3 py-2">Stanje</th>
                      <th className="px-3 py-2">Minimax</th>
                      <th className="px-3 py-2">Dejanja</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--gp-border)]">
                    {ordersData.orders.map((ord) => {
                      const si00 = `SI00 ${ord.order_id.slice(0, 8).toUpperCase()}`
                      const amtEur = formatEur(
                        Number(ord.unit_amount_cents ?? 0) / 100
                      )
                      const awaitingSepa =
                        ord.payment_method === "bank_transfer" &&
                        ord.payment_state === "awaiting_bank_transfer"
                      const isPaid =
                        ord.paid_at !== null || ord.payment_state === "paid"
                      const billingLabel =
                        ord.billing_snapshot_json?.legalName ??
                        ord.billing_company_name ??
                        null

                      return (
                        <tr
                          key={ord.order_id}
                          className="hover:bg-[var(--gp-bg)]/50"
                        >
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1.5 text-[var(--gp-ink)]">
                              <span>{ord.order_id.slice(0, 8)}</span>
                              {ord.is_test_mode ? (
                                <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1 py-0.5 text-[9px] text-amber-300">
                                  SANDBOX
                                </span>
                              ) : null}
                            </div>
                            <div className="text-[10px] text-[var(--gp-ink-muted)]">
                              {si00} · {formatSlDate(ord.created_at)}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="text-[var(--gp-ink)]">
                              {ord.buyer_email ?? "—"}
                            </div>
                            {billingLabel ? (
                              <div className="text-[10px] text-[var(--gp-accent)]">
                                {billingLabel}
                                {ord.billing_company_tax_number
                                  ? ` (${ord.billing_company_tax_number})`
                                  : ""}
                              </div>
                            ) : (
                              <div className="text-[10px] text-[var(--gp-ink-muted)]">
                                Fizična oseba (B2C)
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[var(--gp-ink)]">
                            {ord.sku ?? "—"}
                          </td>
                          <td className="px-3 py-2 text-[var(--gp-ink)]">
                            {amtEur}
                          </td>
                          <td className="px-3 py-2 text-[var(--gp-ink-muted)]">
                            {ord.payment_method === "bank_transfer"
                              ? "SEPA nakazilo na račun podjetja"
                              : ord.payment_method}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] ${
                                ord.payment_state === "paid"
                                  ? "bg-emerald-950/60 text-emerald-300"
                                  : awaitingSepa
                                    ? "bg-amber-950/60 text-amber-300"
                                    : ord.payment_state === "refunded"
                                      ? "bg-red-950/60 text-red-300"
                                      : "bg-zinc-800 text-zinc-300"
                              }`}
                            >
                              {ord.payment_state}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-[var(--gp-ink-muted)]">
                            {ord.minimax_invoice_number ??
                              ord.minimax_status ??
                              "—"}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {awaitingSepa ? (
                                <button
                                  type="button"
                                  disabled={confirmingOrderId === ord.order_id}
                                  onClick={() =>
                                    void confirmSepaOrder(ord.order_id)
                                  }
                                  className="rounded bg-[var(--gp-accent)] px-2 py-1 text-[10px] font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent-strong)] disabled:opacity-50"
                                >
                                  {confirmingOrderId === ord.order_id
                                    ? "Potrjujem..."
                                    : "Potrdi SEPA plačilo"}
                                </button>
                              ) : null}

                              {!isPaid && companies.length > 0 ? (
                                <div className="flex items-center gap-1">
                                  <select
                                    value={
                                      attachCompanyByOrder[ord.order_id] ??
                                      ord.billing_company_id ??
                                      ""
                                    }
                                    onChange={(e) =>
                                      setAttachCompanyByOrder((prev) => ({
                                        ...prev,
                                        [ord.order_id]: e.target.value,
                                      }))
                                    }
                                    className="max-w-32 rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-1.5 py-1 text-[10px]"
                                  >
                                    <option value="">B2C (brez)</option>
                                    {companies.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.legal_name}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void attachBillingCompany(ord.order_id)
                                    }
                                    className="rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2 py-1 text-[10px] hover:border-[var(--gp-accent)]"
                                  >
                                    Pripni
                                  </button>
                                </div>
                              ) : null}

                              {isPaid && ord.payment_state !== "refunded" ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStornoOrderId(ord.order_id)
                                    setStornoReason("")
                                  }}
                                  className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300 hover:bg-amber-500/20"
                                >
                                  Storno / Dobropis
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 2: Podjetja & Stranke */}
        {tab === "companies" ? (
          <div className="mt-4 space-y-5 text-xs">
            <div className="flex gap-2">
              <input
                type="search"
                value={companyQuery}
                onChange={(e) => setCompanyQuery(e.target.value)}
                placeholder="Išči podjetje (naziv ali slovenska davčna številka)..."
                className="flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-2"
              />
              <button
                type="button"
                onClick={() => void loadCompanies()}
                className="rounded-lg bg-[var(--gp-accent)] px-4 py-2 font-mono font-semibold text-[var(--gp-accent-contrast)]"
              >
                Išči
              </button>
            </div>

            {billingFeedback ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-mono text-[11px] text-emerald-300">
                {billingFeedback}
              </div>
            ) : null}

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-2">
                <h3 className="font-mono text-[11px] font-semibold text-[var(--gp-ink-muted)] uppercase">
                  Shranjena podjetja ({companies.length})
                </h3>
                {companies.length === 0 ? (
                  <p className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-[var(--gp-ink-muted)]">
                    Ni najdenih podjetij.
                  </p>
                ) : (
                  <ul className="space-y-1.5 font-mono">
                    {companies.map((c) => (
                      <li
                        key={c.id}
                        className="flex items-center justify-between rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-2"
                      >
                        <div>
                          <div className="text-[var(--gp-ink)]">
                            {c.legal_name}
                          </div>
                          <div className="text-[10px] text-[var(--gp-ink-muted)]">
                            DŠ: {c.tax_number ?? "ni podatka"} ·{" "}
                            {c.city ?? "SI"}
                          </div>
                        </div>
                        <span className="rounded border border-[var(--gp-border)] px-2 py-0.5 text-[10px]">
                          {c.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="font-mono text-[11px] font-semibold text-[var(--gp-ink-muted)] uppercase">
                  Naročnine in privzeto podjetje za prihodnje račune
                </h3>
                {subscriptions.length === 0 ? (
                  <p className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-[var(--gp-ink-muted)]">
                    Ni aktivnih naročnin.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {subscriptions.map((sub) => (
                      <div
                        key={sub.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono text-[11px]"
                      >
                        <div>
                          <div className="text-[var(--gp-ink)]">
                            {sub.sku} · {sub.status}
                          </div>
                          <div className="text-[10px] text-[var(--gp-ink-muted)]">
                            Uporabnik: {sub.user_id.slice(0, 12)} · Podjetje:{" "}
                            {sub.billing_company_name ?? "B2C"}
                          </div>
                        </div>
                        <select
                          value={sub.billing_company_id ?? ""}
                          onChange={(e) =>
                            void updateSubscriptionBilling(
                              sub.id,
                              e.target.value || null
                            )
                          }
                          className="rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2 py-1 text-[11px]"
                        >
                          <option value="">Fizična oseba (B2C)</option>
                          {companies.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.legal_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--gp-border)] pt-4">
              <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
                B2B ponudba:
              </span>
              <select
                value={offerSku}
                onChange={(e) => setOfferSku(e.target.value)}
                className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono"
              >
                <option value="b2b_pro_monthly">b2b_pro_monthly</option>
                <option value="b2b_pro_plus_monthly">
                  b2b_pro_plus_monthly
                </option>
                <option value="b2b_studio_monthly">b2b_studio_monthly</option>
              </select>
              <button
                type="button"
                onClick={() => void createOffer()}
                className="rounded-lg bg-[var(--gp-accent)] px-3 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)]"
              >
                Ustvari B2B ponudbo (/ponudba/...)
              </button>
              {offerUrl ? (
                <span className="font-mono text-emerald-400">{offerUrl}</span>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* TAB 3: Sporočila */}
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
                className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono"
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
                className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono"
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
                placeholder="Iščite po imenu, e-pošti ali zadevi..."
                className="flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5"
              />
              <button
                type="button"
                onClick={() => void loadContacts()}
                className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono"
              >
                Osveži
              </button>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
                {contacts.length === 0 ? (
                  <p className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-[var(--gp-ink-muted)]">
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
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        selectedContactId === c.id
                          ? "border-[var(--gp-accent)] bg-[var(--gp-bg)]"
                          : "border-[var(--gp-border)] bg-[var(--gp-bg)]/60 hover:bg-[var(--gp-bg)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--gp-ink)]">
                          {c.full_name}
                        </span>
                        <span className="rounded border border-[var(--gp-border)] px-2 py-0.5 font-mono text-[10px]">
                          {CONTACT_STATUS_LABELS[c.status]}
                        </span>
                      </div>
                      <p className="mt-1 truncate font-medium text-[var(--gp-ink-muted)]">
                        {c.subject}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                        {c.email} · {c.category} · {formatSlDate(c.created_at)}
                      </p>
                    </button>
                  ))
                )}
              </div>

              {activeContact ? (
                <div className="space-y-3 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4">
                  <div className="flex items-start justify-between gap-2 border-b border-[var(--gp-border)] pb-2">
                    <div>
                      <h3 className="text-sm font-bold text-[var(--gp-ink)]">
                        {activeContact.subject}
                      </h3>
                      <p className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
                        {activeContact.full_name} &lt;{activeContact.email}&gt;
                        {activeContact.company_name
                          ? ` · ${activeContact.company_name}`
                          : ""}
                      </p>
                      {activeContact.ko_id && activeContact.parcel_number ? (
                        <p className="mt-0.5 font-mono text-[11px] text-[var(--gp-accent)]">
                          Parcela: k.o. {activeContact.ko_id} /{" "}
                          {activeContact.parcel_number}
                        </p>
                      ) : null}
                    </div>
                    <a
                      href={`mailto:${activeContact.email}?subject=${encodeURIComponent(`Re: ${activeContact.subject}`)}`}
                      className="shrink-0 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--gp-ink)]"
                    >
                      Odgovori
                    </a>
                  </div>

                  <p className="rounded-lg bg-[var(--gp-surface)] p-3 text-xs leading-relaxed whitespace-pre-wrap text-[var(--gp-ink)]">
                    {activeContact.message}
                  </p>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                        Status obdelave
                      </label>
                      <select
                        value={contactStatusDraft}
                        onChange={(e) =>
                          setContactStatusDraft(
                            e.target.value as ContactMessageItem["status"]
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
                      >
                        <option value="new">Novo</option>
                        <option value="in_progress">V obdelavi</option>
                        <option value="resolved">Rešeno</option>
                        <option value="archived">Arhivirano</option>
                      </select>
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        disabled={savingContact}
                        onClick={() => void saveContactUpdate(true)}
                        className="w-full rounded-lg bg-[var(--gp-accent)] px-3 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)] disabled:opacity-60"
                      >
                        {savingContact
                          ? "Shranjevanje..."
                          : "Shrani in označi odgovor"}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                      Interne opombe operaterja
                    </label>
                    <textarea
                      rows={3}
                      value={contactNotesDraft}
                      onChange={(e) => setContactNotesDraft(e.target.value)}
                      placeholder="Interni zapis obdelave..."
                      className="mt-1 w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-2 font-mono text-xs"
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)]/40 p-4 text-[var(--gp-ink-muted)]">
                  Izberite sporočilo na levi strani za ogled podrobnosti.
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* TAB 4: Računovodstvo (Minimax) */}
        {tab === "accounting" ? (
          <div className="mt-4 space-y-4 text-xs">
            {accountingData ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono">
                  <span>
                    Minimax čakalna vrsta (
                    {accountingData.sandboxMode ? "TESTNI NAČIN" : "PRODUKCIJA"}
                    ) · ECO-VIVO d.o.o. · {accountingData.nonVatClause}
                  </span>
                  <span className="text-[var(--gp-ink-muted)]">
                    Čakajoča: {accountingData.counts.pending ?? 0} · Brez EOR:{" "}
                    {accountingData.counts.awaiting_eor ?? 0} · Sinhronizirana:{" "}
                    {accountingData.counts.synced ?? 0}
                  </span>
                </div>
                <div className="overflow-x-auto rounded-xl border border-[var(--gp-border)]">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="border-b border-[var(--gp-border)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]">
                      <tr>
                        <th className="px-3 py-2">Naročilo</th>
                        <th className="px-3 py-2">Račun</th>
                        <th className="px-3 py-2">Način</th>
                        <th className="px-3 py-2">Znesek</th>
                        <th className="px-3 py-2">Stanje</th>
                        <th className="px-3 py-2">EOR / Ponovni poskus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--gp-border)]">
                      {accountingData.items.map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-2">
                            {item.order_id.slice(0, 8)}
                          </td>
                          <td className="px-3 py-2">
                            {item.invoice_number ?? "—"}
                          </td>
                          <td className="px-3 py-2">
                            {item.payment_method === "bank_transfer"
                              ? "SEPA nakazilo na račun podjetja"
                              : item.payment_method}
                          </td>
                          <td className="px-3 py-2">
                            {formatEur(Number(item.amount_eur))}
                          </td>
                          <td className="px-3 py-2">{item.status}</td>
                          <td className="px-3 py-2">
                            {item.status === "awaiting_eor" ? (
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  placeholder="EOR koda"
                                  value={eorInputs[item.id] ?? ""}
                                  onChange={(e) =>
                                    setEorInputs((prev) => ({
                                      ...prev,
                                      [item.id]: e.target.value,
                                    }))
                                  }
                                  className="w-28 rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2 py-1 text-[10px]"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    void saveAccountingEor(item.id)
                                  }
                                  className="rounded bg-[var(--gp-accent)] px-2 py-1 text-[10px] font-semibold text-[var(--gp-accent-contrast)]"
                                >
                                  Shrani EOR
                                </button>
                              </div>
                            ) : item.status === "failed" ||
                              item.status === "dead_letter" ? (
                              <button
                                type="button"
                                onClick={() => void retryAccounting(item.id)}
                                className="rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2 py-1 text-[10px]"
                              >
                                Ponovi
                              </button>
                            ) : (
                              <span className="text-[var(--gp-ink-muted)]">
                                {item.eor_code ?? "Potrjeno"}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="text-[var(--gp-ink-muted)]">
                Nalagam Minimax čakalno vrsto...
              </p>
            )}
          </div>
        ) : null}

        {/* TAB 5: OPN & Zakonodaja */}
        {tab === "opn_rules" ? (
          <div className="mt-4 space-y-8">
            <LegalizationRegimesPanel />
            <div className="border-t border-[var(--gp-border)] pt-6">
              <OpnRulesTabPanel />
            </div>
          </div>
        ) : null}

        {/* TAB 6: Analitika */}
        {tab === "analytics" ? (
          <div className="mt-4 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[var(--gp-ink-muted)]">
                Umami spletna analitika
              </span>
              <div className="flex gap-2">
                {(["7d", "30d"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setAnalyticsRange(r)
                      void loadAnalytics(r)
                    }}
                    className={`rounded-lg px-2.5 py-1 font-mono ${
                      analyticsRange === r
                        ? "bg-[var(--gp-accent)] font-semibold text-[var(--gp-accent-contrast)]"
                        : "bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]"
                    }`}
                  >
                    {r === "7d" ? "7 dni" : "30 dni"}
                  </button>
                ))}
              </div>
            </div>

            {analyticsData ? (
              <>
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                    <div className="text-[var(--gp-ink-muted)]">
                      Obiskovalci
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {analyticsData.visitors.toLocaleString("sl-SI")}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                    <div className="text-[var(--gp-ink-muted)]">
                      Ogledi strani
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {analyticsData.pageviews.toLocaleString("sl-SI")}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                    <div className="text-[var(--gp-ink-muted)]">
                      Odboj (Bounce)
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold">
                      {analyticsData.bounceRate} %
                    </div>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                    <div className="mb-2 font-mono text-[var(--gp-ink-muted)]">
                      Najbolj obiskane strani
                    </div>
                    {analyticsData.topPages.length === 0 ? (
                      <p className="text-[var(--gp-ink-muted)]">Ni podatkov.</p>
                    ) : (
                      <ul className="space-y-1 font-mono text-[11px]">
                        {analyticsData.topPages.map((p) => (
                          <li key={p.x} className="flex justify-between gap-2">
                            <span className="truncate">{p.x}</span>
                            <span className="text-[var(--gp-ink-muted)]">
                              {p.y}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                    <div className="mb-2 font-mono text-[var(--gp-ink-muted)]">
                      Viri prometa
                    </div>
                    {analyticsData.referrers.length === 0 ? (
                      <p className="text-[var(--gp-ink-muted)]">Ni podatkov.</p>
                    ) : (
                      <ul className="space-y-1 font-mono text-[11px]">
                        {analyticsData.referrers.map((r) => (
                          <li key={r.x} className="flex justify-between gap-2">
                            <span className="truncate">{r.x}</span>
                            <span className="text-[var(--gp-ink-muted)]">
                              {r.y}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <p className="text-[var(--gp-ink-muted)]">
                Nalagam Umami analitiko...
              </p>
            )}
          </div>
        ) : null}

        {/* NAPREDNO: Ukazi */}
        {tab === "commands" ? (
          <div className="mt-4 space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              <select
                value={commandName}
                onChange={(e) => setCommandName(e.target.value)}
                className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono"
              >
                <option value="price_version.publish">
                  Objava cenika (price_version.publish)
                </option>
                <option value="order.mark_bank_paid">
                  Potrditev SEPA plačila (order.mark_bank_paid)
                </option>
                <option value="invoice.void_and_credit">
                  Storno / Dobropis (invoice.void_and_credit)
                </option>
                <option value="tax_regime.switch">
                  Preklop davčnega režima (tax_regime.switch)
                </option>
                <option value="cadastre.regime.upsert">
                  Posodobitev režima legalizacije (cadastre.regime.upsert)
                </option>
              </select>
              <input
                type="text"
                placeholder="Obvezen razlog operaterja"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5"
              />
              <button
                type="button"
                onClick={() => void submitCommand()}
                className="rounded-lg bg-[var(--gp-accent)] px-4 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)]"
              >
                Izvedi ukaz
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono text-[11px]">
              {commands.length === 0 ? (
                <p className="text-[var(--gp-ink-muted)]">
                  Ni zabeleženih ukazov.
                </p>
              ) : (
                commands.map((cmd) => (
                  <div
                    key={cmd.id}
                    className="flex justify-between border-b border-[var(--gp-border)] py-1.5 last:border-b-0"
                  >
                    <span>
                      {cmd.command_name} ({cmd.status})
                    </span>
                    <span className="text-[var(--gp-ink-muted)]">
                      {cmd.actor_id} · {formatSlDate(cmd.created_at)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}

        {/* NAPREDNO: SQL */}
        {tab === "sql" ? (
          <div className="mt-4 space-y-3 text-xs">
            <textarea
              rows={3}
              value={sqlQuery}
              onChange={(e) => setSqlQuery(e.target.value)}
              className="w-full rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono"
            />
            <button
              type="button"
              onClick={() => void runReadOnlySql()}
              className="rounded-lg bg-[var(--gp-accent)] px-4 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)]"
            >
              Zaženi poizvedbo SELECT (omejitev 5 s / 1000 vrstic)
            </button>
            {sqlResult ? (
              <pre className="overflow-x-auto rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono text-[11px]">
                {sqlResult}
              </pre>
            ) : null}
          </div>
        ) : null}

        {/* NAPREDNO: Status storitev */}
        {tab === "services" ? (
          <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--gp-border)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--gp-border)] bg-[var(--gp-bg)] text-[11px] text-[var(--gp-ink-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Storitev</th>
                  <th className="px-4 py-2.5 font-medium">Segment</th>
                  <th className="px-4 py-2.5 font-medium">Način</th>
                  <th className="px-4 py-2.5 font-medium">Moduli</th>
                  <th className="px-4 py-2.5 font-medium">Stanje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gp-border)]">
                {tenants.map((tenant) => (
                  <tr key={tenant.brandId}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--gp-ink)]">
                        {tenant.displayName}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
                        {tenant.brandId} · {tenant.tier}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--gp-ink-muted)]">
                      {tenant.segment}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                      {tenant.entitlementMode}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {tenant.effectiveModules.map((mod) => (
                          <span
                            key={mod}
                            className="rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2 py-0.5 font-mono text-[10px]"
                          >
                            {mod}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-400">
                        {tenant.healthStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {/* Bottom Zadnje aktivnosti summary feed */}
      <div className="border-t border-[var(--gp-border)] pt-4">
        <h3 className="text-xs font-semibold tracking-wide text-[var(--gp-ink-muted)] uppercase">
          Zadnje aktivnosti
        </h3>
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          {ordersData.orders.slice(0, 4).map((o) => (
            <div
              key={o.order_id}
              className="flex items-center justify-between rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] px-3 py-2 font-mono text-[11px]"
            >
              <span className="truncate text-[var(--gp-ink)]">
                Naročilo {o.order_id.slice(0, 8)} ·{" "}
                {o.sku ??
                  (o.payment_method === "bank_transfer"
                    ? "SEPA nakazilo na račun podjetja"
                    : o.payment_method)}
              </span>
              <span className="text-[var(--gp-ink-muted)]">
                {o.payment_state}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Mobile bottom navigation bar (<= 5 items) */}
      <nav
        aria-label="Mobilna navigacija nadzorne plošče"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[var(--gp-border)] bg-[var(--gp-nav-bg)] py-2 text-center font-mono text-[10px] backdrop-blur md:hidden"
      >
        <button
          type="button"
          onClick={() => selectTab("orders")}
          className={
            tab === "orders"
              ? "text-[var(--gp-accent)]"
              : "text-[var(--gp-ink-muted)]"
          }
        >
          Naročila
        </button>
        <button
          type="button"
          onClick={() => selectTab("companies")}
          className={
            tab === "companies"
              ? "text-[var(--gp-accent)]"
              : "text-[var(--gp-ink-muted)]"
          }
        >
          Podjetja
        </button>
        <button
          type="button"
          onClick={() => selectTab("contacts")}
          className={
            tab === "contacts"
              ? "text-[var(--gp-accent)]"
              : "text-[var(--gp-ink-muted)]"
          }
        >
          Sporočila
        </button>
        <button
          type="button"
          onClick={() => selectTab("opn_rules")}
          className={
            tab === "opn_rules"
              ? "text-[var(--gp-accent)]"
              : "text-[var(--gp-ink-muted)]"
          }
        >
          Zakonodaja
        </button>
        <button
          type="button"
          onClick={() => selectTab("analytics")}
          className={
            tab === "analytics"
              ? "text-[var(--gp-accent)]"
              : "text-[var(--gp-ink-muted)]"
          }
        >
          Analitika
        </button>
      </nav>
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
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono">
        <span>
          Zanesljivost OPN pravil (A/B/C/D): A: {evidenceDist.A} %, B:{" "}
          {evidenceDist.B} %, C: {evidenceDist.C} %, D: {evidenceDist.D} % ·
          Mestne občine z globinskim OPN: {coverageRows.length}
        </span>
        <button
          type="button"
          onClick={() => void refreshTelemetry()}
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1"
        >
          Osveži telemetrijo
        </button>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <input
          value={ruleId}
          onChange={(e) => setRuleId(e.target.value)}
          placeholder="Šifra pravila (npr. LJU-SS-FZ-01)"
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
        />
        <input
          value={municipalityId}
          onChange={(e) => setMunicipalityId(e.target.value)}
          placeholder="Občina"
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
        />
        <input
          value={eupCode}
          onChange={(e) => setEupCode(e.target.value)}
          placeholder="Oznaka EUP"
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
        />
        <input
          value={nrpCode}
          onChange={(e) => setNrpCode(e.target.value)}
          placeholder="Oznaka NRP"
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
        />
        <input
          value={parameter}
          onChange={(e) => setParameter(e.target.value)}
          placeholder="Parameter (npr. FZ_MAX)"
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
        />
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Vrednost"
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
        />
        <input
          value={sourceAct}
          onChange={(e) => setSourceAct(e.target.value)}
          placeholder="Predpis (vir)"
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
        />
        <input
          value={citationLocator}
          onChange={(e) => setCitationLocator(e.target.value)}
          placeholder="Člen / odstavek"
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
        />
        <select
          value={confidence}
          onChange={(e) =>
            setConfidence(
              e.target.value as
                | "verbatim"
                | "derived"
                | "curated"
                | "unverified"
            )
          }
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono"
        >
          <option value="verbatim">Dobesedno (verbatim)</option>
          <option value="derived">Izpeljano (derived)</option>
          <option value="curated">Urejeno (curated)</option>
          <option value="unverified">Nepreverjeno (unverified)</option>
        </select>
      </div>

      <button
        type="button"
        onClick={() => void publishRule()}
        className="rounded-lg bg-[var(--gp-accent)] px-4 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)]"
      >
        Objavi pravilo OPN (opn_rule.publish)
      </button>

      {statusMsg ? (
        <pre className="overflow-x-auto rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono text-[11px]">
          {statusMsg}
        </pre>
      ) : null}
    </div>
  )
}
