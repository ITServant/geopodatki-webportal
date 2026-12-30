import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { Suspense } from "react"

import { VerifiedRegisterProvenanceStrip } from "@/components/elementary/VerifiedRegisterProvenanceStrip"
import { getGeoPool } from "@/lib/geo-db"
import { ETN_MIN_NATIONAL_ROWS } from "@/lib/obcine-stats"
import { loadActivePricingSegment } from "@/lib/pricing-loader"
import { safeJsonLd } from "@/lib/safe-json-ld"

import { MapPortalClient } from "./zemljevid/_components/MapPortalClient"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "geopodatki.si — Kataster, namenska raba in omejitve parcel",
  description:
    "Vpogled v slovenske parcele, hiše in stanovanja: kataster, namenska raba OPN, zazidljivost, predkupna pravica, dediščina eVRD in cene ETN.",
  alternates: {
    canonical: "https://geopodatki.si/",
  },
  openGraph: {
    type: "website",
    locale: "sl_SI",
    siteName: "geopodatki.si",
    url: "https://geopodatki.si",
    title: "geopodatki.si — Kataster, namenska raba in omejitve parcel",
    description:
      "Vpogled v slovenske parcele, hiše in stanovanja: kataster, namenska raba OPN, zazidljivost, predkupna pravica, dediščina eVRD in cene ETN.",
    images: [
      {
        url: "/api/og",
        width: 1200,
        height: 630,
        alt: "geopodatki.si — Kataster, namenska raba in omejitve parcel",
      },
    ],
  },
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
  const deepOpnPriceEur =
    consumerPricing.find((p) => p.sku === "bundle_deep_opn")?.amountEur ?? 39.9
  const dxfPriceEur =
    consumerPricing.find((p) => p.sku === "dxf_only")?.amountEur ?? 9.9

  const pool = getGeoPool()
  let etnAsOf: string | null = null
  let etnIsFull = false
  if (pool) {
    try {
      const [snapRes, countRes] = await Promise.all([
        pool.query<{ as_of: string | null }>(
          `SELECT as_of::text AS as_of
           FROM cadastre.dataset_snapshot
           WHERE dataset_key = 'etn_sales'
           ORDER BY updated_at DESC NULLS LAST
           LIMIT 1`
        ),
        pool.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt
           FROM cadastre.etn_sales
           WHERE price_eur_m2 IS NOT NULL AND price_eur_m2 > 0`
        ),
      ])
      etnAsOf = snapRes.rows[0]?.as_of ?? null
      etnIsFull = Number(countRes.rows[0]?.cnt ?? 0) >= ETN_MIN_NATIONAL_ROWS
    } catch {
      etnAsOf = null
      etnIsFull = false
    }
  }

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
          deepOpnPriceEur={deepOpnPriceEur}
          dxfPriceEur={dxfPriceEur}
        />
      </Suspense>
      <section className="border-t border-[var(--gp-line)] bg-[var(--gp-bg)] px-4 py-3 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-[1440px]">
          <VerifiedRegisterProvenanceStrip
            etnAsOf={etnAsOf}
            etnIsFull={etnIsFull}
          />
        </div>
      </section>
    </>
  )
}
