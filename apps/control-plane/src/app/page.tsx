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
import { getGeoSqlExecutor, getOpsSqlExecutor } from "@/lib/ops-db"
import { classifyPisrsAlert } from "@/lib/pisrs-alert"
import { fetchUmamiStats } from "@/lib/umami-client"

export const dynamic = "force-dynamic"

const FALLBACK_TENANTS: TenantRow[] = [
  {
    brandId: "geopodatki",
    displayName: "geopodatki.si",
    segment: "B2C in B2B",
    tier: "produkcija",
    buildSha: "aktivno",
    entitlementMode: "paketno",
    healthStatus: "deluje",
    effectiveModules: ["kataster", "opn", "drsv", "pdf", "dxf"],
    visitors30d: null,
  },
]

function resolvePaymentMode(): "live" | "test" {
  const mode = process.env.PAYMENT_MODE?.trim().toLowerCase()
  if (mode === "live") return "live"
  if (mode === "test") return "test"
  if (process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_")) return "live"

  return "test"
}

export default async function ControlPlanePage() {
  const reqHeaders = await headers()
  const auth = await authorizeControlPlaneOperator(reqHeaders)
  const paymentMode = resolvePaymentMode()
  const umamiBaseUrl =
    process.env.UMAMI_BASE_URL ?? "https://analytics.sluga.me"

  if (!auth.authorized) {
    return (
      <div className="min-h-screen bg-[var(--gp-bg)] text-[var(--gp-ink)]">
        <AdminHeader paymentMode={paymentMode} umamiBaseUrl={umamiBaseUrl} />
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
                href={`/login?reason=${encodeURIComponent(auth.reason ?? "session_missing")}`}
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

  const appSql = getOpsSqlExecutor()
  const geoSql = getGeoSqlExecutor()

  if (appSql) {
    const safeAppQuery = async <T = Record<string, unknown>,>(
      text: string
    ): Promise<{ rows: T[] }> => {
      try {
        return await appSql.query<T>(text)
      } catch {
        return { rows: [] }
      }
    }

    try {
      const [eorRes, ytdRes] = await Promise.all([
        safeAppQuery<{ overdue_count: string | number }>(
          `SELECT COUNT(*)::int AS overdue_count
           FROM ops.accounting_outbox
           WHERE status = 'awaiting_eor'
             AND COALESCE(is_test_mode, false) = false
             AND created_at < now() - interval '48 hours'`
        ),
        safeAppQuery<{ ytd_eur: string | number }>(
          `SELECT COALESCE(SUM(COALESCE(o.amount_charged_cents, ROUND(pv.amount * 100)::int)), 0)::numeric / 100.0 AS ytd_eur
           FROM ops.order_ext o
           LEFT JOIN pricing.price_version pv ON pv.id = o.price_version_id
           WHERE o.payment_state = 'paid'
             AND COALESCE(o.is_test_mode, false) = false
             AND COALESCE(o.paid_at, o.created_at) >= now() - interval '12 months'`
        ),
      ])

      const overdueEor = Number(eorRes.rows[0]?.overdue_count ?? 0)
      if (overdueEor > 0) {
        alerts.push({
          id: "sys-eor-overdue",
          brandId: "geopodatki",
          ruleCode: "FURS_EOR_48H",
          severity: "critical",
          title: `Manjkajoča FURS EOR koda (${overdueEor} računov > 48 ur)`,
          rationale:
            "V čakalni vrsti Minimax so računi brez potrjene EOR kode, starejši od 48 ur. Preverite zavihek Računovodstvo (Minimax).",
          recommendedModule: null,
          status: "active",
        })
      }

      const ytdEur = Number(ytdRes.rows[0]?.ytd_eur ?? 0)
      const pct = (ytdEur / 60_000) * 100
      if (pct >= 80) {
        const formattedYtd = ytdEur.toFixed(2).replace(".", ",")
        alerts.push({
          id: "sys-vat-threshold",
          brandId: "geopodatki",
          ruleCode: pct >= 90 ? "ZDDV1_90_PCT" : "ZDDV1_80_PCT",
          severity: pct >= 90 ? "critical" : "warning",
          title: `Prag 60.000 € po 94. členu ZDDV-1 (${pct.toFixed(1).replace(".", ",")} %)`,
          rationale: `Tekoči 12-mesečni promet znaša ${formattedYtd} € od 60.000,00 € (opozorilo pri 80 % / 48.000,00 €). Posvetujte se z računovodstvom glede pravočasne DDV registracije.`,
          recommendedModule: null,
          status: "active",
        })
      }
    } catch {
      // Non-fatal operational check
    }
  }

  if (geoSql) {
    const safeGeoQuery = async <T = Record<string, unknown>,>(
      text: string
    ): Promise<{ rows: T[] }> => {
      try {
        return await geoSql.query<T>(text)
      } catch {
        return { rows: [] }
      }
    }

    try {
      const [unreviewedRes, pisrsRes] = await Promise.all([
        safeGeoQuery<{ count: string | number }>(
          `SELECT COUNT(*)::int AS count
           FROM cadastre_meta.legalization_regime
           WHERE status <> 'repealed' AND reviewed_by IS NULL`
        ),
        safeGeoQuery<{ pisrs_diff_summary: string | null }>(
          `SELECT pisrs_diff_summary
           FROM cadastre_meta.legalization_verification_log
           WHERE pisrs_diff_summary IS NOT NULL
           ORDER BY pisrs_checked_at DESC NULLS LAST
           LIMIT 1`
        ),
      ])

      const unreviewed = Number(unreviewedRes.rows[0]?.count ?? 0)
      if (unreviewed > 0) {
        alerts.push({
          id: "sys-regime-unreviewed",
          brandId: "geopodatki",
          ruleCode: "REGIME_UNREVIEWED",
          severity: "warning",
          title: `Nepregledani režimi legalizacije (${unreviewed})`,
          rationale:
            "V tabeli cadastre_meta.legalization_regime obstajajo pravila brez potrditve operaterja. Odprite zavihek OPN & Zakonodaja za pregled in potrditev.",
          recommendedModule: null,
          status: "active",
        })
      }

      const pisrsDiff = pisrsRes.rows[0]?.pisrs_diff_summary
      const pisrsKind = classifyPisrsAlert(pisrsDiff)
      if (pisrsKind === "FETCH_ERROR") {
        alerts.push({
          id: "sys-pisrs-fetch-error",
          brandId: "geopodatki",
          ruleCode: "PISRS_FETCH_ERROR",
          severity: "warning",
          title: "Napaka pri preverjanju PISRS (FETCH_ERROR)",
          rationale: `${pisrsDiff ?? "PISRS API ni dosegljiv."} To ni sprememba zakonodaje — preverite dostopnost vira PISRS.`,
          recommendedModule: null,
          status: "active",
        })
      } else if (pisrsKind === "LAW_CHANGED") {
        alerts.push({
          id: "sys-pisrs-diff",
          brandId: "geopodatki",
          ruleCode: "LAW_CHANGED",
          severity: "warning",
          title: "Zaznana sprememba zakonodaje v PISRS",
          rationale: pisrsDiff ?? "",
          recommendedModule: null,
          status: "active",
        })
      }
    } catch {
      // Non-fatal geo check
    }
  }

  const initialVisitors30d = tenants.reduce(
    (sum, t) => sum + (t.visitors30d ?? 0),
    0
  )

  return (
    <div className="min-h-screen bg-[var(--gp-bg)] pb-16 text-[var(--gp-ink)]">
      <AdminHeader
        paymentMode={paymentMode}
        umamiBaseUrl={umamiBaseUrl}
        showOperatorActions
      />
      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-8">
        <CommandCenterClient tenants={tenants} alerts={alerts} />
        <OpsConsolePanel
          tenants={tenants}
          initialVisitors30d={initialVisitors30d}
          paymentMode={paymentMode}
        />
      </div>
    </div>
  )
}
