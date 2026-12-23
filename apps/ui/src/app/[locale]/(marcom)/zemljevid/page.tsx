import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { Suspense } from "react"

import { loadActivePricingSegment } from "@/lib/pricing-loader"

import { MapPortalClient } from "./_components/MapPortalClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title:
    "Interaktivni katastrski zemljevid Slovenije — parcele, stavbe in namenska raba | geopodatki.si",
  description:
    "Brezplačen vpogled v kataster nepremičnin, urejenost meje, obrise stavb na ortofotu DOF025, namensko rabo prostora (OPN), varovalne pasove in cene ETN po vsej Sloveniji.",
  alternates: {
    canonical: "https://geopodatki.si/zemljevid",
  },
}

export default async function ZemljevidPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const dofArchiveEnabled = process.env.DOF_ARCHIVE_ENABLED === "true"
  const consumerPricing = await loadActivePricingSegment("consumer")
  const bundlePriceEur =
    consumerPricing.find((p) => p.sku === "bundle_pdf_dxf")?.amountEur ?? 19.9
  const deepOpnPriceEur =
    consumerPricing.find((p) => p.sku === "bundle_deep_opn")?.amountEur ?? 39.9
  const dxfPriceEur =
    consumerPricing.find((p) => p.sku === "dxf_only")?.amountEur ?? 9.9

  return (
    <Suspense
      fallback={
        <div className="flex h-dvh w-full items-center justify-center bg-[var(--gp-bg)] text-sm text-[var(--gp-ink-muted)]">
          Nalaganje zemljevida...
        </div>
      }
    >
      <MapPortalClient
        dofArchiveEnabled={dofArchiveEnabled}
        bundlePriceEur={bundlePriceEur}
        deepOpnPriceEur={deepOpnPriceEur}
        dxfPriceEur={dxfPriceEur}
      />
    </Suspense>
  )
}
