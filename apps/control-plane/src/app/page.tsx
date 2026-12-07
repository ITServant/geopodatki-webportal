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
      <main className="flex min-h-screen items-center justify-center bg-[#0B0C0E] px-6 text-zinc-100">
        <div className="max-w-md rounded-xl border border-white/[0.08] bg-[#131519] p-6">
          <p className="text-xs text-zinc-400">Access restricted</p>
          <h1 className="mt-1 text-lg font-medium text-zinc-100">
            Operator authentication required
          </h1>
          <p className="mt-2 text-xs text-zinc-400">
            {auth.reason ??
              "Sign in via Passkey, Cloudflare Access, or operator session."}
          </p>
          <div className="mt-4">
            <a
              href="/login"
              className="inline-block rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500"
            >
              Prijava s ključem Passkey / geslom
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
