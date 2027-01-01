import { B2B_QUOTA_TIERS } from "@itservant/mod-ops"
import { ExternalLink, ShieldAlert } from "lucide-react"
import type { Metadata } from "next"

import { MarcomBreadcrumbs } from "@/components/elementary/MarcomBreadcrumbs"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import { formatDecimalSI, formatIntSI } from "@/lib/format-si"
import { Link } from "@/lib/navigation"

import { CopySnippetButton } from "./_components/CopySnippetButton"

export const metadata: Metadata = {
  title: "API dokumentacija | geopodatki.si",
  description:
    "OpenAPI 3.1 specifikacija, kvote paketov B2B, avtentikacija z x-api-key, omejitve hitrosti in primeri odgovorov za geopodatki.si.",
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
    curl: `curl -s "https://geopodatki.si/api/search/suggest?q=Krakovska+ulica+12&limit=5"
  -H "x-api-key: $GEOPODATKI_API_KEY"`,
    responseExample: `{
  "results": [
    {
      "kind": "address",
      "label": "Krakovska ulica 12, 1000 Ljubljana",
      "ko_id": 1728,
      "parcel_number": "142/3",
      "eid": "10010000172801423"
    }
  ]
}`,
  },
  {
    method: "GET",
    path: "/api/search/criteria",
    scope: "javno / B2B",
    summary:
      "Večkriterijsko iskanje parcel glede na lokacijo, namensko rabo (NRP), površino, naklon in urejenost meje.",
    params: [
      {
        name: "location",
        type: "string",
        desc: "Občina ali katastrska občina",
      },
      {
        name: "nrp",
        type: "string",
        desc: "Oznaka namenske rabe (npr. SS, K1, IG)",
      },
      {
        name: "minArea, maxArea",
        type: "number",
        desc: "Meji površine parcele v m²",
      },
      { name: "meja", type: "string", desc: "Filter urejenosti meje" },
    ],
    curl: `curl -s "https://geopodatki.si/api/search/criteria?location=Ljubljana&nrp=SS&minArea=400"
  -H "x-api-key: $GEOPODATKI_API_KEY"`,
    responseExample: `{
  "results": [
    {
      "eid": "100100000277540800",
      "ko_id": 1736,
      "parcel_number": "412/3",
      "area_official_m2": 648
    }
  ]
}`,
  },
  {
    method: "GET",
    path: "/api/parcels/lookup",
    scope: "javno / B2B",
    summary:
      "Vrne strukturirane podatke o parceli, površini, urejenosti meje, namenski rabi in statusu globinskega OPN.",
    params: [
      { name: "ko", type: "number", desc: "Številka katastrske občine" },
      { name: "st", type: "string", desc: "Parcelna številka (npr. 412/3)" },
      {
        name: "eid",
        type: "string",
        desc: "Enolični identifikator parcele (GURS EID)",
      },
    ],
    curl: `curl -s "https://geopodatki.si/api/parcels/lookup?ko=1736&st=412/3"
  -H "x-api-key: $GEOPODATKI_API_KEY"`,
    responseExample: `{
  "found": true,
  "parcel": {
    "eid": "100100000277540800",
    "koId": 1736,
    "koName": "Vič",
    "parcelNumber": "412/3",
    "municipality": "Ljubljana",
    "areaOfficialM2": 648,
    "boundaryStatus": "UREJENA"
  }
}`,
  },
  {
    method: "GET",
    path: "/api/legalizacija/precheck",
    scope: "javno / B2B",
    summary:
      "Brezplačno predpreverjanje zemljišča za legalizacijo stavb po GZ-1 / GZ-1B in pregled verjetnih mnenjedajalcev.",
    params: [
      { name: "ko", type: "number", desc: "Številka katastrske občine" },
      { name: "st", type: "string", desc: "Parcelna številka (npr. 412/3)" },
    ],
    curl: `curl -s "https://geopodatki.si/api/legalizacija/precheck?ko=1736&st=412/3"`,
    responseExample: `{
  "found": true,
  "koId": 1736,
  "parcelNumber": "412/3",
  "regimeFlags": [],
  "consentingAuthorities": []
}`,
  },
] as const

const ERROR_CODES = [
  {
    code: "400",
    name: "Bad Request",
    desc: "Manjkajoč ali neveljaven parameter (npr. neveljaven EID ali format izvoza).",
  },
  {
    code: "401",
    name: "Unauthorized",
    desc: "Manjkajoča, preklicana ali napačna glava x-api-key.",
  },
  {
    code: "403",
    name: "Forbidden",
    desc: "API ključ nima zahtevanega obsega (scope) ali je bila presežena mesečna kvota paketa.",
  },
  {
    code: "429",
    name: "Too Many Requests",
    desc: "Presežena omejitev hitrosti (rate limit). Preverite glavo Retry-After in X-RateLimit-Reset.",
  },
] as const

