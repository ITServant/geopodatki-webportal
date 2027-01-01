"use client"

import { useCallback, useEffect, useState } from "react"

import { Drawer } from "@/components/Drawer"

interface LicenseMember {
  id: string
  company_id: string
  user_id: string | null
  invited_email: string
  role: string
  status: string
}

interface LicenseRow {
  id: string
  company_id: string
  legal_name: string
  tax_number: string | null
  status: "draft" | "active" | "expired" | "revoked"
  annual_period_start: string
  annual_period_end: string
  ujp_eracun_ref: string | null
  purchase_order_ref: string | null
  zjn3_threshold_cap_eur: number
  tax_regime: "non_vat" | "vat"
  seats_cap: number
  monthly_reports_cap: number
  monthly_api_req_cap: number
  notes: string | null
  active_members_count: number
  api_requests_used: number
  members?: LicenseMember[]
}

const STATUS_BADGE: Record<LicenseRow["status"], string> = {
  active: "cp-badge-ok",
  draft: "cp-badge-warn",
  expired: "",
  revoked: "cp-badge-err",
}

const STATUS_LABEL: Record<LicenseRow["status"], string> = {
  active: "Aktivna",
  draft: "Osnutek",
  expired: "Potekla",
  revoked: "Preklicana",
}

function defaultDates(): { start: string; end: string } {
  const now = new Date()
  const start = now.toISOString().slice(0, 10)
  const next = new Date(now)
  next.setFullYear(next.getFullYear() + 1)
  const end = next.toISOString().slice(0, 10)

  return { start, end }
}

async function readJsonSafe<T>(res: Response): Promise<Partial<T>> {
  try {
    return (await res.json()) as Partial<T>
  } catch {
    return {}
  }
}

