import { desc } from "@repo/db"
import { headers } from "next/headers"

import { AdminHeader } from "@/components/AdminHeader"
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
      <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
        <AdminHeader />
        <main className="mx-auto w-full max-w-[1440px] px-4 pb-16 sm:px-6 lg:px-8">
          <div className="mx-auto mt-20 max-w-md space-y-4 rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-8 shadow-sm">
            <p className="font-mono text-xs font-medium text-[var(--gp-accent)]">
              admin.geopodatki.si
            </p>
            <h1 className="text-xl font-semibold text-[var(--gp-ink)]">
              Potrebna je prijava operaterja
            </h1>
            <p className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
              {auth.reason ??
                "Prijavite se s ključem Passkey, storitvijo Cloudflare Access ali sejo operaterja."}
            </p>
            <div className="pt-2">
              <a
                href="/login"
                className="inline-flex w-full items-center justify-center rounded-lg bg-[var(--gp-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent-strong)]"
              >
                Prijava s ključem Passkey
              </a>
            </div>
          </div>
        </main>
      </div>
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
    try {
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
    } catch (err) {
      console.warn(
        "[control-plane] Control-plane DB unreachable or uninitialized; using fallback snapshot:",
        err instanceof Error ? err.message : String(err)
      )
    }
  }

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] pb-12 text-[var(--gp-ink)]">
      <AdminHeader />
      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-8">
        <CommandCenterClient
          controlPlaneUrl={controlPlaneUrl}
          umamiBaseUrl={umamiBaseUrl}
          tenants={tenants}
          alerts={alerts}
        />
        <OpsConsolePanel />
      </div>
    </div>
  )
}
