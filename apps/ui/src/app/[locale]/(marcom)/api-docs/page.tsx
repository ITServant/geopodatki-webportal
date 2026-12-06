import { B2B_QUOTA_TIERS, NON_VAT_PRICE_LABEL } from "@itservant/mod-ops"
import type { Metadata } from "next"

import { Logo } from "@/components/brand/Logo"
import { ThemeToggle } from "@/components/theme/ThemeToggle"
import { Link } from "@/lib/navigation"

export const metadata: Metadata = {
  title: "API dokumentacija | geopodatki.si",
  description:
    "OpenAPI specifikacija, kvote paketov B2B in varnostni obsegi API ključev za geopodatki.si.",
}

export default function ApiDocsPage() {
  const tiers = [
    { name: "Pro (49 €/mesec)", ...B2B_QUOTA_TIERS.b2b_pro_monthly },
    { name: "Pro+ (99 €/mesec)", ...B2B_QUOTA_TIERS.b2b_pro_plus_monthly },
    { name: "Studio (189 €/mesec)", ...B2B_QUOTA_TIERS.b2b_studio_monthly },
  ]

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] px-4 py-8 text-[var(--gp-ink)] sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex items-center justify-between border-b border-[var(--gp-line)] pb-4">
          <Logo />
          <div className="flex items-center gap-4 text-sm">
            <Link
              href="/cenik/podjetja"
              className="text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
            >
              Cenik za podjetja
            </Link>
            <ThemeToggle />
          </div>
        </header>

        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            API dokumentacija (OpenAPI 3.1)
          </h1>
          <p className="text-sm text-[var(--gp-ink-muted)]">
            Programski dostop uporablja omejene API ključe z obsegi{" "}
            <code className="font-mono">parcels:read</code>,{" "}
            <code className="font-mono">reports:generate</code>,{" "}
            <code className="font-mono">dxf:export</code> in{" "}
            <code className="font-mono">watchlist:read</code>.{" "}
            {NON_VAT_PRICE_LABEL}
          </p>
          <a
            href="/api/openapi.json"
            className="inline-block rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-1.5 font-mono text-xs hover:border-[var(--gp-accent)]"
          >
            GET /api/openapi.json
          </a>
        </div>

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
                  <td className="px-4 py-3 font-mono">{tier.monthlyReports}</td>
                  <td className="px-4 py-3 font-mono">
                    {tier.dailyDxfHardBlock}
                  </td>
                  <td className="px-4 py-3 font-mono">
                    {tier.monthlyApiRequests}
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
    </div>
  )
}
