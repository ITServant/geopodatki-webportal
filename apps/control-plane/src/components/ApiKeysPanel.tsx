"use client"

import { useCallback, useEffect, useState } from "react"

import { Drawer } from "@/components/Drawer"
import { shortenUuid } from "@/lib/sl-formatters"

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

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [createEmail, setCreateEmail] = useState("")
  const [createLabel, setCreateLabel] = useState("Produkcijski API ključ")
  const [creating, setCreating] = useState(false)

  // One-time reveal modal state
  const [oneTimeKey, setOneTimeKey] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const handleCopyId = useCallback(async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedId(value)
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === value ? null : prev))
      }, 1800)
    } catch {
      // Clipboard unavailable — ignore silently
    }
  }, [])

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
      setDrawerOpen(false)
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--cp-text)]">
            API ključi in kvote
          </h2>
          <p className="mt-0.5 text-sm text-[var(--cp-text-muted)]">
            Upravljanje ključev (<code className="font-mono">gp_live_...</code>{" "}
            SHA-256) in ponastavitev mesečnih kvot
            {periodYm ? ` · Obdobje: ${periodYm}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={() => void loadKeys()}
            className="cp-btn cp-btn-secondary"
          >
            Osveži
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null)
              setDrawerOpen(true)
            }}
            className="cp-btn cp-btn-primary"
          >
            + Nov API ključ
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] px-4 py-3 text-sm text-[var(--cp-err)]"
        >
          {error}
        </div>
      ) : null}
      {feedback ? (
        <div
          role="status"
          className="rounded-xl border border-[var(--cp-ok-border)] bg-[var(--cp-ok-soft)] px-4 py-3 text-sm text-[var(--cp-ok)]"
        >
          {feedback}
        </div>
      ) : null}

      {loading ? (
        <div className="cp-card p-6 text-sm text-[var(--cp-text-muted)]">
          Nalaganje API ključev...
        </div>
      ) : (
        <div className="cp-table-wrap">
          <table className="cp-table">
            <thead>
              <tr>
                <th>Ključ</th>
                <th>Uporabnik / Podjetje</th>
                <th>Paket</th>
                <th>Mesečna poraba ({periodYm})</th>
                <th>Status</th>
                <th className="text-right">Dejanja</th>
              </tr>
            </thead>
            <tbody>
              {keys.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 text-center text-sm text-[var(--cp-text-muted)]"
                  >
                    Ni ustvarjenih API ključev.
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id}>
                    <td>
                      <div className="font-semibold text-[var(--cp-text)]">
                        {k.name}
                      </div>
                      <div className="cp-num font-mono text-xs text-[var(--cp-text-muted)]">
                        {k.key_prefix}… · skupaj: {k.request_count}
                      </div>
                    </td>
                    <td>
                      {k.user_email ? (
                        <div className="text-[var(--cp-text)]">
                          {k.user_email}
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <span
                            title={k.user_id}
                            className="font-mono text-xs text-[var(--cp-text)]"
                          >
                            {shortenUuid(k.user_id)}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyId(k.user_id)}
                            className="rounded border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--cp-text-secondary)] transition hover:border-[var(--cp-accent-border)] hover:text-[var(--cp-text)]"
                          >
                            {copiedId === k.user_id ? "Kopirano" : "Kopiraj"}
                          </button>
                        </div>
                      )}
                      {k.company_name ? (
                        <div className="text-xs text-[var(--cp-text-muted)]">
                          {k.company_name}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <span className="cp-badge font-mono">
                        {k.effective_tier}
                      </span>
                    </td>
                    <td>
                      <div className="cp-num font-mono text-sm font-semibold">
                        {k.requests_used.toLocaleString("sl-SI")} /{" "}
                        {k.monthly_cap.toLocaleString("sl-SI")}
                      </div>
                      <div className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--cp-text-muted)]">
                        <span title={k.scope_key}>
                          {shortenUuid(k.scope_key, 10, 4)}
                        </span>
                        {k.scope_key.length > 15 ? (
                          <button
                            type="button"
                            onClick={() => void handleCopyId(k.scope_key)}
                            className="rounded border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-1 py-0.25 text-[10px] text-[var(--cp-text-secondary)] transition hover:border-[var(--cp-accent-border)] hover:text-[var(--cp-text)]"
                          >
                            {copiedId === k.scope_key ? "Kopirano" : "Kopiraj"}
                          </button>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      {k.revoked_at ? (
                        <span className="cp-badge cp-badge-err">Preklican</span>
                      ) : (
                        <span className="cp-badge cp-badge-ok">Aktiven</span>
                      )}
                    </td>
                    <td className="text-right">
                      <div className="inline-flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => void handleResetUsage(k.scope_key)}
                          className="cp-btn-sm cp-btn-secondary"
                        >
                          Nastavi porabo
                        </button>
                        {!k.revoked_at ? (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(k.id)}
                            className="cp-btn-sm cp-btn-danger"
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

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Nov API ključ"
        subtitle="Ustvari nov ključ gp_live_... (shranjen kot SHA-256 hash)"
        widthClass="max-w-lg"
      >
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
            E-naslov obstoječega uporabnika
            <input
              type="email"
              required
              value={createEmail}
              onChange={(e) => setCreateEmail(e.target.value)}
              placeholder="uporabnik@podjetje.si"
              className="cp-input font-mono"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
            Oznaka ključa
            <input
              type="text"
              value={createLabel}
              onChange={(e) => setCreateLabel(e.target.value)}
              placeholder="Produkcijski API ključ"
              className="cp-input"
            />
          </label>
          <div className="flex items-center justify-end gap-2 border-t border-[var(--cp-border)] pt-4">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="cp-btn cp-btn-secondary"
            >
              Prekliči
            </button>
            <button
              type="submit"
              disabled={creating}
              className="cp-btn cp-btn-primary"
            >
              {creating ? "Ustvarjanje..." : "Ustvari API ključ"}
            </button>
          </div>
        </form>
      </Drawer>

      {oneTimeKey ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] p-6 shadow-[var(--cp-shadow-lg)]">
            <h4 className="text-base font-semibold text-[var(--cp-text)]">
              Enkratni prikaz API ključa
            </h4>
            <p className="rounded-lg border border-[var(--cp-warn-border)] bg-[var(--cp-warn-soft)] px-3 py-2 text-xs text-[var(--cp-warn)]">
              Shranite ključ takoj — zaradi varnosti ga ne shranjujemo v čisti
              obliki in ne bo nikoli več prikazan.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={oneTimeKey}
                className="cp-input flex-1 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => void copyOneTimeKey()}
                className="cp-btn cp-btn-primary"
              >
                {copied ? "Kopirano!" : "Kopiraj"}
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setOneTimeKey(null)}
                className="cp-btn cp-btn-secondary"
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