export function LicensesPanel() {
  const [licenses, setLicenses] = useState<LicenseRow[]>([])
  const [periodYm, setPeriodYm] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  // Form state (create / edit)
  const dates = defaultDates()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [fursTaxId, setFursTaxId] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [status, setStatus] = useState<LicenseRow["status"]>("active")
  const [periodStart, setPeriodStart] = useState(dates.start)
  const [periodEnd, setPeriodEnd] = useState(dates.end)
  const [seatsCap, setSeatsCap] = useState("10")
  const [reportsCap, setReportsCap] = useState("500")
  const [apiCap, setApiCap] = useState("50000")
  const [poRef, setPoRef] = useState("")
  const [ujpRef, setUjpRef] = useState("")
  const [zjn3Cap, setZjn3Cap] = useState("10000")
  const [taxRegime, setTaxRegime] = useState<"non_vat" | "vat">("non_vat")
  const [notes, setNotes] = useState("")

  // Per-company member input
  const [memberEmails, setMemberEmails] = useState<Record<string, string>>({})

  const loadLicenses = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/ops/licenses")
      if (!res.ok) {
        const d = await readJsonSafe<{ error: string }>(res)
        setError(d.error ?? "Nalaganje licenc ni uspelo.")

        return
      }
      const data = (await res.json()) as {
        licenses: LicenseRow[]
        periodYm: string
      }
      setLicenses(data.licenses ?? [])
      setPeriodYm(data.periodYm ?? "")
    } catch {
      setError("Omrežna napaka pri nalaganju licenc.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const res = await fetch("/api/ops/licenses")
        if (!res.ok) {
          const d = await readJsonSafe<{ error: string }>(res)
          if (active) setError(d.error ?? "Nalaganje licenc ni uspelo.")

          return
        }
        const data = (await res.json()) as {
          licenses: LicenseRow[]
          periodYm: string
        }
        if (active) {
          setLicenses(data.licenses ?? [])
          setPeriodYm(data.periodYm ?? "")
        }
      } catch {
        if (active) setError("Omrežna napaka pri nalaganju licenc.")
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [])

  function resetForm() {
    const d = defaultDates()
    setEditingId(null)
    setFursTaxId("")
    setCompanyName("")
    setStatus("active")
    setPeriodStart(d.start)
    setPeriodEnd(d.end)
    setSeatsCap("10")
    setReportsCap("500")
    setApiCap("50000")
    setPoRef("")
    setUjpRef("")
    setZjn3Cap("10000")
    setTaxRegime("non_vat")
    setNotes("")
  }

  function openCreateDrawer() {
    resetForm()
    setError(null)
    setFeedback(null)
    setDrawerOpen(true)
  }

  function startEdit(lic: LicenseRow) {
    setEditingId(lic.id)
    setFursTaxId(lic.tax_number ?? "")
    setCompanyName(lic.legal_name)
    setStatus(lic.status)
    setPeriodStart(lic.annual_period_start.slice(0, 10))
    setPeriodEnd(lic.annual_period_end.slice(0, 10))
    setSeatsCap(String(lic.seats_cap))
    setReportsCap(String(lic.monthly_reports_cap))
    setApiCap(String(lic.monthly_api_req_cap))
    setPoRef(lic.purchase_order_ref ?? "")
    setUjpRef(lic.ujp_eracun_ref ?? "")
    setZjn3Cap(String(lic.zjn3_threshold_cap_eur))
    setTaxRegime(lic.tax_regime)
    setNotes(lic.notes ?? "")
    setFeedback(null)
    setError(null)
    setDrawerOpen(true)
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await fetch("/api/ops/licenses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: editingId ? "update" : "create",
          id: editingId,
          fursTaxId: editingId ? undefined : fursTaxId.trim() || null,
          companyName: editingId ? undefined : companyName.trim() || null,
          status,
          annual_period_start: periodStart,
          annual_period_end: periodEnd,
          seats_cap: Number(seatsCap),
          monthly_reports_cap: Number(reportsCap),
          monthly_api_req_cap: Number(apiCap),
          purchase_order_ref: poRef.trim() || null,
          ujp_eracun_ref: ujpRef.trim() || null,
          zjn3_threshold_cap_eur: Number(zjn3Cap),
          tax_regime: taxRegime,
          notes: notes.trim() || null,
        }),
      })
      const data = await readJsonSafe<{ error: string }>(res)
      if (!res.ok) {
        setError(data.error ?? "Shranjevanje licence ni uspelo.")

        return
      }
      setFeedback(
        editingId
          ? "Licenca je bila uspešno posodobljena."
          : "Nova B2B/B2G licenca je bila ustvarjena."
      )
      setDrawerOpen(false)
      resetForm()
      await loadLicenses()
    } catch {
      setError("Omrežna napaka pri shranjevanju licence.")
    } finally {
      setSaving(false)
    }
  }

  async function handleAddMember(companyId: string) {
    const email = (memberEmails[companyId] ?? "").trim()
    if (!email) return
    setError(null)
    setFeedback(null)
    const res = await fetch("/api/ops/licenses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "add_member",
        companyId,
        email,
        role: "member",
      }),
    })
    const data = await readJsonSafe<{ error: string }>(res)
    if (!res.ok) {
      setError(data.error ?? "Dodajanje člana ni uspelo.")

      return
    }
    setMemberEmails((prev) => ({ ...prev, [companyId]: "" }))
    setFeedback(`Uporabnik ${email} je bil dodan v podjetje.`)
    await loadLicenses()
  }

  async function handleRemoveMember(companyId: string, email: string) {
    setError(null)
    setFeedback(null)
    const res = await fetch("/api/ops/licenses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "remove_member",
        companyId,
        email,
      }),
    })
    const data = await readJsonSafe<{ error: string }>(res)
    if (!res.ok) {
      setError(data.error ?? "Odstranjevanje člana ni uspelo.")

      return
    }
    setFeedback(`Član ${email} je bil odstranjen iz podjetja.`)
    await loadLicenses()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[var(--cp-text)]">
            B2B/B2G licence po meri
          </h3>
          <p className="text-xs text-[var(--cp-text-muted)]">
            Pogajane API kvote, sedeži, UJP e-Račun/naročilnice in člani
            podjetij
            {periodYm ? ` · Obdobje porabe: ${periodYm}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadLicenses()}
            className="cp-btn cp-btn-secondary"
          >
            Osveži
          </button>
          <button
            type="button"
            onClick={openCreateDrawer}
            className="cp-btn cp-btn-primary"
          >
            + Nova licenca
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
          Nalaganje licenc...
        </div>
      ) : licenses.length === 0 ? (
        <div className="cp-card p-8 text-center text-sm text-[var(--cp-text-muted)]">
          <p>Trenutno ni ustvarjenih licenc po meri.</p>
          <button
            type="button"
            onClick={openCreateDrawer}
            className="cp-btn cp-btn-primary mt-4"
          >
            + Ustvari prvo licenco
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {licenses.map((lic) => {
            const pct =
              lic.monthly_api_req_cap > 0
                ? Math.min(
                    100,
                    Math.round(
                      (lic.api_requests_used / lic.monthly_api_req_cap) * 100
                    )
                  )
                : 0

            return (
              <div key={lic.id} className="cp-card space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-[var(--cp-text)]">
                        {lic.legal_name}
                      </span>
                      {lic.tax_number ? (
                        <span className="cp-num font-mono text-xs text-[var(--cp-text-muted)]">
                          SI{lic.tax_number}
                        </span>
                      ) : null}
                      <span className={`cp-badge ${STATUS_BADGE[lic.status]}`}>
                        {STATUS_LABEL[lic.status]}
                      </span>
                    </div>
                    <p className="cp-num mt-1 font-mono text-xs text-[var(--cp-text-secondary)]">
                      {lic.annual_period_start.slice(0, 10)} →{" "}
                      {lic.annual_period_end.slice(0, 10)} · Sedeži:{" "}
                      {lic.active_members_count}/{lic.seats_cap} · Poročila:{" "}
                      {lic.monthly_reports_cap}/mes · API:{" "}
                      {lic.api_requests_used.toLocaleString("sl-SI")} /{" "}
                      {lic.monthly_api_req_cap.toLocaleString("sl-SI")} ({pct}%)
                    </p>
                    <div className="mt-2 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-[var(--cp-surface-2)]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor:
                            pct >= 90
                              ? "var(--cp-err)"
                              : pct >= 75
                                ? "var(--cp-warn)"
                                : "var(--cp-ok)",
                        }}
                      />
                    </div>
                    {lic.purchase_order_ref || lic.ujp_eracun_ref ? (
                      <p className="mt-2 font-mono text-xs text-[var(--cp-text-muted)]">
                        {lic.purchase_order_ref
                          ? `PO: ${lic.purchase_order_ref} `
                          : ""}
                        {lic.ujp_eracun_ref
                          ? `· UJP: ${lic.ujp_eracun_ref}`
                          : ""}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => startEdit(lic)}
                    className="cp-btn-sm cp-btn-secondary"
                  >
                    Uredi
                  </button>
                </div>

                {lic.notes ? (
                  <p className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2 text-xs text-[var(--cp-text-secondary)]">
                    {lic.notes}
                  </p>
                ) : null}

                <div className="space-y-2.5 border-t border-[var(--cp-border)] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-[var(--cp-text-muted)]">
                      Aktivni člani:
                    </span>
                    {(lic.members ?? []).length === 0 ? (
                      <span className="text-xs text-[var(--cp-text-muted)]">
                        ni dodeljenih članov
                      </span>
                    ) : (
                      (lic.members ?? []).map((m) => (
                        <span key={m.id} className="cp-badge font-mono text-xs">
                          {m.invited_email} ({m.role})
                          <button
                            type="button"
                            onClick={() =>
                              void handleRemoveMember(
                                lic.company_id,
                                m.invited_email
                              )
                            }
                            className="ml-1 text-[var(--cp-err)] hover:opacity-75"
                            title="Odstrani člana"
                          >
                            ×
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="email"
                      value={memberEmails[lic.company_id] ?? ""}
                      onChange={(e) =>
                        setMemberEmails((prev) => ({
                          ...prev,
                          [lic.company_id]: e.target.value,
                        }))
                      }
                      placeholder="E-naslov obstoječega uporabnika..."
                      className="cp-input min-w-60 flex-1 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddMember(lic.company_id)}
                      className="cp-btn cp-btn-secondary"
                    >
                      Dodaj člana
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingId ? "Uredi licenco" : "Nova licenca po meri"}
        subtitle="Pogajani pogoji B2B/B2G licence (ops.org_institutional_license)"
        widthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          {error ? (
            <div className="rounded-xl border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] px-3 py-2 text-xs text-[var(--cp-err)]">
              {error}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            {!editingId ? (
              <>
                <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
                  Davčna št. (FURS, 8 mest)
                  <input
                    type="text"
                    value={fursTaxId}
                    onChange={(e) => setFursTaxId(e.target.value)}
                    placeholder="12345678"
                    className="cp-input font-mono"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
                  Ime podjetja (ročni vnos)
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Podjetje d.o.o."
                    className="cp-input"
                  />
                </label>
              </>
            ) : (
              <div className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2.5 text-sm font-medium text-[var(--cp-text)] sm:col-span-2">
                {companyName} {fursTaxId ? `(SI${fursTaxId})` : ""}
              </div>
            )}

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              Status licence
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as LicenseRow["status"])
                }
                className="cp-input"
              >
                <option value="draft">Osnutek (draft)</option>
                <option value="active">Aktivna (active)</option>
                <option value="expired">Potekla (expired)</option>
                <option value="revoked">Preklicana (revoked)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              Davčni režim
              <select
                value={taxRegime}
                onChange={(e) =>
                  setTaxRegime(e.target.value as "non_vat" | "vat")
                }
                className="cp-input"
              >
                <option value="non_vat">Ni zavezanec za DDV</option>
                <option value="vat">DDV zavezanec</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              Začetek obdobja
              <input
                type="date"
                required
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
                className="cp-input cp-num font-mono"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              Konec obdobja
              <input
                type="date"
                required
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
                className="cp-input cp-num font-mono"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              Sedeži (seats_cap)
              <input
                type="number"
                min={1}
                required
                value={seatsCap}
                onChange={(e) => setSeatsCap(e.target.value)}
                className="cp-input cp-num font-mono"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              Mesečna poročila
              <input
                type="number"
                min={1}
                required
                value={reportsCap}
                onChange={(e) => setReportsCap(e.target.value)}
                className="cp-input cp-num font-mono"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              API kvota / mesec
              <input
                type="number"
                min={1}
                required
                value={apiCap}
                onChange={(e) => setApiCap(e.target.value)}
                className="cp-input cp-num font-mono"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              ZJN-3 prag (EUR)
              <input
                type="number"
                min={1}
                required
                value={zjn3Cap}
                onChange={(e) => setZjn3Cap(e.target.value)}
                className="cp-input cp-num font-mono"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              Naročilnica (PO ref)
              <input
                type="text"
                value={poRef}
                onChange={(e) => setPoRef(e.target.value)}
                placeholder="PO-2027-001"
                className="cp-input font-mono"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
              UJP e-Račun ref
              <input
                type="text"
                value={ujpRef}
                onChange={(e) => setUjpRef(e.target.value)}
                placeholder="UJP-..."
                className="cp-input font-mono"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--cp-text-secondary)]">
            Interne opombe (pogoji pogodbe, SLA, kontakt)
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-3 text-sm text-[var(--cp-text)] focus:border-[var(--cp-accent)] focus:outline-none"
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
              disabled={saving}
              className="cp-btn cp-btn-primary"
            >
              {saving
                ? "Shranjevanje..."
                : editingId
                  ? "Shrani spremembe"
                  : "Ustvari licenco"}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  )
}
