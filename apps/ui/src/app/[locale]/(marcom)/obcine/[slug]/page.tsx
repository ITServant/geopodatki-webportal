import {
  SLOVENIAN_MUNICIPALITIES_212,
  findMunicipalityBySlugOrName,
  getMunicipalityNeighborSlugs,
} from "@itservant/mod-cadastre"
import { ChevronDown } from "lucide-react"
import type { Metadata } from "next"
import { unstable_noStore as noStore } from "next/cache"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { VerifiedRegisterProvenanceStrip } from "@/components/elementary/VerifiedRegisterProvenanceStrip"
import { EtnTrendSparkline } from "@/components/obcine/EtnTrendSparkline"
import { MunicipalityParcelSearch } from "@/components/obcine/MunicipalityParcelSearch"
import { ObcinaCtaLink } from "@/components/obcine/ObcinaCtaLink"
import { RealityCheckWidget } from "@/components/obcine/RealityCheckWidget"
import { resolveMunicipalityPreemptionDecree } from "@/lib/canonical-subject"
import {
  formatAreaGroupedM2,
  formatDecimalGroupedSI,
  formatIntSI,
  formatParcelUrlSlug,
} from "@/lib/format-si"
import { getGeoPool } from "@/lib/geo-db"
import { Link } from "@/lib/navigation"
import {
  ETN_MIN_NATIONAL_ROWS,
  ETN_MIN_SAMPLE_COUNT,
  KRSKO_PENDING_VERIFICATION_NOTICE_SL,
  RELATED_VODNIK_LINKS,
  UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL,
  buildMunicipalityFaqItems,
  formatEtnDisplay,
  formatVerifiedPeriodSl,
  loadMunicipalityCadastreStats,
} from "@/lib/obcine-stats"
import { safeJsonLd } from "@/lib/safe-json-ld"

export const revalidate = 3600
export const dynamicParams = true

const ETN_UP_TO_ONE_DECIMAL_FORMAT = new Intl.NumberFormat("sl-SI", {
  maximumFractionDigits: 1,
  useGrouping: "always",
} as unknown as Intl.NumberFormatOptions)

