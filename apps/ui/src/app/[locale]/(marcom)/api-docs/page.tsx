import { B2B_QUOTA_TIERS } from "@itservant/mod-ops"
import { ExternalLink } from "lucide-react"
import type { Metadata } from "next"

import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { Link } from "@/lib/navigation"

import { CopySnippetButton } from "./_components/CopySnippetButton"

function formatIntSI(n: number): string {
  return String(Math.round(n)).replaceAll(/\B(?=(\d{3})+(?!\d))/g, " ")
}

export const metadata: Metadata = {
  title: "API dokumentacija | geopodatki.si",
  description:
    "OpenAPI specifikacija, kvote paketov B2B in varnostni obsegi API ključev za geopodatki.si.",
}

const ENDPOINT_CARDS = [
  {
    method: "GET",
    path: "/api/search/suggest",
    scope: "javno / B2B",
    summary:
      "Hitro iskanje naslovov, ulic, naselij in parcelnih številk z opcijskim geo-fokusom.",
    params: [
      { name: "q", type: "string", desc: "Iskalni niz (najmanj 2 znaka)" },
      { name: "limit", type: "number", desc: "Največ zadetkov (1–20)" },
      {
        name: "lat, lon, maxDistKm",
        type: "number",
        desc: "Opcijska geografska omejitev radija",
      },
    ],
    curl: String.raw`curl -s "https://geopodatki.si/api/search/suggest?q=Krakovska+ulica+12&limit=5" \
  -H "x-api-key: $GEOPODATKI_API_KEY"`,
  },
  {
    method: "GET",
    path: "/api/parcels/[eid]",
    scope: "parcels:read",
    summary:
      "Vrne strukturirane podatke o parceli, površini, urejenosti meje in namenski rabi.",
    params: [
      {
        name: "eid",
        type: "string",
        desc: "Enolični identifikator parcele (GURS EID)",
      },
    ],
    curl: String.raw`curl -s "https://geopodatki.si/api/parcels/100100000277540800" \
  -H "x-api-key: $GEOPODATKI_API_KEY"`,
  },
  {
    method: "POST",
    path: "/api/exports",
    scope: "reports:generate, dxf:export",
    summary:
      "Sproži asinhrono pripravo plačljivega Poročila (PDF) ali geodetskega izvoza (DXF/GPKG).",
    params: [
      { name: "eid", type: "string", desc: "Identifikator parcele" },
      {
        name: "format",
        type: "string",
        desc: "pdf_report | dxf_only | bundle_pdf_dxf",
      },
    ],
    curl: String.raw`curl -X POST "https://geopodatki.si/api/exports" \
  -H "content-type: application/json" \
  -H "x-api-key: $GEOPODATKI_API_KEY" \
  -d '{"eid":"100100000277540800","format":"pdf_report"}'`,
  },
] as const

export default function ApiDocsPage() {
  const tiers = [
    { name: "Pro (49 €/mesec)", ...B2B_QUOTA_TIERS.b2b_pro_monthly },
    { name: "Pro+ (99 €/mesec)", ...B2B_QUOTA_TIERS.b2b_pro_plus_monthly },
    { name: "Studio (189 €/mesec)", ...B2B_QUOTA_TIERS.b2b_studio_monthly },
  ]

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="space-y-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            API dokumentacija (OpenAPI 3.1)
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            Programski dostop uporablja omejene API ključe z obsegi{" "}
            <code className="font-mono">parcels:read</code>,{" "}
            <code className="font-mono">reports:generate</code>,{" "}
            <code className="font-mono">dxf:export</code> in{" "}
            <code className="font-mono">watchlist:read</code>.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/openapi.json"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[36px] items-center gap-2 rounded-lg bg-[var(--gp-accent-strong)] px-3.5 py-1.5 font-mono text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)]"
            >
              GET /api/openapi.json
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <CopySnippetButton
              text="https://geopodatki.si/api/openapi.json"
              label="Kopiraj URL"
            />
            <Link
              href="/racun"
              className="inline-flex min-h-[36px] items-center rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
            >
              Ustvarite X-API-Key v Moj račun
            </Link>
          </div>
        </div>

        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Glavne končne točke</h2>
          <div className="space-y-4">
            {ENDPOINT_CARDS.map((ep) => (
              <div
                key={ep.path}
                className="space-y-3 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-[var(--gp-surface-muted)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--gp-accent)]">
                      {ep.method}
                    </span>
                    <code className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
                      {ep.path}
                    </code>
                  </div>
                  <span className="rounded-full border border-[var(--gp-line)] px-2.5 py-0.5 font-mono text-xs text-[var(--gp-ink-muted)]">
                    {ep.scope}
                  </span>
                </div>

                <p className="text-sm text-[var(--gp-ink-muted)]">
                  {ep.summary}
                </p>

                <div className="overflow-x-auto rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--gp-line)] text-[var(--gp-ink-muted)]">
                      <tr>
                        <th className="px-3 py-2">Parameter</th>
                        <th className="px-3 py-2">Tip</th>
                        <th className="px-3 py-2">Opis</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--gp-line)]">
                      {ep.params.map((p) => (
                        <tr key={p.name}>
                          <td className="px-3 py-2 font-mono font-semibold">
                            {p.name}
                          </td>
                          <td className="px-3 py-2 font-mono text-[var(--gp-ink-muted)]">
                            {p.type}
                          </td>
                          <td className="px-3 py-2 text-[var(--gp-ink-muted)]">
                            {p.desc}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-start justify-between gap-3 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                  <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-[var(--gp-ink)]">
                    <code>{ep.curl}</code>
                  </pre>
                  <CopySnippetButton text={ep.curl} label="Kopiraj curl" />
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="overflow-x-auto rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--gp-line)] text-xs text-[var(--gp-ink-muted)]">
              <tr>
                <th className="px-4 py-3">Paket</th>
                <th className="px-4 py-3">Poročila / mesec</th>
                <th className="px-4 py-3">DXF / dan</th>
                <th className="px-4 py-3">API zahtevki / mesec</th>
                <th className="px-4 py-3">Prenos kvot</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--gp-line)]">
              {tiers.map((tier) => (
                <tr key={tier.name}>
                  <td className="px-4 py-3 font-medium">{tier.name}</td>
                  <td className="px-4 py-3 font-mono">
                    {formatIntSI(tier.monthlyReports)}
                  </td>
                  <td className="px-4 py-3 font-mono">
                    {formatIntSI(tier.dailyDxfHardBlock)}
                  </td>
                  <td className="px-4 py-3 font-mono">
                    {formatIntSI(tier.monthlyApiRequests)}
                  </td>
                  <td className="px-4 py-3 text-[var(--gp-ink-muted)]">
                    Brez prenosa
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <MarcomFooter />
    </div>
  )
}
