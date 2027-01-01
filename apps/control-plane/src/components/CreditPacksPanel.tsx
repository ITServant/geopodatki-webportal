"use client"

import { useCallback, useEffect, useState } from "react"

import { Drawer } from "@/components/Drawer"
import { formatSkuLabelSl } from "@/lib/sl-formatters"

type ModeFilter = "live" | "test" | "all"

interface CreditPackRow {
  id: string
  user_id: string
  user_email: string | null
  user_name: string | null
  company_id: string | null
  company_name: string | null
  sku: string
  credits_total: number
  credits_remaining: number
  order_id: string | null
  is_test_mode: boolean
  expires_at: string | null
  created_at: string
  status: "active" | "exhausted" | "expired"
}

const STATUS_BADGE: Record<CreditPackRow["status"], string> = {
  active: "cp-badge-ok",
  exhausted: "cp-badge-warn",
  expired: "cp-badge-err",
}

const STATUS_LABEL: Record<CreditPackRow["status"], string> = {
  active: "Aktiven",
  exhausted: "Porabljen",
  expired: "Potekel",
}

type DrawerMode = "grant_new" | "grant_topup" | "adjust" | "extend_expiry"

function formatDateSl(raw: string | null): string {
  if (!raw) return "Brez poteka"
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return "—"

  return d.toLocaleDateString("sl-SI")
}

