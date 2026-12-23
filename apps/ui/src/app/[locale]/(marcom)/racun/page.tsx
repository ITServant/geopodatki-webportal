import {
  BUSINESS_RATE_CARD,
  CREDIT_PACK_RATE_CARD,
  ENTITLEMENT_MATRIX,
  PREPAID_PRO_SEPA_OPTION,
} from "@itservant/mod-ops"
import type { Metadata } from "next"
import { headers } from "next/headers"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { getSessionSSR } from "@/lib/auth"
import { reconcileOrderOnReturn } from "@/lib/reconcile-stripe-order"

import { RacunClient } from "./_components/RacunClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Moj račun | geopodatki.si",
  description:
    "Upravljanje nakupov, shranjenih parcel, naročnine Pro, ekipnih sedežev in API ključev na portalu geopodatki.si.",
  robots: {
    index: false,
    follow: false,
  },
}

const QUOTA_BY_SKU: Record<string, string> = {
  b2b_pro_monthly: `${String(ENTITLEMENT_MATRIX.pro.monthlyReports)} celotnih paketov/mesec`,
  b2b_pro_plus_monthly: `${String(ENTITLEMENT_MATRIX.pro_plus.monthlyReports)} celotnih paketov/mesec`,
  b2b_studio_monthly: `${String(ENTITLEMENT_MATRIX.studio.monthlyReports)} celotnih paketov/mesec`,
  b2b_pro_prepaid_6m: `${String(PREPAID_PRO_SEPA_OPTION.packagesIncluded)} paketov v 6 mesecih`,
  pack_5: "5× Celoten paket (veljavnost 12 mesecev)",
  pack_10: "10× Celoten paket (veljavnost 12 mesecev)",
}

export default async function RacunPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>
  searchParams: Promise<{
    plan?: string
    billing?: string
    checkout?: string
    order?: string
    session_id?: string
  }>
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams])
  setRequestLocale(locale)

  const reqHeaders = await headers()
  if (query.order) {
    await reconcileOrderOnReturn(query.order, {
      sessionId: query.session_id,
      requestHeaders: reqHeaders,
    })
  }

  let initialSignedIn = false
  let initialUserEmail: string | null = null
  try {
    const session = await getSessionSSR(reqHeaders)
    initialSignedIn = Boolean(session?.user?.id)
    initialUserEmail = session?.user?.email ?? null
  } catch {
    // Keep default signed-out initial state on transient SSR session errors
  }

  const normalizedPlan =
    query.plan === "b2b_pro_6m_sepa"
      ? PREPAID_PRO_SEPA_OPTION.sku
      : (query.plan ?? null)

  const planOptions = [
    ...BUSINESS_RATE_CARD.map((p) => ({
      sku: p.sku,
      nameSl: p.nameSl,
      monthlyEur: p.amountEur,
      annualMonthlyEur: p.annualMonthlyEur ?? p.amountEur,
      quotaLabelSl: QUOTA_BY_SKU[p.sku] ?? "",
    })),
    {
      sku: PREPAID_PRO_SEPA_OPTION.sku,
      nameSl: PREPAID_PRO_SEPA_OPTION.nameSl,
      monthlyEur: PREPAID_PRO_SEPA_OPTION.amountEur,
      annualMonthlyEur: PREPAID_PRO_SEPA_OPTION.amountEur,
      quotaLabelSl: QUOTA_BY_SKU[PREPAID_PRO_SEPA_OPTION.sku] ?? "",
    },
    ...CREDIT_PACK_RATE_CARD.map((p) => ({
      sku: p.sku,
      nameSl: p.nameSl,
      monthlyEur: p.amountEur,
      annualMonthlyEur: p.amountEur,
      quotaLabelSl: QUOTA_BY_SKU[p.sku] ?? "",
    })),
  ]

  return (
    <RacunClient
      initialPlan={normalizedPlan}
      initialBilling={query.billing === "annual" ? "annual" : "monthly"}
      initialSignedIn={initialSignedIn}
      initialUserEmail={initialUserEmail}
      checkoutSuccess={query.checkout === "success"}
      checkoutPending={query.checkout === "pending"}
      checkoutOrderId={query.order ?? null}
      planOptions={planOptions}
    />
  )
}
