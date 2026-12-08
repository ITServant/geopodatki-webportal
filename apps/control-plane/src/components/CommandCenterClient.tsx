"use client"

import { useState } from "react"

import { authClient } from "@/lib/auth-client"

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
  controlPlaneUrl,
  umamiBaseUrl,
  tenants,
  alerts,
}: {
  controlPlaneUrl: string
  umamiBaseUrl: string
  tenants: TenantRow[]
  alerts: AlertRow[]
}) {
  const [preview, setPreview] = useState<GeneratedManifestPreview | null>(null)
  const [generatingBrand, setGeneratingBrand] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [passkeyMsg, setPasskeyMsg] = useState<string | null>(null)

  const handleAddPasskey = async () => {
    setPasskeyMsg(null)
    try {
      const res = await authClient.passkey.addPasskey({
        name: "geopodatki-admin",
      })
      if (res?.error) {
        const msg = res.error.message ?? ""
        if (/domain|origin|rpId/i.test(msg)) {
          setPasskeyMsg(
            "Ključ Passkey mora biti ustvarjen na isti domeni (admin.geopodatki.si ali localhost)."
          )
        } else {
          setPasskeyMsg(msg || "Dodajanje ključa (Passkey) ni uspelo.")
        }

        return
      }
      setPasskeyMsg("Ključ (Passkey) je uspešno registriran.")
    } catch {
      setPasskeyMsg(
        "Dodajanje ključa (Passkey) zahteva aktivno sejo na isti domeni (admin.geopodatki.si ali localhost)."
      )
    }
  }

  const handleGenerateTrialManifest = async (
    brandId: string,
    recommendedModule: string | null,
    currentModules: string[]
  ) => {
    setGeneratingBrand(brandId)
    setErrorMsg(null)

    try {
      const res = await fetch("/api/v1/trial-manifest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brandId,
          recommendedModule,
          currentModules,
        }),
      })

      if (!res.ok) {
        setErrorMsg("Unable to generate trial manifest")

        return
      }

      const data = (await res.json()) as {
        manifest: unknown
        cliCommand: string
        targetPath: string
      }

      setPreview({
        brandId,
        manifestJson: JSON.stringify(data.manifest, null, 2),
        cliCommand: data.cliCommand,
        targetPath: data.targetPath,
      })
    } catch {
      setErrorMsg("Network error while generating manifest")
    } finally {
      setGeneratingBrand(null)
    }
  }

  return (
    <div className="py-8 text-[var(--gp-ink)]">
      <div className="space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--gp-border)] pb-6">
          <div>
            <p className="font-mono text-xs font-medium text-[var(--gp-accent)]">
              Operativno središče
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--gp-ink)]">
              Nadzorna plošča
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--gp-ink-muted)]">
            <button
              type="button"
              onClick={handleAddPasskey}
              className="rounded-lg border border-[var(--gp-accent)] bg-[var(--gp-accent)] px-3 py-1.5 font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent-strong)]"
            >
              Dodaj ključ (Passkey)
            </button>
            <span className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-3 py-1.5 font-mono">
              Hub: {controlPlaneUrl}
            </span>
            <span className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-3 py-1.5 font-mono">
              Analitika: {umamiBaseUrl}
            </span>
          </div>
          {passkeyMsg ? (
            <p className="w-full text-xs font-medium text-[var(--gp-status-ok)]">
              {passkeyMsg}
            </p>
          ) : null}
        </header>

        <section aria-label="Pregled portfelja" className="space-y-3">
          <h2 className="text-sm font-semibold text-[var(--gp-ink)]">
            Pregled storitev in najemnikov
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--gp-border)] bg-[var(--gp-surface-muted)] text-[var(--gp-ink-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Storitev</th>
                  <th className="px-4 py-3 font-semibold">Segment</th>
                  <th className="px-4 py-3 font-semibold">Režim</th>
                  <th className="px-4 py-3 font-semibold">Različica</th>
                  <th className="px-4 py-3 font-semibold">Stanje</th>
                  <th className="px-4 py-3 font-semibold">
                    Obiskovalci (30 dni)
                  </th>
                  <th className="px-4 py-3 font-semibold">Aktivni moduli</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--gp-border)]">
                {tenants.map((tenant) => (
                  <tr key={tenant.brandId}>
                    <td className="px-4 py-3 font-semibold text-[var(--gp-ink)]">
                      {tenant.displayName}
                      <span className="ml-2 font-mono text-[var(--gp-ink-muted)]">
                        ({tenant.brandId})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[var(--gp-ink-muted)]">
                      {tenant.segment}
                    </td>
                    <td className="px-4 py-3 text-[var(--gp-ink-muted)]">
                      {tenant.entitlementMode}
                    </td>
                    <td className="px-4 py-3 font-mono text-[var(--gp-ink-muted)]">
                      {tenant.buildSha}
                    </td>
                    <td className="px-4 py-3 font-medium text-[var(--gp-status-ok)]">
                      {tenant.healthStatus}
                    </td>
                    <td className="gp-num px-4 py-3 text-[var(--gp-ink)]">
                      {tenant.visitors30d ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-[var(--gp-ink-muted)]">
                      {tenant.effectiveModules.join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-label="Sistemska opozorila" className="space-y-3">
          <h2 className="text-sm font-semibold text-[var(--gp-ink)]">
            Sistemska opozorila in priporočila
          </h2>
          {errorMsg ? (
            <p className="rounded-xl border border-[var(--gp-status-danger)]/40 bg-[var(--gp-status-danger)]/10 px-4 py-2 text-xs text-[var(--gp-status-danger)]">
              {errorMsg}
            </p>
          ) : null}

          {alerts.length === 0 ? (
            <div className="rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-5 text-xs text-[var(--gp-ink-muted)]">
              Trenutno ni odprtih sistemskih opozoril.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {alerts.map((alert) => {
                const tenant = tenants.find((t) => t.brandId === alert.brandId)

                return (
                  <article
                    key={alert.id}
                    className="rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs text-[var(--gp-ink-muted)]">
                          {alert.brandId} · {alert.ruleCode}
                        </p>
                        <h3 className="mt-1 text-sm font-semibold text-[var(--gp-ink)]">
                          {alert.title}
                        </h3>
                      </div>
                      <span className="rounded-full border border-[var(--gp-border)] bg-[var(--gp-surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--gp-ink)]">
                        {alert.severity}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                      {alert.rationale}
                    </p>
                    <div className="mt-4 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--gp-ink-muted)]">
                        Status: {alert.status}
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
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {preview ? (
          <section
            aria-label="Generiran manifest"
            className="rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-5"
          >
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-sm font-semibold text-[var(--gp-ink)]">
                Generiran manifest ({preview.brandId})
              </h2>
              <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
                {preview.targetPath}
              </span>
            </div>
            <p className="mt-3 text-xs text-[var(--gp-ink-muted)]">
              Ukaz za podpis:
            </p>
            <pre className="mt-1 overflow-x-auto rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface-muted)] p-3 font-mono text-[11px] text-[var(--gp-ink)]">
              {preview.cliCommand}
            </pre>
            <p className="mt-3 text-xs text-[var(--gp-ink-muted)]">
              Vsebina manifesta:
            </p>
            <pre className="mt-1 overflow-x-auto rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface-muted)] p-3 font-mono text-[11px] text-[var(--gp-ink)]">
              {preview.manifestJson}
            </pre>
          </section>
        ) : null}
      </div>
    </div>
  )
}
