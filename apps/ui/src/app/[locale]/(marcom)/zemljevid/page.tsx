import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { Suspense } from "react"

import { loadActivePricingSegment } from "@/lib/pricing-loader"

import { MapPortalClient } from "./_components/MapPortalClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Interaktivni katastrski zemljevid | geopodatki.si",
  description:
    "Brezplačen vpogled v parcele, urejenost meje, obrise stavb na DOF025 in namensko rabo prostora v Sloveniji.",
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
        dxfPriceEur={dxfPriceEur}
      />
    </Suspense>
  )
}
