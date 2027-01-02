"use client"

import { useCallback, useEffect, useState } from "react"

import { Drawer } from "@/components/Drawer"
import {
  formatShortAlias,
  resolveEmailDisplaySubject,
} from "@/lib/email-identities"
import { formatDateTimeSl, formatRelativeTimeSl } from "@/lib/sl-formatters"

export interface EmailDeliveryLogRow {
  dedupe_key: string
  to_email: string
  from_email?: string | null
  subject?: string | null
  template: string | null
  provider_message_id: string | null
  delivery_status?: string | null
  delivered_at?: string | null
  bounced_at?: string | null
  last_event_at?: string | null
  sent_at: string
  error: string | null
  dedupe_scope: string | null
  attachments?: unknown
}

type StatusChip = "all" | "delivered" | "sent" | "errors"

function resolveDeliveryBadge(row: EmailDeliveryLogRow): {
  label: string
  className: string
  bucket: Exclude<StatusChip, "all">
} {
  const st = (row.delivery_status ?? "").trim().toLowerCase()
  if (row.error || st === "bounced" || st === "complained" || st === "failed") {
    return {
      label:
        st === "complained"
          ? "Pritožba (Spam)"
          : st === "bounced"
            ? "Odbito"
            : "Odbito / Napaka",
      className: "cp-badge cp-badge-err",
      bucket: "errors",
    }
  }
  if (st === "delivered" || row.delivered_at) {
    return {
      label: "Dostavljeno",
      className: "cp-badge cp-badge-ok",
      bucket: "delivered",
    }
  }
  if (st === "delayed") {
    return {
      label: "Zakasnjeno",
      className: "cp-badge cp-badge-warn",
      bucket: "errors",
    }
  }

  return {
    label: "Poslano",
    className: "cp-badge cp-badge-info",
    bucket: "sent",
  }
}

function formatAttachmentList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []

  return raw
    .map((item) => {
      if (typeof item === "string") return item
      if (item && typeof item === "object" && "filename" in item) {
        return String((item as { filename?: unknown }).filename ?? "")
      }

      return ""
    })
    .filter(Boolean)
}

