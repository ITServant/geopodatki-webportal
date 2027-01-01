"use client"

import { useCallback, useEffect, useState } from "react"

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
  active: "bg-emerald-500/20 text-emerald-300",
  draft: "bg-amber-500/20 text-amber-300",
  expired: "bg-zinc-500/20 text-zinc-300",
  revoked: "bg-red-500/20 text-red-300",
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
    <div className="mt-4 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-mono text-sm font-semibold text-[var(--gp-ink)]">
            B2B/B2G licence po meri (ops.org_institutional_license)
          </h3>
          <p className="text-[11px] text-[var(--gp-ink-muted)]">
            Pogajane API kvote, sedeži, UJP e-Račun/naročilnice in člani
            podjetij
            {periodYm ? ` · Obdobje porabe: ${periodYm}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLicenses()}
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
        onSubmit={(e) => void handleSave(e)}
        className="space-y-3 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4"
      >
        <div className="flex items-center justify-between">
          <span className="font-mono font-semibold text-[var(--gp-ink)]">
            {editingId ? "Uredi licenco" : "Nova licenca po meri"}
          </span>
          {editingId ? (
            <button
              type="button"
              onClick={resetForm}
              className="rounded border border-[var(--gp-border)] px-2 py-1 font-mono text-[11px]"
            >
              Prekliči urejanje
            </button>
          ) : null}
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {!editingId ? (
            <>
              <input
                type="text"
                value={fursTaxId}
                onChange={(e) => setFursTaxId(e.target.value)}
                placeholder="Davčna št. (FURS, 8 mest)"
                className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
              />
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Ime podjetja (ročni vnos)"
                className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5"
              />
            </>
          ) : (
            <div className="flex items-center rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono text-[var(--gp-ink-muted)] sm:col-span-2">
              {companyName} {fursTaxId ? `(${fursTaxId})` : ""}
            </div>
          )}
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as LicenseRow["status"])}
            className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
          >
            <option value="draft">Osnutek (draft)</option>
            <option value="active">Aktivna (active)</option>
            <option value="expired">Potekla (expired)</option>
            <option value="revoked">Preklicana (revoked)</option>
          </select>
          <select
            value={taxRegime}
            onChange={(e) => setTaxRegime(e.target.value as "non_vat" | "vat")}
            className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 font-mono"
          >
            <option value="non_vat">Ni zavezanec za DDV</option>
            <option value="vat">DDV zavezanec</option>
          </select>

          <label className="flex flex-col gap-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            Začetek obdobja
            <input
              type="date"
              required
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]"
            />
          </label>
          <label className="flex flex-col gap-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            Konec obdobja
            <input
              type="date"
              required
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]"
            />
          </label>
          <label className="flex flex-col gap-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            Sedeži (seats_cap)
            <input
              type="number"
              min={1}
              required
              value={seatsCap}
              onChange={(e) => setSeatsCap(e.target.value)}
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]"
            />
          </label>
          <label className="flex flex-col gap-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            Mesečna poročila
            <input
              type="number"
              min={1}
              required
              value={reportsCap}
              onChange={(e) => setReportsCap(e.target.value)}
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]"
            />
          </label>

          <label className="flex flex-col gap-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            API kvota / mesec
            <input
              type="number"
              min={1}
              required
              value={apiCap}
              onChange={(e) => setApiCap(e.target.value)}
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]"
            />
          </label>
          <label className="flex flex-col gap-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            ZJN-3 prag (EUR)
            <input
              type="number"
              min={1}
              required
              value={zjn3Cap}
              onChange={(e) => setZjn3Cap(e.target.value)}
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]"
            />
          </label>
          <label className="flex flex-col gap-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            Naročilnica (PO ref)
            <input
              type="text"
              value={poRef}
              onChange={(e) => setPoRef(e.target.value)}
              placeholder="PO-2027-001"
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]"
            />
          </label>
          <label className="flex flex-col gap-1 font-mono text-[10px] text-[var(--gp-ink-muted)]">
            UJP e-Račun ref
            <input
              type="text"
              value={ujpRef}
              onChange={(e) => setUjpRef(e.target.value)}
              placeholder="UJP-..."
              className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs text-[var(--gp-ink)]"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Interne opombe (pogoji pogodbe, SLA, kontakt)..."
            className="flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1.5"
          />
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[var(--gp-accent)] px-4 py-1.5 font-mono font-semibold text-[var(--gp-accent-contrast)] disabled:opacity-60"
          >
            {saving
              ? "Shranjevanje..."
              : editingId
                ? "Shrani spremembe"
                : "Ustvari licenco"}
          </button>
        </div>
      </form>

      {loading ? (
        <p className="font-mono text-[var(--gp-ink-muted)]">Nalaganje...</p>
      ) : licenses.length === 0 ? (
        <div className="rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4 text-[var(--gp-ink-muted)]">
          Trenutno ni ustvarjenih licenc po meri.
        </div>
      ) : (
        <div className="space-y-3">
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
              <div
                key={lic.id}
                className="space-y-2.5 rounded-xl border border-[var(--gp-border)] bg-[var(--gp-bg)] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--gp-ink)]">
                        {lic.legal_name}
                      </span>
                      {lic.tax_number ? (
                        <span className="font-mono text-[11px] text-[var(--gp-ink-muted)]">
                          SI{lic.tax_number}
                        </span>
                      ) : null}
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${STATUS_BADGE[lic.status]}`}
                      >
                        {STATUS_LABEL[lic.status]}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                      {lic.annual_period_start.slice(0, 10)} →{" "}
                      {lic.annual_period_end.slice(0, 10)} · Sedeži:{" "}
                      {lic.active_members_count}/{lic.seats_cap} · Poročila:{" "}
                      {lic.monthly_reports_cap}/mes · API:{" "}
                      {lic.api_requests_used.toLocaleString("sl-SI")} /{" "}
                      {lic.monthly_api_req_cap.toLocaleString("sl-SI")} ({pct}%)
                    </p>
                    {lic.purchase_order_ref || lic.ujp_eracun_ref ? (
                      <p className="mt-0.5 font-mono text-[10px] text-[var(--gp-ink-muted)]">
                        {lic.purchase_order_ref
                          ? `PO: ${lic.purchase_order_ref} `
                          : ""}
                        {lic.ujp_eracun_ref ? `UJP: ${lic.ujp_eracun_ref}` : ""}
                      </p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => startEdit(lic)}
                    className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1 font-mono text-[11px]"
                  >
                    Uredi
                  </button>
                </div>

                {lic.notes ? (
                  <p className="rounded-lg bg-[var(--gp-surface)] px-2.5 py-1.5 text-[11px] text-[var(--gp-ink-muted)]">
                    {lic.notes}
                  </p>
                ) : null}

                <div className="border-t border-[var(--gp-border)] pt-2">
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                      Aktivni člani:
                    </span>
                    {(lic.members ?? []).length === 0 ? (
                      <span className="font-mono text-[10px] text-[var(--gp-ink-muted)]">
                        ni dodeljenih članov
                      </span>
                    ) : (
                      (lic.members ?? []).map((m) => (
                        <span
                          key={m.id}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2 py-0.5 font-mono text-[10px]"
                        >
                          {m.invited_email} ({m.role})
                          <button
                            type="button"
                            onClick={() =>
                              void handleRemoveMember(
                                lic.company_id,
                                m.invited_email
                              )
                            }
                            className="ml-0.5 text-red-400 hover:text-red-300"
                            title="Odstrani člana"
                          >
                            ×
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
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
                      className="min-w-56 flex-1 rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddMember(lic.company_id)}
                      className="rounded-lg border border-[var(--gp-border)] bg-[var(--gp-surface)] px-2.5 py-1 font-mono text-[11px] hover:border-[var(--gp-accent)]"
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
    </div>
  )
}
