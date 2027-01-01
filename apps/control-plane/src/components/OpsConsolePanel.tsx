"use client"

import { useCallback, useEffect, useState } from "react"

import { AdminHeader, type OpsModeFilter } from "@/components/AdminHeader"
import { ApiKeysPanel } from "@/components/ApiKeysPanel"
import {
  CodelistsOverviewCard,
  useCodelistsOverview,
} from "@/components/CodelistsOverviewCard"
import {
  type AlertRow,
  CommandCenterClient,
  type TenantRow,
} from "@/components/CommandCenterClient"
import { CreditPacksPanel } from "@/components/CreditPacksPanel"
import { CronQueuePanel } from "@/components/CronQueuePanel"
import { DatasetsReadinessCard } from "@/components/DatasetsReadinessCard"
import { Drawer } from "@/components/Drawer"
import { Gz1cAlertsPanel } from "@/components/Gz1cAlertsPanel"
import { LegalizationRegimesPanel } from "@/components/LegalizationRegimesPanel"
import { LicensesPanel } from "@/components/LicensesPanel"
import { SubscriptionsPanel } from "@/components/SubscriptionsPanel"
import { ToastBanner, type ToastMessage } from "@/components/Toast"
import {
  formatDateSl,
  formatDateTimeSl,
  formatEurSl,
  formatOrderStatusSl,
  formatPaymentMethodSl,
  formatSkuLabelSl,
} from "@/lib/sl-formatters"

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
  credit_note_job_status?: string | null
  credit_note_attempts?: number | null
  credit_note_max_attempts?: number | null
  credit_note_last_error?: string | null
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
  seats_limit?: number
  seats_used?: number
}

interface UmamiAnalyticsData {
  available: boolean
  missingToken?: boolean
  windowDays: number
  visitors: number
  pageviews: number
  visits?: number
  bounceRate: number
  avgVisitDurationSec?: number
  activeVisitors?: number
  pageviews7d?: number
  pageviews30d?: number
  visitors30d?: number
  visits30d?: number
  topPages: { x: string; y: number }[]
  referrers: { x: string; y: number }[]
  languages?: { x: string; y: number }[]
  events?: { x: string; y: number }[]
  devices?: { x: string; y: number }[]
  browsers?: { x: string; y: number }[]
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
  is_test_mode?: boolean
  minimax_external_id?: string | null
  minimax_org_id?: string | null
  document_stage?: string | null
  last_http_status?: number | null
  last_attempt_at?: string | null
  created_at: string
}

interface AccountingData {
  items: AccountingOutboxItem[]
  totalCount?: number
  limit?: number
  offset?: number
  counts: Record<string, number>
  nonVatClause: string
  sandboxMode: boolean
}

interface OrderSummaryCounters {
  paidProdCount: number
  pendingSepaCount: number
  refundedCount: number
  activeSubsCount: number
  pastDueSubsCount: number
}

function getStatusPillClass(status: string | null | undefined): string {
  const key = (status ?? "").trim().toLowerCase()
  if (key === "paid" || key === "synced") {
    return "cp-badge cp-badge-ok"
  }
  if (key === "draft_created") {
    return "cp-badge cp-badge-info"
  }
  if (key === "pending" || key === "awaiting_bank_transfer") {
    return "cp-badge cp-badge-warn"
  }
  if (key === "awaiting_eor") {
    return "cp-badge cp-badge-warn"
  }
  if (key === "failed" || key === "dead_letter") {
    return "cp-badge cp-badge-err"
  }
  if (["refunded", "voided", "storno", "dismissed"].includes(key)) {
    return "cp-badge cp-badge-purple"
  }

  return "cp-badge"
}

function formatStatusPillLabel(status: string | null | undefined): string {
  const key = (status ?? "").trim().toLowerCase()
  if (key === "draft_created") return "Osnutek"
  if (key === "pending") return "V vrsti"
  if (key === "awaiting_bank_transfer") return "Čaka SEPA"
  if (key === "awaiting_eor") return "Čaka EOR"
  if (key === "failed") return "Napaka"
  if (key === "dead_letter") return "Neuspešno"
  if (key === "synced") return "Sinhronizirano"
  if (key === "paid") return "Plačano"
  if (key === "refunded") return "Vračilo / Dobropis"
  if (key === "dismissed") return "Opuščeno"

  return formatOrderStatusSl(status)
}

type ConsoleTab =
  | "overview"
  | "orders"
  | "companies"
  | "licenses"
  | "promo_codes"
  | "accounting"
  | "contacts"
  | "users"
  | "api_keys"
  | "emails"
  | "datasets"
  | "legislation"
  | "opn_rules"
  | "analytics"
  | "cron_queue"
  | "commands"
  | "sql"
  | "services"

const SQL_PRESETS: { label: string; sql: string }[] = [
  {
    label: "Mesečna API poraba",
    sql: `SELECT scope_key, period_ym, requests_used, updated_at
FROM ops.api_key_usage_monthly
ORDER BY requests_used DESC
LIMIT 50`,
  },
  {
    label: "Neuspešni Minimax vnosi",
    sql: `SELECT id, order_id, invoice_number, status, attempts, is_test_mode, last_error, created_at
FROM ops.accounting_outbox
WHERE status IN ('failed', 'dead_letter', 'awaiting_eor')
ORDER BY created_at DESC
LIMIT 50`,
  },
  {
    label: "Plačana naročila brez e-pošte",
    sql: `SELECT order_id, payment_method, payment_state, is_test_mode, paid_at, created_at
FROM ops.order_ext
WHERE payment_state = 'paid'
  AND COALESCE(TRIM(acquisition->>'buyerEmail'), '') = ''
ORDER BY created_at DESC
LIMIT 50`,
  },
  {
    label: "Aktivne licence po meri",
    sql: `SELECT l.id, c.legal_name, c.tax_number, l.status, l.annual_period_start, l.annual_period_end,
       l.seats_cap, l.monthly_reports_cap, l.monthly_api_req_cap, l.purchase_order_ref
FROM ops.org_institutional_license l
JOIN ops.company c ON c.id = l.company_id
WHERE l.status = 'active'
ORDER BY l.annual_period_end ASC
LIMIT 50`,
  },
  {
    label: "Zadnje napake job_queue",
    sql: `SELECT id, queue, dedupe_key, attempts, max_attempts, last_error, run_at, created_at
FROM core.job_queue
WHERE last_error IS NOT NULL
ORDER BY created_at DESC
LIMIT 50`,
  },
  {
    label: "Posnetki registrov",
    sql: `SELECT dataset_key, source, as_of, cadence_days, row_count, updated_at
FROM cadastre.dataset_snapshot
ORDER BY dataset_key ASC
LIMIT 50`,
  },
]

const formatEur = formatEurSl
const formatSlDate = formatDateSl

const CONTACT_STATUS_LABELS: Record<ContactMessageItem["status"], string> = {
  new: "Novo",
  in_progress: "V obdelavi",
  resolved: "Rešeno",
  archived: "Arhivirano",
}

