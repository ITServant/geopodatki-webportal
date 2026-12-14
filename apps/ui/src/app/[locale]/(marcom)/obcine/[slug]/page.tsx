import {
  SLOVENIAN_MUNICIPALITIES_212,
  findMunicipalityBySlugOrName,
} from "@itservant/mod-cadastre"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { getGeoPool } from "@/lib/geo-db"
import { Link } from "@/lib/navigation"
import { safeJsonLd } from "@/lib/safe-json-ld"

export const revalidate = 3600

export function generateStaticParams() {
  return SLOVENIAN_MUNICIPALITIES_212.map((m) => ({ slug: m.slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const muni = findMunicipalityBySlugOrName(slug)
  if (!muni) {
    return { title: "Občina | geopodatki.si" }
  }
  const titlePrefix = muni.isMestna ? "Mestna občina" : "Občina"

  return {
    title: `${titlePrefix} ${muni.obcinaName} — OPN, predkupna pravica in cene ETN | geopodatki.si`,
    description: `Občinski prostorski akti OPN/OPPN, zakonita predkupna pravica (${muni.uradniListRef ?? "ZUreP-3"}), katastrske občine in tržne cene ETN za občino ${muni.obcinaName}.`,
    alternates: {
      canonical: `https://geopodatki.si/obcine/${muni.slug}`,
    },
  }
}

export default async function ObcineDetailPage({
  params,
}: {
  params: Promise<{ locale: Locale; slug: string }>
}) {
  const { locale, slug } = await params
  setRequestLocale(locale)

  const muni = findMunicipalityBySlugOrName(slug)
  if (!muni) {
    notFound()
  }

  let eupCount = 0
  let etnMedianEurM2: number | null = null
  const pool = getGeoPool()
  if (pool) {
    try {
      const eupRes = await pool.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM cadastre.opn_eup_zones WHERE municipality_code = $1`,
        [muni.obcinaSifra]
      )
      eupCount = eupRes.rows[0]?.cnt ?? 0

      const etnRes = await pool.query<{ med: string | null }>(
        `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY price_eur_m2)::numeric(10,0)::text AS med
         FROM cadastre.etn_sales
         WHERE price_eur_m2 IS NOT NULL`
      )
      etnMedianEurM2 = etnRes.rows[0]?.med ? Number(etnRes.rows[0].med) : null
    } catch {
      // Non-fatal fallback
    }
  }

  const titlePrefix = muni.isMestna ? "Mestna občina" : "Občina"
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: `${titlePrefix} ${muni.obcinaName} — katastrski in prostorski podatki`,
    description: muni.scopeSummarySl,
    url: `https://geopodatki.si/obcine/${muni.slug}`,
    license: "https://creativecommons.org/licenses/by/4.0/",
    creator: {
      "@type": "Organization",
      name: "geopodatki.si (ECO-VIVO d.o.o.)",
    },
    spatialCoverage: {
      "@type": "Place",
      name: `${titlePrefix} ${muni.obcinaName}, Slovenija`,
    },
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <MarcomHeader />
      <main className="mx-auto w-full max-w-[1160px] space-y-6 px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between text-xs text-[var(--gp-ink-muted)]">
          <Link
            href="/obcine"
            className="font-medium text-[var(--gp-accent-strong)] hover:underline"
          >
            ← Vse občine (212)
          </Link>
          <span className="font-mono">Šifra občine: {muni.obcinaSifra}</span>
        </div>

        <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
          <p className="text-xs font-semibold tracking-wider text-[var(--gp-accent-strong)] uppercase">
            {muni.isMestna
              ? "Mestna občina (globinski OPN)"
              : "Slovenska občina"}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
            {titlePrefix} {muni.obcinaName}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--gp-ink-muted)]">
            {muni.scopeSummarySl}
          </p>

          <div className="mt-5 flex flex-wrap gap-3">
            <Link
              href={`/zemljevid?q=${encodeURIComponent(muni.obcinaName)}`}
              className="rounded-full bg-[var(--gp-accent-strong)] px-5 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent)]"
            >
              Odpri na zemljevidu
            </Link>
            <Link
              href="/iskalnik"
              className="rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-5 py-2 text-sm font-semibold hover:bg-black/5"
            >
              Iskanje parcel in stavb
            </Link>
          </div>
        </section>

        <section className="grid gap-6 md:grid-cols-3">
          <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <h2 className="text-sm font-semibold text-[var(--gp-ink-muted)]">
              Občinska predkupna pravica (ZUreP-3)
            </h2>
            <p className="mt-2 text-base font-bold">
              {muni.hasDecree
                ? "Veljaven občinski odlok"
                : "Preverba po ZUreP-3"}
            </p>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              {muni.uradniListRef ?? "Brez zaznanega posebnega odloka v bazi"} ·
              odzivni rok {String(muni.responseDays)} dni
            </p>
          </div>

          <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <h2 className="text-sm font-semibold text-[var(--gp-ink-muted)]">
              Enote urejanja prostora (OPN EUP)
            </h2>
            <p className="mt-2 text-base font-bold">
              {eupCount > 0
                ? `${String(eupCount)} EUP poligonov`
                : "PIS MNVP sloj"}
            </p>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              NRP skupine: {muni.appliesToNrpGroups.join(", ")}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <h2 className="text-sm font-semibold text-[var(--gp-ink-muted)]">
              Tržna mediana (GURS ETN)
            </h2>
            <p className="mt-2 text-base font-bold">
              {etnMedianEurM2 !== null
                ? `${String(etnMedianEurM2)} €/m²`
                : "Na voljo v poročilu"}
            </p>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              Informativni statistični razpon (CC BY 4.0)
            </p>
          </div>
        </section>
      </main>
      <MarcomFooter />
    </div>
  )
}
