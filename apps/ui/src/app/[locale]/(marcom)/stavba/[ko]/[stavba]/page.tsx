import type { Metadata } from "next"
import { cookies, headers } from "next/headers"
import { notFound } from "next/navigation"
import type { Locale } from "next-intl"
import { setRequestLocale } from "next-intl/server"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { PreemptionRightsCard } from "@/components/report/PreemptionRightsCard"
import {
  assertEntitlement,
  resolveBuildingLinkedParcels,
} from "@/lib/analiza-export-gate"
import { getSessionSSR } from "@/lib/auth"
import {
  formatBuildingFzSiteNoteSl,
  resolveBuildingSubject,
} from "@/lib/canonical-subject"
import { formatAreaGroupedNbspM2, formatDecimalSI } from "@/lib/format-si"
import { Link } from "@/lib/navigation"
import { BETA_ENTITLEMENT_COOKIE } from "@/lib/promo-entitlement"
import { safeJsonLd } from "@/lib/safe-json-ld"

export const dynamic = "force-dynamic"

interface PageProps {
  params: Promise<{ locale: Locale; ko: string; stavba: string }>
  searchParams?: Promise<{
    parcels?: string
    orderId?: string
    order?: string
    token?: string
  }>
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { ko, stavba } = await params

  return {
    title: `Stavba ${stavba}, k.o. ${ko} — kataster stavb, režimi in poročilo | geopodatki.si`,
    description: `Katastrski in prostorski povzetek za stavbo ${stavba} v katastrski občini ${ko}: varstveni režimi, kulturna dediščina eVRD, vodni režimi DRSV, gradbena dovoljenja, zakonite predkupne pravice in poročilo.`,
    alternates: {
      canonical: `https://geopodatki.si/stavba/${ko}/${stavba}`,
    },
  }
}

