import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { Suspense } from "react"

import { loadActivePricingSegment } from "@/lib/pricing-loader"
import { safeJsonLd } from "@/lib/safe-json-ld"

import { MapPortalClient } from "./zemljevid/_components/MapPortalClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "geopodatki — Kataster, namenska raba in GZ-1C na enem mestu",
  description:
    "Takojšen naslovni in parcelni vpogled na interaktivnem zemljevidu Slovenije, brezplačni informativni povzetek brez prijave, georeferencirani DXF izvozi (D96/TM – EPSG:3794) in PDF poročila o nepremičnini.",
}

export default async function HomePage({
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

  const dataCatalogJsonLd = {
    "@context": "https://schema.org",
    "@type": "DataCatalog",
    name: "geopodatki.si — Katastrski in prostorski podatki Slovenije",
    description:
      "Enotni pregled slovenskih parcel, stavb, stanovanj, namenske rabe (OPN), varstvenih režimov (ZVKD, DRSV, ARSO), ETN tržnih poslov in zakonite predkupne pravice.",
    url: "https://geopodatki.si",
    license: "https://creativecommons.org/licenses/by/4.0/",
    creator: {
      "@type": "Organization",
      name: "ECO-VIVO d.o.o.",
    },
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(dataCatalogJsonLd) }}
      />
      <Suspense
        fallback={
          <div className="flex h-dvh w-full items-center justify-center bg-[var(--gp-bg)] text-sm text-[var(--gp-ink-muted)]">
            Nalaganje zemljevida Slovenije...
          </div>
        }
      >
        <MapPortalClient
          dofArchiveEnabled={dofArchiveEnabled}
          showIntroBanner
          bundlePriceEur={bundlePriceEur}
          dxfPriceEur={dxfPriceEur}
        />
      </Suspense>
    </>
  )
}
