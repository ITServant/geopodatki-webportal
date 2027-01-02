"use client"

import { useCallback, useEffect, useState } from "react"

import { Drawer } from "@/components/Drawer"
import {
  extractAttachmentMetadata,
  extractContactIdFromDedupeScope,
  formatAttachmentSize,
  formatShortAlias,
  resolveEmailDisplaySubject,
  resolveEmailTemplateLabel,
  truncateDedupeScope,
  type AttachmentMetadata,
} from "@/lib/email-identities"
import { formatDateTimeSl, formatRelativeTimeSl } from "@/lib/sl-formatters"

function buildAttachmentDownloadUrl(file: AttachmentMetadata): string | null {
  if (!file.objectKey) return null
  const params = new URLSearchParams({
    key: file.objectKey,
    filename: file.filename,
  })
  if (file.bucket) params.set("bucket", file.bucket)

  return `/api/ops/emails/attachments?${params.toString()}`
}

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

export function EmailsLogPanel({
  onOpenContactThread,
}: {
  onOpenContactThread?: (contactId: string) => void
} = {}) {
  const [emails, setEmails] = useState<EmailDeliveryLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState<StatusChip>("all")
  const [selectedEmail, setSelectedEmail] =
    useState<EmailDeliveryLogRow | null>(null)
  const [copiedScope, setCopiedScope] = useState<string | null>(null)

  const handleCopyScope = useCallback(async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedScope(value)
      window.setTimeout(() => {
        setCopiedScope((prev) => (prev === value ? null : prev))
      }, 1800)
    } catch {
      // Clipboard unavailable — ignore silently
    }
  }, [])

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
    ? extractAttachmentMetadata(selectedEmail.attachments)
    : []
  const selectedContactId = selectedEmail
    ? extractContactIdFromDedupeScope(selectedEmail.dedupe_scope)
    : null
  const selectedScopeFull = selectedEmail
    ? (selectedEmail.dedupe_scope ?? selectedEmail.dedupe_key)
    : ""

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
                const rowAttachments = extractAttachmentMetadata(em.attachments)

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
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="line-clamp-1 font-medium text-[var(--cp-text)]">
                          {resolveEmailDisplaySubject(em)}
                        </span>
                        {rowAttachments.length > 0 ? (
                          <span
                            title="Metapodatki prilog (brez shranjene vsebine)"
                            className="shrink-0 rounded-md border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--cp-text-secondary)]"
                          >
                            {rowAttachments.length}{" "}
                            {rowAttachments.length === 1 ? "priloga" : "prilog"}
                          </span>
                        ) : null}
                      </div>
                      {em.template ? (
                        <div className="mt-0.5 text-xs text-[var(--cp-text-muted)]">
                          {resolveEmailTemplateLabel(em.template)}
                        </div>
                      ) : null}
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] p-4">
              <div>
                <div className="text-xs font-semibold tracking-wide text-[var(--cp-text-muted)] uppercase">
                  Status dostave
                </div>
                <div className="mt-1 text-xs text-[var(--cp-text-secondary)]">
                  Predloga:{" "}
                  <strong className="text-[var(--cp-text)]">
                    {resolveEmailTemplateLabel(selectedEmail.template)}
                  </strong>
                </div>
              </div>
              <span className={selectedBadge.className}>
                {selectedBadge.label}
              </span>
            </div>

            {selectedContactId && onOpenContactThread ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] px-4 py-3">
                <div className="text-xs text-[var(--cp-text-secondary)]">
                  Povezano s pogovorno nitjo v CRM.
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEmail(null)
                    onOpenContactThread(selectedContactId)
                  }}
                  className="cp-btn-sm cp-btn-primary shrink-0"
                >
                  Odpri nit v Sporočila (CRM)
                </button>
              </div>
            ) : null}

            <div className="rounded-xl border border-[var(--cp-border)] bg-[var(--cp-surface-2)] p-4">
              <h4 className="text-xs font-semibold tracking-wide text-[var(--cp-text-muted)] uppercase">
                Povzetek dnevnika dostave
              </h4>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--cp-text-secondary)]">
                Dnevnik dostave e-pošte hrani le metapodatke dostave (brez
                telesa e-pošte). Celotna vsebina je na voljo v pogovorni niti
                CRM, če je sporočilo povezano z zahtevkom.
              </p>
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
              {selectedEmail.last_event_at ? (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[var(--cp-text-muted)]">
                    Zadnji dogodek
                  </dt>
                  <dd className="cp-num text-right text-[var(--cp-text-secondary)]">
                    {formatDateTimeSl(selectedEmail.last_event_at)}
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
                <dd className="text-right">
                  <div className="text-xs font-medium text-[var(--cp-text)]">
                    {resolveEmailTemplateLabel(selectedEmail.template)}
                  </div>
                  {selectedEmail.template ? (
                    <div className="mt-0.5 font-mono text-[11px] text-[var(--cp-text-muted)]">
                      {selectedEmail.template}
                    </div>
                  ) : null}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3">
                <dt className="shrink-0 text-[var(--cp-text-muted)]">
                  Obseg (scope)
                </dt>
                <dd className="flex min-w-0 items-center gap-2">
                  <span
                    title={selectedScopeFull}
                    className="truncate font-mono text-xs text-[var(--cp-text-secondary)]"
                  >
                    {truncateDedupeScope(selectedScopeFull)}
                  </span>
                  {selectedScopeFull ? (
                    <button
                      type="button"
                      onClick={() => void handleCopyScope(selectedScopeFull)}
                      className="cp-btn-sm cp-btn-secondary shrink-0 font-mono text-[11px]"
                    >
                      {copiedScope === selectedScopeFull
                        ? "Kopirano"
                        : "Kopiraj"}
                    </button>
                  ) : null}
                </dd>
              </div>
            </dl>

            {selectedAttachments.length > 0 ? (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold tracking-wide text-[var(--cp-text-muted)] uppercase">
                  Priloge ({selectedAttachments.length})
                </h4>
                <div className="flex flex-wrap gap-2">
                  {selectedAttachments.map((file, idx) => {
                    const sizeLabel = formatAttachmentSize(file.sizeBytes)
                    const downloadUrl = buildAttachmentDownloadUrl(file)

                    if (downloadUrl) {
                      return (
                        <a
                          key={`${file.objectKey}-${idx}`}
                          href={downloadUrl}
                          title={
                            file.contentType
                              ? `Prenesi ${file.filename} (${file.contentType})`
                              : `Prenesi ${file.filename}`
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] px-2.5 py-1.5 font-mono text-xs text-[var(--cp-accent)] transition hover:opacity-90"
                        >
                          <span className="max-w-[200px] truncate text-[var(--cp-text)]">
                            {file.filename}
                          </span>
                          {sizeLabel ? (
                            <span className="text-[11px] text-[var(--cp-text-muted)]">
                              {sizeLabel}
                            </span>
                          ) : null}
                          <span className="font-semibold">↓ Prenesi</span>
                        </a>
                      )
                    }

                    return (
                      <span
                        key={`${file.filename}-${idx}`}
                        title={
                          file.contentType
                            ? `${file.filename} (${file.contentType}) — samo metapodatki`
                            : `${file.filename} — samo metapodatki`
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2.5 py-1.5 font-mono text-xs text-[var(--cp-text)]"
                      >
                        <span className="max-w-[220px] truncate">
                          {file.filename}
                        </span>
                        {sizeLabel ? (
                          <span className="text-[11px] text-[var(--cp-text-muted)]">
                            {sizeLabel}
                          </span>
                        ) : null}
                      </span>
                    )
                  })}
                </div>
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
