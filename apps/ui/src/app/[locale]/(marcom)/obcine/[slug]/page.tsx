import {
  SLOVENIAN_MUNICIPALITIES_212,
  findMunicipalityBySlugOrName,
  getMunicipalityNeighborSlugs,
} from "@itservant/mod-cadastre"
import { ChevronDown } from "lucide-react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { MunicipalityParcelSearch } from "@/components/obcine/MunicipalityParcelSearch"
import { resolveMunicipalityPreemptionDecree } from "@/lib/canonical-subject"
import { formatAreaM2, formatParcelUrlSlug } from "@/lib/format-si"
import { getGeoPool } from "@/lib/geo-db"
import { Link } from "@/lib/navigation"
import {
  KRSKO_PENDING_VERIFICATION_NOTICE_SL,
  RELATED_VODNIK_LINKS,
  UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL,
  buildMunicipalityFaqItems,
  formatEtnDisplay,
  formatIntSI,
  loadMunicipalityCadastreStats,
} from "@/lib/obcine-stats"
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
      <main className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between text-xs text-[var(--gp-ink-muted)]">
          <Link
            href="/obcine"
            className="font-medium text-[var(--gp-accent-strong)] hover:underline"
          >
            ← Vse občine (212)
          </Link>
          <span className="font-mono">Šifra občine: {muni.obcinaSifra}</span>
        </div>

        <section className="rounded-2xl border border-l-2 border-[var(--gp-line)] border-l-[var(--gp-accent)] bg-[var(--gp-surface)] p-6 shadow-sm">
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

          <MunicipalityParcelSearch municipalityName={muni.obcinaName} />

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
            <p className="mt-2 flex items-center gap-2 text-base font-bold">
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
                  ? "Preverba odloka v teku"
                  : muni.hasDecree
                    ? "Veljaven občinski odlok"
                    : "Odlok še ni verificiran"}
              </span>
            </p>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              {isPendingVerification
                ? KRSKO_PENDING_VERIFICATION_NOTICE_SL
                : muni.hasDecree && muni.uradniListRef
                  ? `${muni.uradniListRef} · odzivni rok ${String(muni.responseDays)} dni`
                  : UNVERIFIED_MUNICIPALITY_PREEMPTION_NOTICE_SL}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
            <h2 className="text-sm font-semibold text-[var(--gp-ink-muted)]">
              Enote urejanja prostora (OPN EUP)
            </h2>
            <p className="gp-num mt-2 text-base font-bold">
              {stats.eupCount > 0
                ? `${formatIntSI(stats.eupCount)} EUP poligonov`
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
            <p className="gp-num mt-2 text-base font-bold">
              {etnDisplay.primary}
            </p>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              {etnDisplay.detail}
            </p>
          </div>
        </section>

        {stats.parcelCount > 0 && (
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
              <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                Parcele (trenutno indeksirano v bazi)
              </p>
              <p className="gp-num mt-1 text-xl font-bold">
                {formatIntSI(stats.parcelCount)}
              </p>
            </div>
            {stats.avgAreaM2 !== null && (
              <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
                <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                  Povprečna površina parcele
                </p>
                <p className="gp-num mt-1 text-xl font-bold">
                  {formatAreaM2(stats.avgAreaM2)}
                </p>
              </div>
            )}
            {stats.medianAreaM2 !== null && (
              <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
                <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                  Mediana površine parcele
                </p>
                <p className="gp-num mt-1 text-xl font-bold">
                  {formatAreaM2(stats.medianAreaM2)}
                </p>
              </div>
            )}
            {stats.nrpShares && (
              <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
                <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                  Namenska raba (NRP delež)
                </p>
                <p className="gp-num mt-1 text-sm font-bold">
                  Stavbna: {String(stats.nrpShares.buildablePct)} %
                </p>
                <p className="gp-num text-xs text-[var(--gp-ink-muted)]">
                  Kmetijska in gozdna: {String(stats.nrpShares.agroForestPct)} %
                </p>
              </div>
            )}
          </section>
        )}

        {stats.koList.length > 0 && (
          <section
            aria-labelledby="ko-list-heading"
            className="rounded-2xl border border-l-2 border-[var(--gp-line)] border-l-[var(--gp-accent)] bg-[var(--gp-surface-muted)] p-5 sm:p-6"
          >
            <h2
              id="ko-list-heading"
              className="text-base font-semibold tracking-tight"
            >
              Katastrske občine ({formatIntSI(stats.koList.length)} · trenutno
              indeksirano v bazi)
            </h2>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              Kliknite katastrsko občino (k.o.) za javni pregled parcel.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {stats.koList.map((ko) => (
                <Link
                  key={ko.koId}
                  href={`/k.o./${String(ko.koId)}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs font-medium transition hover:border-[var(--gp-accent)]"
                >
                  <span>
                    {ko.koName} ({String(ko.koId)})
                  </span>
                  <span className="gp-num text-[var(--gp-ink-muted)]">
                    · {formatIntSI(ko.parcelCount)}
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
              className="text-base font-semibold tracking-tight"
            >
              Primeri parcel v občini {muni.obcinaName}
            </h2>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              Brezplačni informativni povzetki izbranih parcel iz javnega
              katastra.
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
                  <p className="mt-1 text-sm font-bold">
                    Parcela <span className="gp-num">{p.parcelNumber}</span>
                  </p>
                  <p className="gp-num text-xs text-[var(--gp-ink-muted)]">
                    {formatAreaM2(p.areaOfficialM2)}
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
