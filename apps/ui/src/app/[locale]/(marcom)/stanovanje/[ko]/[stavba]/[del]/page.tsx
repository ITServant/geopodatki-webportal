import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { PreemptionRightsCard } from "@/components/report/PreemptionRightsCard"
import { resolveUnitSubject } from "@/lib/canonical-subject"
import { formatAreaM2, formatDecimalSI } from "@/lib/format-si"
import { Link } from "@/lib/navigation"
import { safeJsonLd } from "@/lib/safe-json-ld"

export const dynamic = "force-dynamic"

interface PageProps {
  params: Promise<{ locale: Locale; ko: string; stavba: string; del: string }>
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { ko, stavba, del } = await params

  return {
    title: `Stanovanje ${stavba}/${del}, k.o. ${ko} — površina, ETN in poročilo | geopodatki.si`,
    description: `Podatki za del stavbe ${del} (stavba ${stavba}, katastrska občina ${ko}): uporabna površina prostorov, obnova stavbe, etažna lastnina ZVEtL, primerljive cene ETN in PDF poročilo.`,
    alternates: {
      canonical: `https://geopodatki.si/stanovanje/${ko}/${stavba}/${del}`,
    },
  }
}

export default async function CanonicalUnitPage({ params }: PageProps) {
  const { locale, ko, stavba, del } = await params
  setRequestLocale(locale)

  const koId = Number(ko)
  const stavbaId = Number(stavba)
  const delId = Number(del)
  if (
    !Number.isSafeInteger(koId) ||
    koId <= 0 ||
    !Number.isSafeInteger(stavbaId) ||
    stavbaId <= 0 ||
    !Number.isSafeInteger(delId) ||
    delId <= 0
  ) {
    notFound()
  }

  const subject = await resolveUnitSubject(koId, stavbaId, delId)
  if (!subject) {
    notFound()
  }

  const pdfHref = `/stanovanje/${String(koId)}/${String(stavbaId)}/${String(delId)}/dokument.pdf`
  const cenikHref = `/cenik?archetype=STANOVANJE&subject=${encodeURIComponent(subject.subjectKey)}`
  const canonicalUrl = `https://geopodatki.si/stanovanje/${String(koId)}/${String(stavbaId)}/${String(delId)}`

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Dataset",
        name: `Del stavbe ${String(subject.delStavbeId)} · Stavba ${String(subject.stavbaId)}, k.o. ${subject.koName} (${String(subject.koId)})`,
        description: `Katastrski in tržni podatki za stanovanje / del stavbe ${String(subject.delStavbeId)} v občini ${subject.municipality}: površina prostorov, ZVEtL, EIz energetska izkaznica, hrup ARSO in primerljive cene ETN.`,
        url: canonicalUrl,
        license: "https://creativecommons.org/licenses/by/4.0/",
        creator: {
          "@type": "Organization",
          name: "ECO-VIVO d.o.o.",
          url: "https://geopodatki.si",
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Zemljevid",
            item: "https://geopodatki.si/",
          },
          {
            "@type": "ListItem",
            position: 2,
            name: `Stavba ${String(subject.stavbaId)}`,
            item: `https://geopodatki.si/stavba/${String(koId)}/${String(stavbaId)}`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: `Del stavbe ${String(subject.delStavbeId)}`,
            item: canonicalUrl,
          },
        ],
      },
    ],
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--gp-paper)] text-[var(--gp-ink)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <MarcomHeader />
      <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 py-8 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--gp-ink-muted)]">
          <Link
            href="/zemljevid"
            className="font-medium text-[var(--gp-accent-strong)] hover:underline"
          >
            ← Nazaj na zemljevid
          </Link>
          <span className="font-mono">{subject.subjectKey}</span>
        </div>

        <section className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-paper-elevated)] p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold tracking-wider text-[var(--gp-accent-strong)] uppercase">
                Etažna lastnina · {subject.archetype}
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
                Del stavbe {String(subject.delStavbeId)} · Stavba{" "}
                {String(subject.stavbaId)}, k.o. {subject.koName} (
                {String(subject.koId)})
              </h1>
              <p className="mt-1 text-sm text-[var(--gp-ink-muted)]">
                Občina {subject.municipality}
                {subject.floorLabelSl ? ` · ${subject.floorLabelSl}` : ""}
                {subject.idZnak ? ` · ID znak: ${subject.idZnak}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={pdfHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center rounded-lg bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
              >
                Prenesi PDF poročilo (v4)
              </a>
              <Link
                href={cenikHref}
                className="inline-flex items-center rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] px-4 py-2 text-sm font-medium hover:bg-black/5"
              >
                Poročilo (14,90 €)
              </Link>
            </div>
          </div>

          <div
            aria-label="Kratek povzetek"
            className="mt-4 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] px-4 py-3 text-sm text-[var(--gp-ink)]"
          >
            <strong>Povzetek:</strong> Del stavbe {String(subject.delStavbeId)}{" "}
            v stavbi {String(subject.stavbaId)} (k.o. {subject.koName},{" "}
            {subject.municipality}) je razvrščen kot{" "}
            <span className="font-semibold">{subject.archetype}</span>.
            Vključuje pregled prostorov GURS KN, etažne lastnine ZVEtL,
            energetske izkaznice EIz, hrupa ARSO in primerljivih prodaj ETN.
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            {subject.heroKpis.map((kpi) => (
              <div
                key={kpi.key}
                className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] p-4"
              >
                <p className="text-xs font-medium text-[var(--gp-ink-muted)]">
                  {kpi.labelSl}
                </p>
                <p className="mt-1 text-xl font-bold">{kpi.valueFormatted}</p>
                {kpi.noteSl && (
                  <p className="mt-0.5 text-xs text-[var(--gp-ink-muted)]">
                    {kpi.noteSl}
                  </p>
                )}
              </div>
            ))}
          </div>

          {subject.evaluatedUnit.pdfBannerSl && (
            <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              {subject.evaluatedUnit.pdfBannerSl}
            </div>
          )}
        </section>

        <section className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-paper-elevated)] p-5">
            <h2 className="text-lg font-semibold">
              Površine in prostori (PROSTORI)
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between border-b border-[var(--gp-border)] pb-1.5">
                <dt className="text-[var(--gp-ink-muted)]">
                  {subject.evaluatedUnit.officialUsableLabelSl}
                </dt>
                <dd className="font-medium">
                  {subject.evaluatedUnit.officialUsableAreaM2 !== null
                    ? formatAreaM2(subject.evaluatedUnit.officialUsableAreaM2)
                    : "—"}
                </dd>
              </div>
              {subject.evaluatedUnit.officialNetAreaM2 !== null && (
                <div className="flex justify-between border-b border-[var(--gp-border)] pb-1.5">
                  <dt className="text-[var(--gp-ink-muted)]">
                    Neto tlorisna površina
                  </dt>
                  <dd className="font-medium">
                    {formatAreaM2(subject.evaluatedUnit.officialNetAreaM2)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between border-b border-[var(--gp-border)] pb-1.5">
                <dt className="text-[var(--gp-ink-muted)]">Dvigalo</dt>
                <dd className="font-medium">
                  {subject.hasElevator === true
                    ? "Da"
                    : subject.hasElevator === false
                      ? "Ne"
                      : "Ni podatka"}
                </dd>
              </div>
            </dl>
            {subject.evaluatedUnit.rooms.length > 0 && (
              <ul className="mt-4 space-y-1.5 text-sm">
                {subject.evaluatedUnit.rooms.map((room) => (
                  <li
                    key={room.prostorId}
                    className="flex justify-between rounded bg-[var(--gp-paper)] px-3 py-1.5"
                  >
                    <span>
                      {room.roomLabelSl}
                      {room.isAncillary ? " (pomožni prostor)" : ""}
                    </span>
                    <span className="font-medium">
                      {room.areaM2 !== null
                        ? `${formatDecimalSI(room.areaM2, 1)} m²`
                        : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-paper-elevated)] p-5">
            <h2 className="text-lg font-semibold">
              Stavba, ZVEtL in primerljivi posli (ETN)
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between border-b border-[var(--gp-border)] pb-1.5">
                <dt className="text-[var(--gp-ink-muted)]">
                  Streha / Fasada / Okna
                </dt>
                <dd className="font-medium">
                  {subject.renovationTimeline.roofYear ?? "—"} /{" "}
                  {subject.renovationTimeline.facadeYear ?? "—"} /{" "}
                  {subject.renovationTimeline.windowsYear ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between border-b border-[var(--gp-border)] pb-1.5">
                <dt className="text-[var(--gp-ink-muted)]">Potresna era</dt>
                <dd className="text-right font-medium">
                  {subject.seismicEraLabelSl}
                </dd>
              </div>
            </dl>

            {subject.zvetlRisk.triggered && subject.zvetlRisk.noticeSl && (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <p className="font-semibold">Opozorilo ZVEtL</p>
                <p className="mt-0.5">{subject.zvetlRisk.noticeSl}</p>
              </div>
            )}

            <div className="mt-4 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] p-3 text-sm">
              <p className="text-xs font-semibold text-[var(--gp-ink-muted)]">
                ETN prodaje ({subject.etnSales.confidence})
              </p>
              {!subject.etnSales.suppressed &&
              subject.etnSales.medianEurM2 !== null ? (
                <p className="mt-1 font-bold">
                  Mediana {String(subject.etnSales.medianEurM2)} €/m² (IQR{" "}
                  {String(subject.etnSales.p25EurM2)}–
                  {String(subject.etnSales.p75EurM2)} €/m², n ={" "}
                  {String(subject.etnSales.sampleCount)})
                </p>
              ) : (
                <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                  {subject.etnSales.suppressionReasonSl}
                  {subject.etnSales.renFallback?.renValueEurM2
                    ? ` · GURS REN: ${String(subject.etnSales.renFallback.renValueEurM2)} €/m²`
                    : ""}
                </p>
              )}
            </div>
          </div>
        </section>
        <PreemptionRightsCard
          preemption={subject.preemption}
          subjectKey={subject.subjectKey}
        />
      </main>
      <MarcomFooter />
    </div>
  )
}
