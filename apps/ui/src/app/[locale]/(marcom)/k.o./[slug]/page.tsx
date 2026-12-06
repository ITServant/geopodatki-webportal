import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { formatAreaM2 } from "@/lib/format-si"
import { getGeoPool } from "@/lib/geo-db"
import { Link } from "@/lib/navigation"

export const revalidate = 600

interface PageProps {
  params: Promise<{ locale: Locale; slug: string }>
}

async function getKoParcels(slug: string) {
  const decoded = decodeURIComponent(slug)
  const numericKo = Number(decoded)
  const pool = getGeoPool()

  if (pool) {
    const res = await pool.query<{
      eid: string
      ko_id: number
      ko_name: string
      parcel_number: string
      municipality: string
      area_official_m2: number
    }>(
      Number.isSafeInteger(numericKo)
        ? `SELECT eid, ko_id, ko_name, parcel_number, municipality, area_official_m2
           FROM cadastre.parcel_public_view
           WHERE ko_id = $1
           ORDER BY parcel_number ASC
           LIMIT 30`
        : `SELECT eid, ko_id, ko_name, parcel_number, municipality, area_official_m2
           FROM cadastre.parcel_public_view
           WHERE lower(ko_name) = lower($1)
           ORDER BY parcel_number ASC
           LIMIT 30`,
      [Number.isSafeInteger(numericKo) ? numericKo : decoded]
    )

    return { label: decoded, parcels: res.rows }
  }

  const matches = PRIMER_PRIKAZA_PARCELS.filter((p) =>
    Number.isSafeInteger(numericKo)
      ? p.koId === numericKo
      : p.koName.toLowerCase() === decoded.toLowerCase()
  ).map((p) => ({
    eid: p.eid,
    ko_id: p.koId,
    ko_name: p.koName,
    parcel_number: p.parcelNumber,
    municipality: p.municipality,
    area_official_m2: p.areaOfficialM2,
  }))

  return { label: decoded, parcels: matches }
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params
  const decoded = decodeURIComponent(slug)

  return {
    title: `Katastrska občina ${decoded} | geopodatki.si`,
    description: `Javni seznam parcel in informativnih povzetkov za katastrsko občino ${decoded}.`,
  }
}

export default async function KoPage({ params }: PageProps) {
  const { locale, slug } = await params
  setRequestLocale(locale)

  const { label, parcels } = await getKoParcels(slug)
  const cacheTags = parcels.map((p) => `parcel:${p.eid}`).join(",")

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `Katastrska občina ${label}`,
    license: "https://creativecommons.org/licenses/by/4.0/",
    spatialCoverage: {
      "@type": "Place",
      name: `k.o. ${label}`,
    },
  }

  return (
    <div
      data-cache-tags={cacheTags}
      className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="gp-nav sticky top-4 z-30 mx-auto flex w-full max-w-6xl items-center justify-between rounded-full border border-[var(--gp-line)] bg-[var(--gp-nav-bg)] px-5 py-2.5 shadow-[var(--gp-nav-shadow)] backdrop-blur-md">
          <Link href="/" className="inline-flex items-center">
            <Logo wordmarkPx={27} />
          </Link>
          <ThemeToggle />
        </header>

        <h1 className="pt-2 text-[clamp(1.75rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.02em]">
          Katastrska občina {label}
        </h1>

        {parcels.length > 0 ? (
          <section className="grid gap-3 sm:grid-cols-2">
            {parcels.map((p) => (
              <Link
                key={p.eid}
                href={`/povzetek/${String(p.ko_id)}/${encodeURIComponent(p.parcel_number)}`}
                className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 hover:border-[var(--gp-accent)]"
              >
                <p className="font-mono text-xs text-[var(--gp-ink-muted)]">
                  {p.municipality} · k.o. {p.ko_name} ({p.ko_id})
                </p>
                <p className="mt-1 text-lg font-bold">
                  Parcela <span className="gp-num">{p.parcel_number}</span>
                </p>
                <p className="gp-num text-sm text-[var(--gp-ink-muted)]">
                  {formatAreaM2(p.area_official_m2)}
                </p>
              </Link>
            ))}
          </section>
        ) : (
          <p className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 text-sm text-[var(--gp-ink-muted)]">
            Za izbrano katastrsko občino trenutno ni predpomnjenih parcel.
          </p>
        )}
      </div>
    </div>
  )
}