export default function ApiDocsPage() {
  const tiers = [
    { name: "Pro (49 €/mesec)", ...B2B_QUOTA_TIERS.b2b_pro_monthly },
    { name: "Pro+ (99 €/mesec)", ...B2B_QUOTA_TIERS.b2b_pro_plus_monthly },
    { name: "Studio (199 €/mesec)", ...B2B_QUOTA_TIERS.b2b_studio_monthly },
  ]

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader />
      <div className="mx-auto w-full max-w-[1440px] space-y-8 px-4 py-8 sm:px-6 lg:px-8">
        <MarcomBreadcrumbs
          items={[
            { label: "Zemljevid", href: "/" },
            { label: "API dokumentacija" },
          ]}
        />

        <div className="space-y-3 pt-1">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            API dokumentacija (OpenAPI 3.1)
          </h1>
          <p className="max-w-3xl text-sm text-[var(--gp-ink-muted)]">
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
              Ustvarite API ključ v Mojem računu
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

                <div className="space-y-1.5 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                  <p className="font-mono text-[11px] font-semibold tracking-wide text-[var(--gp-ink-muted)] uppercase">
                    Primer odgovora (JSON)
                  </p>
                  <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-[var(--gp-ink)]">
                    <code>{ep.responseExample}</code>
                  </pre>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-5">
          <div className="flex items-center gap-2">
            <ShieldAlert
              className="h-5 w-5 text-[var(--gp-accent)]"
              aria-hidden="true"
            />
            <h2 className="text-lg font-semibold">
              Avtentikacija, omejitve hitrosti in kode napak
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              <p className="font-semibold text-[var(--gp-ink)]">
                Avtentikacija (<code className="font-mono">x-api-key</code>)
              </p>
              <p>
                Vsak zahtevek na zaščitene končne točke mora vsebovati HTTP
                glavo{" "}
                <code className="font-mono text-[var(--gp-ink)]">
                  x-api-key: gp_live_...
                </code>
                . Ključe lahko ustvarite, omejite po obsegih in kadar koli
                prekličete v razdelku{" "}
                <Link
                  href="/racun"
                  className="font-semibold text-[var(--gp-accent)] underline"
                >
                  Moj račun
                </Link>
                .
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              <p className="font-semibold text-[var(--gp-ink)]">
                Omejitve hitrosti (
                <code className="font-mono">X-RateLimit-*</code>)
              </p>
              <p>
                Odgovori vsebujejo glave{" "}
                <code className="font-mono text-[var(--gp-ink)]">
                  X-RateLimit-Limit
                </code>
                ,{" "}
                <code className="font-mono text-[var(--gp-ink)]">
                  X-RateLimit-Remaining
                </code>{" "}
                in{" "}
                <code className="font-mono text-[var(--gp-ink)]">
                  X-RateLimit-Reset
                </code>
                . Minutne omejitve za API ključe: Pro{" "}
                <code className="font-mono">15/min</code>, Pro+{" "}
                <code className="font-mono">30/min</code>, Studio{" "}
                <code className="font-mono">60/min</code>.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--gp-line)] text-[var(--gp-ink-muted)]">
                <tr>
                  <th className="px-3 py-2">Koda HTTP</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Opis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gp-line)]">
                {ERROR_CODES.map((err) => (
                  <tr key={err.code}>
                    <td className="px-3 py-2 font-mono font-bold text-[var(--gp-accent)]">
                      {err.code}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold">
                      {err.name}
                    </td>
                    <td className="px-3 py-2 text-[var(--gp-ink-muted)]">
                      {err.desc}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Mesečne kvote paketov B2B</h2>
          <div className="overflow-x-auto rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--gp-line)] text-xs text-[var(--gp-ink-muted)]">
                <tr>
                  <th className="px-4 py-3">Paket</th>
                  <th className="px-4 py-3">Poročila / mesec</th>
                  <th className="px-4 py-3">Vključenih DXF / mesec</th>
                  <th className="px-4 py-3">Prekoračitev DXF</th>
                  <th className="px-4 py-3">API zahtevki / mesec</th>
                  <th className="px-4 py-3">Omejitev / min</th>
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
                      {formatIntSI(tier.monthlyDxfIncluded)}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {formatDecimalSI(tier.dxfOverageUnitEur, 2)} €/DXF
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {formatIntSI(tier.monthlyApiRequests)}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {tier.name.startsWith("Studio")
                        ? "60"
                        : tier.name.startsWith("Pro+")
                          ? "30"
                          : "15"}
                    </td>
                    <td className="px-4 py-3 text-[var(--gp-ink-muted)]">
                      Brez prenosa v naslednji mesec
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="px-4 py-3 font-medium">
                    Po meri (B2B / B2G){" "}
                    <Link
                      href="/ponudba-po-meri"
                      className="text-xs text-[var(--gp-accent)] underline"
                    >
                      /ponudba-po-meri
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-mono">Po meri</td>
                  <td className="px-4 py-3 font-mono">Po meri</td>
                  <td className="px-4 py-3 font-mono">Po dogovoru</td>
                  <td className="px-4 py-3 font-mono">20.000+</td>
                  <td className="px-4 py-3 font-mono">Po dogovoru</td>
                  <td className="px-4 py-3 text-[var(--gp-ink-muted)]">
                    SLA in letna pogodba
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[var(--gp-ink-muted)]">
            Mesečne kvote za poročila, izvoze DXF in API zahtevke se ponastavijo
            vsakega 1. v mesecu ob 00:00 (Europe/Ljubljana). Neizkoriščene enote
            se ne prenašajo v naslednji mesec.
          </p>
        </section>
      </div>
      <MarcomFooter />
    </div>
  )
}
