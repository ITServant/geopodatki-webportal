import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { formatAreaM2 } from "@/lib/format-si"
import { getGeoPool } from "@/lib/geo-db"
import { Link } from "@/lib/navigation"

export const revalidate = 600

interface PageProps {
  params: Promise<{ locale: Locale; slug: string }>
}

const VALID_KO_SLUG_RE = /^[\p{L}0-9 .,'()/-]{1,80}$/u

function decodeValidSlug(slug: string): string | null {
  try {
    const decoded = decodeURIComponent(slug).trim()

    return VALID_KO_SLUG_RE.test(decoded) ? decoded : null
  } catch {
    return null
  }
}

async function getKoParcels(decoded: string) {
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
  const decoded = decodeValidSlug(slug)
  if (!decoded) {
    return { title: "Katastrska občina | geopodatki.si" }
  }
  const { parcels } = await getKoParcels(decoded)
  const firstKo = parcels[0]
  const canonicalPath = firstKo
    ? `https://geopodatki.si/k.o./${String(firstKo.ko_id)}`
    : undefined
  const label = firstKo?.ko_name
    ? `${firstKo.ko_name} (${firstKo.ko_id})`
    : decoded

  return {
    title: `Katastrska občina ${label} | geopodatki.si`,
    description: `Javni seznam parcel in informativnih povzetkov za katastrsko občino ${label}.`,
    ...(canonicalPath && { alternates: { canonical: canonicalPath } }),
  }
}

export default async function KoPage({ params }: PageProps) {
  const { locale, slug } = await params
  setRequestLocale(locale)

  const decoded = decodeValidSlug(slug)
  if (!decoded) {
    notFound()
  }

  const { label, parcels } = await getKoParcels(decoded)
  if (parcels.length === 0) {
    notFound()
  }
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
      className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replaceAll("<", String.raw`\u003c`),
        }}
      />
      <MarcomHeader />
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="pt-2 text-[clamp(1.75rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.02em]">
          Katastrska občina {label}
        </h1>

        {parcels.length > 0 ? (
          <section className="grid gap-3 sm:grid-cols-2">
            {parcels.map((p) => (
              <Link
                key={p.eid}
                href={`/povzetek/${String(p.ko_id)}/${encodeURIComponent(p.parcel_number.replaceAll("/", "-"))}`}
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

        <MarcomFooter />
      </div>
    </div>
  )
}