export function EmailsLogPanel() {
  const [emails, setEmails] = useState<EmailDeliveryLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<StatusChip>("all")
  const [selectedEmail, setSelectedEmail] =
    useState<EmailDeliveryLogRow | null>(null)

  const loadEmails = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const res = await fetch("/api/ops/emails", { cache: "no-store" })
      if (!res.ok) {
        setLoadError("Nalaganje dnevnika e-pošte ni uspelo.")

        return
      }
      const data = (await res.json()) as { emails?: EmailDeliveryLogRow[] }
      setEmails(data.emails ?? [])
    } catch {
      setLoadError("Omrežna napaka pri nalaganju dnevnika e-pošte.")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        // eslint-disable-next-line unicorn/no-declarations-before-early-exit -- active flag checked after await
        const res = await fetch("/api/ops/emails", { cache: "no-store" })
        if (!active) return
        if (!res.ok) {
          setLoadError("Nalaganje dnevnika e-pošte ni uspelo.")

          return
        }
        const data = (await res.json()) as { emails?: EmailDeliveryLogRow[] }
        setEmails(data.emails ?? [])
      } catch {
        if (active)
          setLoadError("Omrežna napaka pri nalaganju dnevnika e-pošte.")
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [])

  const query = search.trim().toLowerCase()
  const filteredEmails = emails.filter((em) => {
    const badge = resolveDeliveryBadge(em)
    if (statusFilter !== "all" && badge.bucket !== statusFilter) {
      return false
    }
    if (!query) return true
    const displaySubject = resolveEmailDisplaySubject(em)

    return `${em.to_email} ${em.from_email ?? ""} ${displaySubject} ${em.template ?? ""} ${em.dedupe_scope ?? ""} ${em.provider_message_id ?? ""} ${em.error ?? ""}`
      .toLowerCase()
      .includes(query)
  })

  const selectedBadge = selectedEmail
    ? resolveDeliveryBadge(selectedEmail)
    : null
  const selectedAttachments = selectedEmail
    ? formatAttachmentList(selectedEmail.attachments)
    : []

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--cp-text)]">
            Odposlana e-pošta
          </h1>
          <p className="mt-1 text-sm text-[var(--cp-text-muted)]">
            Dnevnik poslanih sporočil s stanjem dostave v živo prek Resend
            webhookov.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Išči prejemnika ali zadevo..."
            aria-label="Išči odposlano e-pošto"
            className="cp-input w-56 sm:w-72"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadEmails()}
            className="cp-btn cp-btn-secondary"
          >
            {loading ? "Osvežujem..." : "Osveži"}
          </button>
        </div>
      </div>

      {/* Status Filter Chips */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["all", "Vsi"],
            ["delivered", "Dostavljeno"],
            ["sent", "Poslano"],
            ["errors", "Napake"],
          ] as const
        ).map(([val, label]) => {
          const active = statusFilter === val

          return (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? "border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]"
                  : "border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] text-[var(--cp-text-secondary)] hover:bg-[var(--cp-surface-hover)] hover:text-[var(--cp-text)]"
              }`}
            >
              {label}
            </button>
          )
        })}
      </div>

      {loadError ? (
        <p
          role="alert"
          className="rounded-lg border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] px-4 py-2.5 text-xs font-medium text-[var(--cp-err)]"
        >
          {loadError}
        </p>
      ) : null}

      {/* Resend-grade Table */}
      <div className="cp-table-wrap">
        <table className="cp-table">
          <thead>
            <tr>
              <th>Prejemnik</th>
              <th>Od</th>
              <th>Zadeva</th>
              <th>Status</th>
              <th>Čas</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td
                  colSpan={5}
                  className="py-10 text-center text-sm text-[var(--cp-text-muted)]"
                >
                  Nalagam odposlano e-pošto...
                </td>
              </tr>
            ) : filteredEmails.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="py-10 text-center text-sm text-[var(--cp-text-muted)]"
                >
                  {query || statusFilter !== "all"
                    ? "Ni zadetkov za izbrani filter."
                    : "Ni zabeležene odposlane e-pošte."}
                </td>
              </tr>
            ) : (
              filteredEmails.map((em) => {
                const badge = resolveDeliveryBadge(em)
                const rel = formatRelativeTimeSl(em.sent_at)

                return (
                  <tr
                    key={em.dedupe_key}
                    onClick={() => setSelectedEmail(em)}
                    className="cursor-pointer transition-colors"
                  >
                    <td className="font-medium text-[var(--cp-text)]">
                      {em.to_email}
                    </td>
                    <td>
                      <span className="rounded-md border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2 py-0.5 font-mono text-xs text-[var(--cp-text-secondary)]">
                        {formatShortAlias(em.from_email)}
                      </span>
                    </td>
                    <td className="max-w-md text-[var(--cp-text-secondary)]">
                      <span className="line-clamp-1 font-medium text-[var(--cp-text)]">
                        {resolveEmailDisplaySubject(em)}
                      </span>
                    </td>
                    <td>
                      <span className={badge.className}>{badge.label}</span>
                    </td>
                    <td className="cp-num whitespace-nowrap">
                      <div className="text-[var(--cp-text)]">
                        {formatDateTimeSl(em.sent_at)}
                      </div>
                      {rel ? (
                        <div className="text-xs text-[var(--cp-text-muted)]">
                          {rel}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Email Detail Drawer */}
      <Drawer
        open={Boolean(selectedEmail)}
        onClose={() => setSelectedEmail(null)}
        title={
          selectedEmail
            ? resolveEmailDisplaySubject(selectedEmail)
            : "Podrobnosti e-pošte"
        }
        subtitle={
          selectedEmail ? `Prejemnik: ${selectedEmail.to_email}` : undefined
        }
        widthClass="max-w-lg"
      >
        {selectedEmail && selectedBadge ? (
          <div className="space-y-5 text-sm">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] p-4">
              <span className="text-xs font-semibold tracking-wide text-[var(--cp-text-muted)] uppercase">
                Status dostave
              </span>
              <span className={selectedBadge.className}>
                {selectedBadge.label}
              </span>
            </div>

            <dl className="divide-y divide-[var(--cp-border)] rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-4">
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[var(--cp-text-muted)]">Od</dt>
                <dd className="text-right font-mono text-xs text-[var(--cp-text)]">
                  {selectedEmail.from_email ??
                    "Geopodatki.si <podpora@geopodatki.si>"}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[var(--cp-text-muted)]">Prejemnik</dt>
                <dd className="text-right font-mono text-xs text-[var(--cp-text)]">
                  {selectedEmail.to_email}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[var(--cp-text-muted)]">Poslano</dt>
                <dd className="cp-num text-right text-[var(--cp-text)]">
                  {formatDateTimeSl(selectedEmail.sent_at)}
                </dd>
              </div>
              {selectedEmail.delivered_at ? (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--cp-text-muted)]">Dostavljeno</dt>
                  <dd className="cp-num text-right text-[var(--cp-ok)]">
                    {formatDateTimeSl(selectedEmail.delivered_at)}
                  </dd>
                </div>
              ) : null}
              {selectedEmail.bounced_at ? (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--cp-text-muted)]">Odbito</dt>
                  <dd className="cp-num text-right text-[var(--cp-err)]">
                    {formatDateTimeSl(selectedEmail.bounced_at)}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[var(--cp-text-muted)]">Resend ID</dt>
                <dd className="text-right font-mono text-xs break-all text-[var(--cp-text-secondary)]">
                  {selectedEmail.provider_message_id ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[var(--cp-text-muted)]">Predloga</dt>
                <dd className="text-right font-mono text-xs text-[var(--cp-text-secondary)]">
                  {selectedEmail.template ?? "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[var(--cp-text-muted)]">Obseg (scope)</dt>
                <dd className="text-right font-mono text-xs break-all text-[var(--cp-text-secondary)]">
                  {selectedEmail.dedupe_scope ?? selectedEmail.dedupe_key}
                </dd>
              </div>
            </dl>

            {selectedAttachments.length > 0 ? (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold tracking-wide text-[var(--cp-text-muted)] uppercase">
                  Priloge ({selectedAttachments.length})
                </h4>
                <ul className="space-y-1.5">
                  {selectedAttachments.map((file) => (
                    <li
                      key={file}
                      className="rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-3 py-2 font-mono text-xs text-[var(--cp-text)]"
                    >
                      {file}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {selectedEmail.error ? (
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold tracking-wide text-[var(--cp-err)] uppercase">
                  Podrobnosti napake
                </h4>
                <pre className="rounded-xl border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] p-3.5 font-mono text-xs break-words whitespace-pre-wrap text-[var(--cp-err)]">
                  {selectedEmail.error}
                </pre>
              </div>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
