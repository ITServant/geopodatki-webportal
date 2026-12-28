import { BUSINESS_RATE_CARD, NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import { Database, ShieldCheck } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import {
  CoordinateGridSurface,
  RegisterTag,
  StatusBadge,
} from "@/components/elementary/GeoSpecPrimitives"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { formatIntSI } from "@/lib/format-si"
import { Link } from "@/lib/navigation"
import { safeJsonLd } from "@/lib/safe-json-ld"

import { CustomOfferSegmentClient } from "./_components/CustomOfferSegmentClient"

export const dynamic = "force-static"

const SITE_URL = "https://geopodatki.si"
const PAGE_URL = `${SITE_URL}/ponudba-po-meri`

// Keep the annual custom-offer anchor strictly above Studio × 12 so it never undercuts it.
const STUDIO_MONTHLY_EUR =
  BUSINESS_RATE_CARD.find((p) => p.sku === "b2b_studio_monthly")?.amountEur ??
  199
const CUSTOM_OFFER_START_ANNUAL_EUR = Math.max(
  3600,
  Math.ceil((STUDIO_MONTHLY_EUR * 12) / 100) * 100
)

export const metadata: Metadata = {
  title: "Ponudba po meri za podjetja, ekipe in javni sektor | geopodatki.si",
  description:
    "Letne licence po meri za večje ekipe (banke, geodetski in arhitekturni biroji, agencije, investitorji, odvetniške pisarne) ter občine, upravne enote in javni sektor (ZJN-3 evidenčno naročilo, UJP B2G e-Račun).",
  alternates: {
    canonical: PAGE_URL,
  },
  openGraph: {
    title: "Ponudba po meri — podjetja in javni sektor | geopodatki.si",
    description:
      "Več uporabniških sedežev (> 5), višje kvote poročil in API zahtevkov, izvozi po meri ter letne pogodbe z možnostjo UJP B2G e-Računa (ZJN-3).",
    url: PAGE_URL,
    siteName: "geopodatki.si",
    locale: "sl_SI",
    type: "website",
  },
}

const SPEC_ROWS = [
  {
    label: "Sedeži in ekipa",
    value: "> 5 uporabnikov · skupna kvota · vloge",
  },
  {
    label: "Izvozi in integracije",
    value: "PDF v4 · AutoCAD DXF · GPKG (EPSG:3794) · REST API",
  },
  {
    label: "Nacionalno pokritje",
    value: "5,83M parcel · 1,17M stavb · 1,93M enot · 212 občin",
  },
  {
    label: "Pogodba in obračun",
    value: "SEPA letna pogodba · UJP B2G e-Račun (ZJN-3 < 10.000 €)",
  },
] as const

const COMPARISON_ROWS = [
  {
    feature: "Uporabniški sedeži",
    standard: "1–5 uporabnikov (Pro / Pro+ / Studio)",
    custom: "Več kot 5 sedežev in upravljanje vlog",
  },
  {
    feature: "Kvote poročil in API",
    standard: "Do 70 poročil/mes in 20.000 API zahtev/mes",
    custom: "Dogovorjen mesečni ali letni obseg poročil, DXF/GPKG in API",
  },
  {
    feature: "Globinski občinski OPN",
    standard: "Vključen v 39,90 €, Pro+ in Studio",
    custom: "Po meri za celoten portfelj ali izbrane občine (kjer je pokrito)",
  },
  {
    feature: "Izvozi in pogodba",
    standard: "Spletna naročnina / projektna zaloga (12 mes.)",
    custom: "Izvozi po meri, letna pogodba, SLA in enoten obračun",
  },
  {
    feature: "Plačilni postopek",
    standard: "Kartica (Stripe) ali SEPA predračun",
    custom: "SEPA naročilnica ali UJP B2G e-Račun (ZJN-3 < 10.000 €/leto)",
  },
] as const

const VERIFIED_REGISTERS = [
  {
    code: "KN 155 / 156 / 124",
    desc: "Dejanski vnosi evidenc omejitev/soglasij, posebnih režimov in bonitet zemljišč (GURS KN).",
  },
  {
    code: "EV 361 (zemljišče in stavbe ločeno)",
    desc: "Evidenca vrednotenja GURS z ločenim prikazom vrednosti zemljišča in stavb / delov stavb (ZMVN-1, brez seštevanja).",
  },
  {
    code: "EMV 128",
    desc: "Vrednostne cone množičnega vrednotenja nepremičnin (GURS, referenčni datum 1. 1. 2025).",
  },
  {
    code: "ETN",
    desc: "Evidenca trga nepremičnin — uradni realizirani prodajni in najemni posli (CC BY 4.0).",
  },
  {
    code: "OPN / NRP",
    desc: "Namenska raba prostora in enote urejanja prostora (MNVP PIS; globinski členi za pokrite mestne občine).",
  },
  {
    code: "DRSV / GeoZS / ARSO / ZVKD",
    desc: "Poplavna nevarnost, vodovarstvena območja (VVO), plazovitost, potresi, narava in kulturna dediščina (eVRD).",
  },
  {
    code: "ZKGJI",
    desc: "Zbirni kataster gospodarske javne infrastrukture z razdaljami od meje parcele.",
  },
  {
    code: "MOPE EIz, CAD/GIS in API",
    desc: "Energetske izkaznice stavb (kadar je vnos v zbirki), AutoCAD R2018 DXF, GPKG (EPSG:3794) in programski REST API.",
  },
] as const

const PROCESS_STEPS = [
  {
    step: "1",
    title: "Kratek opis potreb",
    desc: "Izpolnite spodnji obrazec z osnovnimi podatki organizacije, predvidenim številom uporabnikov in okvirnim obsegom poročil ali API dostopa.",
  },
  {
    step: "2",
    title: "Odziv in predlog obsega",
    desc: "V enem delovnem dnevu pripravimo pregleden predlog letne licence, potrditev pokritosti registrov in končno ceno brez DDV.",
  },
  {
    step: "3",
    title: "Pogodba, naročilnica in aktivacija",
    desc: "Po potrditvi uredimo naročilnico, letno pogodbo ali UJP B2G e-Račun (ZJN-3 evidenčno naročilo) ter aktiviramo dostop za vašo ekipo.",
  },
] as const

export default async function PonudbaPoMeriPage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const annualStartFormatted = formatIntSI(CUSTOM_OFFER_START_ANNUAL_EUR)

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Domov",
        item: SITE_URL,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Cenik",
        item: `${SITE_URL}/cenik`,
      },
      {
        "@type": "ListItem",
        position: 3,
        name: "Ponudba po meri",
        item: PAGE_URL,
      },
    ],
  }

  const serviceJsonLd = {
    "@context": "https://schema.org",
    "@type": "Service",
    name: "geopodatki.si — Ponudba po meri za podjetja in javni sektor",
    serviceType: "Prostorska in katastrska analitika ter API dostop",
    url: PAGE_URL,
    areaServed: {
      "@type": "Country",
      name: "Slovenija",
    },
    provider: {
      "@type": "Organization",
      name: "ECO-VIVO d.o.o.",
      url: SITE_URL,
    },
    offers: {
      "@type": "Offer",
      priceCurrency: "EUR",
      price: String(CUSTOM_OFFER_START_ANNUAL_EUR),
      description: `Letna licenca po meri od ${annualStartFormatted} €/leto (končna cena; nismo zavezanci za DDV).`,
    },
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(serviceJsonLd) }}
      />

      <MarcomHeader />

      <main className="mx-auto w-full max-w-[1440px] space-y-12 px-4 py-8 sm:px-6 lg:px-8">
        {/* 2-Column Split Hero */}
        <section className="rounded-3xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm sm:p-10">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <p className="font-mono text-xs font-semibold tracking-wider text-[var(--gp-accent-strong)] uppercase dark:text-[var(--gp-accent)]">
                Podjetja, strokovne ekipe in javni sektor
              </p>
              <h1 className="text-3xl font-extrabold tracking-tight text-[var(--gp-ink)] sm:text-4xl">
                Ponudba po meri za večje ekipe in institucije
              </h1>
              <p className="max-w-2xl text-base leading-relaxed text-[var(--gp-ink-muted)]">
                Letne licence za organizacije, ki potrebujejo več kot 5
                uporabniških sedežev, višje kvote poročil in API zahtevkov,
                izvoze po meri ali postopek evidenčnega naročila po ZJN-3 z UJP
                B2G e-Računom.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <a
                  href="#povprasevanje"
                  className="inline-flex items-center justify-center rounded-full bg-[var(--gp-accent-strong)] px-6 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
                >
                  Zahtevajte ponudbo
                </a>
                <a
                  href="#primerjava-obsega"
                  className="inline-flex items-center justify-center rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                >
                  Primerjava obsega
                </a>
              </div>
              <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                {NON_VAT_PRICE_LABEL} Za javne naročnike je letna pogodba
                prilagojena okviru evidenčnega naročila (ZJN-3 &lt; 10.000
                €/leto).
              </p>
            </div>

            {/* Right: Coordinate-Grid Technical Spec Card */}
            <div className="lg:col-span-5">
              <CoordinateGridSurface className="p-5 sm:p-6">
                <div className="space-y-4 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)]/95 p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--gp-line)] pb-3">
                    <span className="font-mono text-xs font-semibold tracking-wider text-[var(--gp-ink)] uppercase">
                      Tehnična specifikacija
                    </span>
                    <StatusBadge variant="active">Aktivno</StatusBadge>
                  </div>

                  <dl className="divide-y divide-[var(--gp-line)] text-xs">
                    {SPEC_ROWS.map((row) => (
                      <div key={row.label} className="py-2.5 first:pt-0">
                        <dt className="font-mono text-[11px] font-medium text-[var(--gp-ink-muted)] uppercase">
                          {row.label}
                        </dt>
                        <dd className="gp-num mt-0.5 font-mono text-xs font-semibold text-[var(--gp-ink)]">
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-3.5 py-2.5">
                    <span className="text-xs font-medium text-[var(--gp-ink-muted)]">
                      Letni okvir
                    </span>
                    <span className="gp-num font-mono text-xs font-bold text-[var(--gp-ink)]">
                      od {annualStartFormatted} €/leto (brez DDV · 94. čl.
                      ZDDV-1)
                    </span>
                  </div>
                </div>
              </CoordinateGridSurface>
            </div>
          </div>
        </section>

        {/* Interactive 2-Tab Segment Switcher + Form */}
        <CustomOfferSegmentClient />

        {/* Comparison */}
        <section id="primerjava-obsega" className="scroll-mt-24 space-y-4">
          <div className="space-y-1">
            <h2 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
              Primerjava: standardni paketi in ponudba po meri
            </h2>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Primerjava med samopostrežnimi paketi na{" "}
              <Link
                href="/cenik?tab=podjetja"
                className="font-semibold text-[var(--gp-accent-strong)] underline underline-offset-4 hover:opacity-90 dark:text-[var(--gp-accent)]"
              >
                strani Cenik
              </Link>{" "}
              in letnim dogovorom za večje potrebe.
            </p>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] shadow-sm">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--gp-line)] bg-[var(--gp-surface-muted)] text-xs tracking-wide text-[var(--gp-ink-muted)] uppercase">
                  <th className="px-5 py-3.5 font-semibold text-[var(--gp-ink)]">
                    Področje
                  </th>
                  <th className="px-5 py-3.5 font-semibold text-[var(--gp-ink-muted)]">
                    Standardni paketi
                  </th>
                  <th className="border-l border-[var(--gp-line)] bg-[var(--gp-bg)] px-5 py-3.5 font-semibold text-[var(--gp-ink)]">
                    Ponudba po meri
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gp-line)]">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.feature}>
                    <td className="px-5 py-3.5 font-medium text-[var(--gp-ink)]">
                      {row.feature}
                    </td>
                    <td className="px-5 py-3.5 text-[var(--gp-ink-muted)]">
                      {row.standard}
                    </td>
                    <td className="border-l border-[var(--gp-line)] bg-[var(--gp-bg)] px-5 py-3.5 font-medium text-[var(--gp-ink)]">
                      {row.custom}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Balanced 8-card (4x2) Data & Delivery Matrix */}
        <section className="space-y-5 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm sm:p-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[var(--gp-accent-strong)] dark:text-[var(--gp-accent)]">
                <Database className="h-5 w-5" aria-hidden="true" />
                <p className="font-mono text-xs font-semibold tracking-wide uppercase">
                  Živi preverjeni javni registri
                </p>
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
                Kaj vključuje
              </h2>
            </div>
            <StatusBadge variant="neutral">8 podatkovnih sklopov</StatusBadge>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {VERIFIED_REGISTERS.map((reg) => (
              <div
                key={reg.code}
                className="flex flex-col justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4"
              >
                <div className="space-y-2.5">
                  <RegisterTag>{reg.code}</RegisterTag>
                  <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                    {reg.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[var(--gp-line)] pt-5 md:grid-cols-2">
            <div className="flex items-start gap-2.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-positive-soft-fg)]"
                aria-hidden="true"
              />
              <p>
                <strong className="font-semibold text-[var(--gp-ink)]">
                  Sledljivost in skladnost (ZKN 126 / ZVOP-2):
                </strong>{" "}
                Vsako poročilo in API odgovor vključuje izvor podatka,{" "}
                <span className="font-medium text-[var(--gp-ink)]">
                  datum stanja
                </span>{" "}
                in{" "}
                <span className="font-medium text-[var(--gp-ink)]">
                  enolično oznako posodobitve vira
                </span>
                . Portal ne obdeluje in ne prikazuje osebnih podatkov lastnikov
                nepremičnin (ime, priimek, EMŠO).
              </p>
            </div>
            <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-3.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              <strong className="font-semibold text-[var(--gp-ink)]">
                Kaj storitev ni:
              </strong>{" "}
              geopodatki.si je informativni agregator uradnih javnih registrov.
              Prikazi niso pravno mnenje, uradna cenitev, geodetski elaborat,
              lokacijska informacija ali uradni izpisek iz zemljiške knjige
              (eZK).
            </div>
          </div>
        </section>

        {/* 3-step Kako poteka */}
        <section className="space-y-4">
          <h2 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
            Kako poteka
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {PROCESS_STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5 shadow-sm"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--gp-surface-muted)] font-mono text-sm font-bold text-[var(--gp-accent-strong)] dark:text-[var(--gp-accent)]">
                  {item.step}
                </span>
                <h3 className="mt-3 text-base font-bold text-[var(--gp-ink)]">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <MarcomFooter />
    </div>
  )
}