async function fetchInitialConsoleSnapshot() {
  const [ordersRes, companiesRes, contactsRes, analyticsRes, accountingRes] =
    await Promise.all([
      fetch("/api/ops/orders?mode=live&include_test=false&limit=50"),
      fetch("/api/ops/companies"),
      fetch("/api/ops/contacts?status=all&category=all"),
      fetch("/api/ops/analytics?range=30d"),
      fetch("/api/ops/accounting?mode=live&limit=50"),
    ])

  const orders = ordersRes.ok
    ? ((await ordersRes.json()) as {
        orders?: OrderRowItem[]
        totalCount?: number
        summary?: OrderSummaryCounters
        prodSummary?: OrderSummaryCounters
        testSummary?: OrderSummaryCounters
        scopedSummary?: OrderSummaryCounters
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

  const accounting = accountingRes.ok
    ? ((await accountingRes.json()) as AccountingData)
    : null

  return { orders, companies, contacts, analytics, accounting }
}

function normalizeOrdersPayload(json: {
  orders?: OrderRowItem[]
  totalCount?: number
  summary?: OrderSummaryCounters
  prodSummary?: OrderSummaryCounters
  testSummary?: OrderSummaryCounters
  scopedSummary?: OrderSummaryCounters
  ytdEur?: number
  vatThresholdEur?: number
  alertPct?: number
  alertTriggered?: boolean
  criticalAlertTriggered?: boolean
}) {
  return {
    orders: json.orders ?? [],
    totalCount: Number(json.totalCount ?? json.orders?.length ?? 0),
    summary: json.summary,
    prodSummary: json.prodSummary,
    testSummary: json.testSummary,
    scopedSummary: json.scopedSummary,
    ytdEur: Number(json.ytdEur ?? 0),
    vatThresholdEur: Number(json.vatThresholdEur ?? 60_000),
    alertPct: Number(json.alertPct ?? 80),
    alertTriggered: Boolean(json.alertTriggered),
    criticalAlertTriggered: Boolean(json.criticalAlertTriggered),
  }
}

export function OpsConsolePanel({
  tenants = [],
  alerts = [],
  initialVisitors30d = 0,
  paymentMode = "test",
  umamiBaseUrl = "https://stats.sluga.me",
}: {
  tenants?: TenantRow[]
  alerts?: AlertRow[]
  initialVisitors30d?: number
  paymentMode?: "live" | "test"
  umamiBaseUrl?: string
}) {
  const [tab, setTab] = useState<ConsoleTab>("overview")
  const [companiesSubTab, setCompaniesSubTab] = useState<
    "companies" | "subscriptions" | "credit_packs" | "licenses"
  >("companies")
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [globalMode, setGlobalMode] = useState<OpsModeFilter>("live")
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [deadLetterJobsCount, setDeadLetterJobsCount] = useState(0)
  const [unreviewedRegimesCount, setUnreviewedRegimesCount] = useState(0)

  const pushToast = useCallback((tone: "ok" | "err", text: string) => {
    setToast({ id: Date.now(), tone, text })
  }, [])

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
  const [selectedOfferCompany, setSelectedOfferCompany] =
    useState<CompanyRowItem | null>(null)
  const [subscriptions, setSubscriptions] = useState<SubscriptionRowItem[]>([])
  const [offerSku, setOfferSku] = useState("b2b_pro_monthly")
  const [offerRecipientEmail, setOfferRecipientEmail] = useState("")
  const [offerSendEmail, setOfferSendEmail] = useState(false)
  const [offerUrl, setOfferUrl] = useState<string | null>(null)
  const [offerWarning, setOfferWarning] = useState<string | null>(null)
  const [billingFeedback, setBillingFeedback] = useState<string | null>(null)
  const [replyModalOpen, setReplyModalOpen] = useState(false)
  const [replySubject, setReplySubject] = useState("")
  const [replyBody, setReplyBody] = useState("")
  const [sendingReply, setSendingReply] = useState(false)
  const [replyFeedback, setReplyFeedback] = useState<string | null>(null)

  // Orders & Sandbox toggle
  const [includeTestOrders, setIncludeTestOrders] = useState(false)
  const [ordersMode, setOrdersMode] = useState<OpsModeFilter>("live")
  const [ordersSearch, setOrdersSearch] = useState("")
  const [ordersStatusFilter, setOrdersStatusFilter] = useState("all")
  const [ordersPaymentFilter, setOrdersPaymentFilter] = useState("all")
  const [ordersOffset, setOrdersOffset] = useState(0)
  const ORDERS_PAGE_LIMIT = 50
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [ordersData, setOrdersData] = useState<{
    orders: OrderRowItem[]
    totalCount?: number
    summary?: OrderSummaryCounters
    prodSummary?: OrderSummaryCounters
    testSummary?: OrderSummaryCounters
    scopedSummary?: OrderSummaryCounters
    ytdEur: number
    vatThresholdEur: number
    alertPct: number
    alertTriggered: boolean
    criticalAlertTriggered?: boolean
  }>({
    orders: [],
    totalCount: 0,
    ytdEur: 0,
    vatThresholdEur: 60_000,
    alertPct: 80,
    alertTriggered: false,
    criticalAlertTriggered: false,
  })
  const [sepaConfirmOrder, setSepaConfirmOrder] = useState<null | {
    orderId: string
    reference: string
    amountCents: number
    bankNote: string
  }>(null)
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
  const { data: codelistsData, refresh: refreshCodelists } =
    useCodelistsOverview()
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
  const [accountingRefreshing, setAccountingRefreshing] = useState(false)
  const [accountingMode, setAccountingMode] = useState<OpsModeFilter>("live")
  const [accountingSearch, setAccountingSearch] = useState("")
  const [accountingStatusFilter, setAccountingStatusFilter] = useState("all")
  const [accountingPaymentFilter, setAccountingPaymentFilter] = useState("all")
  const [accountingOffset, setAccountingOffset] = useState(0)
  const ACCOUNTING_PAGE_LIMIT = 50
  const [eorInputs, setEorInputs] = useState<Record<string, string>>({})

  const loadOrders = useCallback(
    async (opts?: {
      mode?: "live" | "test" | "all"
      search?: string
      status?: string
      paymentMethod?: string
      offset?: number
      includeTest?: boolean
    }) => {
      const effectiveMode =
        opts?.mode ??
        (opts?.includeTest !== undefined
          ? opts.includeTest
            ? "all"
            : "live"
          : ordersMode)
      const effectiveSearch = opts?.search ?? ordersSearch
      const effectiveStatus = opts?.status ?? ordersStatusFilter
      const effectivePayment = opts?.paymentMethod ?? ordersPaymentFilter
      const effectiveOffset = opts?.offset ?? ordersOffset

      const params = new URLSearchParams()
      params.set("mode", effectiveMode)
      params.set("include_test", String(effectiveMode !== "live"))
      params.set("limit", String(ORDERS_PAGE_LIMIT))
      params.set("offset", String(effectiveOffset))
      if (effectiveSearch.trim()) params.set("search", effectiveSearch.trim())
      if (effectiveStatus !== "all") params.set("status", effectiveStatus)
      if (effectivePayment !== "all") {
        params.set("paymentMethod", effectivePayment)
      }

      const res = await fetch(`/api/ops/orders?${params.toString()}`)
      if (res.ok) {
        const json = (await res.json()) as {
          orders?: OrderRowItem[]
          totalCount?: number
          summary?: OrderSummaryCounters
          prodSummary?: OrderSummaryCounters
          testSummary?: OrderSummaryCounters
          scopedSummary?: OrderSummaryCounters
          ytdEur?: number
          vatThresholdEur?: number
          alertPct?: number
          alertTriggered?: boolean
          criticalAlertTriggered?: boolean
        }
        setOrdersData(normalizeOrdersPayload(json))
      }
      setOrdersLoading(false)
    },
    [
      ordersMode,
      ordersSearch,
      ordersStatusFilter,
      ordersPaymentFilter,
      ordersOffset,
    ]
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

  const loadAccounting = useCallback(
    async (opts?: {
      mode?: "live" | "test" | "all"
      search?: string
      status?: string
      paymentMethod?: string
      offset?: number
    }) => {
      setAccountingRefreshing(true)
      try {
        const effectiveMode = opts?.mode ?? accountingMode
        const effectiveSearch = opts?.search ?? accountingSearch
        const effectiveStatus = opts?.status ?? accountingStatusFilter
        const effectivePayment = opts?.paymentMethod ?? accountingPaymentFilter
        const effectiveOffset = opts?.offset ?? accountingOffset

        const params = new URLSearchParams()
        params.set("mode", effectiveMode)
        params.set("limit", String(ACCOUNTING_PAGE_LIMIT))
        params.set("offset", String(effectiveOffset))
        if (effectiveSearch.trim()) params.set("search", effectiveSearch.trim())
        if (effectiveStatus !== "all") params.set("status", effectiveStatus)
        if (effectivePayment !== "all") {
          params.set("paymentMethod", effectivePayment)
        }

        const res = await fetch(`/api/ops/accounting?${params.toString()}`)
        if (res.ok) {
          setAccountingData((await res.json()) as AccountingData)
        }
      } finally {
        setAccountingRefreshing(false)
      }
    },
    [
      accountingMode,
      accountingSearch,
      accountingStatusFilter,
      accountingPaymentFilter,
      accountingOffset,
    ]
  )

  const hasPendingAccountingRows =
    accountingData?.items.some((item) => item.status === "pending") ?? false

  useEffect(() => {
    if (tab !== "accounting" || !hasPendingAccountingRows) return
    const timer = setInterval(() => {
      void loadAccounting()
    }, 30_000)

    return () => {
      clearInterval(timer)
    }
  }, [tab, hasPendingAccountingRows, loadAccounting])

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

        if (res.accounting) {
          setAccountingData(res.accounting)
        }
      }
    }
    run()

    void (async () => {
      try {
        const [cronRes, regRes] = await Promise.all([
          fetch("/api/ops/cron?status=dead_letter", { cache: "no-store" }),
          fetch("/api/ops/regimes", { cache: "no-store" }),
        ])
        if (!active) return
        if (cronRes.ok) {
          const cj = (await cronRes.json()) as {
            summary?: { deadLetter?: number; retrying?: number }
          }
          setDeadLetterJobsCount(
            Number(cj.summary?.deadLetter ?? 0) +
              Number(cj.summary?.retrying ?? 0)
          )
        }
        if (regRes.ok) {
          const rj = (await regRes.json()) as { unreviewedCount?: number }
          setUnreviewedRegimesCount(Number(rj.unreviewedCount ?? 0))
        }
      } catch {
        // Non-fatal sidebar badge fetch
      }
    })()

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

  async function markOrderPaid(
    orderId: string,
    expectedAmountCents: number,
    bankReference: string
  ) {
    const cleanRef = bankReference.trim()
    if (!cleanRef) return

    setConfirmingOrderId(orderId)
    setOrderFeedback(null)
    try {
      const res = await fetch("/api/ops/orders", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          orderId,
          action: "mark_paid",
          expectedAmountCents,
          bankReference: cleanRef,
        }),
      })
      if (res.ok) {
        const msg = "SEPA plačilo je potrjeno in račun je v čakalni vrsti."
        setOrderFeedback(msg)
        pushToast("ok", msg)
        setSepaConfirmOrder(null)
        await loadOrders()
        await loadAccounting()
      } else {
        let errMessage = "Naročila ni bilo mogoče označiti."
        try {
          const err = (await res.json()) as { error?: string }
          if (err.error) errMessage = err.error
        } catch {
          // Ignore non-JSON error body
        }
        setOrderFeedback(errMessage)
        pushToast("err", errMessage)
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
      const err = json.error ?? "Pripis podjetja ni uspel."
      setOrderFeedback(err)
      pushToast("err", err)

      return
    }
    const okMsg = "Podatki podjetja za račun so posodobljeni."
    setOrderFeedback(okMsg)
    pushToast("ok", okMsg)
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
      const err = json.error ?? "Storno / Dobropis ni uspel."
      setOrderFeedback(err)
      pushToast("err", err)

      return
    }
    const okMsg =
      "Storno / Dobropis (copytocreditnote) in zahteva za ponovno izdajo sta zabeležena."
    setOrderFeedback(okMsg)
    pushToast("ok", okMsg)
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
    setOfferWarning(null)
    setOfferUrl(null)
    if (!selectedOfferCompany) {
      setOfferWarning("Najprej poiščite in izberite podjetje iz registra.")

      return
    }
    const isFurs = selectedOfferCompany.id.startsWith("furs:")
    const cleanRecipient = offerRecipientEmail.trim()
    const shouldSendEmail = offerSendEmail && Boolean(cleanRecipient)
    const res = await fetch("/api/ops/offers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        companyId: isFurs ? null : selectedOfferCompany.id,
        fursTaxId: isFurs
          ? selectedOfferCompany.id.replace(/^furs:/, "")
          : null,
        sku: offerSku,
        recipientEmail: shouldSendEmail ? cleanRecipient : null,
        sendEmail: shouldSendEmail,
      }),
    })
    if (res.ok) {
      const data = (await res.json()) as {
        offerUrl?: string
        offerPath?: string
        emailSent?: boolean
        emailError?: string | null
      }
      setOfferUrl(data.offerUrl ?? data.offerPath ?? null)
      const emailNote = data.emailSent
        ? " in poslana po e-pošti."
        : data.emailError
          ? ` (e-pošta ni bila poslana: ${data.emailError})`
          : "."
      setBillingFeedback(
        `B2B ponudba za ${selectedOfferCompany.legal_name} je ustvarjena${emailNote}`
      )
    } else {
      let errMessage = "Ponudbe ni bilo mogoče ustvariti. Poskusite znova."
      try {
        const errData = (await res.json()) as { error?: string }
        if (errData.error) errMessage = errData.error
      } catch {
        // Ignore non-JSON error body
      }
      setOfferWarning(errMessage)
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

  async function dismissAccounting(outboxId: string) {
    if (
      !window.confirm(
        "Ali res želite opustiti to računovodsko postavko? Tega dejanja ni mogoče razveljaviti."
      )
    ) {
      return
    }
    const res = await fetch("/api/ops/accounting", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "dismiss",
        outboxId,
        note: "Opuščeno prek nadzorniške konzole",
      }),
    })
    if (res.ok) {
      await loadAccounting()
    }
  }

  async function sendDirectContactReply() {
    if (!activeContact) return
    if (!replySubject.trim() || !replyBody.trim()) {
      setReplyFeedback("Vnesite zadevo in vsebino odgovora.")

      return
    }
    setSendingReply(true)
    setReplyFeedback(null)
    try {
      const res = await fetch("/api/ops/contacts/reply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contactId: activeContact.id,
          subject: replySubject.trim(),
          body: replyBody.trim(),
        }),
      })
      let data: { error?: string; emailSent?: boolean } = {}
      try {
        data = (await res.json()) as { error?: string; emailSent?: boolean }
      } catch {
        data = {}
      }
      if (!res.ok) {
        setReplyFeedback(data.error ?? "Pošiljanje odgovora ni uspelo.")

        return
      }
      setReplyModalOpen(false)
      setReplyBody("")
      setReplyFeedback(
        data.emailSent
          ? "Odgovor je bil uspešno poslan stranki."
          : "Odgovor je bil zabeležen (RESEND_API_KEY ni nastavljen)."
      )
      await loadContacts(
        contactStatusFilter,
        contactCategoryFilter,
        contactSearch
      )
    } catch {
      setReplyFeedback("Omrežna napaka pri pošiljanju odgovora.")
    } finally {
      setSendingReply(false)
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

  const visibleOrders =
    globalMode === "live"
      ? ordersData.orders.filter((o) => !o.is_test_mode)
      : globalMode === "test"
        ? ordersData.orders.filter((o) => o.is_test_mode)
        : ordersData.orders

  const activeSummary =
    globalMode === "live"
      ? (ordersData.prodSummary ?? ordersData.scopedSummary)
      : globalMode === "test"
        ? (ordersData.testSummary ?? ordersData.scopedSummary)
        : (ordersData.summary ?? ordersData.scopedSummary)

  const paidProdOrdersCount =
    activeSummary?.paidProdCount ??
    visibleOrders.filter((o) => o.payment_state === "paid").length
  const pendingSepaCount =
    activeSummary?.pendingSepaCount ??
    visibleOrders.filter(
      (o) =>
        o.payment_method === "bank_transfer" &&
        o.payment_state === "awaiting_bank_transfer"
    ).length
  const visibleSubscriptions =
    globalMode === "live"
      ? subscriptions.filter((s) => !s.is_test_mode)
      : globalMode === "test"
        ? subscriptions.filter((s) => s.is_test_mode)
        : subscriptions
  const activeSubsCount = (
    visibleSubscriptions.length > 0
      ? visibleSubscriptions.filter((s) => s.status === "active")
      : visibleOrders.filter((o) => o.subscription_status === "active")
  ).length
  const pastDueSubsCount =
    visibleSubscriptions.length > 0
      ? visibleSubscriptions.filter((s) => s.status === "past_due").length
      : (activeSummary?.pastDueSubsCount ?? 0)
  const refundsCount =
    activeSummary?.refundedCount ??
    visibleOrders.filter((o) => o.payment_state === "refunded").length
  const accountingAttentionCount =
    (accountingData?.counts.failed ?? 0) +
    (accountingData?.counts.dead_letter ?? 0) +
    (accountingData?.counts.awaiting_eor ?? 0)
  const totalActionable =
    pendingSepaCount +
    unreadContactsCount +
    accountingAttentionCount +
    deadLetterJobsCount +
    unreviewedRegimesCount

  useEffect(() => {
    const baseTitle = "Nadzorna plošča | admin.geopodatki.si"
    document.title =
      totalActionable > 0 ? `(${totalActionable}) ${baseTitle}` : baseTitle

    return () => {
      document.title = baseTitle
    }
  }, [totalActionable])
  const nowDate = new Date()
  const currentYear = nowDate.getFullYear()
  const ytdPct =
    ordersData.vatThresholdEur > 0
      ? Math.min(100, (ordersData.ytdEur / ordersData.vatThresholdEur) * 100)
      : 0

  const activeContact = contacts.find((c) => c.id === selectedContactId) ?? null

  const handleGlobalModeChange = (nextMode: OpsModeFilter) => {
    setGlobalMode(nextMode)
    setOrdersMode(nextMode)
    setAccountingMode(nextMode)
    setIncludeTestOrders(nextMode !== "live")
    setOrdersOffset(0)
    setAccountingOffset(0)
    void loadOrders({ mode: nextMode, offset: 0 })
    void loadAccounting({ mode: nextMode, offset: 0 })
    void loadCompanies(companyQuery, nextMode !== "live")
  }

  interface NavItem {
    id: ConsoleTab
    label: string
    shortLabel: string
    badge?: number
    badgeTone?: "warn" | "err"
  }

  const navGroups: { title: string; items: NavItem[] }[] = [
    {
      title: "Pregled",
      items: [{ id: "overview", label: "Nadzorna plošča", shortLabel: "NP" }],
    },
    {
      title: "Poslovanje",
      items: [
        {
          id: "orders",
          label: "Naročila in računi",
          shortLabel: "NR",
          badge: pendingSepaCount,
          badgeTone: "warn",
        },
        {
          id: "companies",
          label: "Podjetja in licence",
          shortLabel: "PL",
        },
        {
          id: "promo_codes",
          label: "Promocijske kode",
          shortLabel: "PK",
        },
        {
          id: "accounting",
          label: "Računovodstvo (Minimax)",
          shortLabel: "MM",
          badge: accountingAttentionCount,
          badgeTone: "err",
        },
      ],
    },
    {
      title: "Stranke in API",
      items: [
        {
          id: "contacts",
          label: "Sporočila (CRM)",
          shortLabel: "CR",
          badge: unreadContactsCount,
          badgeTone: "warn",
        },
        { id: "users", label: "Uporabniki", shortLabel: "UP" },
        { id: "api_keys", label: "API ključi in kvote", shortLabel: "AK" },
        { id: "emails", label: "Odposlana e-pošta", shortLabel: "EP" },
      ],
    },
    {
      title: "Podatki in sistem",
      items: [
        { id: "datasets", label: "Registri in ETL", shortLabel: "ET" },
        {
          id: "legislation",
          label: "Zakonodaja (GZ-1)",
          shortLabel: "GZ",
          badge: unreviewedRegimesCount,
          badgeTone: "warn",
        },
        { id: "analytics", label: "Analitika (Umami)", shortLabel: "UM" },
        {
          id: "cron_queue",
          label: "Čakalna vrsta in Cron",
          shortLabel: "CQ",
          badge: deadLetterJobsCount,
          badgeTone: "err",
        },
        { id: "sql", label: "SQL konzola", shortLabel: "SQ" },
        { id: "services", label: "Stanje storitev", shortLabel: "SS" },
      ],
    },
  ]

  const selectTab = (next: ConsoleTab) => {
    setTab(next)
    setMobileMenuOpen(false)
    if (next === "orders") void loadOrders({ mode: globalMode })
    if (next === "companies") void loadCompanies()
    if (next === "contacts") void loadContacts()
    if (next === "accounting") void loadAccounting({ mode: globalMode })
    if (next === "analytics") void loadAnalytics(analyticsRange)
    if (next === "commands") void loadCommands()
  }

  return (
    <div className="min-h-screen bg-[var(--cp-bg)] text-[var(--cp-text)]">
      <AdminHeader
        paymentMode={paymentMode}
        umamiBaseUrl={umamiBaseUrl}
        showOperatorActions
        opsMode={globalMode}
        onOpsModeChange={handleGlobalModeChange}
        onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
        onToggleSidebarCollapse={() => setSidebarCollapsed((prev) => !prev)}
        sidebarCollapsed={sidebarCollapsed}
      />

      {/* Test-Mode Visual Guardrail Banner */}
      {globalMode !== "live" ? (
        <div
          role="alert"
          className="border-b border-[var(--cp-warn-border)] bg-[var(--cp-warn-soft)] px-4 py-2 text-center text-xs font-semibold tracking-wide text-[var(--cp-warn)]"
        >
          TESTNI POGLED — prikazani so testni ali mešani zapisi (
          {globalMode === "test" ? "Samo testni" : "Vsi: produkcija + testni"})
        </div>
      ) : null}

      {/* Mobile Mode Switch Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--cp-border)] bg-[var(--cp-surface)] px-4 py-2 md:hidden">
        <span className="text-xs font-medium text-[var(--cp-text-muted)]">
          Okolje:
        </span>
        <div
          role="group"
          aria-label="Mobilni filter okolja"
          className="inline-flex rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-0.5"
        >
          {(
            [
              ["live", "Produkcija"],
              ["test", "Testni"],
              ["all", "Vsi"],
            ] as const
          ).map(([val, text]) => (
            <button
              key={val}
              type="button"
              onClick={() => handleGlobalModeChange(val)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                globalMode === val
                  ? val === "live"
                    ? "bg-[var(--cp-ok)] text-[#062016]"
                    : val === "test"
                      ? "bg-[var(--cp-warn)] text-[#261602]"
                      : "bg-[var(--cp-accent)] text-white"
                  : "text-[var(--cp-text-secondary)]"
              }`}
            >
              {text}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-[1720px] items-start gap-0 px-0 lg:px-4">
        {/* Desktop Collapsible Left Sidebar */}
        <aside
          aria-label="Glavna navigacija"
          className={`sticky top-16 hidden h-[calc(100vh-4rem)] shrink-0 overflow-y-auto border-r border-[var(--cp-border)] bg-[var(--cp-bg)] py-5 pr-3 transition-[width] duration-200 lg:block ${
            sidebarCollapsed ? "w-[72px]" : "w-[248px]"
          }`}
        >
          <nav className="space-y-6">
            {navGroups.map((group) => (
              <div key={group.title} className="space-y-1">
                {!sidebarCollapsed ? (
                  <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-[var(--cp-text-muted)] uppercase">
                    {group.title}
                  </p>
                ) : null}
                {group.items.map((item) => {
                  const active =
                    tab === item.id ||
                    (item.id === "companies" && tab === "licenses") ||
                    (item.id === "legislation" && tab === "opn_rules") ||
                    (item.id === "cron_queue" && tab === "commands")

                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onClick={() => selectTab(item.id)}
                      className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-sm transition ${
                        active
                          ? "bg-[var(--cp-accent-soft)] font-semibold text-[var(--cp-accent)]"
                          : "font-medium text-[var(--cp-text-secondary)] hover:bg-[var(--cp-surface-hover)] hover:text-[var(--cp-text)]"
                      }`}
                    >
                      <span className="truncate">
                        {item[sidebarCollapsed ? "shortLabel" : "label"]}
                      </span>
                      {item.badge && item.badge > 0 ? (
                        sidebarCollapsed ? (
                          <span
                            aria-label={`${item.badge} opozoril`}
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              item.badgeTone === "err"
                                ? "bg-[var(--cp-err)]"
                                : "bg-[var(--cp-warn)]"
                            }`}
                          />
                        ) : (
                          <span
                            className={`cp-num inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                              item.badgeTone === "err"
                                ? "bg-[var(--cp-err-soft)] text-[var(--cp-err)]"
                                : "bg-[var(--cp-warn-soft)] text-[var(--cp-warn)]"
                            }`}
                          >
                            {item.badge}
                          </span>
                        )
                      ) : null}
                    </button>
                  )
                })}
              </div>
            ))}
          </nav>
        </aside>

        {/* Mobile Slide-Over Sidebar Drawer */}
        {mobileMenuOpen ? (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex h-full w-[280px] flex-col overflow-y-auto border-r border-[var(--cp-border-strong)] bg-[var(--cp-surface)] p-4 shadow-[var(--cp-shadow-lg)]">
              <div className="mb-4 flex items-center justify-between border-b border-[var(--cp-border)] pb-3">
                <span className="text-sm font-bold text-[var(--cp-text)]">
                  Navigacija
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="cp-btn-sm cp-btn-secondary px-2.5"
                  aria-label="Zapri meni"
                >
                  ✕
                </button>
              </div>
              <nav className="space-y-5">
                {navGroups.map((group) => (
                  <div key={group.title} className="space-y-1">
                    <p className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-[var(--cp-text-muted)] uppercase">
                      {group.title}
                    </p>
                    {group.items.map((item) => {
                      const active = tab === item.id

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectTab(item.id)}
                          className={`flex h-10 w-full items-center justify-between rounded-lg px-3 text-left text-sm ${
                            active
                              ? "bg-[var(--cp-accent-soft)] font-semibold text-[var(--cp-accent)]"
                              : "text-[var(--cp-text-secondary)] hover:bg-[var(--cp-surface-hover)]"
                          }`}
                        >
                          <span className="truncate">{item.label}</span>
                          {item.badge && item.badge > 0 ? (
                            <span
                              className={`cp-num rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                                item.badgeTone === "err"
                                  ? "bg-[var(--cp-err-soft)] text-[var(--cp-err)]"
                                  : "bg-[var(--cp-warn-soft)] text-[var(--cp-warn)]"
                              }`}
                            >
                              {item.badge}
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                ))}
              </nav>
            </aside>
          </div>
        ) : null}

        {/* Main Content Canvas */}
        <main className="min-w-0 flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-8 lg:pb-12">
          <div className="space-y-6">
            {/* TAB 0: OVERVIEW (Nadzorna plošča) */}
            {tab === "overview" ? (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-bold text-[var(--cp-text)]">
                      Nadzorna plošča
                    </h1>
                    <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
                      Pregled poslovanja, opozoril in stanja sistema · Filter:{" "}
                      <strong className="text-[var(--cp-text-secondary)]">
                        {globalMode === "live"
                          ? "Samo produkcija"
                          : globalMode === "test"
                            ? "Testni zapisi"
                            : "Vsi zapisi"}
                      </strong>
                    </p>
                  </div>
                </div>

                {/* System Alerts */}
                <CommandCenterClient
                  tenants={tenants}
                  alerts={alerts}
                  defaultExpanded
                />

                {/* 5 KPI Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                  <div className="cp-card p-5">
                    <p className="text-xs font-medium text-[var(--cp-text-muted)]">
                      {globalMode === "test"
                        ? "Testna naročila (plačana)"
                        : "Naročila (plačana)"}
                    </p>
                    <p className="cp-num mt-2 font-mono text-2xl font-bold text-[var(--cp-text)]">
                      {ordersLoading && ordersData.orders.length === 0
                        ? "0"
                        : paidProdOrdersCount}
                    </p>
                    {pendingSepaCount > 0 ? (
                      <p className="cp-num mt-1.5 font-mono text-xs text-[var(--cp-warn)]">
                        Čaka SEPA potrditev: {pendingSepaCount}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs text-[var(--cp-text-muted)]">
                        0 čakajočih SEPA potrditev
                      </p>
                    )}
                  </div>

                  <div className="cp-card p-5">
                    <p className="text-xs font-medium text-[var(--cp-text-muted)]">
                      Aktivne naročnine
                    </p>
                    <p className="cp-num mt-2 font-mono text-2xl font-bold text-[var(--cp-text)]">
                      {activeSubsCount}
                    </p>
                    {pastDueSubsCount > 0 ? (
                      <p className="cp-num mt-1.5 font-mono text-xs text-[var(--cp-warn)]">
                        Zapadle: {pastDueSubsCount}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs text-[var(--cp-text-muted)]">
                        Aktivne B2B naročnine
                      </p>
                    )}
                  </div>

                  <div className="cp-card p-5">
                    <p className="text-xs font-medium text-[var(--cp-text-muted)]">
                      Vračila / Dobropisi
                    </p>
                    <p className="cp-num mt-2 font-mono text-2xl font-bold text-[var(--cp-text)]">
                      {refundsCount}
                    </p>
                    <p className="mt-1.5 text-xs text-[var(--cp-text-muted)]">
                      Napake Minimax:{" "}
                      <span
                        className={
                          accountingAttentionCount > 0
                            ? "cp-num font-semibold text-[var(--cp-err)]"
                            : "cp-num"
                        }
                      >
                        {accountingAttentionCount}
                      </span>
                    </p>
                  </div>

                  <div className="cp-card p-5">
                    <p className="text-xs font-medium text-[var(--cp-text-muted)]">
                      Letni promet ({currentYear})
                    </p>
                    <p className="cp-num mt-2 font-mono text-2xl font-bold text-[var(--cp-text)]">
                      {formatEur(ordersData.ytdEur)}
                    </p>
                    <p
                      className={`cp-num mt-1.5 font-mono text-xs ${
                        ordersData.criticalAlertTriggered
                          ? "text-[var(--cp-err)]"
                          : ordersData.alertTriggered
                            ? "text-[var(--cp-warn)]"
                            : "text-[var(--cp-ok)]"
                      }`}
                    >
                      {ytdPct.toFixed(1).replace(".", ",")} % od 60.000 €
                    </p>
                  </div>

                  <div className="cp-card p-5">
                    <p className="text-xs font-medium text-[var(--cp-text-muted)]">
                      Obiskovalci (30 dni)
                    </p>
                    <p className="cp-num mt-2 font-mono text-2xl font-bold text-[var(--cp-text)]">
                      {visitors30dKpi.toLocaleString("sl-SI")}
                    </p>
                    <p className="mt-1.5 text-xs text-[var(--cp-text-muted)]">
                      Umami spletna analitika
                    </p>
                  </div>
                </div>

                {/* ZDDV-1 60.000 € Progress Bar (sole authoritative home!) */}
                <section className="cp-card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--cp-text)]">
                        ZDDV-1 prag (94. člen) — koledarsko leto {currentYear}
                      </h2>
                      <p className="cp-num mt-0.5 font-mono text-xs text-[var(--cp-text-muted)]">
                        {formatEur(ordersData.ytdEur)} / 60.000,00 € · Opozorila
                        pri 48.000 € (80 %), 54.000 € (90 %), 60.000 € (prag) in
                        66.000 € (+10 % takojšnji DDV)
                      </p>
                    </div>
                    <span
                      className={`cp-badge font-mono ${
                        ordersData.criticalAlertTriggered
                          ? "cp-badge-err"
                          : ordersData.alertTriggered
                            ? "cp-badge-warn"
                            : "cp-badge-ok"
                      }`}
                    >
                      {ordersData.criticalAlertTriggered
                        ? "KRITIČNO"
                        : ordersData.alertTriggered
                          ? "OPOZORILO"
                          : "V REDU"}
                    </span>
                  </div>
                  <div className="relative mt-4 h-3 w-full overflow-hidden rounded-full bg-[var(--cp-surface-2)]">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${ytdPct}%`,
                        backgroundColor: ordersData.criticalAlertTriggered
                          ? "var(--cp-err)"
                          : ordersData.alertTriggered
                            ? "var(--cp-warn)"
                            : "var(--cp-ok)",
                      }}
                    />
                  </div>
                  <div className="cp-num mt-2 flex justify-between font-mono text-[11px] text-[var(--cp-text-muted)]">
                    <span>0 €</span>
                    <span>48.000 € (80 %)</span>
                    <span>54.000 € (90 %)</span>
                    <span>60.000 € (prag)</span>
                  </div>
                </section>

                {/* Quick Action Shortcuts */}
                <section className="space-y-3">
                  <h2 className="text-sm font-semibold text-[var(--cp-text-secondary)]">
                    Hitre povezave
                  </h2>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {(
                      [
                        {
                          id: "orders" as ConsoleTab,
                          title: "Naročila in SEPA",
                          desc: `${pendingSepaCount} čakajočih potrditev`,
                        },
                        {
                          id: "companies" as ConsoleTab,
                          title: "Podjetja in licence",
                          desc: "Ponudbe, B2B/B2G kvote in sedeži",
                        },
                        {
                          id: "datasets" as ConsoleTab,
                          title: "Registri in ETL",
                          desc: "Svežina GURS / ETN / OPN",
                        },
                        {
                          id: "cron_queue" as ConsoleTab,
                          title: "Čakalna vrsta in Cron",
                          desc: "1-klik zagon Allowlist opravil",
                        },
                      ] as const
                    ).map((card) => (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => selectTab(card.id)}
                        className="cp-card p-4 text-left transition hover:border-[var(--cp-accent)] hover:bg-[var(--cp-surface-hover)]"
                      >
                        <div className="text-sm font-semibold text-[var(--cp-text)]">
                          {card.title} →
                        </div>
                        <div className="mt-1 text-xs text-[var(--cp-text-muted)]">
                          {card.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>

                {/* Recent Activity */}
                <section className="space-y-3">
                  <h2 className="text-sm font-semibold text-[var(--cp-text-secondary)]">
                    Zadnja naročila
                  </h2>
                  <div className="grid gap-2.5 md:grid-cols-2">
                    {visibleOrders.slice(0, 6).map((o) => (
                      <div
                        key={o.order_id}
                        className="cp-card flex items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="cp-num font-mono font-semibold text-[var(--cp-text)]">
                            {o.order_id.slice(0, 8)}
                          </span>{" "}
                          <span className="text-[var(--cp-text-secondary)]">
                            ·{" "}
                            {o.sku
                              ? formatSkuLabelSl(o.sku)
                              : formatPaymentMethodSl(o.payment_method)}
                          </span>
                        </div>
                        <span className={getStatusPillClass(o.payment_state)}>
                          {formatStatusPillLabel(o.payment_state)}
                        </span>
                      </div>
                    ))}
                    {visibleOrders.length === 0 ? (
                      <div className="cp-card p-4 text-xs text-[var(--cp-text-muted)] md:col-span-2">
                        Ni naročil za izbrani filter okolja.
                      </div>
                    ) : null}
                  </div>
                </section>
              </div>
            ) : null}

            {/* Main Operational Container for non-overview tabs */}
            <div className={tab === "overview" ? "hidden" : "space-y-5"}>
              {/* TAB 1: Naročila & Računi */}
              {tab === "orders" ? (
                <div className="space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h1 className="text-xl font-bold text-[var(--cp-text)]">
                        Naročila in računi
                      </h1>
                      <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
                        Upravljanje naročil, SEPA potrditev, pripisa podjetja in
                        dobropisov (ZDDV-1 prag je na Nadzorni plošči).
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="search"
                      value={ordersSearch}
                      onChange={(e) => {
                        const q = e.target.value
                        setOrdersSearch(q)
                        setOrdersOffset(0)
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") {
                          return
                        }

                        e.preventDefault()
                        void loadOrders({ search: ordersSearch, offset: 0 })
                      }}
                      placeholder="Išči naročilo, e-naslov, podjetje, RF/SI00 ali št. računa..."
                      className="min-w-60 flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono text-xs"
                    />
                    <select
                      value={ordersPaymentFilter}
                      onChange={(e) => {
                        const v = e.target.value
                        setOrdersPaymentFilter(v)
                        setOrdersOffset(0)
                        void loadOrders({ paymentMethod: v, offset: 0 })
                      }}
                      className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono text-xs"
                    >
                      <option value="all">Vsi načini plačila</option>
                      <option value="card">Kartica</option>
                      <option value="bank_transfer">SEPA nakazilo</option>
                      <option value="promo_100">Promo 100 %</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void loadOrders({ offset: 0 })}
                      className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono text-xs"
                    >
                      Išči / Osveži
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                    {(
                      [
                        { id: "all", label: "Vsi statusi" },
                        { id: "paid", label: "Plačano" },
                        { id: "awaiting_bank_transfer", label: "Čaka SEPA" },
                        { id: "pending", label: "V vrsti" },
                        { id: "refunded", label: "Vračilo / Dobropis" },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => {
                          setOrdersStatusFilter(pill.id)
                          setOrdersOffset(0)
                          void loadOrders({ status: pill.id, offset: 0 })
                        }}
                        className={`rounded-full px-2.5 py-1 transition ${
                          ordersStatusFilter === pill.id
                            ? "bg-[var(--gp-accent)] font-semibold text-[var(--gp-accent-contrast)]"
                            : pill.id === "all"
                              ? "border border-[var(--gp-border)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]"
                              : getStatusPillClass(pill.id)
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>

                  {sepaConfirmOrder ? (
                    <div
                      role="dialog"
                      aria-modal="true"
                      className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4 font-mono"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-semibold text-emerald-300">
                          Potrdi SEPA plačilo ·{" "}
                          {sepaConfirmOrder.orderId.slice(0, 8)}
                        </h4>
                        <button
                          type="button"
                          onClick={() => setSepaConfirmOrder(null)}
                          className="text-[11px] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                        >
                          Prekliči
                        </button>
                      </div>
                      <div className="grid gap-2 text-[11px] sm:grid-cols-2">
                        <div className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] p-2.5">
                          <div className="text-[10px] text-[var(--gp-ink-muted)]">
                            Referenca (RF / SI00)
                          </div>
                          <div className="mt-0.5 font-semibold text-[var(--gp-ink)]">
                            {sepaConfirmOrder.reference}
                          </div>
                        </div>
                        <div className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] p-2.5">
                          <div className="text-[10px] text-[var(--gp-ink-muted)]">
                            Znesek za potrditev
                          </div>
                          <div className="mt-0.5 font-semibold text-emerald-300">
                            {formatEur(sepaConfirmOrder.amountCents / 100)}
                          </div>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={sepaConfirmOrder.bankNote}
                        onChange={(e) =>
                          setSepaConfirmOrder((prev) =>
                            prev ? { ...prev, bankNote: e.target.value } : null
                          )
                        }
                        placeholder="Bančna referenca / opomba nakazila"
                        className="w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 text-xs"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={
                            confirmingOrderId === sepaConfirmOrder.orderId ||
                            sepaConfirmOrder.bankNote.trim().length === 0
                          }
                          onClick={() =>
                            void markOrderPaid(
                              sepaConfirmOrder.orderId,
                              sepaConfirmOrder.amountCents,
                              sepaConfirmOrder.bankNote
                            )
                          }
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {confirmingOrderId === sepaConfirmOrder.orderId
                            ? "Potrjujem..."
                            : "Potrdi SEPA plačilo"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSepaConfirmOrder(null)}
                          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 text-xs"
                        >
                          Prekliči
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {orderFeedback ? (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 font-mono text-[11px] text-emerald-300">
                      {orderFeedback}
                    </div>
                  ) : null}

                  {stornoOrderId ? (
                    <div className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4">
                      <div className="flex items-center justify-between">
                        <h4 className="font-mono text-xs font-semibold text-amber-300">
                          Storno / Dobropis (copytocreditnote) in ponovna izdaja
                          · {stornoOrderId.slice(0, 8)}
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
                        ZDDV-1 in ZDavPR prepovedujeta naknadno spreminjanje
                        plačanih in davčno potrjenih računov. Ta akcija bo
                        zabeležila zahtevo za dobropis in pripravila ponovno
                        izdajo.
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
                          onChange={(e) =>
                            setStornoNewCompanyId(e.target.value)
                          }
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
                        Potrdi: Storno / Dobropis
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
                            <th className="px-3 py-2">Kupec in podjetje</th>
                            <th className="px-3 py-2">Paket</th>
                            <th className="px-3 py-2">Znesek (EUR)</th>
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
                              ord.paid_at !== null ||
                              ord.payment_state === "paid"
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
                                  {formatSkuLabelSl(ord.sku)}
                                </td>
                                <td className="px-3 py-2 text-[var(--gp-ink)]">
                                  {amtEur}
                                </td>
                                <td className="px-3 py-2 text-[var(--gp-ink-muted)]">
                                  {formatPaymentMethodSl(ord.payment_method)}
                                </td>
                                <td className="px-3 py-2">
                                  <span
                                    className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${getStatusPillClass(ord.payment_state)}`}
                                  >
                                    {formatStatusPillLabel(ord.payment_state)}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-[var(--gp-ink-muted)]">
                                  {ord.minimax_invoice_number ? (
                                    <span className="text-[var(--gp-ink)]">
                                      {ord.minimax_invoice_number}
                                    </span>
                                  ) : ord.minimax_status ? (
                                    <span
                                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] ${getStatusPillClass(ord.minimax_status)}`}
                                    >
                                      {formatStatusPillLabel(
                                        ord.minimax_status
                                      )}
                                    </span>
                                  ) : (
                                    "—"
                                  )}
                                  {ord.credit_note_job_status ? (
                                    <div className="mt-1">
                                      <span
                                        title={
                                          ord.credit_note_last_error ??
                                          `Dobropis (${ord.credit_note_attempts ?? 0}/${ord.credit_note_max_attempts ?? 5})`
                                        }
                                        className={`inline-flex rounded-full px-2 py-0.5 font-mono text-[10px] ${
                                          ord.credit_note_job_status ===
                                          "dead_letter"
                                            ? "bg-red-500/20 text-red-300"
                                            : ord.credit_note_job_status ===
                                                "retrying"
                                              ? "bg-amber-500/20 text-amber-300"
                                              : "bg-sky-500/20 text-sky-300"
                                        }`}
                                      >
                                        Dobropis: {ord.credit_note_job_status}
                                      </span>
                                      {ord.credit_note_last_error ? (
                                        <div className="mt-0.5 max-w-48 truncate font-mono text-[9px] text-red-300">
                                          {ord.credit_note_last_error}
                                        </div>
                                      ) : null}
                                    </div>
                                  ) : null}
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {awaitingSepa &&
                                    ord.payment_method === "bank_transfer" ? (
                                      <button
                                        type="button"
                                        disabled={
                                          confirmingOrderId === ord.order_id
                                        }
                                        onClick={() =>
                                          setSepaConfirmOrder({
                                            orderId: ord.order_id,
                                            reference:
                                              ord.revolut_tx_id ?? si00,
                                            amountCents: Number(
                                              ord.unit_amount_cents ?? 0
                                            ),
                                            bankNote: ord.revolut_tx_id ?? si00,
                                          })
                                        }
                                        className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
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
                                            attachCompanyByOrder[
                                              ord.order_id
                                            ] ??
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
                                            void attachBillingCompany(
                                              ord.order_id
                                            )
                                          }
                                          className="rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2 py-1 text-[10px] hover:border-[var(--gp-accent)]"
                                        >
                                          Pripni
                                        </button>
                                      </div>
                                    ) : null}

                                    {isPaid &&
                                    ord.payment_state !== "refunded" ? (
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
                  <div className="flex items-center justify-between font-mono text-[11px] text-[var(--gp-ink-muted)]">
                    <span>
                      Prikazanih: {ordersData.orders.length} /{" "}
                      {ordersData.totalCount ?? ordersData.orders.length}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={ordersOffset === 0}
                        onClick={() => {
                          const next = Math.max(
                            0,
                            ordersOffset - ORDERS_PAGE_LIMIT
                          )
                          setOrdersOffset(next)
                          void loadOrders({ offset: next })
                        }}
                        className="rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1 disabled:opacity-40"
                      >
                        Prejšnja
                      </button>
                      <button
                        type="button"
                        disabled={
                          ordersOffset + ORDERS_PAGE_LIMIT >=
                          (ordersData.totalCount ?? ordersData.orders.length)
                        }
                        onClick={() => {
                          const next = ordersOffset + ORDERS_PAGE_LIMIT
                          setOrdersOffset(next)
                          void loadOrders({ offset: next })
                        }}
                        className="rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1 disabled:opacity-40"
                      >
                        Naslednja
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* TAB 2: Podjetja in licence (sub-tabs) */}
              {tab === "companies" ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cp-border)] pb-3">
                    <div>
                      <h2 className="text-lg font-semibold text-[var(--cp-text)]">
                        Podjetja in licence
                      </h2>
                      <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
                        B2B ponudbe, naročnine ter institucionalne licence po
                        meri.
                      </p>
                    </div>
                    <div
                      role="tablist"
                      aria-label="Podzavihki podjetij in licenc"
                      className="inline-flex rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-0.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={companiesSubTab === "companies"}
                        onClick={() => setCompaniesSubTab("companies")}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                          companiesSubTab === "companies"
                            ? "bg-[var(--cp-accent)] text-white"
                            : "text-[var(--cp-text-secondary)] hover:text-[var(--cp-text)]"
                        }`}
                      >
                        Podjetja &amp; Ponudbe
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={companiesSubTab === "subscriptions"}
                        onClick={() => setCompaniesSubTab("subscriptions")}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                          companiesSubTab === "subscriptions"
                            ? "bg-[var(--cp-accent)] text-white"
                            : "text-[var(--cp-text-secondary)] hover:text-[var(--cp-text)]"
                        }`}
                      >
                        Naročnine
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={companiesSubTab === "credit_packs"}
                        onClick={() => setCompaniesSubTab("credit_packs")}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                          companiesSubTab === "credit_packs"
                            ? "bg-[var(--cp-accent)] text-white"
                            : "text-[var(--cp-text-secondary)] hover:text-[var(--cp-text)]"
                        }`}
                      >
                        Projektna zaloga
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={companiesSubTab === "licenses"}
                        onClick={() => setCompaniesSubTab("licenses")}
                        className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                          companiesSubTab === "licenses"
                            ? "bg-[var(--cp-accent)] text-white"
                            : "text-[var(--cp-text-secondary)] hover:text-[var(--cp-text)]"
                        }`}
                      >
                        Licence po meri
                      </button>
                    </div>
                  </div>

                  {companiesSubTab === "licenses" ? (
                    <LicensesPanel />
                  ) : companiesSubTab === "subscriptions" ? (
                    <SubscriptionsPanel mode={globalMode} onToast={pushToast} />
                  ) : companiesSubTab === "credit_packs" ? (
                    <CreditPacksPanel mode={globalMode} onToast={pushToast} />
                  ) : (
                    <div className="space-y-5 text-xs">
                      <div className="flex gap-2">
                        <input
                          type="search"
                          value={companyQuery}
                          onChange={(e) => {
                            const nextQ = e.target.value
                            setCompanyQuery(nextQ)
                            if (
                              nextQ.trim().length >= 2 ||
                              nextQ.trim().length === 0
                            ) {
                              void loadCompanies(nextQ, includeTestOrders)
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key !== "Enter") return
                            e.preventDefault()
                            void loadCompanies(companyQuery, includeTestOrders)
                          }}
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
                              {companies.map((c) => {
                                const isSelected =
                                  selectedOfferCompany?.id === c.id

                                return (
                                  <li key={c.id}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedOfferCompany(c)
                                        setOfferWarning(null)
                                      }}
                                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                                        isSelected
                                          ? "border-[var(--gp-accent)] bg-[var(--gp-accent)]/10"
                                          : "border-[var(--gp-border)] bg-[var(--gp-bg)] hover:border-[var(--gp-accent)]/60"
                                      }`}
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
                                        {isSelected ? "Izbrano" : c.status}
                                      </span>
                                    </button>
                                  </li>
                                )
                              })}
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
                                    <div className="flex flex-wrap items-center gap-1.5 text-[var(--gp-ink)]">
                                      <span>
                                        {formatSkuLabelSl(sub.sku)} ·{" "}
                                        {sub.status}
                                      </span>
                                      {sub.is_test_mode ? (
                                        <span className="rounded bg-amber-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                          TEST
                                        </span>
                                      ) : null}
                                    </div>
                                    <div className="text-[10px] text-[var(--gp-ink-muted)]">
                                      Uporabnik: {sub.user_id.slice(0, 12)} ·
                                      Podjetje:{" "}
                                      {sub.billing_company_name ?? "B2C"} ·
                                      Sedeži: {sub.seats_used ?? 0} /{" "}
                                      {sub.seats_limit ?? 1}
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
                                    <option value="">
                                      Fizična oseba (B2C)
                                    </option>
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

                      <div className="space-y-2 border-t border-[var(--gp-border)] pt-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
                            B2B ponudba
                            {selectedOfferCompany
                              ? ` (${selectedOfferCompany.legal_name})`
                              : ""}
                            :
                          </span>
                          <select
                            value={offerSku}
                            onChange={(e) => setOfferSku(e.target.value)}
                            className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono"
                          >
                            <option value="b2b_pro_monthly">
                              {formatSkuLabelSl("b2b_pro_monthly")}
                            </option>
                            <option value="b2b_pro_plus_monthly">
                              {formatSkuLabelSl("b2b_pro_plus_monthly")}
                            </option>
                            <option value="b2b_studio_monthly">
                              {formatSkuLabelSl("b2b_studio_monthly")}
                            </option>
                          </select>
                          <input
                            type="email"
                            value={offerRecipientEmail}
                            onChange={(e) =>
                              setOfferRecipientEmail(e.target.value)
                            }
                            placeholder="E-naslov prejemnika (opcijsko)"
                            className="min-w-52 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono"
                          />
                          <label className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                            <input
                              type="checkbox"
                              checked={offerSendEmail}
                              onChange={(e) =>
                                setOfferSendEmail(e.target.checked)
                              }
                            />
                            Pošlji po e-pošti
                          </label>
                          <button
                            type="button"
                            onClick={() => void createOffer()}
                            className="rounded-lg bg-[var(--gp-accent)] px-3 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)]"
                          >
                            Ustvari B2B ponudbo
                          </button>
                        </div>
                        {offerWarning ? (
                          <div
                            role="alert"
                            className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 font-mono text-[11px] text-amber-300"
                          >
                            {offerWarning}
                          </div>
                        ) : null}
                        {offerUrl ? (
                          <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/20 px-3 py-2 font-mono text-[11px] text-emerald-300">
                            Povezava do ponudbe:{" "}
                            <a
                              href={offerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline"
                            >
                              {offerUrl}
                            </a>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}

              {/* TAB 3: Sporočila */}
              {tab === "contacts" ? (
                <div className="space-y-4 text-xs">
                  <div>
                    <h1 className="text-xl font-bold text-[var(--cp-text)]">
                      Sporočila (CRM)
                    </h1>
                    <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
                      Pregled povpraševanj, filtrov statusa in odgovarjanje
                      strankam prek e-pošte.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={contactStatusFilter}
                      onChange={(e) => {
                        const v = e.target.value
                        setContactStatusFilter(v)
                        void loadContacts(
                          v,
                          contactCategoryFilter,
                          contactSearch
                        )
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
                      <option value="custom_offer">
                        Ponudba po meri (B2B/B2G)
                      </option>
                      <option value="podatki_opn">Podatki / OPN</option>
                      <option value="pravno_gdpr">Pravno / GDPR</option>
                      <option value="tehnicno">Tehnično</option>
                      <option value="predlog">Predlog</option>
                    </select>
                    <input
                      type="search"
                      value={contactSearch}
                      onChange={(e) => setContactSearch(e.target.value)}
                      placeholder="Išči po e-naslovu, imenu ali zadevi..."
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
                              <div className="flex items-center gap-1.5">
                                {c.category === "predlog" ? (
                                  <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
                                    Predlog
                                  </span>
                                ) : null}
                                <span className="rounded border border-[var(--gp-border)] px-2 py-0.5 font-mono text-[10px]">
                                  {CONTACT_STATUS_LABELS[c.status]}
                                </span>
                              </div>
                            </div>
                            <p className="mt-1 truncate font-medium text-[var(--gp-ink-muted)]">
                              {c.subject}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                              {c.email} · {c.category} ·{" "}
                              {formatSlDate(c.created_at)}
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
                              {activeContact.full_name} &lt;
                              {activeContact.email}&gt;
                              {activeContact.company_name
                                ? ` · ${activeContact.company_name}`
                                : ""}
                            </p>
                            {activeContact.ko_id &&
                            activeContact.parcel_number ? (
                              <p className="mt-0.5 font-mono text-[11px] text-[var(--gp-accent)]">
                                Parcela: k.o. {activeContact.ko_id} /{" "}
                                {activeContact.parcel_number}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReplySubject(`Re: ${activeContact.subject}`)
                                setReplyBody(
                                  `Pozdravljeni ${activeContact.full_name},\n\n`
                                )
                                setReplyFeedback(null)
                                setReplyModalOpen(true)
                              }}
                              className="rounded-lg bg-[var(--gp-accent)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--gp-accent-contrast)]"
                            >
                              Odgovori stranki
                            </button>
                            <a
                              href={`mailto:${activeContact.email}?subject=${encodeURIComponent(`Re: ${activeContact.subject}`)}`}
                              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--gp-ink)]"
                            >
                              Odpri e-pošto
                            </a>
                          </div>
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
                            onChange={(e) =>
                              setContactNotesDraft(e.target.value)
                            }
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
                <div className="space-y-4 text-xs">
                  <div>
                    <h1 className="text-xl font-bold text-[var(--cp-text)]">
                      Računovodstvo (Minimax)
                    </h1>
                    <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
                      Čakalna vrsta računov, sinhronizacija z Minimax in nadzor
                      napak pri izdaji.
                    </p>
                  </div>
                  {accountingData ? (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono">
                        <span>
                          Čakalna vrsta računov (
                          {accountingData.sandboxMode
                            ? "TESTNI NAČIN"
                            : "PRODUKCIJA"}
                          ) · ECO-VIVO d.o.o. · {accountingData.nonVatClause}
                        </span>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="text-[var(--gp-ink-muted)]">
                            V vrsti: {accountingData.counts.pending ?? 0} · Čaka
                            EOR: {accountingData.counts.awaiting_eor ?? 0} ·
                            Napake:{" "}
                            {(accountingData.counts.failed ?? 0) +
                              (accountingData.counts.dead_letter ?? 0)}{" "}
                            · Sinhronizirana:{" "}
                            {accountingData.counts.synced ?? 0}
                          </span>
                          <button
                            type="button"
                            disabled={accountingRefreshing}
                            onClick={() => void loadAccounting()}
                            className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1 text-[11px] disabled:opacity-60"
                          >
                            {accountingRefreshing ? "Osvežujem..." : "Osveži"}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="search"
                          value={accountingSearch}
                          onChange={(e) => {
                            setAccountingSearch(e.target.value)
                            setAccountingOffset(0)
                          }}
                          onKeyDown={(e) => {
                            if (e.key !== "Enter") {
                              return
                            }

                            e.preventDefault()
                            void loadAccounting({
                              search: accountingSearch,
                              offset: 0,
                            })
                          }}
                          placeholder="Išči naročilo, e-naslov, podjetje, RF/SI00 ali št. računa..."
                          className="min-w-60 flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono text-xs"
                        />
                        <select
                          value={accountingPaymentFilter}
                          onChange={(e) => {
                            const v = e.target.value
                            setAccountingPaymentFilter(v)
                            setAccountingOffset(0)
                            void loadAccounting({ paymentMethod: v, offset: 0 })
                          }}
                          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1.5 font-mono text-xs"
                        >
                          <option value="all">Vsi načini plačila</option>
                          <option value="card">Kartica</option>
                          <option value="bank_transfer">SEPA nakazilo</option>
                        </select>
                        <div className="inline-flex rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] p-0.5 font-mono text-[11px]">
                          {(
                            [
                              { id: "live", label: "Samo produkcija" },
                              { id: "test", label: "Testni" },
                              { id: "all", label: "Vsi" },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                setAccountingMode(m.id)
                                setAccountingOffset(0)
                                void loadAccounting({ mode: m.id, offset: 0 })
                              }}
                              className={`rounded-md px-2 py-1 ${
                                accountingMode === m.id
                                  ? "bg-[var(--gp-accent)] font-semibold text-[var(--gp-accent-contrast)]"
                                  : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                        {(
                          [
                            { id: "all", label: "Vsi statusi" },
                            { id: "synced", label: "Sinhronizirano" },
                            { id: "draft_created", label: "Osnutek" },
                            { id: "pending", label: "V vrsti" },
                            { id: "awaiting_eor", label: "Čaka EOR" },
                            { id: "failed", label: "Napaka" },
                            { id: "dead_letter", label: "Neuspešno" },
                          ] as const
                        ).map((pill) => (
                          <button
                            key={pill.id}
                            type="button"
                            onClick={() => {
                              setAccountingStatusFilter(pill.id)
                              setAccountingOffset(0)
                              void loadAccounting({
                                status: pill.id,
                                offset: 0,
                              })
                            }}
                            className={`rounded-full px-2.5 py-1 transition ${
                              accountingStatusFilter === pill.id
                                ? "bg-[var(--gp-accent)] font-semibold text-[var(--gp-accent-contrast)]"
                                : pill.id === "all"
                                  ? "border border-[var(--gp-border)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]"
                                  : getStatusPillClass(pill.id)
                            }`}
                          >
                            {pill.label}
                          </button>
                        ))}
                      </div>
                      <div className="overflow-x-auto rounded-xl border border-[var(--gp-border)]">
                        <table className="w-full text-left font-mono text-[11px]">
                          <thead className="border-b border-[var(--gp-border)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]">
                            <tr>
                              <th className="px-3 py-2">Naročilo</th>
                              <th className="px-3 py-2">Način / Org</th>
                              <th className="px-3 py-2">Račun / Faza</th>
                              <th className="px-3 py-2">Plačilo</th>
                              <th className="px-3 py-2">Znesek (EUR)</th>
                              <th className="px-3 py-2">Stanje</th>
                              <th className="px-3 py-2">Zadnji poskus</th>
                              <th className="px-3 py-2">Poskusi pošiljanja</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--gp-border)]">
                            {accountingData.items.map((item) => (
                              <tr key={item.id}>
                                <td className="px-3 py-2">
                                  {item.order_id.slice(0, 8)}
                                </td>
                                <td className="px-3 py-2">
                                  <div className="flex flex-col gap-0.5">
                                    <span
                                      className={`inline-flex w-fit rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                        item.is_test_mode
                                          ? "bg-amber-500/15 text-amber-300"
                                          : "bg-emerald-500/15 text-emerald-300"
                                      }`}
                                    >
                                      {item.is_test_mode ? "TEST" : "LIVE"}
                                    </span>
                                    <span className="text-[10px] text-[var(--gp-ink-muted)]">
                                      {item.minimax_org_id ?? "—"}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-3 py-2">
                                  <div>{item.invoice_number ?? "—"}</div>
                                  {item.document_stage ? (
                                    <div className="text-[10px] text-[var(--gp-ink-muted)]">
                                      {item.document_stage}
                                    </div>
                                  ) : null}
                                </td>
                                <td className="px-3 py-2">
                                  {formatPaymentMethodSl(item.payment_method)}
                                </td>
                                <td className="px-3 py-2">
                                  {formatEur(Number(item.amount_eur))}
                                </td>
                                <td className="px-3 py-2">
                                  <span
                                    title={
                                      item.minimax_external_id
                                        ? `Org: ${item.minimax_org_id ?? "—"} · ID: ${item.minimax_external_id}`
                                        : undefined
                                    }
                                    className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${getStatusPillClass(item.status)}`}
                                  >
                                    {formatStatusPillLabel(item.status)}
                                  </span>
                                  {item.last_http_status != null ? (
                                    <div className="text-[10px] text-[var(--gp-ink-muted)]">
                                      HTTP {item.last_http_status}
                                    </div>
                                  ) : null}
                                  {item.last_error ? (
                                    <details className="mt-0.5 max-w-[260px] text-[10px] text-rose-400">
                                      <summary className="cursor-pointer truncate">
                                        {item.last_error}
                                      </summary>
                                      <pre className="mt-1 max-h-40 overflow-auto rounded border border-rose-500/30 bg-rose-500/10 p-1.5 text-[10px] break-words whitespace-pre-wrap text-rose-200">
                                        {item.last_error}
                                      </pre>
                                    </details>
                                  ) : null}
                                </td>
                                <td className="px-3 py-2 text-[10px] text-[var(--gp-ink-muted)]">
                                  <div>
                                    {item.last_attempt_at
                                      ? formatSlDate(item.last_attempt_at)
                                      : "—"}
                                  </div>
                                  <div>Poskusi: {item.attempts}</div>
                                </td>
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
                                    <div className="flex flex-col gap-1">
                                      <div className="flex flex-wrap gap-1">
                                        <button
                                          type="button"
                                          title={
                                            item.minimax_external_id
                                              ? `Nadaljuj na obstoječem Minimax dokumentu (ID: ${item.minimax_external_id}) brez ponovne izdaje.`
                                              : "Ponovno pošlji v Minimax"
                                          }
                                          onClick={() =>
                                            void retryAccounting(item.id)
                                          }
                                          className="w-fit rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2 py-1 text-[10px]"
                                        >
                                          Ponovi
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void dismissAccounting(item.id)
                                          }
                                          className="w-fit rounded border border-red-500/40 bg-red-950/30 px-2 py-1 text-[10px] text-red-300"
                                        >
                                          Opusti
                                        </button>
                                      </div>
                                      {item.minimax_external_id ? (
                                        <a
                                          href={`https://moj.minimax.si/SI/VA/WebUI/IzdanRacun/IzdanRacunView.aspx?iracid=${encodeURIComponent(item.minimax_external_id)}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="w-fit text-[9px] text-amber-300 underline decoration-amber-300/40 underline-offset-2 hover:text-amber-200"
                                        >
                                          ID: {item.minimax_external_id}
                                        </a>
                                      ) : null}
                                    </div>
                                  ) : (
                                    <div className="flex flex-col gap-0.5">
                                      <span className="text-[var(--gp-ink-muted)]">
                                        {item.eor_code ??
                                          (item.status === "pending"
                                            ? "V vrsti"
                                            : "Potrjeno")}
                                      </span>
                                      {item.minimax_external_id ? (
                                        <a
                                          href={`https://moj.minimax.si/SI/VA/WebUI/IzdanRacun/IzdanRacunView.aspx?iracid=${encodeURIComponent(item.minimax_external_id)}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="w-fit text-[9px] text-[var(--gp-accent)] underline decoration-[var(--gp-accent)]/40 underline-offset-2 hover:opacity-80"
                                        >
                                          ID: {item.minimax_external_id}
                                        </a>
                                      ) : null}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex items-center justify-between font-mono text-[11px] text-[var(--gp-ink-muted)]">
                        <span>
                          Prikazanih: {accountingData.items.length} /{" "}
                          {accountingData.totalCount ??
                            accountingData.items.length}
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={accountingOffset === 0}
                            onClick={() => {
                              const next = Math.max(
                                0,
                                accountingOffset - ACCOUNTING_PAGE_LIMIT
                              )
                              setAccountingOffset(next)
                              void loadAccounting({ offset: next })
                            }}
                            className="rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1 disabled:opacity-40"
                          >
                            Prejšnja
                          </button>
                          <button
                            type="button"
                            disabled={
                              accountingOffset + ACCOUNTING_PAGE_LIMIT >=
                              (accountingData.totalCount ??
                                accountingData.items.length)
                            }
                            onClick={() => {
                              const next =
                                accountingOffset + ACCOUNTING_PAGE_LIMIT
                              setAccountingOffset(next)
                              void loadAccounting({ offset: next })
                            }}
                            className="rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2.5 py-1 disabled:opacity-40"
                          >
                            Naslednja
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="text-[var(--gp-ink-muted)]">
                      Nalagam Minimax čakalno vrsto...
                    </p>
                  )}
                </div>
              ) : null}

              {/* Registri in ETL */}
              {tab === "datasets" ? <DatasetsReadinessCard /> : null}

              {/* Zakonodaja (GZ-1) */}
              {tab === "legislation" || tab === "opn_rules" ? (
                <div className="space-y-8">
                  <LegalizationRegimesPanel />
                  <Gz1cAlertsPanel />
                  <CodelistsOverviewCard
                    data={codelistsData}
                    onUpdated={refreshCodelists}
                  />
                  <div className="border-t border-[var(--cp-border)] pt-6">
                    <OpnRulesTabPanel />
                  </div>
                </div>
              ) : null}

              {/* Čakalna vrsta in Cron */}
              {tab === "cron_queue" ? <CronQueuePanel /> : null}

              {/* TAB 6: Analitika */}
              {tab === "analytics" ? (
                <div className="space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h1 className="text-xl font-bold text-[var(--cp-text)]">
                        Analitika (Umami)
                      </h1>
                      <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
                        Pregled obiska, dogodkov in trendov za zadnjih 7 ali 30
                        dni.
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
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
                              ? "bg-[var(--cp-accent)] font-semibold text-white"
                              : "bg-[var(--cp-surface-2)] text-[var(--cp-text-muted)]"
                          }`}
                        >
                          {r === "7d" ? "7 dni" : "30 dni"}
                        </button>
                      ))}
                    </div>
                  </div>

                  {analyticsData ? (
                    <>
                      {analyticsData.missingToken ? (
                        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 font-mono text-[11px] text-amber-200">
                          Umami API žeton (<code>UMAMI_API_TOKEN</code>) ni
                          nastavljen v okolju Control Plane — prikazani so
                          privzeti ničelni podatki.
                        </div>
                      ) : !analyticsData.available ? (
                        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 font-mono text-[11px] text-amber-200">
                          Umami API trenutno ni dosegljiv. Preverite{" "}
                          <code>UMAMI_UPSTREAM_URL</code> /{" "}
                          <code>UMAMI_INTERNAL_URL</code> in veljavnost{" "}
                          <code>UMAMI_API_TOKEN</code>.
                        </div>
                      ) : null}

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                          <div className="text-[var(--gp-ink-muted)]">
                            Aktivni zdaj
                          </div>
                          <div className="mt-1 font-mono text-lg font-semibold">
                            {(analyticsData.activeVisitors ?? 0).toLocaleString(
                              "sl-SI"
                            )}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                          <div className="text-[var(--gp-ink-muted)]">
                            Ogledi 7d
                          </div>
                          <div className="mt-1 font-mono text-lg font-semibold">
                            {(
                              analyticsData.pageviews7d ??
                              analyticsData.pageviews
                            ).toLocaleString("sl-SI")}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                          <div className="text-[var(--gp-ink-muted)]">
                            Ogledi 30d
                          </div>
                          <div className="mt-1 font-mono text-lg font-semibold">
                            {(
                              analyticsData.pageviews30d ??
                              analyticsData.pageviews
                            ).toLocaleString("sl-SI")}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                          <div className="text-[var(--gp-ink-muted)]">
                            Edinstveni 30d
                          </div>
                          <div className="mt-1 font-mono text-lg font-semibold">
                            {(
                              analyticsData.visitors30d ??
                              analyticsData.visitors
                            ).toLocaleString("sl-SI")}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                          <div className="text-[var(--gp-ink-muted)]">
                            Obiski 30d
                          </div>
                          <div className="mt-1 font-mono text-lg font-semibold">
                            {(
                              analyticsData.visits30d ??
                              analyticsData.visits ??
                              0
                            ).toLocaleString("sl-SI")}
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
                        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                          <div className="text-[var(--gp-ink-muted)]">
                            Povpr. trajanje
                          </div>
                          <div className="mt-1 font-mono text-lg font-semibold">
                            {(() => {
                              const sec = analyticsData.avgVisitDurationSec ?? 0
                              const m = Math.floor(sec / 60)
                              const s = sec % 60

                              return m > 0 ? `${m}m ${s}s` : `${s}s`
                            })()}
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-4 md:grid-cols-2">
                        {[
                          {
                            title: "Najbolj obiskane strani",
                            items: analyticsData.topPages,
                          },
                          {
                            title: "Viri prometa",
                            items: analyticsData.referrers,
                          },
                          {
                            title: "Jeziki brskalnika",
                            items: analyticsData.languages ?? [],
                          },
                          {
                            title: "Dogodki po meri",
                            items: analyticsData.events ?? [],
                          },
                          {
                            title: "Naprave",
                            items: analyticsData.devices ?? [],
                          },
                          {
                            title: "Brskalniki",
                            items: analyticsData.browsers ?? [],
                          },
                        ].map((card) => (
                          <div
                            key={card.title}
                            className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3"
                          >
                            <div className="mb-2 font-mono text-[var(--gp-ink-muted)]">
                              {card.title}
                            </div>
                            {card.items.length === 0 ? (
                              <p className="text-[var(--gp-ink-muted)]">
                                Ni podatkov.
                              </p>
                            ) : (
                              <ul className="space-y-1 font-mono text-[11px]">
                                {card.items.map((item) => (
                                  <li
                                    key={`${card.title}-${item.x}`}
                                    className="flex justify-between gap-2"
                                  >
                                    <span className="truncate">{item.x}</span>
                                    <span className="text-[var(--gp-ink-muted)]">
                                      {item.y.toLocaleString("sl-SI")}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="text-[var(--gp-ink-muted)]">
                      Nalagam Umami analitiko...
                    </p>
                  )}

                  <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3">
                    <div className="mb-2 font-mono text-[var(--gp-ink-muted)]">
                      Razčlenitev poročil po arhetipu (cadastre.report_cache)
                    </div>
                    {!codelistsData ||
                    codelistsData.archetypeBreakdown.length === 0 ? (
                      <p className="text-[var(--gp-ink-muted)]">
                        Ni predpomnjenih poročil v report_cache.
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        {codelistsData.archetypeBreakdown.map((item) => (
                          <div
                            key={item.archetype}
                            className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] p-2.5"
                          >
                            <div className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                              {item.archetype}
                            </div>
                            <div className="mt-0.5 font-mono text-base font-semibold">
                              {String(item.cnt)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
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
              {tab === "licenses" ? <LicensesPanel /> : null}

              {tab === "api_keys" ? <ApiKeysPanel /> : null}

              {replyModalOpen && activeContact ? (
                <div
                  role="dialog"
                  aria-modal="true"
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
                >
                  <div className="w-full max-w-xl space-y-3 rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-5 shadow-2xl">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
                          Odgovori stranki
                        </h4>
                        <p className="text-[11px] text-[var(--gp-ink-muted)]">
                          Prejemnik: {activeContact.full_name} &lt;
                          {activeContact.email}&gt;
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyModalOpen(false)}
                        className="rounded border border-[var(--gp-border)] px-2 py-1 font-mono text-[11px]"
                      >
                        Zapri
                      </button>
                    </div>
                    <input
                      type="text"
                      value={replySubject}
                      onChange={(e) => setReplySubject(e.target.value)}
                      placeholder="Zadeva"
                      className="w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-2 font-mono text-xs"
                    />
                    <textarea
                      rows={7}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder="Vpišite odgovor stranki..."
                      className="w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-2 text-xs"
                    />
                    {replyFeedback ? (
                      <p className="font-mono text-[11px] text-amber-300">
                        {replyFeedback}
                      </p>
                    ) : null}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setReplyModalOpen(false)}
                        className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono text-xs"
                      >
                        Prekliči
                      </button>
                      <button
                        type="button"
                        disabled={sendingReply}
                        onClick={() => void sendDirectContactReply()}
                        className="rounded-lg bg-[var(--gp-accent)] px-4 py-1.5 font-mono text-xs font-semibold text-[var(--gp-accent-contrast)] disabled:opacity-60"
                      >
                        {sendingReply ? "Pošiljanje..." : "Pošlji odgovor"}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {tab === "sql" ? (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-lg font-semibold text-[var(--cp-text)]">
                      SQL konzola (samo branje)
                    </h2>
                    <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
                      Omejitev izvajanja 5 s / 1000 vrstic. Izberite hitri
                      predlog ali vnesite lastno poizvedbo SELECT.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {SQL_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setSqlQuery(preset.sql)}
                        className="cp-btn-sm cp-btn-secondary font-mono text-xs"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={5}
                    value={sqlQuery}
                    onChange={(e) => setSqlQuery(e.target.value)}
                    className="w-full rounded-xl border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-3.5 font-mono text-xs text-[var(--cp-text)] focus:border-[var(--cp-accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void runReadOnlySql()}
                    className="cp-btn cp-btn-primary"
                  >
                    Zaženi poizvedbo SELECT
                  </button>
                  {sqlResult ? (
                    <pre className="max-h-[480px] overflow-auto rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] p-4 font-mono text-xs text-[var(--cp-text)]">
                      {sqlResult}
                    </pre>
                  ) : null}
                </div>
              ) : null}

              {/* NAPREDNO: Status storitev */}
              {tab === "services" ? (
                <div className="space-y-4">
                  <div>
                    <h1 className="text-xl font-bold text-[var(--cp-text)]">
                      Stanje storitev
                    </h1>
                    <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
                      Pregled aktivnih najemnikov, modulov in trenutnega stanja
                      zdravja storitev.
                    </p>
                  </div>
                  <div className="cp-table-wrap">
                    <table className="cp-table text-left text-xs">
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
                </div>
              ) : null}

              {/* Promocijske kode */}
              {tab === "promo_codes" ? <PromoCodesTabPanel /> : null}

              {/* Uporabniki */}
              {tab === "users" ? <UsersTabPanel /> : null}

              {/* Odposlana e-pošta */}
              {tab === "emails" ? <EmailsTabPanel /> : null}
            </div>
          </div>
        </main>
      </div>

      {/* Mobile bottom navigation bar (<= 5 items) */}
      <nav
        aria-label="Mobilna navigacija nadzorne plošče"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[var(--cp-border)] bg-[var(--cp-nav-bg)] py-2.5 text-center font-mono text-[11px] backdrop-blur lg:hidden"
      >
        <button
          type="button"
          onClick={() => selectTab("overview")}
          className={
            tab === "overview"
              ? "font-semibold text-[var(--cp-accent)]"
              : "text-[var(--cp-text-muted)]"
          }
        >
          Pregled
        </button>
        <button
          type="button"
          onClick={() => selectTab("orders")}
          className={
            tab === "orders"
              ? "font-semibold text-[var(--cp-accent)]"
              : "text-[var(--cp-text-muted)]"
          }
        >
          Naročila
        </button>
        <button
          type="button"
          onClick={() => selectTab("companies")}
          className={
            tab === "companies"
              ? "font-semibold text-[var(--cp-accent)]"
              : "text-[var(--cp-text-muted)]"
          }
        >
          Podjetja
        </button>
        <button
          type="button"
          onClick={() => selectTab("contacts")}
          className={
            tab === "contacts"
              ? "font-semibold text-[var(--cp-accent)]"
              : "text-[var(--cp-text-muted)]"
          }
        >
          CRM
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="text-[var(--cp-text-muted)]"
        >
          Meni ☰
        </button>
      </nav>
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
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

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const res = await fetch("/api/ops/opn-rules")
        if (!res.ok) return
        const data = (await res.json()) as {
          evidenceDistributionPct?: {
            A: number
            B: number
            C: number
            D: number
          }
          coverageByMunicipality?: {
            municipality_code: string
            municipality_name: string
            eup_zones_count: number
            articles_count: number
          }[]
        }
        if (active) {
          if (data.evidenceDistributionPct) {
            setEvidenceDist(data.evidenceDistributionPct)
          }
          if (data.coverageByMunicipality) {
            setCoverageRows(data.coverageByMunicipality)
          }
        }
      } catch {
        // Leave default telemetry values if endpoint is temporarily unreachable
      }
    }
    void load()

    return () => {
      active = false
    }
  }, [])

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono">
        <span>
          Zanesljivost OPN pravil (A/B/C/D): A: {evidenceDist.A} %, B:{" "}
          {evidenceDist.B} %, C: {evidenceDist.C} %, D: {evidenceDist.D} % ·
          Mestne občine z globinskim OPN:{" "}
          {coverageRows.length > 0 ? coverageRows.length : 12}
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
          className="w-full min-w-0 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-[var(--cp-text)]"
        />
        <input
          value={municipalityId}
          onChange={(e) => setMunicipalityId(e.target.value)}
          placeholder="Občina"
          className="w-full min-w-0 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-[var(--cp-text)]"
        />
        <input
          value={eupCode}
          onChange={(e) => setEupCode(e.target.value)}
          placeholder="Oznaka EUP"
          className="w-full min-w-0 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-[var(--cp-text)]"
        />
        <input
          value={nrpCode}
          onChange={(e) => setNrpCode(e.target.value)}
          placeholder="Oznaka NRP"
          className="w-full min-w-0 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-[var(--cp-text)]"
        />
        <input
          value={parameter}
          onChange={(e) => setParameter(e.target.value)}
          placeholder="Parameter (npr. FZ_MAX)"
          className="w-full min-w-0 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-[var(--cp-text)]"
        />
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Vrednost"
          className="w-full min-w-0 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-[var(--cp-text)]"
        />
        <input
          value={sourceAct}
          onChange={(e) => setSourceAct(e.target.value)}
          placeholder="Predpis (vir)"
          className="w-full min-w-0 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-[var(--cp-text)]"
        />
        <input
          value={citationLocator}
          onChange={(e) => setCitationLocator(e.target.value)}
          placeholder="Člen / odstavek"
          className="w-full min-w-0 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-[var(--cp-text)]"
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
          className="w-full min-w-0 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-[var(--cp-text)]"
        >
          <option value="verbatim">Dobesedno (verbatim)</option>
          <option value="derived">Izpeljano (derived)</option>
          <option value="curated">Urejeno (preverjeno)</option>
          <option value="unverified">Nepreverjeno (unverified)</option>
        </select>
      </div>

      <button
        type="button"
        onClick={() => void publishRule()}
        className="rounded-lg bg-[var(--gp-accent)] px-4 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)]"
      >
        Objavi pravila OPN
      </button>

      {statusMsg ? (
        <pre className="overflow-x-auto rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3 font-mono text-[11px]">
          {statusMsg}
        </pre>
      ) : null}
    </div>
  )
}

type PromoDiscountType = "free_100" | "percent" | "fixed_eur"

interface PromoCodeItem {
  id: string
  code: string
  discount_type: PromoDiscountType
  discount_value: number
  allowed_skus: string[] | null
  max_uses: number | null
  used_count: number
  expires_at: string | null
  is_active: boolean
  created_by: string
  note: string | null
  created_at: string
}

const PROMO_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"

const PROMO_SKU_OPTIONS: readonly { sku: string; label: string }[] = [
  { sku: "pdf_report", label: "PDF poročilo" },
  { sku: "dxf_plan", label: "DXF načrt" },
  { sku: "bundle_pdf_dxf", label: "Paket PDF + DXF" },
  { sku: "bundle_deep_opn", label: "Paket + poglobljeni OPN" },
  { sku: "pack_5", label: "Zaloga 5 kreditov" },
  { sku: "pack_10", label: "Zaloga 10 kreditov" },
  { sku: "b2b_pro_monthly", label: "B2B Pro (mesečno)" },
  { sku: "b2b_pro_annual", label: "B2B Pro (letno)" },
  { sku: "b2b_pro_prepaid_6m", label: "B2B Pro (6m predplačilo)" },
  { sku: "b2b_pro_plus_monthly", label: "B2B Pro+ (mesečno)" },
  { sku: "b2b_pro_plus_annual", label: "B2B Pro+ (letno)" },
  { sku: "b2b_studio_monthly", label: "B2B Studio (mesečno)" },
  { sku: "b2b_studio_annual", label: "B2B Studio (letno)" },
]

function generateClientPromoCode(): string {
  const seg = (len: number) =>
    Array.from(
      { length: len },
      () => PROMO_ALPHABET[Math.floor(Math.random() * PROMO_ALPHABET.length)]
    ).join("")

  return `GP-${seg(4)}-${seg(4)}`
}

function PromoCodesTabPanel() {
  const [items, setItems] = useState<PromoCodeItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const [code, setCode] = useState(() => generateClientPromoCode())
  const [discountType, setDiscountType] =
    useState<PromoDiscountType>("free_100")
  const [discountValue, setDiscountValue] = useState("20")
  const [usageMode, setUsageMode] = useState<"single" | "multi" | "unlimited">(
    "single"
  )
  const [multiCount, setMultiCount] = useState("5")
  const [expiresAt, setExpiresAt] = useState("")
  const [note, setNote] = useState("")
  const [allowedSkus, setAllowedSkus] = useState<string[]>([])

  const toggleAllowedSku = (sku: string) => {
    setAllowedSkus((prev) =>
      prev.includes(sku) ? prev.filter((item) => item !== sku) : [...prev, sku]
    )
  }

  const loadPromoCodes = useCallback(async () => {
    try {
      const res = await fetch("/api/ops/promo-codes")
      if (res.ok) {
        const data = (await res.json()) as { promoCodes?: PromoCodeItem[] }
        setItems(data.promoCodes ?? [])
        setNowMs(Date.now())
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const res = await fetch("/api/ops/promo-codes")
        if (active && res.ok) {
          const data = (await res.json()) as { promoCodes?: PromoCodeItem[] }
          setItems(data.promoCodes ?? [])
          setNowMs(Date.now())
        }
      } finally {
        if (active) setLoading(false)
      }
    })()

    return () => {
      active = false
    }
  }, [])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    const maxUses =
      usageMode === "single"
        ? 1
        : usageMode === "multi"
          ? Math.max(1, Math.trunc(Number(multiCount)) || 1)
          : null

    const parsedDiscount = Number(discountValue.replace(",", ".")) || 0
    let normalizedExpiresIso: string | null = null
    if (expiresAt.trim()) {
      const slMatch = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(
        expiresAt.trim()
      )
      if (slMatch) {
        const [, dd, mm, yyyy] = slMatch
        normalizedExpiresIso = `${yyyy}-${mm!.padStart(2, "0")}-${dd!.padStart(2, "0")}T23:59:59Z`
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(expiresAt.trim())) {
        normalizedExpiresIso = `${expiresAt.trim()}T23:59:59Z`
      } else {
        setErrorMsg(
          "Datum 'Velja do' vnesite v obliki dd. mm. llll (npr. 31. 12. 2026)."
        )
        setBusy(false)

        return
      }
    }

    try {
      const res = await fetch("/api/ops/promo-codes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "create",
          code: code.trim() || null,
          discountType,
          discountValue: discountType === "free_100" ? 100 : parsedDiscount,
          maxUses,
          expiresAt: normalizedExpiresIso,
          allowedSkus: allowedSkus.length > 0 ? allowedSkus : null,
          note: note.trim() || null,
        }),
      })
      const data = (await res.json()) as {
        promoCode?: PromoCodeItem
        error?: string
      }
      if (!res.ok || !data.promoCode) {
        setErrorMsg(data.error ?? "Promocijske kode ni bilo mogoče ustvariti.")

        return
      }
      setSuccessMsg(`Koda ${data.promoCode.code} je ustvarjena in aktivna.`)
      setCode(generateClientPromoCode())
      setAllowedSkus([])
      setNote("")
      await loadPromoCodes()
    } catch {
      setErrorMsg("Napaka pri povezavi s strežnikom.")
    } finally {
      setBusy(false)
    }
  }

  const handleToggle = async (item: PromoCodeItem) => {
    setErrorMsg(null)
    const res = await fetch("/api/ops/promo-codes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "toggle",
        id: item.id,
        isActive: !item.is_active,
      }),
    })
    if (res.ok) {
      await loadPromoCodes()
    } else {
      const data = (await res.json()) as { error?: string }
      setErrorMsg(data.error ?? "Posodobitev stanja kode ni uspela.")
    }
  }

  const handleCopy = async (item: PromoCodeItem) => {
    try {
      await navigator.clipboard.writeText(item.code)
      setCopiedId(item.id)
      setTimeout(() => {
        setCopiedId(null)
      }, 1500)
    } catch {
      // Clipboard API unavailable
    }
  }

  const formatDiscount = (item: PromoCodeItem) => {
    if (item.discount_type === "free_100") return "100 % brezplačno"
    if (item.discount_type === "percent") return `${item.discount_value} %`

    return formatEur(Number(item.discount_value))
  }

  const getStatusLabel = (item: PromoCodeItem) => {
    if (!item.is_active) {
      return { text: "Preklicana", cls: "bg-red-500/15 text-red-300" }
    }
    if (item.expires_at && Date.parse(item.expires_at) <= nowMs) {
      return { text: "Potekla", cls: "bg-amber-500/15 text-amber-300" }
    }
    if (item.max_uses !== null && item.used_count >= item.max_uses) {
      return { text: "Porabljena", cls: "bg-zinc-500/20 text-zinc-300" }
    }

    return { text: "Aktivna", cls: "bg-emerald-500/15 text-emerald-300" }
  }

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--cp-text)]">
            Promocijske kode
          </h2>
          <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
            Upravljanje kod za popust in 100 % brezplačnih testnih kod.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="cp-btn cp-btn-primary"
        >
          + Nova promocijska koda
        </button>
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Nova promocijska koda"
        subtitle="Ustvaril: prijavljen operater (avtomatsko)"
        widthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
              Nova promocijska koda
            </h3>
            <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
              Ustvaril: prijavljen operater (avtomatsko)
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                Koda (prazno = samodejno GP-XXXX-XXXX)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="GP-XXXX-XXXX"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={() => setCode(generateClientPromoCode())}
                  className="shrink-0 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono text-[11px] hover:border-[var(--gp-accent)]"
                >
                  Generiraj novo
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                Vrsta popusta
              </label>
              <div className="flex gap-1.5">
                <select
                  value={discountType}
                  onChange={(e) =>
                    setDiscountType(
                      e.target.value as "free_100" | "percent" | "fixed_eur"
                    )
                  }
                  className="min-w-0 flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
                >
                  <option value="free_100">100 % brezplačno (tester)</option>
                  <option value="percent">% popust</option>
                  <option value="fixed_eur">Fiksni znesek €</option>
                </select>
                {discountType !== "free_100" ? (
                  <input
                    type="number"
                    step={discountType === "percent" ? "1" : "0.01"}
                    min="0.01"
                    max={discountType === "percent" ? "100" : undefined}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    aria-label="Vrednost popusta"
                    className="w-24 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
                  />
                ) : null}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                Število uporab
              </label>
              <div className="flex gap-1.5">
                <select
                  value={usageMode}
                  onChange={(e) =>
                    setUsageMode(
                      e.target.value as "single" | "multi" | "unlimited"
                    )
                  }
                  className="min-w-0 flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
                >
                  <option value="single">Enkratna (1×)</option>
                  <option value="multi">Večkratna (N×)</option>
                  <option value="unlimited">Neomejena</option>
                </select>
                {usageMode === "multi" ? (
                  <input
                    type="number"
                    min="2"
                    value={multiCount}
                    onChange={(e) => setMultiCount(e.target.value)}
                    aria-label="Maksimalno število uporab"
                    className="w-20 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
                  />
                ) : null}
              </div>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                Velja do (dd. mm. llll, neobvezno)
              </label>
              <input
                type="text"
                inputMode="numeric"
                lang="sl"
                placeholder="dd. mm. llll"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                Opis / namen (priporočeno)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="npr. Testni dostop za geodeta Janeza"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="shrink-0 rounded-lg bg-[var(--gp-accent)] px-4 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)] disabled:opacity-50"
                >
                  {busy ? "Shranjujem..." : "Ustvari promocijsko kodo"}
                </button>
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
                Veljavni paketi (prazno = vsi paketi)
              </label>
              {allowedSkus.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setAllowedSkus([])}
                  className="font-mono text-[10px] text-[var(--gp-accent)] hover:underline"
                >
                  Počisti izbor ({allowedSkus.length})
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PROMO_SKU_OPTIONS.map((opt) => {
                const checked = allowedSkus.includes(opt.sku)

                return (
                  <label
                    key={opt.sku}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[10px] transition ${
                      checked
                        ? "border-[var(--gp-accent)] bg-[var(--gp-accent)]/15 text-[var(--gp-ink)]"
                        : "border-[var(--gp-border)] bg-[var(--gp-surface)] text-[var(--gp-ink-muted)] hover:border-[var(--gp-ink-muted)]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleAllowedSku(opt.sku)}
                      className="h-3 w-3 accent-[var(--gp-accent)]"
                    />
                    <span>{opt.label}</span>
                  </label>
                )
              })}
            </div>
          </div>

          {errorMsg ? (
            <p className="font-mono text-[11px] text-red-400">{errorMsg}</p>
          ) : null}
          {successMsg ? (
            <p className="font-mono text-[11px] text-emerald-400">
              {successMsg}
            </p>
          ) : null}
        </form>
      </Drawer>

      <div className="overflow-x-auto rounded-xl border border-[var(--cp-border)]">
        <table className="w-full text-left font-mono text-[11px]">
          <thead className="border-b border-[var(--gp-border)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]">
            <tr>
              <th className="px-3 py-2.5">Koda</th>
              <th className="px-3 py-2.5">Popust</th>
              <th className="px-3 py-2.5">Paketi</th>
              <th className="px-3 py-2.5">Poraba (used/max)</th>
              <th className="px-3 py-2.5">Velja do</th>
              <th className="px-3 py-2.5">Ustvaril</th>
              <th className="px-3 py-2.5">Opis</th>
              <th className="px-3 py-2.5">Stanje</th>
              <th className="px-3 py-2.5 text-right">Akcija</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--gp-border)]">
            {loading ? (
              <tr>
                <td
                  colSpan={9}
                  className="px-3 py-6 text-center text-[var(--gp-ink-muted)]"
                >
                  Nalagam promocijske kode...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td
                  colSpan={9}
                  className="px-3 py-6 text-center text-[var(--gp-ink-muted)]"
                >
                  Ni še ustvarjenih promocijskih kod.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const status = getStatusLabel(item)

                return (
                  <tr key={item.id} className="hover:bg-[var(--gp-bg)]/50">
                    <td className="px-3 py-2.5 font-semibold text-[var(--gp-ink)]">
                      <div className="flex items-center gap-2">
                        <span>{item.code}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(item)}
                          className="rounded border border-[var(--gp-border)] px-1.5 py-0.5 text-[10px] text-[var(--gp-ink-muted)] hover:border-[var(--gp-accent)] hover:text-[var(--gp-ink)]"
                        >
                          {copiedId === item.id ? "Kopirano" : "Kopiraj"}
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">{formatDiscount(item)}</td>
                    <td
                      className="max-w-[180px] truncate px-3 py-2.5 text-[var(--gp-ink-muted)]"
                      title={
                        item.allowed_skus && item.allowed_skus.length > 0
                          ? item.allowed_skus.join(", ")
                          : "Vsi paketi"
                      }
                    >
                      {item.allowed_skus && item.allowed_skus.length > 0
                        ? item.allowed_skus.join(", ")
                        : "Vsi paketi"}
                    </td>
                    <td className="px-3 py-2.5">
                      {item.used_count} /{" "}
                      {item.max_uses === null ? "∞" : item.max_uses}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--gp-ink-muted)]">
                      {item.expires_at
                        ? formatSlDate(item.expires_at)
                        : "Brez roka"}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--gp-ink-muted)]">
                      {item.created_by}
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-2.5 text-[var(--gp-ink-muted)]">
                      {item.note || "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${status.cls}`}
                      >
                        {status.text}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => void handleToggle(item)}
                        className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold ${
                          item.is_active
                            ? "border-red-500/40 text-red-300 hover:bg-red-500/10"
                            : "border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
                        }`}
                      >
                        {item.is_active ? "Prekliči" : "Aktiviraj"}
                      </button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

interface AdminUserRow {
  id: string
  name: string | null
  email: string
  role: "admin" | "user" | "b2b" | "revoked"
  created_at: string
  email_verified: boolean
  passkey_count?: number
  company_id: string | null
  company_name: string | null
  company_tax_number: string | null
}

interface CompanySelectOption {
  id: string
  legal_name: string
  tax_number: string | null
}

const USER_ROLE_LABELS: Record<string, string> = {
  admin: "Administrator",
  user: "Uporabnik",
  b2b: "Podjetje / B2B",
  revoked: "Preklican dostop",
}

type UserRoleOption = "admin" | "user" | "b2b"

function UsersTabPanel() {
  const [users, setUsers] = useState<AdminUserRow[]>([])
  const [companies, setCompanies] = useState<CompanySelectOption[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [role, setRole] = useState<UserRoleOption>("admin")
  const [companyId, setCompanyId] = useState("")
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [inviteResult, setInviteResult] = useState<null | {
    inviteUrl: string
    email: string
    emailSent: boolean
  }>(null)
  const [copiedInvite, setCopiedInvite] = useState(false)

  const loadUsers = useCallback(async () => {
    try {
      const res = await fetch("/api/ops/users")
      if (!res.ok) return
      const data = (await res.json()) as {
        users?: AdminUserRow[]
        companies?: CompanySelectOption[]
      }
      setUsers(data.users ?? [])
      setCompanies(data.companies ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const res = await fetch("/api/ops/users")
        if (!res.ok || cancelled) return
        const data = (await res.json()) as {
          users?: AdminUserRow[]
          companies?: CompanySelectOption[]
        }
        if (!cancelled) {
          setUsers(data.users ?? [])
          setCompanies(data.companies ?? [])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()

    return () => {
      cancelled = true
    }
  }, [])

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErrorMsg(null)
    setInviteResult(null)
    try {
      const res = await fetch("/api/ops/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          name: name.trim(),
          role,
          companyId: companyId || null,
        }),
      })
      const data = (await res.json()) as {
        user?: AdminUserRow
        inviteUrl?: string
        magicLink?: string
        emailSent?: boolean
        error?: string
      }
      const link = data.magicLink ?? data.inviteUrl
      if (!res.ok || !link) {
        setErrorMsg(data.error ?? "Povabila ni bilo mogoče ustvariti.")

        return
      }
      if (data.user) {
        const createdUser = data.user
        setUsers((prev) => [
          createdUser,
          ...prev.filter((u) => u.id !== createdUser.id),
        ])
      }
      setInviteResult({
        inviteUrl: link,
        email: email.trim(),
        emailSent: Boolean(data.emailSent),
      })
      setEmail("")
      setName("")
      setCompanyId("")
      await loadUsers()
    } catch {
      setErrorMsg("Omrežna napaka pri ustvarjanju povabila.")
    } finally {
      setBusy(false)
    }
  }

  const handleRoleChange = async (userId: string, nextRole: UserRoleOption) => {
    await fetch("/api/ops/users", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, action: "change_role", role: nextRole }),
    })
    await loadUsers()
  }

  const handleRevoke = async (userId: string) => {
    await fetch("/api/ops/users", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, action: "revoke" }),
    })
    await loadUsers()
  }

  const handleDeleteUser = async (user: AdminUserRow) => {
    setErrorMsg(null)
    try {
      const res = await fetch("/api/ops/users", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: user.id }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok) {
        setErrorMsg(data.error ?? "Uporabnika ni bilo mogoče izbrisati.")

        return
      }
      setUsers((prev) => prev.filter((item) => item.id !== user.id))
      await loadUsers()
    } catch {
      setErrorMsg("Omrežna napaka pri brisanju uporabnika.")
    }
  }

  const handleCopyInvite = async () => {
    if (!inviteResult?.inviteUrl) return
    try {
      await navigator.clipboard.writeText(inviteResult.inviteUrl)
      setCopiedInvite(true)
      setTimeout(() => setCopiedInvite(false), 1800)
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--cp-text)]">
            Uporabniki
          </h2>
          <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
            Povabila brez gesla, vloge in dostop do nadzorne plošče.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="cp-btn cp-btn-primary"
        >
          + Povabi uporabnika
        </button>
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Povabi uporabnika (brez gesla)"
        subtitle="Enkratna čarobna povezava za prijavo in Passkey"
        widthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleInvite(e)} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
              Povabi uporabnika (brez gesla)
            </h3>
            <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
              Enkratna čarobna povezava za prijavo in Passkey
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-4">
            <div>
              <label className="mb-1 block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                E-naslov
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="anze@podjetje.si"
                className="w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                Ime in priimek
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Anže Novak"
                className="w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                Vloga
              </label>
              <select
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as "admin" | "user" | "b2b")
                }
                className="w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
              >
                <option value="admin">Administrator</option>
                <option value="user">Uporabnik</option>
                <option value="b2b">Podjetje / B2B</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[11px] text-[var(--gp-ink-muted)]">
                Povezano podjetje (neobvezno)
              </label>
              <select
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="w-full rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
              >
                <option value="">Brez podjetja</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.legal_name}
                    {c.tax_number ? ` (${c.tax_number})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[var(--gp-accent)] px-4 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)] disabled:opacity-50"
            >
              {busy ? "Pošiljam povabilo..." : "Povabi uporabnika"}
            </button>

            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-1.5 font-mono text-[11px] text-red-300"
              >
                {errorMsg}
              </div>
            ) : null}
          </div>

          {inviteResult ? (
            <div className="space-y-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/20 p-3 font-mono text-[11px]">
              <p className="text-emerald-300">
                Povabilo pripravljeno za {inviteResult.email}
                {inviteResult.emailSent
                  ? " (e-pošta poslana prek Resend)."
                  : " (kopirajte spodnjo povezavo in jo pošljite uporabniku)."}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteResult.inviteUrl}
                  className="min-w-0 flex-1 rounded border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2 py-1 text-[10px] text-[var(--gp-ink)]"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyInvite()}
                  className="rounded border border-emerald-500/40 px-2.5 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/10"
                >
                  {copiedInvite ? "Kopirano" : "Kopiraj povezavo"}
                </button>
              </div>
            </div>
          ) : null}
        </form>
      </Drawer>

      <div className="overflow-x-auto rounded-xl border border-[var(--cp-border)]">
        <table className="w-full text-left font-mono text-[11px]">
          <thead className="border-b border-[var(--gp-border)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]">
            <tr>
              <th className="px-3 py-2.5">Ime / Tip</th>
              <th className="px-3 py-2.5">E-naslov</th>
              <th className="px-3 py-2.5">Vloga</th>
              <th className="px-3 py-2.5">Preverjanje / Passkey</th>
              <th className="px-3 py-2.5">Povezano podjetje</th>
              <th className="px-3 py-2.5">Registracija</th>
              <th className="px-3 py-2.5 text-right">Dejanja</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--gp-border)]">
            {loading ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-6 text-center text-[var(--gp-ink-muted)]"
                >
                  Nalagam uporabnike...
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-6 text-center text-[var(--gp-ink-muted)]"
                >
                  Ni registriranih uporabnikov.
                </td>
              </tr>
            ) : (
              [...users]
                .sort((a, b) =>
                  a.role === "admin" && b.role !== "admin"
                    ? -1
                    : b.role === "admin" && a.role !== "admin"
                      ? 1
                      : 0
                )
                .map((u) => (
                  <tr key={u.id} className="hover:bg-[var(--gp-bg)]/50">
                    <td className="px-3 py-2.5 font-semibold text-[var(--gp-ink)]">
                      <div>{u.name || "—"}</div>
                      <span
                        className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-[9px] font-medium ${
                          u.role === "admin"
                            ? "bg-purple-950/60 text-purple-300"
                            : "bg-zinc-800 text-zinc-300"
                        }`}
                      >
                        {u.role === "admin"
                          ? "Operater platforme"
                          : "Stranka / B2B"}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-[var(--gp-ink)]">
                      {u.email}
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        aria-label={`Vloga za ${u.email}`}
                        value={u.role === "revoked" ? "user" : u.role}
                        disabled={u.role === "revoked"}
                        onChange={(e) =>
                          void handleRoleChange(
                            u.id,
                            e.target.value as "admin" | "user" | "b2b"
                          )
                        }
                        className="rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2 py-1 text-[10px]"
                      >
                        <option value="admin">Administrator</option>
                        <option value="user">Uporabnik</option>
                        <option value="b2b">Podjetje / B2B</option>
                      </select>
                      {u.role === "revoked" ? (
                        <span className="ml-1.5 rounded bg-red-950/60 px-1.5 py-0.5 text-[10px] text-red-300">
                          {USER_ROLE_LABELS.revoked}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] ${
                            u.email_verified
                              ? "bg-emerald-950/60 text-emerald-300"
                              : "bg-amber-950/60 text-amber-300"
                          }`}
                        >
                          {u.email_verified ? "E-pošta OK" : "Nepreverjen"}
                        </span>
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                          Passkey: {u.passkey_count ?? 0}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-[var(--gp-ink-muted)]">
                      {u.company_name
                        ? `${u.company_name}${u.company_tax_number ? ` (${u.company_tax_number})` : ""}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--gp-ink-muted)]">
                      {formatDateSl(u.created_at)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {u.role !== "revoked" ? (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(u.id)}
                            className="rounded-lg border border-red-500/40 px-2.5 py-1 text-[10px] font-semibold text-red-300 hover:bg-red-500/10"
                          >
                            Odstrani dostop
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRoleChange(u.id, "user")}
                            className="rounded-lg border border-emerald-500/40 px-2.5 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/10"
                          >
                            Obnovi dostop
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteUser(u)}
                          className="rounded-lg border border-[var(--gp-border)] px-2.5 py-1 text-[10px] font-semibold text-[var(--gp-ink-muted)] hover:border-red-500/40 hover:text-red-300"
                        >
                          Izbriši
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

interface EmailLogRow {
  dedupe_key: string
  to_email: string
  template: string | null
  provider_message_id: string | null
  sent_at: string
  error: string | null
  dedupe_scope: string | null
}

function EmailsTabPanel() {
  const [emails, setEmails] = useState<EmailLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")

  const loadEmails = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/ops/emails", { cache: "no-store" })
      if (res.ok) {
        const data = (await res.json()) as { emails?: EmailLogRow[] }
        setEmails(data.emails ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const res = await fetch("/api/ops/emails", { cache: "no-store" })
        if (active && res.ok) {
          const data = (await res.json()) as { emails?: EmailLogRow[] }
          setEmails(data.emails ?? [])
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [])

  const query = search.trim().toLowerCase()
  const filteredEmails = query
    ? emails.filter((em) =>
        `${em.to_email} ${em.template ?? ""} ${em.dedupe_scope ?? ""} ${em.dedupe_key} ${em.error ?? ""}`
          .toLowerCase()
          .includes(query)
      )
    : emails

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--cp-text)]">
            Odposlana e-pošta
          </h1>
          <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
            Dnevnik poslanih transakcijskih sporočil, predlog in morebitnih
            napak pri dostavi.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Išči e-naslov ali predlogo..."
            aria-label="Išči odposlano e-pošto"
            className="cp-input w-56 text-xs sm:w-64"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadEmails()}
            className="cp-btn cp-btn-secondary"
          >
            {loading ? "Osvežujem..." : "Osveži"}
          </button>
        </div>
      </div>

      <div className="cp-table-wrap">
        <table className="cp-table text-left font-mono text-[11px]">
          <thead>
            <tr>
              <th>Čas</th>
              <th>Prejemnik</th>
              <th>Predloga</th>
              <th>Status</th>
              <th>Ključ / Opomba</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td
                  colSpan={5}
                  className="py-6 text-center text-[var(--cp-text-muted)]"
                >
                  Nalagam odposlano e-pošto...
                </td>
              </tr>
            ) : filteredEmails.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="py-6 text-center text-[var(--cp-text-muted)]"
                >
                  {query
                    ? "Ni zadetkov za iskalni niz."
                    : "Ni zabeležene odposlane e-pošte."}
                </td>
              </tr>
            ) : (
              filteredEmails.map((em) => (
                <tr key={em.dedupe_key}>
                  <td className="cp-num whitespace-nowrap text-[var(--cp-text-muted)]">
                    {formatDateTimeSl(em.sent_at)}
                  </td>
                  <td className="text-[var(--cp-text)]">{em.to_email}</td>
                  <td className="text-[var(--cp-text-muted)]">
                    {em.template ?? "—"}
                  </td>
                  <td>
                    <span
                      className={`cp-badge text-[10px] ${
                        em.error ? "cp-badge-err" : "cp-badge-ok"
                      }`}
                    >
                      {em.error ? "Napaka" : "Poslano"}
                    </span>
                  </td>
                  <td className="max-w-xs truncate text-[var(--cp-text-muted)]">
                    {em.error ?? em.dedupe_scope ?? em.dedupe_key}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
