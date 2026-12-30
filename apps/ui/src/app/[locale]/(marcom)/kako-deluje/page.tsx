import { ArrowUpRight, CheckCircle2, XCircle } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { TierPill } from "@/components/elementary/GeoSpecPrimitives"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"
import { safeJsonLd } from "@/lib/safe-json-ld"

import { InteractiveParcelXray } from "./_components/InteractiveParcelXray"

export const dynamic = "force-static"

const SITE_URL = "https://geopodatki.si"
const PAGE_URL = `${SITE_URL}/kako-deluje`

// Real pilot parcel from PILOT_EXAMPLES (k.o. Vič 1723, parcelna številka 699)
const LIVE_PILOT_EXAMPLE = {
  href: "/povzetek/1723/699",
  label: "Oglejte si živ primer (k.o. Vič 1723, št. parcele 699)",
} as const

const INCLUDED_ITEMS = [
  "Katastrsko stanje zemljišča, površina, urejenost meje, vpisane stavbe ter dejanski vnosi evidenc KN 155/156/124 (GURS KN; brez osebnih podatkov lastnikov po ZKN 126 / ZVOP-2).",
  "Namenska raba prostora (NRP), enota urejanja prostora (EUP) in dobesedni citati OPN (občinski prostorski načrt), kjer so digitalizirani.",
  "Zaznani varstveni režimi (poplave, vodovarstveno območje — VVO, plazovitost, varstvo kulturne dediščine — eVRD/ZVKDS, Natura 2000) in seznam verjetnih mnenjedajalcev.",
  "Podporni LiDAR podatki o naklonu terena in okvirnem sončnem potencialu streh, kjer je pokritost na voljo.",
  "Ločen prikaz realiziranih tržnih poslov (ETN) in statističnega modela množičnega vrednotenja GURS (EV 361 / EMV 128 po ZMVN-1, referenčni datum 1. 1. 2025) ter predpreverjanje po GZ-1 / GZ-1C.",
  "Za občine in proračunske uporabnike: letni institucionalni dostop po postopku evidenčnega naročila (ZJN-3) z izdajo e-Računa prek UJP B2G.",
] as const

const NOT_REPLACED_ITEMS = [
  "Uradnega geodetskega elaborata ali postopka ureditve meje v naravi.",
  "Uradne lokacijske informacije, ki jo izda pristojna občina.",
  "Pravnega izpisa iz zemljiške knjige (eZK) ali preverjanja lastništva in bremen.",
  "Gradbenega dovoljenja, mnenja mnenjedajalcev ali formalne odločbe o legalizaciji.",
] as const

