import { CREDIT_PACK_RATE_CARD, NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import type { Metadata } from "next"
import { headers } from "next/headers"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { getSessionSSR } from "@/lib/auth"
import { loadActivePricingSegment } from "@/lib/pricing-loader"

import { B2bCheckoutClient } from "./_components/B2bCheckoutClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "B2B naročilo in aktivacija | geopodatki.si",
  description:
    "Hitra B2B sklenitev poslovnega paketa ali projektne zaloge s kartico (Stripe) ali SEPA predračunom.",
  robots: { index: false, follow: false },
}

export default async function B2bCheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>
  searchParams: Promise<{ plan?: string; billing?: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const resolvedSearch = await searchParams
  const requestedPlan = resolvedSearch.plan?.trim() || "b2b_pro_plus_monthly"
  const requestedBilling =
    resolvedSearch.billing === "annual" ? "annual" : "monthly"

  const loadCredits = async () => {
    try {
      return await loadActivePricingSegment("credits")
    } catch {
      return CREDIT_PACK_RATE_CARD
    }
  }
  const loadSession = async () => {
    try {
      return await getSessionSSR(await headers())
    } catch {
      return null
    }
  }

  const [businessPlans, creditPacks, session] = await Promise.all([
    loadActivePricingSegment("business"),
    loadCredits(),
    loadSession(),
  ])

  const allPlans = [...businessPlans, ...creditPacks]

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <main className="mx-auto w-full max-w-[1200px] px-4 py-8 sm:px-6 lg:px-8">
        <B2bCheckoutClient
          plans={allPlans}
          initialPlanSku={requestedPlan}
          initialBillingCycle={requestedBilling}
          sessionEmail={session?.user?.email ?? null}
          nonVatLabel={NON_VAT_PRICE_LABEL}
        />
      </main>
      <MarcomFooter />
    </div>
  )
}
