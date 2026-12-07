import { BUSINESS_RATE_CARD, PREPAID_PRO_SEPA_OPTION } from "@itservant/mod-ops"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { RacunClient } from "./_components/RacunClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Moj račun | geopodatki.si",
  description:
    "Upravljanje nakupov, shranjenih parcel, naročnine Pro, ekipnih sedežev in API ključev na portalu geopodatki.si.",
}

export default async function RacunPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>
  searchParams: Promise<{ plan?: string; billing?: string }>
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams])
  setRequestLocale(locale)

  const planOptions = [
    ...BUSINESS_RATE_CARD.map((p) => ({
      sku: p.sku,
      nameSl: p.nameSl,
      monthlyEur: p.amountEur,
      annualMonthlyEur: p.annualMonthlyEur ?? p.amountEur,
    })),
    {
      sku: PREPAID_PRO_SEPA_OPTION.sku,
      nameSl: PREPAID_PRO_SEPA_OPTION.nameSl,
      monthlyEur: PREPAID_PRO_SEPA_OPTION.amountEur,
      annualMonthlyEur: PREPAID_PRO_SEPA_OPTION.amountEur,
    },
  ]

  return (
    <RacunClient
      initialPlan={query.plan ?? null}
      initialBilling={query.billing === "annual" ? "annual" : "monthly"}
      planOptions={planOptions}
    />
  )
}