export function CreditPacksPanel({
  mode,
  onToast,
}: {
  mode: ModeFilter
  onToast: (tone: "ok" | "err", text: string) => void
}) {
  const [packs, setPacks] = useState<CreditPackRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerMode, setDrawerMode] = useState<DrawerMode>("grant_new")
  const [selected, setSelected] = useState<CreditPackRow | null>(null)

  const [userEmail, setUserEmail] = useState("")
  const [sku, setSku] = useState("pack_5")
  const [credits, setCredits] = useState("5")
  const [delta, setDelta] = useState("-1")
  const [days, setDays] = useState("90")
  const [expiresDate, setExpiresDate] = useState("")
  const [isTestMode, setIsTestMode] = useState(false)
  const [reason, setReason] = useState("")
  const [submitting, setSubmitting] = useState(false)

  const loadPacks = useCallback(
    async (query: string) => {
      try {
        const params = new URLSearchParams({ mode })
        if (query.trim()) params.set("q", query.trim())
        const res = await fetch(`/api/ops/credit-packs?${params.toString()}`)
        const data = (await res.json()) as {
          packs?: CreditPackRow[]
          error?: string
        }
        if (!res.ok) {
          onToast("err", data.error ?? "Napaka pri nalaganju paketov kreditov.")
          setPacks([])

          return
        }
        setPacks(data.packs ?? [])
      } catch {
        onToast("err", "Omrežna napaka pri nalaganju paketov kreditov.")
      } finally {
        setLoading(false)
      }
    },
    [mode, onToast]
  )

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const res = await fetch(
          `/api/ops/credit-packs?mode=${encodeURIComponent(mode)}`
        )
        if (active) {
          if (!res.ok) {
            const errData = (await res.json()) as { error?: string }
            onToast(
              "err",
              errData.error ?? "Napaka pri nalaganju paketov kreditov."
            )
            setPacks([])
          } else {
            const data = (await res.json()) as { packs?: CreditPackRow[] }
            setPacks(data.packs ?? [])
          }
        }
      } catch {
        if (active) {
          onToast("err", "Omrežna napaka pri nalaganju paketov kreditov.")
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [mode, onToast])

  const openDrawer = (nextMode: DrawerMode, row?: CreditPackRow) => {
    setDrawerMode(nextMode)
    setSelected(row ?? null)
    setUserEmail("")
    setSku("pack_5")
    setCredits("5")
    setDelta("-1")
    setDays("90")
    setExpiresDate("")
    setIsTestMode(mode === "test")
    setReason("")
    setDrawerOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      let payload: Record<string, unknown>
      if (drawerMode === "grant_new") {
        payload = {
          action: "grant",
          userEmail: userEmail.trim(),
          sku,
          credits: Number(credits),
          expiresDays: Number(days),
          isTestMode,
          reason: reason.trim(),
        }
      } else if (drawerMode === "grant_topup" && selected) {
        payload = {
          action: "grant",
          packId: selected.id,
          credits: Number(credits),
          reason: reason.trim(),
        }
      } else if (drawerMode === "adjust" && selected) {
        payload = {
          action: "adjust",
          packId: selected.id,
          delta: Number(delta),
          reason: reason.trim(),
        }
      } else if (drawerMode === "extend_expiry" && selected) {
        const expiryDateObj = expiresDate
          ? new Date(`${expiresDate}T23:59:59Z`)
          : null
        payload = {
          action: "extend_expiry",
          packId: selected.id,
          ...(expiryDateObj
            ? { expiresAt: expiryDateObj.toISOString() }
            : { days: Number(days) }),
          reason: reason.trim(),
        }
      } else {
        return
      }

      const res = await fetch("/api/ops/credit-packs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) {
        onToast("err", data.error ?? "Posodobitev kreditov ni uspela.")

        return
      }
      onToast("ok", "Projektna zaloga kreditov je posodobljena.")
      setDrawerOpen(false)
      await loadPacks(search)
    } catch {
      onToast("err", "Omrežna napaka pri shranjevanju.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void loadPacks(search)
            }}
            placeholder="Išči po e-naslovu, podjetju ali SKU..."
            className="cp-input max-w-md flex-1 text-sm"
          />
          <button
            type="button"
            onClick={() => void loadPacks(search)}
            className="cp-btn-sm cp-btn-secondary"
          >
            Osveži
          </button>
        </div>
        <button
          type="button"
          onClick={() => openDrawer("grant_new")}
          className="cp-btn-sm cp-btn-primary"
        >
          + Dodeli nov paket
        </button>
      </div>

      {loading ? (
        <div className="cp-card-muted p-6 text-sm text-[var(--cp-text-muted)]">
          Nalaganje paketov kreditov...
        </div>
      ) : packs.length === 0 ? (
        <div className="cp-card-muted p-6 text-sm text-[var(--cp-text-muted)]">
          Ni paketov kreditov za izbrani filter.
        </div>
      ) : (
        <div className="cp-card overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--cp-border)] text-[var(--cp-text-muted)]">
                <th className="px-4 py-3 font-medium">Uporabnik / Podjetje</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Stanje</th>
                <th className="px-4 py-3 font-medium">Preostalo / Skupaj</th>
                <th className="px-4 py-3 font-medium">Veljavnost</th>
                <th className="px-4 py-3 text-right font-medium">Dejanja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cp-border)]">
              {packs.map((pack) => (
                <tr key={pack.id} className="hover:bg-[var(--cp-surface-2)]">
                  <td className="px-4 py-3">
                    <div className="font-medium text-[var(--cp-text)]">
                      {pack.user_email ?? pack.user_id.slice(0, 14)}
                    </div>
                    <div className="text-[11px] text-[var(--cp-text-muted)]">
                      {pack.company_name ?? "Fizična oseba (B2C)"}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5 text-[var(--cp-text)]">
                      <span>{formatSkuLabelSl(pack.sku)}</span>
                      {pack.is_test_mode ? (
                        <span className="cp-badge cp-badge-warn">TEST</span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`cp-badge ${STATUS_BADGE[pack.status]}`}>
                      {STATUS_LABEL[pack.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[var(--cp-text)]">
                    <strong>{pack.credits_remaining}</strong> /{" "}
                    {pack.credits_total}
                  </td>
                  <td className="px-4 py-3 font-mono text-[var(--cp-text)]">
                    {formatDateSl(pack.expires_at)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openDrawer("grant_topup", pack)}
                        className="cp-btn-sm cp-btn-success"
                      >
                        +Krediti
                      </button>
                      <button
                        type="button"
                        onClick={() => openDrawer("adjust", pack)}
                        className="cp-btn-sm cp-btn-warn"
                      >
                        Odbij / Uskladi
                      </button>
                      <button
                        type="button"
                        onClick={() => openDrawer("extend_expiry", pack)}
                        className="cp-btn-sm cp-btn-secondary"
                      >
                        Veljavnost
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={
          drawerMode === "grant_new"
            ? "Dodeli nov paket kreditov"
            : drawerMode === "grant_topup"
              ? "Dodaj kredite paketu"
              : drawerMode === "adjust"
                ? "Uskladi / odbij kredite"
                : "Podaljšaj veljavnost paketa"
        }
        subtitle={
          selected
            ? `${selected.user_email ?? selected.user_id} · ${selected.credits_remaining}/${selected.credits_total}`
            : "Goodwill ali ročna dodelitev kreditov (Projektna zaloga)"
        }
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {drawerMode === "grant_new" ? (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--cp-text)]">
                  E-naslov uporabnika
                </label>
                <input
                  type="email"
                  required
                  value={userEmail}
                  onChange={(e) => setUserEmail(e.target.value)}
                  placeholder="uporabnik@podjetje.si"
                  className="cp-input w-full text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[var(--cp-text)]">
                    SKU
                  </label>
                  <select
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="cp-input w-full text-sm"
                  >
                    <option value="pack_5">pack_5 (Projektna zaloga 5)</option>
                    <option value="pack_10">
                      pack_10 (Projektna zaloga 10)
                    </option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[var(--cp-text)]">
                    Št. kreditov
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={credits}
                    onChange={(e) => setCredits(e.target.value)}
                    className="cp-input w-full text-sm"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--cp-text)]">
                  Veljavnost (št. dni)
                </label>
                <input
                  type="number"
                  min={1}
                  max={730}
                  required
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  className="cp-input w-full text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-[var(--cp-text-secondary)]">
                <input
                  type="checkbox"
                  checked={isTestMode}
                  onChange={(e) => setIsTestMode(e.target.checked)}
                />
                Testni paket (is_test_mode = true)
              </label>
            </>
          ) : null}

          {drawerMode === "grant_topup" ? (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--cp-text)]">
                Dodaj kreditov (+N)
              </label>
              <input
                type="number"
                min={1}
                max={500}
                required
                value={credits}
                onChange={(e) => setCredits(e.target.value)}
                className="cp-input w-full text-sm"
              />
            </div>
          ) : null}

          {drawerMode === "adjust" ? (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--cp-text)]">
                Razlika kreditov (npr. -1 za odbitek)
              </label>
              <input
                type="number"
                min={-500}
                max={500}
                required
                value={delta}
                onChange={(e) => setDelta(e.target.value)}
                className="cp-input w-full text-sm"
              />
            </div>
          ) : null}

          {drawerMode === "extend_expiry" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--cp-text)]">
                  Podaljšaj za dni (+N)
                </label>
                <input
                  type="number"
                  min={1}
                  max={730}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  disabled={Boolean(expiresDate)}
                  className="cp-input w-full text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--cp-text)]">
                  Ali točen datum
                </label>
                <input
                  type="date"
                  value={expiresDate}
                  onChange={(e) => setExpiresDate(e.target.value)}
                  className="cp-input w-full text-sm"
                />
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--cp-text)]">
              Razlog (obvezno za revizijsko sled)
            </label>
            <textarea
              rows={3}
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Npr. Nadomestilo za zamudo pri izvozu..."
              className="cp-input w-full text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="cp-btn-sm cp-btn-secondary"
            >
              Prekliči
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="cp-btn-sm cp-btn-primary"
            >
              {submitting ? "Shranjevanje..." : "Shrani"}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  )
}
