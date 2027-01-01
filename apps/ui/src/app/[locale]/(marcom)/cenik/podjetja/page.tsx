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
  alternates: {
    canonical: "https://geopodatki.si/cenik/podjetja",
  },
  openGraph: {
    title: "Cenik za podjetja | geopodatki.si",
    description:
      "Mesečni in letni paketi Pro, Pro+ ter Studio za geodete, arhitekte in agencije. Cena je končna.",
    url: "https://geopodatki.si/cenik/podjetja",
    siteName: "geopodatki.si",
    locale: "sl_SI",
    type: "website",
    images: [
      {
        url: `/api/og?title=${encodeURIComponent("Cenik za podjetja")}`,
        width: 1200,
        height: 630,
        alt: "Cenik za podjetja | geopodatki.si",
      },
    ],
  },
}

export default async function CenikPodjetjaPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const [consumerItems, creditPacks, businessPlans] = await Promise.all([
    loadActivePricingSegment("consumer"),
    loadActivePricingSegment("credits"),
    loadActivePricingSegment("business"),
  ])

  return (
    <CenikTabbedView
      initialTab="podjetja"
      consumerItems={consumerItems}
      creditPacks={creditPacks}
      businessPlans={businessPlans}
      nonVatLabel={NON_VAT_PRICE_LABEL}
    />
  )
}
