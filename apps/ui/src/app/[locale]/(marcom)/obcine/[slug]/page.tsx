import {
  SLOVENIAN_MUNICIPALITIES_212,
  findMunicipalityBySlugOrName,
  getMunicipalityNeighborSlugs,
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
    description: `Prostorski akti OPN/OPPN, zakonita predkupna pravica (${muni.uradniListRef ?? "ZUreP-3"}) in tržni podatki ETN za občino ${muni.obcinaName}. Neodvisni agregator nespremenjenih javnih registrov.`,
    alternates: {
      canonical: `https://geopodatki.si/obcine/${muni.slug}`,
    },
  }
}

function getRelatedMunicipalities(currentSlug: string) {
  const neighborSlugs = getMunicipalityNeighborSlugs(currentSlug)
  if (neighborSlugs) {
    const resolved = neighborSlugs
      .map((s) => findMunicipalityBySlugOrName(s))
      .filter(
        (m): m is (typeof SLOVENIAN_MUNICIPALITIES_212)[number] =>
          m !== null && m.slug !== currentSlug
      )
    if (resolved.length > 0) {
      return resolved
    }
  }

  const total = SLOVENIAN_MUNICIPALITIES_212.length
  const idx = SLOVENIAN_MUNICIPALITIES_212.findIndex(
    (m) => m.slug === currentSlug
  )
  if (idx === -1 || total <= 1) return []

  const neighbors: (typeof SLOVENIAN_MUNICIPALITIES_212)[number][] = []
  const offsets = [-3, -2, -1, 1, 2, 3]
  for (const offset of offsets) {
    const candidate =
      SLOVENIAN_MUNICIPALITIES_212[(idx + offset + total) % total]
    if (
      candidate &&
      candidate.slug !== currentSlug &&
      neighbors.every((n) => n.slug !== candidate.slug)
    ) {
      neighbors.push(candidate)
    }
  }

  return neighbors
}

const OFFICIAL_REGISTER_SOURCES = [
  "https://www.e-prostor.gov.si/",
  "https://ipi.eprostor.gov.si/jgp/",
  "https://www.gov.si/drzavni-organi/organi-v-sestavi/direkcija-za-vode/",
  "https://www.arso.gov.si/",
  "https://rkg.gov.si/",
  "https://www.zgs.si/",
]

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
  const relatedMunicipalities = getRelatedMunicipalities(muni.slug)
  const canonicalUrl = `https://geopodatki.si/obcine/${muni.slug}`

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Domov",
            item: "https://geopodatki.si/",
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Občine (212)",
            item: "https://geopodatki.si/obcine",
          },
          {
            "@type": "ListItem",
            position: 3,
            name: `${titlePrefix} ${muni.obcinaName}`,
            item: canonicalUrl,
          },
        ],
      },
      {
        "@type": "AdministrativeArea",
        name: `${titlePrefix} ${muni.obcinaName}`,
        identifier: muni.obcinaSifra,
        url: canonicalUrl,
        containedInPlace: {
          "@type": "Country",
          name: "Slovenija",
        },
      },
      {
        "@type": "Dataset",
        name: `${titlePrefix} ${muni.obcinaName} — katastrski in prostorski podatki`,
        description: `${muni.scopeSummarySl} Neodvisni agregator nespremenjenih javnih prostorskih registrov Republike Slovenije.`,
        url: canonicalUrl,
        license: "https://creativecommons.org/licenses/by/4.0/",
        isBasedOn: OFFICIAL_REGISTER_SOURCES,
        creator: {
          "@type": "Organization",
          name: "geopodatki.si (ECO-VIVO d.o.o.)",
          url: "https://geopodatki.si",
        },
        spatialCoverage: {
          "@type": "Place",
          name: `${titlePrefix} ${muni.obcinaName}, Slovenija`,
        },
      },
      {
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: `Ali velja zakonita predkupna pravica v občini ${muni.obcinaName}?`,
            acceptedAnswer: {
              "@type": "Answer",
              text: muni.hasDecree
                ? `Za ${titlePrefix.toLowerCase()} ${muni.obcinaName} je v evidenci zabeležen odlok (${muni.uradniListRef ?? "ZUreP-3"}). Odzivni rok je ${String(muni.responseDays)} dni. Za pravno zavezujoče potrdilo se obrnite na občino.`
                : `Za ${titlePrefix.toLowerCase()} ${muni.obcinaName} preverite veljavnost predkupne pravice po ZUreP-3. Predvideni zakonski rok je ${String(muni.responseDays)} dni. Podatki so informativni agregat javnih virov.`,
            },
          },
          {
            "@type": "Question",
            name: "Iz katerih virov prihajajo podatki na strani?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "geopodatki.si je neodvisni agregator nespremenjenih javnih prostorskih registrov (GURS, MNVP eProstor/OPN, DRSV, ARSO, MKGP, ZGS, ZKGJI) in ni uradni državni portal.",
            },
          },
        ],
      },
    ],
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

        {relatedMunicipalities.length > 0 && (
          <section
            aria-labelledby="related-municipalities-heading"
            className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6"
          >
            <h2
              id="related-municipalities-heading"
              className="text-base font-semibold tracking-tight"
            >
              Sosednje občine
            </h2>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              Hiter pregled povezanih občin v evidenci 212 slovenskih občin.
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2 md:grid-cols-3">
              {relatedMunicipalities.map((neighbor) => (
                <Link
                  key={neighbor.obcinaSifra}
                  href={`/obcine/${neighbor.slug}`}
                  className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3.5 py-2.5 text-sm font-medium transition hover:border-[var(--gp-accent)]"
                >
                  {neighbor.isMestna ? "Mestna občina " : ""}
                  {neighbor.obcinaName}
                </Link>
              ))}
            </div>
          </section>
        )}

        <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
          Vir podatkov: geopodatki.si je neodvisni agregator nespremenjenih
          uradnih javnih prostorskih registrov Republike Slovenije (GURS, MNVP
          eProstor/OPN, DRSV, ARSO, MKGP, ZGS, ZKGJI) in ni uradni državni
          portal.
        </p>
      </main>
      <MarcomFooter />
    </div>
  )
}
