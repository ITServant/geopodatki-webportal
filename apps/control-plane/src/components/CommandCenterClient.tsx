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
        setPasskeyMsg(
          res.error.message ?? "Dodajanje ključa Passkey ni uspelo."
        )

        return
      }
      setPasskeyMsg("Ključ Passkey je uspešno registriran.")
    } catch {
      setPasskeyMsg("Dodajanje ključa Passkey zahteva aktivno sejo.")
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
    <div className="min-h-screen bg-[var(--gp-bg)] px-6 py-10 text-[var(--gp-ink)]">
      <div className="mx-auto max-w-7xl space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--gp-border)] pb-6">
          <div>
            <p className="text-xs text-zinc-400">Private operations hub</p>
            <h1 className="mt-1 text-2xl font-medium tracking-tight text-zinc-100">
              Command center
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
            <button
              type="button"
              onClick={handleAddPasskey}
              className="rounded-md border border-emerald-500/40 bg-emerald-950/30 px-3 py-1.5 font-medium text-emerald-200 hover:bg-emerald-900/40"
            >
              Dodaj ključ Passkey
            </button>
            <span className="rounded-md border border-white/[0.08] bg-[#131519] px-3 py-1.5">
              Hub: {controlPlaneUrl}
            </span>
            <span className="rounded-md border border-white/[0.08] bg-[#131519] px-3 py-1.5">
              Analytics: {umamiBaseUrl}
            </span>
          </div>
          {passkeyMsg ? (
            <p className="w-full text-xs text-emerald-300">{passkeyMsg}</p>
          ) : null}
        </header>

        <section aria-label="Portfolio overview" className="space-y-4">
          <h2 className="text-sm font-medium text-zinc-200">
            Portfolio overview
          </h2>
          <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#131519]/90 backdrop-blur">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.08] text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Brand</th>
                  <th className="px-4 py-3 font-medium">Segment</th>
                  <th className="px-4 py-3 font-medium">Mode</th>
                  <th className="px-4 py-3 font-medium">Build SHA</th>
                  <th className="px-4 py-3 font-medium">Health</th>
                  <th className="px-4 py-3 font-medium">Visitors (30d)</th>
                  <th className="px-4 py-3 font-medium">Active modules</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {tenants.map((tenant) => (
                  <tr key={tenant.brandId}>
                    <td className="px-4 py-3 font-medium text-zinc-100">
                      {tenant.displayName}
                      <span className="ml-2 text-zinc-500">
                        ({tenant.brandId})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {tenant.segment}
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {tenant.entitlementMode}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400">
                      {tenant.buildSha}
                    </td>
                    <td className="px-4 py-3 text-zinc-200">
                      {tenant.healthStatus}
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {tenant.visitors30d ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-zinc-400">
                      {tenant.effectiveModules.join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-label="Advisory radar" className="space-y-4">
          <h2 className="text-sm font-medium text-zinc-200">Advisory radar</h2>
          {errorMsg ? (
            <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-4 py-2 text-xs text-red-200">
              {errorMsg}
            </p>
          ) : null}

          {alerts.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#131519]/90 p-6 text-xs text-zinc-400">
              No open advisory alerts.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {alerts.map((alert) => {
                const tenant = tenants.find((t) => t.brandId === alert.brandId)

                return (
                  <article
                    key={alert.id}
                    className="rounded-xl border border-white/[0.08] bg-[#131519]/90 p-5 backdrop-blur"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs text-zinc-400">
                          {alert.brandId} · {alert.ruleCode}
                        </p>
                        <h3 className="mt-1 text-sm font-medium text-zinc-100">
                          {alert.title}
                        </h3>
                      </div>
                      <span className="rounded border border-white/[0.12] bg-[#0B0C0E] px-2 py-0.5 text-[11px] text-zinc-300">
                        {alert.severity}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                      {alert.rationale}
                    </p>
                    <div className="mt-4 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-zinc-500">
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
                        className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-white disabled:opacity-50"
                      >
                        {generatingBrand === alert.brandId
                          ? "Generating..."
                          : "Generate trial manifest"}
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
            aria-label="Generated trial manifest"
            className="rounded-xl border border-white/[0.12] bg-[#131519] p-5"
          >
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-sm font-medium text-zinc-100">
                Generated trial manifest ({preview.brandId})
              </h2>
              <span className="font-mono text-[11px] text-zinc-400">
                {preview.targetPath}
              </span>
            </div>
            <p className="mt-3 text-xs text-zinc-400">
              Offline signing command:
            </p>
            <pre className="mt-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0C0E] p-3 font-mono text-[11px] text-zinc-200">
              {preview.cliCommand}
            </pre>
            <p className="mt-3 text-xs text-zinc-400">Manifest payload:</p>
            <pre className="mt-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#0B0C0E] p-3 font-mono text-[11px] text-zinc-300">
              {preview.manifestJson}
            </pre>
          </section>
        ) : null}
      </div>
    </div>
  )
}
