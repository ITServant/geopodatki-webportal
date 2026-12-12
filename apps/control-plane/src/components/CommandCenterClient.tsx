"use client"

import { useState } from "react"

export interface TenantRow {
  brandId: string
  displayName: string
  segment: string
  tier: string
  buildSha: string
  entitlementMode: string
  healthStatus: string
  effectiveModules: string[]
  visitors30d: number | null
}

export interface AlertRow {
  id: string
  brandId: string
  ruleCode: string
  severity: string
  title: string
  rationale: string
  recommendedModule: string | null
  status: string
}

interface GeneratedManifestPreview {
  brandId: string
  manifestJson: string
  cliCommand: string
  targetPath: string
}

export function CommandCenterClient({
  tenants,
  alerts,
}: {
  tenants: TenantRow[]
  alerts: AlertRow[]
}) {
  const [preview, setPreview] = useState<GeneratedManifestPreview | null>(null)
  const [generatingBrand, setGeneratingBrand] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [alertsExpanded, setAlertsExpanded] = useState(alerts.length > 0)

  const handleGenerateTrialManifest = async (
    brandId: string,
    recommendedModule: string | null,
    currentModules: string[]
  ) => {
    setGeneratingBrand(brandId)
    setErrorMsg(null)

    try {
      const nextModules = recommendedModule
        ? Array.from(new Set([...currentModules, recommendedModule]))
        : currentModules

      const res = await fetch("/api/control-plane/manifests/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brandId,
          effectiveUiModules: nextModules,
        }),
      })

      if (!res.ok) {
        const text = await res.text()
        throw new Error(text || "Generiranje manifesta ni uspelo")
      }

      const data = (await res.json()) as GeneratedManifestPreview
      setPreview(data)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Neznana napaka")
    } finally {
      setGeneratingBrand(null)
    }
  }

  const hasCritical = alerts.some(
    (a) => a.severity === "critical" || a.severity === "high"
  )

  return (
    <div className="space-y-4 pt-5">
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-400"
        >
          {errorMsg}
        </div>
      ) : null}

      {alerts.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-medium text-emerald-400">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
            <span>Vsi sistemi delujejo · 0 opozoril</span>
          </div>
          <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
            ECO-VIVO d.o.o. · Ne-DDV zavezanec (94. člen ZDDV-1)
          </span>
        </div>
      ) : (
        <section
          aria-label="Sistemska opozorila"
          className={`rounded-xl border p-4 ${
            hasCritical
              ? "border-red-500/40 bg-red-500/5"
              : "border-amber-500/40 bg-amber-500/5"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${
                  hasCritical ? "bg-red-400" : "bg-amber-400"
                }`}
              />
              <h2
                className={`text-sm font-semibold ${
                  hasCritical ? "text-red-300" : "text-amber-300"
                }`}
              >
                Sistemska opozorila ({alerts.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setAlertsExpanded((prev) => !prev)}
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
            >
              {alertsExpanded ? "Strni" : "Prikaži podrobnosti"}
            </button>
          </div>

          {alertsExpanded ? (
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {alerts.map((alert) => {
                const tenant = tenants.find((t) => t.brandId === alert.brandId)

                return (
                  <article
                    key={alert.id}
                    className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[10px] font-medium text-[var(--gp-ink-muted)] uppercase">
                          {alert.brandId} · {alert.ruleCode}
                        </span>
                        <h3 className="mt-0.5 text-sm font-semibold text-[var(--gp-ink)]">
                          {alert.title}
                        </h3>
                      </div>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase ${
                          alert.severity === "critical" ||
                          alert.severity === "high"
                            ? "border-red-500/30 bg-red-500/10 text-red-400"
                            : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                        }`}
                      >
                        {alert.severity}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                      {alert.rationale}
                    </p>
                    {alert.ruleCode.startsWith("MODULE") ||
                    alert.recommendedModule ? (
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[var(--gp-ink-muted)]">
                          Stanje: {alert.status}
                        </span>
                        <button
                          type="button"
                          disabled={generatingBrand === alert.brandId}
                          onClick={() =>
                            void handleGenerateTrialManifest(
                              alert.brandId,
                              alert.recommendedModule,
                              tenant?.effectiveModules ?? ["consent", "forms"]
                            )
                          }
                          className="rounded-lg bg-[var(--gp-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-accent-contrast)] hover:bg-[var(--gp-accent-strong)] disabled:opacity-50"
                        >
                          {generatingBrand === alert.brandId
                            ? "Pripravljam..."
                            : "Generiraj testni manifest"}
                        </button>
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          ) : null}
        </section>
      )}

      {preview ? (
        <section
          aria-label="Generiran manifest"
          className="rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--gp-ink)]">
              Pripravljen manifest za {preview.brandId}
            </h2>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="rounded-lg border border-[var(--gp-border)] px-3 py-1 text-xs text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
            >
              Zapri
            </button>
          </div>
          <p className="mt-2 font-mono text-xs text-[var(--gp-accent)]">
            {preview.cliCommand}
          </p>
          <pre className="mt-3 max-h-72 overflow-auto rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 font-mono text-xs text-[var(--gp-ink)]">
            {preview.manifestJson}
          </pre>
        </section>
      ) : null}
    </div>
  )
}
