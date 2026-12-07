import { NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { CenikTabbedView } from "@/components/cenik/CenikTabbedView"
import { loadActivePricingSegment } from "@/lib/pricing-loader"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Cenik za podjetja | geopodatki.si",
  description:
    "Mesečni in letni paketi Pro, Pro+ ter Studio za geodete, arhitekte in agencije. Cena je končna.",
}

export default async function CenikPodjetjaPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const [consumerItems, businessPlans] = await Promise.all([
    loadActivePricingSegment("consumer"),
    loadActivePricingSegment("business"),
  ])

  return (
    <CenikTabbedView
      initialTab="podjetja"
      consumerItems={consumerItems}
      businessPlans={businessPlans}
      nonVatLabel={NON_VAT_PRICE_LABEL}
    />
  )
}
