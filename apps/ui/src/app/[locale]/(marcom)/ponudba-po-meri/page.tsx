import { BUSINESS_RATE_CARD, NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import { Building2, Check, Database, Landmark, ShieldCheck } from "lucide-react"
import type { Metadata } from "next"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"
import { safeJsonLd } from "@/lib/safe-json-ld"

import { CustomOfferFormClient } from "./_components/CustomOfferFormClient"

export const dynamic = "force-static"

const SITE_URL = "https://geopodatki.si"
const PAGE_URL = `${SITE_URL}/ponudba-po-meri`

// Keep the annual custom-offer anchor strictly above Studio × 12 so it never undercuts it.
const STUDIO_MONTHLY_EUR =
  BUSINESS_RATE_CARD.find((p) => p.sku === "b2b_studio_monthly")?.amountEur ??
  199
const CUSTOM_OFFER_START_ANNUAL_EUR = Math.max(
  2400,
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
      "Več uporabniških sedežev (>10), višje kvote poročil in API zahtevkov, izvozi po meri ter letne pogodbe z možnostjo UJP B2G e-Računa (ZJN-3).",
    url: PAGE_URL,
    siteName: "geopodatki.si",
    locale: "sl_SI",
    type: "website",
  },
}

const COMPARISON_ROWS = [
  {
    feature: "Uporabniški sedeži",
    standard: "1–5 uporabnikov (Pro / Pro+ / Studio)",
    custom: "Več kot 10 sedežev in upravljanje vlog",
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
    code: "EV 361 (izključno parcela)",
    desc: "Evidenca vrednotenja GURS izključno na ravni parcele / zemljišča (brez vrednosti delov stavb).",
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
      description:
        "Letna licenca po meri od 2.400 €/leto (končna cena; nismo zavezanci za DDV).",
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
        {/* Hero */}
        <section className="rounded-3xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm sm:p-10">
          <div className="max-w-3xl space-y-4">
            <p className="font-mono text-xs font-semibold tracking-wider text-[var(--gp-accent)] uppercase">
              Podjetja, strokovne ekipe in javni sektor
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight text-[var(--gp-ink)] sm:text-4xl">
              Ponudba po meri za večje ekipe in institucije
            </h1>
            <p className="text-base leading-relaxed text-[var(--gp-ink-muted)]">
              Letne licence za organizacije, ki potrebujejo več kot 10
              uporabniških sedežev, višje kvote poročil in API zahtevkov, izvoze
              po meri ali postopek evidenčnega naročila po ZJN-3 z UJP B2G
              e-Računom.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <a
                href="#povprasevanje"
                className="inline-flex items-center justify-center rounded-full bg-[var(--gp-accent-strong)] px-6 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
              >
                Zahtevajte ponudbo
              </a>
              <div className="rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)]">
                Letni okvir:{" "}
                <span className="gp-num font-bold">
                  od {CUSTOM_OFFER_START_ANNUAL_EUR.toLocaleString("sl-SI")}{" "}
                  €/leto
                </span>
              </div>
            </div>
            <p className="text-xs text-[var(--gp-ink-muted)]">
              {NON_VAT_PRICE_LABEL} Za javne naročnike je letna pogodba
              prilagojena okviru evidenčnega naročila (ZJN-3 &lt; 10.000
              €/leto).
            </p>
          </div>
        </section>

        {/* Comparison */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
              Standardni paketi vs Ponudba po meri
            </h2>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Primerjava med samopostrežnimi paketi na{" "}
              <Link
                href="/cenik?tab=podjetja"
                className="font-semibold text-[var(--gp-accent)] underline underline-offset-4 hover:opacity-90"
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
                  <th className="px-5 py-3.5 font-semibold">Področje</th>
                  <th className="px-5 py-3.5 font-semibold">
                    Standardni paketi
                  </th>
                  <th className="px-5 py-3.5 font-semibold text-[var(--gp-ink)]">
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
                    <td className="px-5 py-3.5 font-medium text-[var(--gp-ink)]">
                      {row.custom}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Komu je namenjena? */}
        <section className="space-y-4">
          <h2 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
            Komu je namenjena?
          </h2>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
              <div className="flex items-center gap-2.5 text-[var(--gp-accent)]">
                <Building2 className="h-5 w-5" aria-hidden="true" />
                <p className="font-mono text-xs font-semibold tracking-wide uppercase">
                  Komercialni sektor
                </p>
              </div>
              <h3 className="mt-2 text-lg font-bold text-[var(--gp-ink)]">
                Podjetja in strokovne ekipe
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                Banke, geodetski in arhitekturni biroji, večje nepremičninske
                agencije, investitorji ter odvetniške pisarne, ki potrebujejo:
              </p>
              <ul className="mt-4 space-y-2 text-sm text-[var(--gp-ink-muted)]">
                {[
                  "več kot 10 uporabniških sedežev z enotnim upravljanjem,",
                  "višje mesečne kvote poročil PDF, DXF/GPKG in API zahtevkov,",
                  "izvoze in integracije po meri za notranje delovne tokove,",
                  "letno pogodbo z enotnim obračunom in SEPA plačilom.",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-positive-soft-fg)]"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
              <div className="flex items-center gap-2.5 text-[var(--gp-accent)]">
                <Landmark className="h-5 w-5" aria-hidden="true" />
                <p className="font-mono text-xs font-semibold tracking-wide uppercase">
                  Javni sektor
                </p>
              </div>
              <h3 className="mt-2 text-lg font-bold text-[var(--gp-ink)]">
                Občine, upravne enote in javni sektor
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--gp-ink-muted)]">
                Občine, upravne enote, javne agencije in ministrstva za hiter
                pregled katastrskih in prostorskih omejitev ter evidenc:
              </p>
              <ul className="mt-4 space-y-2 text-sm text-[var(--gp-ink-muted)]">
                {[
                  "postopek evidenčnega naročila po ZJN-3 (< 10.000 €/leto),",
                  "izdaja UJP B2G e-Računa in delo prek naročilnice,",
                  "skupinski dostop za strokovne službe in oddelke za prostor,",
                  "jasna sledljivost javnih virov z navedbo datuma stanja.",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gp-positive-soft-fg)]"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Kaj vključuje */}
        <section className="space-y-5 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm sm:p-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[var(--gp-accent)]">
                <Database className="h-5 w-5" aria-hidden="true" />
                <p className="font-mono text-xs font-semibold tracking-wide uppercase">
                  Živi preverjeni javni registri
                </p>
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
                Kaj vključuje
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {VERIFIED_REGISTERS.map((reg) => (
              <div
                key={reg.code}
                className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4"
              >
                <p className="font-mono text-xs font-bold text-[var(--gp-ink)]">
                  {reg.code}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                  {reg.desc}
                </p>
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
                <code className="font-mono text-[11px]">datum_stanja</code> in{" "}
                <code className="font-mono text-[11px]">pipeline_run_id</code>.
                Portal ne obdeluje in ne prikazuje osebnih podatkov lastnikov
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
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--gp-surface-muted)] font-mono text-sm font-bold text-[var(--gp-accent)]">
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

        {/* Intake Form */}
        <section id="povprasevanje" className="scroll-mt-24 space-y-4">
          <div className="space-y-1">
            <h2 className="text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
              Oddajte povpraševanje za ponudbo po meri
            </h2>
            <p className="text-sm text-[var(--gp-ink-muted)]">
              Vnesite osnovne podatke o vaši organizaciji. Podatki se obdelujejo
              izključno za pripravo ponudbe (kategorija{" "}
              <code className="font-mono text-xs">custom_offer</code>).
            </p>
          </div>
          <CustomOfferFormClient />
        </section>
      </main>

      <MarcomFooter />
    </div>
  )
}
