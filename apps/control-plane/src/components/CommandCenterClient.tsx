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
  defaultExpanded = false,
}: {
  tenants: TenantRow[]
  alerts: AlertRow[]
  defaultExpanded?: boolean
}) {
  const [preview, setPreview] = useState<GeneratedManifestPreview | null>(null)
  const [generatingBrand, setGeneratingBrand] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [alertsExpanded, setAlertsExpanded] = useState(defaultExpanded)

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
  const hasWarning = alerts.some((a) => a.severity === "warning")

  return (
    <div className="space-y-4">
      {errorMsg ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] px-4 py-3 text-sm text-[var(--cp-err)]"
        >
          {errorMsg}
        </div>
      ) : null}

      {alerts.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--cp-ok-border)] bg-[var(--cp-ok-soft)] px-4 py-3 text-sm">
          <div className="flex items-center gap-2 font-medium text-[var(--cp-ok)]">
            <span className="inline-block h-2 w-2 rounded-full bg-[var(--cp-ok)]" />
            <span>Vsi sistemi delujejo · 0 aktivnih opozoril</span>
          </div>
          <span className="font-mono text-xs text-[var(--cp-text-secondary)]">
            ECO-VIVO d.o.o. · Ne-DDV zavezanec (94. člen ZDDV-1)
          </span>
        </div>
      ) : (
        <section
          aria-label="Sistemska opozorila"
          className={`rounded-xl border p-4 ${
            hasCritical
              ? "border-[var(--cp-err-border)] bg-[var(--cp-err-soft)]"
              : hasWarning
                ? "border-[var(--cp-warn-border)] bg-[var(--cp-warn-soft)]"
                : "border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)]"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${
                  hasCritical
                    ? "bg-[var(--cp-err)]"
                    : hasWarning
                      ? "bg-[var(--cp-warn)]"
                      : "bg-[var(--cp-info)]"
                }`}
              />
              <h2
                className={`text-sm font-semibold ${
                  hasCritical
                    ? "text-[var(--cp-err)]"
                    : hasWarning
                      ? "text-[var(--cp-warn)]"
                      : "text-[var(--cp-text)]"
                }`}
              >
                {hasCritical || hasWarning
                  ? `Sistemska opozorila (${alerts.length})`
                  : `Sistemska obvestila (${alerts.length})`}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setAlertsExpanded((prev) => !prev)}
              className="cp-btn-sm cp-btn-secondary font-mono text-xs"
            >
              {alertsExpanded ? "Strni" : "Prikaži podrobnosti"}
            </button>
          </div>

          {alertsExpanded ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {alerts.map((alert) => {
                const tenant = tenants.find((t) => t.brandId === alert.brandId)

                return (
                  <article key={alert.id} className="cp-card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] font-medium text-[var(--cp-text-muted)] uppercase">
                          {alert.brandId} · {alert.ruleCode}
                        </span>
                        <h3 className="mt-0.5 text-sm font-semibold text-[var(--cp-text)]">
                          {alert.title}
                        </h3>
                      </div>
                      <span
                        className={`cp-badge font-mono text-[10px] uppercase ${
                          alert.severity === "critical" ||
                          alert.severity === "high"
                            ? "cp-badge-err"
                            : alert.severity === "info"
                              ? "cp-badge-info"
                              : "cp-badge-warn"
                        }`}
                      >
                        {alert.severity}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--cp-text-secondary)]">
                      {alert.rationale}
                    </p>
                    {alert.ruleCode.startsWith("MODULE") ||
                    alert.recommendedModule ? (
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="text-xs text-[var(--cp-text-muted)]">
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
                          className="cp-btn-sm cp-btn-primary"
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
        <section aria-label="Generiran manifest" className="cp-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--cp-text)]">
              Pripravljen manifest za {preview.brandId}
            </h2>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="cp-btn-sm cp-btn-secondary"
            >
              Zapri
            </button>
          </div>
          <p className="mt-2 font-mono text-xs text-[var(--cp-accent)]">
            {preview.cliCommand}
          </p>
          <pre className="mt-3 max-h-72 overflow-auto rounded-xl border border-[var(--cp-border)] bg-[var(--cp-bg)] p-4 font-mono text-xs text-[var(--cp-text)]">
            {preview.manifestJson}
          </pre>
        </section>
      ) : null}
    </div>
  )
}