export const metadata: Metadata = {
  title: "Kako deluje rentgen zemljišča — 5 slojev podatkov | geopodatki.si",
  description:
    "Interaktivni pregled petih slojev podatkov za vsako zemljišče v Sloveniji: kataster in stavbe, LiDAR teren in osončenost, OPN in namenska raba, varovanja ter trg (ETN) in legalizacija.",
  alternates: {
    canonical: PAGE_URL,
  },
  openGraph: {
    title: "Kako deluje rentgen zemljišča | geopodatki.si",
    description:
      "Poglejte, kako združujemo uradne slovenske javne registre v jasen petplastni pregled zemljišča pred nakupom, gradnjo ali legalizacijo.",
    url: PAGE_URL,
    siteName: "geopodatki.si",
    locale: "sl_SI",
    type: "website",
    images: [
      {
        url: "/api/og?title=Kako%20deluje%20rentgen%20zemlji%C5%A1%C4%8Da",
        width: 1200,
        height: 630,
        alt: "Kako deluje rentgen zemljišča | geopodatki.si",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Kako deluje rentgen zemljišča | geopodatki.si",
    description:
      "5 slojev podatkov za vsako zemljišče: kataster, LiDAR teren, OPN, varovanja ter trg (ETN) in legalizacija.",
  },
}

export default async function KakoDelujePage({
  params,
}: {
  params: Promise<{ locale: Locale }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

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
        name: "Kako deluje",
        item: PAGE_URL,
      },
    ],
  }

  const softwareAppJsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "geopodatki.si — Vpogled v zemljišče",
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Web",
    url: PAGE_URL,
    inLanguage: "sl-SI",
    description:
      "Petplastni pregled zemljišča v Sloveniji: kataster in stavbe (GURS), LiDAR teren, OPN in namenska raba, varstveni režimi ter trg (ETN) in predpreverjanje legalizacije.",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "EUR",
    },
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(softwareAppJsonLd) }}
      />
      <MarcomHeader />

      <main className="mx-auto w-full max-w-[1440px] space-y-10 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <header className="space-y-4">
          <p className="font-mono text-xs font-bold tracking-widest text-[var(--gp-accent)] uppercase">
            Rentgen zemljišča · 5 slojev javnih registrov
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-[var(--gp-ink)] sm:text-4xl">
            Kako deluje pregled zemljišča
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-[var(--gp-ink-muted)]">
            Za vsako zemljišče v Sloveniji na enem mestu združimo pet slojev
            uradnih podatkov. Izberite svoj namen spodaj in poglejte, kateri
            sloji so za vašo odločitev najpomembnejši.
          </p>

          <div className="pt-1">
            <Link
              href={LIVE_PILOT_EXAMPLE.href}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] hover:text-[var(--gp-accent)] sm:text-sm"
            >
              <span>{LIVE_PILOT_EXAMPLE.label}</span>
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </header>

        <InteractiveParcelXray />

        {/* Transparency block: Kaj dobite / Česa poročilo NE nadomešča */}
        <section
          aria-label="Kaj dobite in česa poročilo ne nadomešča"
          className="grid gap-4 md:grid-cols-2"
        >
          <div className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
            <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--gp-ink)]">
              <CheckCircle2
                className="h-5 w-5 text-[var(--gp-status-ok)]"
                aria-hidden="true"
              />
              Kaj dobite
            </h2>
            <ul className="space-y-2 text-sm leading-relaxed text-[var(--gp-ink-muted)]">
              {INCLUDED_ITEMS.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span
                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-status-ok)]"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6">
            <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--gp-ink)]">
              <XCircle
                className="h-5 w-5 text-[var(--gp-status-warn)]"
                aria-hidden="true"
              />
              Česa poročilo NE nadomešča
            </h2>
            <ul className="space-y-2 text-sm leading-relaxed text-[var(--gp-ink-muted)]">
              {NOT_REPLACED_ITEMS.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span
                    className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-status-warn)]"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <section
          id="kaj-tocno-dobim"
          className="space-y-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-[var(--gp-ink)]">
              Kaj točno dobim? (pregled uradnih registrov)
            </h2>
            <Link
              href="/cenik"
              className="text-xs font-semibold text-[var(--gp-accent)] underline underline-offset-4 hover:opacity-90"
            >
              Primerjajte pakete na /cenik
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[var(--gp-line)] text-[var(--gp-ink-muted)]">
                  <th className="py-2 pr-4 font-semibold">Vir / register</th>
                  <th className="py-2 pr-4 font-semibold">
                    Stanje / osveževanje
                  </th>
                  <th className="py-2 font-semibold">Odklep paketa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gp-line)] text-[var(--gp-ink-muted)]">
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-[var(--gp-ink)]">
                    GURS KN (parcele, meje, stavbe, KN 155/156/124)
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--gp-ink)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-positive-accent-border)]"
                      />
                      Aktivno
                    </span>
                    <span className="ml-2">mesečno (30 dni)</span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Osnova</span>
                      <TierPill>0 €</TierPill>
                      <span>· podrobnosti</span>
                      <TierPill>14,90 €</TierPill>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-[var(--gp-ink)]">
                    GURS EV 361 in EMV 128 (zemljišče in stavbe ločeno)
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--gp-ink)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-positive-accent-border)]"
                      />
                      Aktivno
                    </span>
                    <span className="ml-2">ref. datum 1. 1. 2025</span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Poročilo</span>
                      <TierPill>14,90 €</TierPill>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-[var(--gp-ink)]">
                    GURS ETN (realizirani prodajni in najemni posli)
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--gp-ink)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-positive-accent-border)]"
                      />
                      Aktivno
                    </span>
                    <span className="ml-2">četrtletno (90 dni)</span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Poročilo</span>
                      <TierPill>14,90 €</TierPill>
                      <span>· Najemni donos</span>
                      <TierPill>19,90 €</TierPill>
                      <span>(STANOVANJE)</span>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-[var(--gp-ink)]">
                    DRSV, GeoZS, ARSO narava/potresi, ZVKDS eVRD
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--gp-ink)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-positive-accent-border)]"
                      />
                      Aktivno
                    </span>
                    <span className="ml-2">mesečno do četrtletno</span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Povzetek</span>
                      <TierPill>0 €</TierPill>
                      <span>· analiza</span>
                      <TierPill>14,90 €</TierPill>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-[var(--gp-ink)]">
                    ZKGJI, ZCes-2, PVGIS v5.3, predkupne pravice (212 občin)
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--gp-ink)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-positive-accent-border)]"
                      />
                      Aktivno
                    </span>
                    <span className="ml-2">mesečno (30 dni)</span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Poročilo</span>
                      <TierPill>14,90 €</TierPill>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-[var(--gp-ink)]">
                    MOPE EIz (energetske izkaznice)
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="font-medium text-[var(--gp-status-warn)]">
                      V pripravi / ob uvozu
                    </span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Poročilo</span>
                      <TierPill>14,90 €</TierPill>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-[var(--gp-ink)]">
                    CAD izvozi (AutoCAD R2018 DXF + GPKG, 100 m kontekst)
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="font-medium text-[var(--gp-ink)]">
                      Na zahtevo
                    </span>
                    <span className="ml-2">EPSG:3794</span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>CAD</span>
                      <TierPill>9,90 €</TierPill>
                      <span>· Celoten paket</span>
                      <TierPill>19,90 €</TierPill>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-medium text-[var(--gp-ink)]">
                    Globinski OPN (EUP in dobesedni členi, 12 mestnih občin)
                  </td>
                  <td className="py-2.5 pr-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--gp-ink)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--gp-positive-accent-border)]"
                      />
                      Aktivno
                    </span>
                    <span className="ml-2">četrtletno (90 dni)</span>
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Globinski OPN</span>
                      <TierPill>39,90 €</TierPill>
                      <span>· Pro+ / Studio</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <MarcomFooter />
    </div>
  )
}
