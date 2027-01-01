import { NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { CenikTabbedView } from "@/components/cenik/CenikTabbedView"
import { loadActivePricingSegment } from "@/lib/pricing-loader"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Cenik za zasebnike | geopodatki.si",
  description:
    "Enkratni nakupi poročil o nepremičnini, DXF/GPKG izvozov in paketov za primerjavo parcel. Cena je končna.",
  alternates: {
    canonical: "https://geopodatki.si/cenik/zasebniki",
  },
  openGraph: {
    title: "Cenik za zasebnike | geopodatki.si",
    description:
      "Enkratni nakupi poročil o nepremičnini, DXF/GPKG izvozov in paketov za primerjavo parcel. Cena je končna.",
    url: "https://geopodatki.si/cenik/zasebniki",
    siteName: "geopodatki.si",
    locale: "sl_SI",
    type: "website",
    images: [
      {
        url: `/api/og?title=${encodeURIComponent("Cenik za zasebnike")}`,
        width: 1200,
        height: 630,
        alt: "Cenik za zasebnike | geopodatki.si",
      },
    ],
  },
}

export default async function CenikZasebnikiPage({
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
      initialTab="zasebniki"
      consumerItems={consumerItems}
      creditPacks={creditPacks}
      businessPlans={businessPlans}
      nonVatLabel={NON_VAT_PRICE_LABEL}
    />
  )
}