export function generateStaticParams() {
  return []
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const staticMuni = findMunicipalityBySlugOrName(slug)
  if (!staticMuni) {
    return { title: "Občina | geopodatki.si" }
  }
  const decree = await resolveMunicipalityPreemptionDecree(
    staticMuni.obcinaName
  )
  const uradniListRef = decree?.uradniListRef ?? staticMuni.uradniListRef
  const titlePrefix = staticMuni.isMestna ? "Mestna občina" : "Občina"
  const title = `${titlePrefix} ${staticMuni.obcinaName} — OPN, predkupna pravica in cene ETN | geopodatki.si`
  const description = `Prostorski akti OPN/OPPN, zakonita predkupna pravica (${uradniListRef ?? "ZUreP-3C"}) in tržni podatki ETN za občino ${staticMuni.obcinaName}. Neodvisni agregator nespremenjenih javnih registrov.`
  const canonicalUrl = `https://geopodatki.si/obcine/${staticMuni.slug}`

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: "website",
      locale: "sl_SI",
      url: canonicalUrl,
      siteName: "geopodatki.si",
      title,
      description,
      images: [
        {
          url: `/api/og?title=${encodeURIComponent(`${titlePrefix} ${staticMuni.obcinaName}`)}`,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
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

  const staticMuni = findMunicipalityBySlugOrName(slug)
  if (!staticMuni) {
    notFound()
  }

  const [dbDecree, stats] = await Promise.all([
    resolveMunicipalityPreemptionDecree(staticMuni.obcinaName),
    loadMunicipalityCadastreStats(getGeoPool(), staticMuni),
  ])
  if (!stats.dbAvailable) {
    noStore()
  }
  const muni = dbDecree
    ? {
        ...staticMuni,
        hasDecree: dbDecree.hasDecree,
        decreeTitle: dbDecree.decreeTitle,
        uradniListRef: dbDecree.uradniListRef,
        responseDays: dbDecree.responseDays,
        scopeSummarySl: dbDecree.scopeSummarySl,
        appliesToNrpGroups: [...dbDecree.appliesToNrpGroups],
        exemptsEtaznaLastnina: dbDecree.exemptsEtaznaLastnina,
        reviewedBy: dbDecree.reviewedBy ?? staticMuni.reviewedBy,
        asOf: dbDecree.asOf ?? staticMuni.asOf,
      }
    : staticMuni

  const isPendingVerification = muni.reviewedBy === "pending_verification"
  const etnDisplay = formatEtnDisplay(stats)
  const etnPeriodLabel = formatVerifiedPeriodSl(
    stats.etnWindowStart,
    stats.etnWindowEnd
  )
  const landPeriodLabel = formatVerifiedPeriodSl(
    stats.etnLandWindowStart,
    stats.etnLandWindowEnd
  )
  const rentalPeriodLabel = formatVerifiedPeriodSl(
    stats.etnRentalWindowStart,
    stats.etnRentalWindowEnd
  )
  const faqItems = buildMunicipalityFaqItems(muni, stats)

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
        mainEntity: faqItems.map((item) => ({
          "@type": "Question",
          name: item.question,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.answer,
          },
        })),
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
      <main className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="flex items-center justify-between text-xs text-[var(--gp-ink-muted)]">
          <Link
            href="/obcine"
            className="font-semibold text-[var(--gp-accent)] hover:underline"
          >
            ← Vse občine (212)
          </Link>
          <span className="font-mono">Šifra občine: {muni.obcinaSifra}</span>
        </div>

        <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 sm:p-8">
          <p className="text-xs font-bold tracking-widest text-[var(--gp-accent)] uppercase">
            {muni.isMestna
              ? "Mestna občina · podrobni prostorski pogoji"
              : "Slovenska občina · prostorski in tržni pregled"}
          </p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[var(--gp-ink)] sm:text-4xl">
            {titlePrefix} {muni.obcinaName}
          </h1>
          <p className="mt-3 max-w-3xl text-base leading-relaxed text-[var(--gp-ink-muted)]">
            {muni.scopeSummarySl}
          </p>

          <MunicipalityParcelSearch municipalityName={muni.obcinaName} />

          <div className="mt-5 flex flex-wrap gap-3">
            <ObcinaCtaLink
              href={`/zemljevid?q=${encodeURIComponent(muni.obcinaName)}`}
              slug={muni.slug}
              target="map"
              className="inline-flex items-center justify-center rounded-full bg-[var(--gp-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent-strong)]"
            >
              Odpri na zemljevidu
            </ObcinaCtaLink>
            <ObcinaCtaLink
              href="/iskalnik"
              slug={muni.slug}
              target="search"
              className="inline-flex items-center justify-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
            >
              Iskanje parcel in stavb
            </ObcinaCtaLink>
          </div>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6">
            <p className="text-xs font-semibold tracking-wider text-[var(--gp-ink-muted)] uppercase">
              Občinska predkupna pravica
            </p>
            <p className="mt-2 flex items-center gap-2 text-lg font-bold text-[var(--gp-ink)]">
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${
                  muni.hasDecree && !isPendingVerification
                    ? "bg-[var(--gp-accent)]"
                    : "bg-[var(--gp-ink-muted)]/50"
                }`}
              />
              <span>
                {isPendingVerification
                  ? "Preverba veljavnosti na občini"
                  : muni.hasDecree
                    ? "Veljaven občinski odlok"
                    : "Preverba veljavnosti na občini"}
              </span>
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              {isPendingVerification
                ? KRSKO_PENDING_VERIFICATION_NOTICE_SL
                : muni.hasDecree && muni.uradniListRef
                  ? `${muni.uradniListRef} · zakonski rok odgovora: ${String(muni.responseDays)} dni`
                  : UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6">
            <p className="text-xs font-semibold tracking-wider text-[var(--gp-ink-muted)] uppercase">
              Občinski prostorski načrt (OPN)
            </p>
            <p className="gp-num mt-2 text-lg font-bold text-[var(--gp-ink)]">
              {stats.eupCount > 0
                ? `${formatIntSI(stats.eupCount)} enot urejanja prostora`
                : "Podatki iz prostorskega načrta"}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              Zajema stavbna, mešana in posebna območja po občinskih določilih.
              <span className="mt-0.5 block font-mono text-[11px]">
                Uradne kode NRP: {muni.appliesToNrpGroups.join(", ")}
              </span>
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6">
            <p className="text-xs font-semibold tracking-wider text-[var(--gp-ink-muted)] uppercase">
              Tržna mediana (GURS ETN)
            </p>
            <p className="gp-num mt-2 text-lg font-bold text-[var(--gp-ink)]">
              {etnDisplay.primary}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              {etnDisplay.detail}
            </p>
          </div>
        </section>

        <RealityCheckWidget
          municipalityName={muni.obcinaName}
          p25EurM2={stats.etnP25EurM2}
          medianEurM2={stats.etnMedianEurM2}
          p75EurM2={stats.etnP75EurM2}
          sampleCount={stats.etnSampleCount}
          asOf={stats.etnDatasetAsOf}
          periodLabel={etnPeriodLabel}
        />

        {(stats.etnLandBenchmarks.length > 0 ||
          (stats.etnGrossYieldPct !== null &&
            stats.etnRentalSampleCount >= ETN_MIN_SAMPLE_COUNT)) && (
          <section className="grid gap-4 lg:grid-cols-2">
            {stats.etnLandBenchmarks.length > 0 && (
              <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6">
                <p className="text-xs font-bold tracking-widest text-[var(--gp-accent)] uppercase">
                  Trg zemljišč · GURS ETN
                </p>
                <h2 className="mt-1 text-base font-bold tracking-tight text-[var(--gp-ink)]">
                  Referenčne cene zemljišč — {muni.obcinaName}
                </h2>
                <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                  Mediana realiziranih prodajnih cen na m²
                  {landPeriodLabel
                    ? ` (zadnjih 24 mesecev preverjenih poslov: ${landPeriodLabel})`
                    : ""}
                  .
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  {stats.etnLandBenchmarks.map((item) => (
                    <div
                      key={item.category}
                      className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5"
                    >
                      <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                        {item.labelSl}
                      </p>
                      <p className="gp-num mt-1 text-base font-bold text-[var(--gp-ink)]">
                        {item.medianEurM2 < 20
                          ? ETN_UP_TO_ONE_DECIMAL_FORMAT.format(
                              item.medianEurM2
                            )
                          : formatIntSI(item.medianEurM2)}{" "}
                        €/m²
                      </p>
                      <p className="gp-num mt-0.5 text-[11px] text-[var(--gp-ink-muted)]">
                        n = {formatIntSI(item.sampleCount)} poslov
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {stats.etnGrossYieldPct !== null &&
              stats.etnRentalMedianEurM2Month !== null &&
              stats.etnRentalSampleCount >= ETN_MIN_SAMPLE_COUNT && (
                <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6">
                  <p className="text-xs font-bold tracking-widest text-[var(--gp-accent)] uppercase">
                    Najemni trg · GURS ETN
                  </p>
                  <h2 className="mt-1 text-base font-bold tracking-tight text-[var(--gp-ink)]">
                    Bruto najemna donosnost — {muni.obcinaName}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                    Okvirni letni bruto donos iz razmerja med preverjenimi
                    najemninami in prodajnimi cenami
                    {rentalPeriodLabel ? ` (${rentalPeriodLabel})` : ""}.
                  </p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5">
                      <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                        Bruto donosnost
                      </p>
                      <p className="gp-num mt-1 text-base font-bold text-[var(--gp-ink)]">
                        {formatDecimalGroupedSI(stats.etnGrossYieldPct, 1)} % /
                        leto
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5">
                      <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                        Mediana najemnine
                      </p>
                      <p className="gp-num mt-1 text-base font-bold text-[var(--gp-ink)]">
                        {formatDecimalGroupedSI(
                          stats.etnRentalMedianEurM2Month,
                          2
                        )}{" "}
                        €/m²
                      </p>
                      <p className="gp-num mt-0.5 text-[11px] text-[var(--gp-ink-muted)]">
                        n = {formatIntSI(stats.etnRentalSampleCount)} najemov
                      </p>
                    </div>
                    {stats.etnPaybackYears !== null && (
                      <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5">
                        <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                          Doba vračila
                        </p>
                        <p className="gp-num mt-1 text-base font-bold text-[var(--gp-ink)]">
                          {formatDecimalGroupedSI(stats.etnPaybackYears, 1)} let
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
          </section>
        )}

        <EtnTrendSparkline
          municipalityName={muni.obcinaName}
          points={stats.etnYearlyTrend}
        />

        {stats.koList.length > 0 && (
          <section
            aria-labelledby="ko-list-heading"
            className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6"
          >
            <h2
              id="ko-list-heading"
              className="text-base font-bold tracking-tight text-[var(--gp-ink)]"
            >
              Katastrske občine ({formatIntSI(stats.koList.length)})
            </h2>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              Izberite katastrsko občino (k.o.) za hiter javni pregled parcel.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {stats.koList.map((ko) => (
                <Link
                  key={ko.koId}
                  href={`/k.o./${String(ko.koId)}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-1.5 text-xs font-medium transition hover:border-[var(--gp-accent)]"
                >
                  <span>
                    {ko.koName} ({String(ko.koId)})
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {stats.sampleParcels.length > 0 && (
          <section
            aria-labelledby="sample-parcels-heading"
            className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6"
          >
            <h2
              id="sample-parcels-heading"
              className="text-base font-bold tracking-tight text-[var(--gp-ink)]"
            >
              Primeri parcel za hiter vpogled
            </h2>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              Brezplačni informativni povzetki izbranih parcel v občini{" "}
              {muni.obcinaName}. Celoten kataster preverite prek iskalnika ali
              zemljevida.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {stats.sampleParcels.map((p) => (
                <Link
                  key={p.eid}
                  href={`/povzetek/${String(p.koId)}/${encodeURIComponent(formatParcelUrlSlug(p.parcelNumber))}`}
                  className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3.5 transition hover:border-[var(--gp-accent)]"
                >
                  <p className="font-mono text-xs text-[var(--gp-ink-muted)]">
                    k.o. {p.koName} ({String(p.koId)})
                  </p>
                  <p className="mt-1 text-sm font-bold text-[var(--gp-ink)]">
                    Parcela <span className="gp-num">{p.parcelNumber}</span>
                  </p>
                  <p className="gp-num text-xs text-[var(--gp-ink-muted)]">
                    {formatAreaGroupedM2(p.areaOfficialM2)}
                  </p>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section
          aria-labelledby="municipality-faq-heading"
          className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6"
        >
          <h2
            id="municipality-faq-heading"
            className="text-base font-semibold tracking-tight"
          >
            Pogosta vprašanja za občino {muni.obcinaName}
          </h2>
          <div className="mt-4 divide-y divide-[var(--gp-line)]">
            {faqItems.map((item) => (
              <details key={item.question} className="group py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-[var(--gp-ink)]">
                  <span>{item.question}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-[var(--gp-ink-muted)] transition-transform group-open:rotate-180"
                  />
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>

        {relatedMunicipalities.length > 0 && (
          <section
            aria-labelledby="related-municipalities-heading"
            className="rounded-2xl border border-l-2 border-[var(--gp-line)] border-l-[var(--gp-accent)] bg-[var(--gp-surface-muted)] p-5 sm:p-6"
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
                  className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3.5 py-2.5 text-sm font-medium transition hover:border-[var(--gp-accent)]"
                >
                  {neighbor.isMestna ? "Mestna občina " : ""}
                  {neighbor.obcinaName}
                </Link>
              ))}
            </div>
          </section>
        )}

        <section
          aria-labelledby="related-guides-heading"
          className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 sm:p-6"
        >
          <h2
            id="related-guides-heading"
            className="text-base font-semibold tracking-tight"
          >
            Povezani vodniki
          </h2>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {RELATED_VODNIK_LINKS.map((guide) => (
              <Link
                key={guide.slug}
                href={guide.href}
                className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4 transition hover:border-[var(--gp-accent)]"
              >
                <p className="text-sm font-semibold text-[var(--gp-ink)]">
                  {guide.title}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                  {guide.description}
                </p>
              </Link>
            ))}
          </div>
        </section>

        <VerifiedRegisterProvenanceStrip
          etnAsOf={stats.etnDatasetAsOf}
          etnIsFull={stats.etnNationalPricedCount >= ETN_MIN_NATIONAL_ROWS}
        />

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
