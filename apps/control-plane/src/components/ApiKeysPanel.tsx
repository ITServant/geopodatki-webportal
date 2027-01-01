"use client"

import { useCallback, useEffect, useState } from "react"

interface ApiKeyRow {
  id: string
  user_id: string
  user_email: string | null
  name: string
  key_prefix: string
  request_count: number
  revoked_at: string | null
  created_at: string
  company_name: string | null
  effective_tier: string
  monthly_cap: number
  scope_key: string
  requests_used: number
}

async function readJsonSafe<T>(res: Response): Promise<Partial<T>> {
  try {
    return (await res.json()) as Partial<T>
  } catch {
    return {}
  }
}

export function ApiKeysPanel() {
  const [keys, setKeys] = useState<ApiKeyRow[]>([])
  const [periodYm, setPeriodYm] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [createEmail, setCreateEmail] = useState("")
  const [createLabel, setCreateLabel] = useState("Produkcijski API ključ")
  const [creating, setCreating] = useState(false)

  // One-time reveal modal state
  const [oneTimeKey, setOneTimeKey] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const loadKeys = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/ops/api-keys")
      if (!res.ok) {
        const d = await readJsonSafe<{ error: string }>(res)
        setError(d.error ?? "Nalaganje API ključev ni uspelo.")

        return
      }
      const data = (await res.json()) as {
        keys: ApiKeyRow[]
        periodYm: string
      }
      setKeys(data.keys ?? [])
      setPeriodYm(data.periodYm ?? "")
    } catch {
      setError("Omrežna napaka pri nalaganju API ključev.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const res = await fetch("/api/ops/api-keys")
        if (!res.ok) {
          const d = await readJsonSafe<{ error: string }>(res)
          if (active) setError(d.error ?? "Nalaganje API ključev ni uspelo.")

          return
        }
        const data = (await res.json()) as {
          keys: ApiKeyRow[]
          periodYm: string
        }
        if (active) {
          setKeys(data.keys ?? [])
          setPeriodYm(data.periodYm ?? "")
        }
      } catch {
        if (active) setError("Omrežna napaka pri nalaganju API ključev.")
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!createEmail.trim()) return
    setCreating(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await fetch("/api/ops/api-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "create",
          email: createEmail.trim(),
          label: createLabel.trim() || "Admin API ključ",
        }),
      })
      const data = await readJsonSafe<{ rawKey: string; error: string }>(res)
      if (!res.ok) {
        setError(data.error ?? "Ustvarjanje API ključa ni uspelo.")

        return
      }
      if (data.rawKey) {
        setOneTimeKey(data.rawKey)
        setCopied(false)
      }
      setCreateEmail("")
      await loadKeys()
    } catch {
      setError("Omrežna napaka pri ustvarjanju API ključa.")
    } finally {
      setCreating(false)
    }
  }

  async function handleRevoke(keyId: string) {
    if (!window.confirm("Ali res želite preklicati ta API ključ?")) return
    setError(null)
    setFeedback(null)
    const res = await fetch("/api/ops/api-keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "revoke", keyId }),
    })
    const data = await readJsonSafe<{ error: string }>(res)
    if (!res.ok) {
      setError(data.error ?? "Preklic ključa ni uspel.")

      return
    }
    setFeedback("API ključ je bil preklican.")
    await loadKeys()
  }

  async function handleResetUsage(scopeKey: string) {
    const raw = window.prompt(
      `Nova vrednost mesečne porabe za ${scopeKey} (${periodYm}):`,
      "0"
    )
    if (raw === null) return
    const parsed = Number(raw.trim())
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      setError("Vnesite nenegativno celo število.")

      return
    }
    setError(null)
    setFeedback(null)
    const res = await fetch("/api/ops/api-keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "reset_usage",
        scopeKey,
        periodYm,
        requestsUsed: parsed,
      }),
    })
    const data = await readJsonSafe<{ error: string }>(res)
    if (!res.ok) {
      setError(data.error ?? "Ponastavitev porabe ni uspela.")

      return
    }
    setFeedback(`Poraba za ${scopeKey} (${periodYm}) nastavljena na ${parsed}.`)
    await loadKeys()
  }

  async function copyOneTimeKey() {
    if (!oneTimeKey) return
    try {
      await navigator.clipboard.writeText(oneTimeKey)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="mt-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
            API ključi in mesečna poraba
          </h3>
          <p className="text-[11px] text-[var(--gp-ink-muted)]">
            Upravljanje ključev (`gp_live_...` SHA-256) in ponastavitev mesečnih
            kvot{periodYm ? ` · Obdobje: ${periodYm}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadKeys()}
          className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono"
        >
          Osveži
        </button>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 font-mono text-[11px] text-red-300">
          {error}
        </div>
      ) : null}
      {feedback ? (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/20 px-3 py-2 font-mono text-[11px] text-emerald-300">
          {feedback}
        </div>
      ) : null}

      <form
        onSubmit={(e) => void handleCreate(e)}
        className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-3"
      >
        <input
          type="email"
          required
          value={createEmail}
          onChange={(e) => setCreateEmail(e.target.value)}
          placeholder="E-naslov uporabnika..."
          className="min-w-56 flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
        />
        <input
          type="text"
          value={createLabel}
          onChange={(e) => setCreateLabel(e.target.value)}
          placeholder="Oznaka ključa"
          className="min-w-44 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5"
        />
        <button
          type="submit"
          disabled={creating}
          className="rounded-lg bg-[var(--gp-accent)] px-3.5 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)] disabled:opacity-60"
        >
          {creating ? "Ustvarjanje..." : "Ustvari API ključ"}
        </button>
      </form>

      {loading ? (
        <p className="font-mono text-[var(--gp-ink-muted)]">Nalaganje...</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--gp-border)]">
          <table className="w-full text-left font-mono text-[11px]">
            <thead className="border-b border-[var(--gp-border)] bg-[var(--gp-bg)] text-[var(--gp-ink-muted)]">
              <tr>
                <th className="px-3 py-2">Ključ</th>
                <th className="px-3 py-2">Uporabnik / Podjetje</th>
                <th className="px-3 py-2">Paket</th>
                <th className="px-3 py-2">Mesečna poraba ({periodYm})</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Dejanja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--gp-border)]">
              {keys.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-3 py-4 text-center text-[var(--gp-ink-muted)]"
                  >
                    Ni ustvarjenih API ključev.
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id} className="bg-[var(--gp-surface)]">
                    <td className="px-3 py-2">
                      <div className="font-semibold text-[var(--gp-ink)]">
                        {k.name}
                      </div>
                      <div className="text-[10px] text-[var(--gp-ink-muted)]">
                        {k.key_prefix}… · skupaj {k.request_count}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="text-[var(--gp-ink)]">
                        {k.user_email ?? k.user_id}
                      </div>
                      {k.company_name ? (
                        <div className="text-[10px] text-[var(--gp-ink-muted)]">
                          {k.company_name}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 uppercase">{k.effective_tier}</td>
                    <td className="px-3 py-2">
                      {k.requests_used.toLocaleString("sl-SI")} /{" "}
                      {k.monthly_cap.toLocaleString("sl-SI")}
                      <div className="text-[10px] text-[var(--gp-ink-muted)]">
                        {k.scope_key}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {k.revoked_at ? (
                        <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] text-red-300">
                          Preklican
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                          Aktiven
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleResetUsage(k.scope_key)}
                          className="rounded border border-[var(--gp-border)] bg-[var(--gp-bg)] px-2 py-1 text-[10px]"
                        >
                          Nastavi porabo
                        </button>
                        {!k.revoked_at ? (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(k.id)}
                            className="rounded border border-red-500/40 bg-red-950/30 px-2 py-1 text-[10px] text-red-300"
                          >
                            Prekliči
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {oneTimeKey ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-lg space-y-3 rounded-2xl border border-[var(--gp-border)] bg-[var(--gp-surface)] p-5 shadow-2xl">
            <h4 className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
              Enkratni prikaz API ključa
            </h4>
            <p className="text-[11px] text-amber-300">
              Shranite ključ takoj — zaradi varnosti ga ne shranjujemo v čisti
              obliki in ne bo nikoli več prikazan.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={oneTimeKey}
                className="flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-2 font-mono text-[11px] text-[var(--gp-ink)]"
              />
              <button
                type="button"
                onClick={() => void copyOneTimeKey()}
                className="rounded-lg bg-[var(--gp-accent)] px-3 py-2 font-mono font-semibold text-[var(--gp-accent-contrast)]"
              >
                {copied ? "Kopirano!" : "Kopiraj"}
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setOneTimeKey(null)}
                className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-bg)] px-3 py-1.5 font-mono"
              >
                Zapri
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
