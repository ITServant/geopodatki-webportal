import { desc } from "@repo/db"
import { headers } from "next/headers"

import {
  type AlertRow,
  CommandCenterClient,
  type TenantRow,
} from "@/components/CommandCenterClient"
import { OpsConsolePanel } from "@/components/OpsConsolePanel"
import {
  cpAdvisoryAlerts,
  cpHeartbeats,
  cpTenants,
  getControlPlaneDb,
} from "@/lib/db-control-plane"
import { authorizeControlPlaneOperator } from "@/lib/operator-auth"
import { fetchUmamiStats } from "@/lib/umami-client"

export const dynamic = "force-dynamic"

const FALLBACK_TENANTS: TenantRow[] = [
  {
    brandId: "brand-alpha",
    displayName: "Brand Alpha",
    segment: "smb",
    tier: "foundation",
    buildSha: "staging",
    entitlementMode: "legacy_unmanaged",
    healthStatus: "healthy",
    effectiveModules: ["consent", "forms", "geo", "rental", "reservations"],
    visitors30d: null,
  },
  {
    brandId: "brand-beta",
    displayName: "Brand Beta",
    segment: "smb",
    tier: "foundation",
    buildSha: "staging",
    entitlementMode: "legacy_unmanaged",
    healthStatus: "healthy",
    effectiveModules: ["consent", "forms", "geo", "rental", "reservations"],
    visitors30d: null,
  },
]

export default async function ControlPlanePage() {
  const reqHeaders = await headers()
  const auth = await authorizeControlPlaneOperator(reqHeaders)

  if (!auth.authorized) {
    return (
      <main className="min-h-screen bg-zinc-50 px-6 py-12 text-zinc-900">
        <div className="mx-auto mt-24 max-w-md space-y-4 rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm">
          <p className="font-mono text-xs font-medium text-emerald-700">
            admin.geopodatki.si
          </p>
          <h1 className="text-xl font-semibold text-zinc-900">
            Potrebna je prijava operaterja
          </h1>
          <p className="text-xs leading-relaxed text-zinc-600">
            {auth.reason ??
              "Prijavite se s ključem Passkey, Cloudflare Access ali sejo operaterja."}
          </p>
          <div className="pt-2">
            <a
              href="/login"
              className="inline-flex w-full items-center justify-center rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
            >
              Prijava s ključem Passkey
            </a>
          </div>
        </div>
      </main>
    )
  }

  const db = getControlPlaneDb()
  const controlPlaneUrl =
    process.env.CONTROL_PLANE_URL ?? "https://admin.geopodatki.si"
  const umamiBaseUrl =
    process.env.UMAMI_BASE_URL ?? "https://analytics.sluga.me"

  let tenants: TenantRow[] = FALLBACK_TENANTS
  let alerts: AlertRow[] = []

  if (db) {
    const dbTenants = await db.select().from(cpTenants)
    const dbHeartbeats = await db
      .select()
      .from(cpHeartbeats)
      .orderBy(desc(cpHeartbeats.receivedAt))
      .limit(100)
    const dbAlerts = await db
      .select()
      .from(cpAdvisoryAlerts)
      .orderBy(desc(cpAdvisoryAlerts.createdAt))
      .limit(50)

    if (dbTenants.length > 0) {
      const latestByBrand = new Map<string, (typeof dbHeartbeats)[number]>()

      for (const hb of dbHeartbeats) {
        if (!latestByBrand.has(hb.brandId)) {
          latestByBrand.set(hb.brandId, hb)
        }
      }

      tenants = await Promise.all(
        dbTenants.map(async (tenant) => {
          const hb = latestByBrand.get(tenant.brandId)
          const umami = await fetchUmamiStats(tenant.umamiWebsiteId, {
            baseUrl: umamiBaseUrl,
          })

          return {
            brandId: tenant.brandId,
            displayName: tenant.displayName,
            segment: tenant.segment,
            tier: tenant.tier,
            buildSha: hb?.buildSha ?? "pending",
            entitlementMode: hb?.entitlementMode ?? "legacy_unmanaged",
            healthStatus: String(hb?.healthJson?.status ?? "unknown"),
            effectiveModules: hb?.effectiveUiModules ?? [],
            visitors30d: umami?.visitors ?? null,
          }
        })
      )
    }

    alerts = dbAlerts.map((a) => ({
      id: a.id,
      brandId: a.brandId,
      ruleCode: a.ruleCode,
      severity: a.severity,
      title: a.title,
      rationale: a.rationale,
      recommendedModule: a.recommendedModule,
      status: a.status,
    }))
  }

  return (
    <div className="min-h-screen bg-[#0B0C0E] pb-12">
      <CommandCenterClient
        controlPlaneUrl={controlPlaneUrl}
        umamiBaseUrl={umamiBaseUrl}
        tenants={tenants}
        alerts={alerts}
      />
      <OpsConsolePanel />
    </div>
  )
}