export default async function CanonicalBuildingPage({
  params,
  searchParams,
}: PageProps) {
  const { locale, ko, stavba } = await params
  const resolvedSearch = searchParams ? await searchParams : {}
  const parcelsRaw = resolvedSearch.parcels?.trim() ?? ""
  const bundleParcels = parcelsRaw
    ? parcelsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : []
  setRequestLocale(locale)

  const koId = Number(ko)
  const stavbaId = Number(stavba)
  if (
    !Number.isSafeInteger(koId) ||
    koId <= 0 ||
    !Number.isSafeInteger(stavbaId) ||
    stavbaId <= 0
  ) {
    notFound()
  }

  const subject = await resolveBuildingSubject(koId, stavbaId, bundleParcels)
  if (!subject) {
    notFound()
  }

  const pdfParams = new URLSearchParams()
  if (parcelsRaw) pdfParams.set("parcels", parcelsRaw)
  const orderId =
    resolvedSearch.orderId?.trim() || resolvedSearch.order?.trim() || null
  const orderToken = resolvedSearch.token?.trim() || null
  if (orderId) pdfParams.set("orderId", orderId)
  if (orderToken) pdfParams.set("token", orderToken)
  const pdfQs = pdfParams.toString()
  const pdfHref = `/stavba/${String(koId)}/${String(stavbaId)}/dokument.pdf${pdfQs ? `?${pdfQs}` : ""}`
  const cenikHref = `/cenik?archetype=${subject.archetype}&subject=${encodeURIComponent(subject.subjectKey)}`
  const unlockHref = subject.parcelNumber
    ? `/analiza/${String(koId)}/${encodeURIComponent(subject.parcelNumber.replaceAll("/", "-"))}`
    : cenikHref

  const [cookieStore, reqHeaders] = await Promise.all([cookies(), headers()])
  let sessionUserId: string | null
  try {
    const session = await getSessionSSR(reqHeaders)
    sessionUserId = session?.user?.id ?? null
  } catch {
    sessionUserId = null
  }
  const entitlementCookie =
    cookieStore.get(BETA_ENTITLEMENT_COOKIE)?.value ?? null
  const linked = await resolveBuildingLinkedParcels(
    koId,
    stavbaId,
    subject.stavbaEid,
    subject.parcelEid,
    subject.parcelNumber
  )
  const alternateParcelKeys = Array.from(
    new Set([
      ...linked.parcelKeys,
      ...bundleParcels.map((p) => `${String(koId)}:${p}`),
    ])
  )
  const gate = await assertEntitlement(
    {
      orderId,
      orderToken,
      parcelKey: subject.subjectKey,
      alternateParcelEids: linked.parcelEids,
      alternateParcelKeys,
      entitlementCookie,
      sessionUserId,
    },
    "pdf_report",
    subject.stavbaEid,
    subject.archetype
  )
  const canonicalUrl = `https://geopodatki.si/stavba/${String(koId)}/${String(stavbaId)}`

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Dataset",
        name: `Stavba št. ${String(subject.stavbaId)}, k.o. ${subject.koName} (${String(subject.koId)})`,
        description: `Katastrski in prostorski podatki za stavbo ${String(subject.stavbaId)} v občini ${subject.municipality}: režimi ZVKD/DRSV, energetska izkaznica EIz, PVGIS v5.3, ZCes-2 in zakonita predkupna pravica.`,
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
            name: `k.o. ${subject.koName} (${String(subject.koId)})`,
            item: `https://geopodatki.si/k.o./${String(subject.koId)}`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: `Stavba ${String(subject.stavbaId)}`,
            item: canonicalUrl,
          },
        ],
      },
    ],
  }

  const existingFzValue =
    subject.stavbisceTotalAreaM2 &&
    subject.stavbisceTotalAreaM2 > 0 &&
    subject.footprintM2 !== null
      ? Math.round(
          (subject.footprintM2 / subject.stavbisceTotalAreaM2) * 1000
        ) / 10
      : null
  const fzSiteNoteSl = formatBuildingFzSiteNoteSl({
    buildingFzPct: existingFzValue,
    siteTotalFzPct: subject.siteTotalFzPct ?? null,
    siteBuildingCount: subject.siteBuildingCount ?? 1,
  })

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
        </div>

        <section className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-paper-elevated)] p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold tracking-wider text-[var(--gp-accent-strong)] uppercase">
                Stavba · {subject.archetype}
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
                Stavba št. {String(subject.stavbaId)}, k.o. {subject.koName} (
                {String(subject.koId)})
              </h1>
              <p className="mt-1 text-sm text-[var(--gp-ink-muted)]">
                Občina {subject.municipality}
                {subject.stavbisceParcels.length > 1
                  ? ` · Parcele stavbišča: ${subject.stavbisceParcels.map((p) => p.parcelNumber).join(", ")}`
                  : subject.parcelNumber
                    ? ` · Katastrska parcela stavbe: ${subject.parcelNumber}`
                    : ""}
                {subject.yearBuilt
                  ? ` · Leto izgradnje: ${String(subject.yearBuilt)}`
                  : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {gate.allowed ? (
                <a
                  href={pdfHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center rounded-lg bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
                >
                  Prenesi PDF poročilo (v4)
                </a>
              ) : (
                <Link
                  href={unlockHref}
                  className="inline-flex items-center rounded-lg bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
                >
                  Odkleni PDF poročilo
                </Link>
              )}
              <Link
                href={cenikHref}
                className="inline-flex items-center rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] px-4 py-2 text-sm font-medium hover:bg-black/5"
              >
                Paketi in cenik
              </Link>
            </div>
          </div>

          <div
            aria-label="Kratek povzetek"
            className="mt-4 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] px-4 py-3 text-sm text-[var(--gp-ink)]"
          >
            <strong>Povzetek:</strong> Stavba št. {String(subject.stavbaId)}{" "}
            (k.o. {subject.koName}, {subject.municipality}) je razvrščena v
            arhetip <span className="font-semibold">{subject.archetype}</span>
            {subject.yearBuilt
              ? `, zgrajena leta ${String(subject.yearBuilt)}`
              : ""}
            . Podatki združujejo GURS kataster stavb, režime ZVKD/DRSV/ARSO,
            energetsko izkaznico EIz in občinske odloke o predkupni pravici.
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
                {kpi.key === "existing_fz" && fzSiteNoteSl ? (
                  <p className="mt-1 text-xs leading-snug text-[var(--gp-ink-muted)]">
                    {fzSiteNoteSl}
                  </p>
                ) : null}
              </div>
            ))}
          </div>

          {subject.isUserScopedBundle && subject.bundleBannerSl && (
            <div className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <p className="font-semibold">{subject.bundleBannerSl}</p>
              <p className="mt-1">
                {subject.bundleSectionTitleSl}:{" "}
                {subject.bundleParcelNumbers.join(", ")}
              </p>
            </div>
          )}
        </section>

        <section className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-paper-elevated)] p-5">
            <h2 className="text-lg font-semibold">
              Katastrski podatki in teren
            </h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between border-b border-[var(--gp-border)] pb-1.5">
                <dt className="text-[var(--gp-ink-muted)]">
                  Tlorisna površina stavbe
                </dt>
                <dd className="font-medium">
                  {subject.footprintM2 !== null
                    ? formatAreaGroupedNbspM2(subject.footprintM2)
                    : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-[var(--gp-border)] pb-1.5">
                <dt className="text-[var(--gp-ink-muted)]">
                  {subject.stavbisceParcels.length > 1
                    ? `Skupna površina stavbišča (${String(subject.stavbisceParcels.length)} parcele)`
                    : "Površina parcele stavbe"}
                </dt>
                <dd className="text-right font-medium">
                  {subject.stavbisceTotalAreaM2 !== null
                    ? formatAreaGroupedNbspM2(subject.stavbisceTotalAreaM2)
                    : subject.parcelAreaM2 !== null
                      ? formatAreaGroupedNbspM2(subject.parcelAreaM2)
                      : "—"}
                  {subject.stavbisceParcels.length > 1 && (
                    <span className="block text-xs font-normal text-[var(--gp-ink-muted)]">
                      {subject.stavbisceParcels
                        .map(
                          (p) =>
                            `${p.parcelNumber} (${formatAreaGroupedNbspM2(p.areaOfficialM2)})`
                        )
                        .join(" · ")}
                    </span>
                  )}
                </dd>
              </div>
              <div className="flex justify-between border-b border-[var(--gp-border)] pb-1.5">
                <dt className="text-[var(--gp-ink-muted)]">
                  Število delov stavbe
                </dt>
                <dd className="font-medium">{String(subject.unitsCount)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--gp-ink-muted)]">
                  Nadmorska višina / naklon (DMR)
                </dt>
                <dd className="font-medium">
                  {subject.terrain.elevationM !== null
                    ? `${formatDecimalSI(subject.terrain.elevationM, 1)} m`
                    : "—"}
                  {subject.terrain.slopePct !== null
                    ? ` · ${formatDecimalSI(subject.terrain.slopePct, 1)}°`
                    : ""}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-paper-elevated)] p-5">
            <h2 className="text-lg font-semibold">
              Varstveni režimi in mnenjedajalci (
              {String(subject.regimes.length)})
            </h2>
            {subject.regimes.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--gp-ink-muted)]">
                Na obravnavani stavbi ni zaznanih pravnih varstvenih režimov.
              </p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {subject.regimes.map((r) => (
                  <li
                    key={r.id}
                    className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {r.source}
                        {r.tier ? ` · ${r.tier}` : ""}
                        {r.esdId ? ` (EŠD ${r.esdId})` : ""}
                      </span>
                      <span className="rounded bg-black/5 px-2 py-0.5 text-xs">
                        {r.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-[var(--gp-ink-muted)]">
                      {r.nameSl}
                    </p>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-4 border-t border-[var(--gp-border)] pt-3">
              <h3 className="text-sm font-semibold">
                Naravne nevarnosti (
                {String(subject.naturalHazards?.length ?? 0)})
              </h3>
              {(subject.naturalHazards?.length ?? 0) === 0 ? (
                <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                  Poplavne ogroženosti (Q10–Q500), VVO in zemeljski plazovi
                  (GeoZS/DRSV) na stavbišču niso zaznani.
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-xs">
                  {(subject.naturalHazards ?? []).map((h, i) => (
                    <li
                      key={`${h.kind}-${String(i)}`}
                      className="rounded-lg border border-[var(--gp-status-warn)]/40 bg-[var(--gp-paper)] px-3 py-2"
                    >
                      <span className="font-semibold text-[var(--gp-status-warn)]">
                        {h.labelSl} ({h.source})
                      </span>
                      {h.detailSl ? (
                        <p className="mt-0.5 text-[var(--gp-ink-muted)]">
                          {h.detailSl}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        {subject.twoRowLegalization.applicable && (
          <section className="mt-6 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-paper-elevated)] p-5">
            <h2 className="text-lg font-semibold">
              Preverba gradbenega in uporabnega dovoljenja (stavba pred 2006)
            </h2>
            <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
              {subject.twoRowLegalization.claim.disclaimer}
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {subject.twoRowLegalization.rows.map((row) => (
                <div
                  key={row.regimeCode}
                  className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-paper)] p-4"
                >
                  <h3 className="text-sm font-semibold">{row.titleSl}</h3>
                  <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                    {row.conditionSl}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}
        <PreemptionRightsCard
          preemption={subject.preemption}
          subjectKey={subject.subjectKey}
        />
      </main>
      <MarcomFooter />
    </div>
  )
}
