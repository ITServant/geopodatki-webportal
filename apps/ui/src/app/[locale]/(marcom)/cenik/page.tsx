import { NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import {
  CenikTabbedView,
  type CenikTab,
} from "@/components/cenik/CenikTabbedView"
import { loadActivePricingSegment } from "@/lib/pricing-loader"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Cenik | geopodatki.si",
  description:
    "Pregled cen za zasebnike (enkratna poročila in DXF/GPKG) ter podjetja (paketi Pro, Pro+, Studio in krediti). Cena je končna.",
}

export default async function CenikPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: Locale }>
  searchParams: Promise<{ tab?: string }>
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams])
  setRequestLocale(locale)

  const initialTab: CenikTab =
    query.tab === "podjetja" ? "podjetja" : "zasebniki"

  const [consumerItems, businessPlans, creditPacks] = await Promise.all([
    loadActivePricingSegment("consumer"),
    loadActivePricingSegment("business"),
    loadActivePricingSegment("credits"),
  ])

  return (
    <CenikTabbedView
      initialTab={initialTab}
      consumerItems={consumerItems}
      businessPlans={businessPlans}
      creditPacks={creditPacks}
      nonVatLabel={NON_VAT_PRICE_LABEL}
    />
  )
}
