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
  title: "Cenik poročil, DXF/GPKG izvozov in poslovnih paketov | geopodatki.si",
  description:
    "Pregled cen za zasebnike (poročila o parceli, hiši ali stanovanju ter CAD/GIS izvozi) in podjetja (paketi Pro, Pro+ in Studio). Cena je končna.",
  alternates: {
    canonical: "https://geopodatki.si/cenik",
  },
  openGraph: {
    title:
      "Cenik poročil, DXF/GPKG izvozov in poslovnih paketov | geopodatki.si",
    description:
      "Pregled cen za zasebnike (poročila o parceli, hiši ali stanovanju ter CAD/GIS izvozi) in podjetja (paketi Pro, Pro+ in Studio). Cena je končna.",
    url: "https://geopodatki.si/cenik",
    siteName: "geopodatki.si",
    locale: "sl_SI",
    type: "website",
    images: [
      {
        url: `/api/og?title=${encodeURIComponent("Cenik poročil in poslovnih paketov")}`,
        width: 1200,
        height: 630,
        alt: "Cenik | geopodatki.si",
      },
    ],
  },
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

  const [consumerItems, creditPacks, businessPlans] = await Promise.all([
    loadActivePricingSegment("consumer"),
    loadActivePricingSegment("credits"),
    loadActivePricingSegment("business"),
  ])

  return (
    <CenikTabbedView
      initialTab={initialTab}
      consumerItems={consumerItems}
      creditPacks={creditPacks}
      businessPlans={businessPlans}
      nonVatLabel={NON_VAT_PRICE_LABEL}
    />
  )
}
