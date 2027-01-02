"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { Drawer } from "@/components/Drawer"
import {
  DEFAULT_MAILBOX_ALIAS,
  DEFAULT_SIGNATURE_PRESET,
  MAILBOX_ALIASES,
  SENDER_IDENTITIES,
  SIGNATURE_PRESETS,
  SIGNATURE_PRESET_LABELS,
  extractAttachmentMetadata,
  formatAttachmentSize,
  formatShortAlias,
  formatTicketId,
  isAllowedMailboxAlias,
  splitQuotedEmailBody,
  type AttachmentMetadata,
  type MailboxAlias,
  type SignaturePreset,
} from "@/lib/email-identities"
import { formatDateTimeSl, formatRelativeTimeSl } from "@/lib/sl-formatters"

interface PendingAttachment {
  id: string
  filename: string
  contentType: string
  sizeBytes: number
  contentBase64: string
}

const MAX_CLIENT_ATTACHMENT_BYTES = 10 * 1024 * 1024 // 10 MB

function buildAttachmentDownloadUrl(att: AttachmentMetadata): string | null {
  if (!att.objectKey) return null
  const params = new URLSearchParams({
    key: att.objectKey,
    filename: att.filename,
  })
  if (att.bucket) params.set("bucket", att.bucket)

  return `/api/ops/emails/attachments?${params.toString()}`
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener("load", () => {
      const result = typeof reader.result === "string" ? reader.result : ""
      const idx = result.indexOf(",")
      resolve(idx !== -1 ? result.slice(idx + 1) : result)
    })
    reader.addEventListener("error", () =>
      reject(new Error(`Branje datoteke "${file.name}" ni uspelo.`))
    )
    reader.readAsDataURL(file)
  })
}

export interface ContactThreadItem {
  id: string
  contact_id: string
  direction: "inbound" | "outbound"
  from_email: string
  to_email: string
  subject: string
  body_text: string
  body_html: string | null
  rfc_message_id: string | null
  in_reply_to: string | null
  provider_message_id: string | null
  actor: string | null
  attachments: unknown
  created_at: string
}

export interface ContactCrmItem {
  id: string
  category: string
  status: "new" | "in_progress" | "resolved" | "archived"
  full_name: string
  email: string
  phone: string | null
  company_name: string | null
  subject: string
  message: string
  ko_id: number | null
  parcel_number: string | null
  source_path: string | null
  assigned_to: string | null
  internal_notes: string | null
  replied_at: string | null
  received_on?: string | null
  unread_count?: number
  last_message_at?: string | null
  created_at: string
  updated_at: string
}

const CONTACT_STATUS_LABELS: Record<ContactCrmItem["status"], string> = {
  new: "Novo",
  in_progress: "V obdelavi",
  resolved: "Rešeno",
  archived: "Arhivirano",
}

const CONTACT_CATEGORY_LABELS: Record<string, string> = {
  splosno: "Splošno",
  narocilo: "Naročilo",
  b2b_ponudba: "B2B ponudba",
  custom_offer: "Ponudba po meri",
  podatki_opn: "Podatki / OPN",
  pravno_gdpr: "Pravno / GDPR",
  tehnicno: "Tehnično",
  predlog: "Predlog",
  direct_email: "Neposredna e-pošta",
}

function statusBadgeClass(status: ContactCrmItem["status"]): string {
  switch (status) {
    case "new":
      return "cp-badge cp-badge-warn"
    case "in_progress":
      return "cp-badge cp-badge-info"
    case "resolved":
      return "cp-badge cp-badge-ok"

    default:
      return "cp-badge"
  }
}

export function ContactsCrmPanel({
  onUnreadCountChange,
  initialContactId,
}: {
  onUnreadCountChange?: (count: number) => void
  initialContactId?: string | null
}) {
  const [contacts, setContacts] = useState<ContactCrmItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [thread, setThread] = useState<ContactThreadItem[]>([])
  const [threadLoading, setThreadLoading] = useState(false)

  // Filters
  const [mailboxFilter, setMailboxFilter] = useState<"all" | MailboxAlias>(
    "all"
  )
  const [statusFilter, setStatusFilter] = useState("all")
  const [categoryFilter, setCategoryFilter] = useState("all")
  const [search, setSearch] = useState("")

  // Selected contact metadata drafts
  const [statusDraft, setStatusDraft] =
    useState<ContactCrmItem["status"]>("new")
  const [notesDraft, setNotesDraft] = useState("")
  const [savingMeta, setSavingMeta] = useState(false)

  // Inline reply composer
  const [replyFrom, setReplyFrom] = useState<MailboxAlias>(
    DEFAULT_MAILBOX_ALIAS
  )
  const [replySignature, setReplySignature] = useState<SignaturePreset>(
    DEFAULT_SIGNATURE_PRESET
  )
  const [replySubject, setReplySubject] = useState("")
  const [replyBody, setReplyBody] = useState("")
  const [replyAttachments, setReplyAttachments] = useState<PendingAttachment[]>(
    []
  )
  const [sendingReply, setSendingReply] = useState<
    "resolved" | "in_progress" | null
  >(null)
  const [replyFeedback, setReplyFeedback] = useState<null | {
    tone: "ok" | "err"
    text: string
  }>(null)

  // Thread UX helpers
  const [expandedQuotes, setExpandedQuotes] = useState<Set<string>>(
    () => new Set()
  )
  const [quickActionBusy, setQuickActionBusy] = useState<
    "read" | "archive" | null
  >(null)
  const [copiedTicketId, setCopiedTicketId] = useState<string | null>(null)
  const threadScrollRef = useRef<HTMLDivElement | null>(null)

  const handleCopyTicketId = useCallback(async (ticketId: string) => {
    try {
      await navigator.clipboard.writeText(ticketId)
      setCopiedTicketId(ticketId)
      window.setTimeout(() => {
        setCopiedTicketId((prev) => (prev === ticketId ? null : prev))
      }, 1800)
    } catch {
      // Clipboard unavailable — ignore silently
    }
  }, [])

  // Compose drawer (+ Novo sporočilo)
  const [composeOpen, setComposeOpen] = useState(false)
  const [composeFrom, setComposeFrom] = useState<MailboxAlias>(
    DEFAULT_MAILBOX_ALIAS
  )
  const [composeSignature, setComposeSignature] = useState<SignaturePreset>(
    DEFAULT_SIGNATURE_PRESET
  )
  const [composeTo, setComposeTo] = useState("")
  const [composeToName, setComposeToName] = useState("")
  const [composeSubject, setComposeSubject] = useState("")
  const [composeBody, setComposeBody] = useState("")
  const [composeAttachments, setComposeAttachments] = useState<
    PendingAttachment[]
  >([])
  const [composing, setComposing] = useState(false)
  const [composeError, setComposeError] = useState<string | null>(null)

  const appendSelectedFiles = useCallback(
    async (
      files: FileList | null,
      target: "reply" | "compose"
    ): Promise<void> => {
      if (!files || files.length === 0) return
      const next: PendingAttachment[] = []
      for (const file of Array.from(files)) {
        if (file.size > MAX_CLIENT_ATTACHMENT_BYTES) {
          const msg = `Priloga "${file.name}" presega največjo dovoljeno velikost (10 MB).`
          if (target === "reply") {
            setReplyFeedback({ tone: "err", text: msg })
          } else {
            setComposeError(msg)
          }
          continue
        }
        try {
          const contentBase64 = await readFileAsBase64(file)
          next.push({
            id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            filename: file.name,
            contentType: file.type || "application/octet-stream",
            sizeBytes: file.size,
            contentBase64,
          })
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : "Branje priloge ni uspelo."
          if (target === "reply") {
            setReplyFeedback({ tone: "err", text: msg })
          } else {
            setComposeError(msg)
          }
        }
      }
      if (next.length === 0) return
      if (target === "reply") {
        setReplyAttachments((prev) => [...prev, ...next].slice(0, 10))
      } else {
        setComposeAttachments((prev) => [...prev, ...next].slice(0, 10))
      }
    },
    []
  )

  const syncSelectionDrafts = useCallback((item: ContactCrmItem) => {
    setStatusDraft(item.status)
    setNotesDraft(item.internal_notes ?? "")
    const candidateAlias = item.received_on?.trim().toLowerCase() ?? ""
    setReplyFrom(
      isAllowedMailboxAlias(candidateAlias)
        ? candidateAlias
        : DEFAULT_MAILBOX_ALIAS
    )
    setReplySubject(
      item.subject.toLowerCase().startsWith("re:")
        ? item.subject
        : `Re: ${item.subject}`
    )
    setReplyFeedback(null)
    setMetaError(null)
  }, [])

  const loadContacts = useCallback(
    async (opts?: {
      mailbox?: "all" | MailboxAlias
      status?: string
      category?: string
      q?: string
    }) => {
      setLoading(true)
      setLoadError(null)
      try {
        const params = new URLSearchParams()
        const mb = opts?.mailbox ?? mailboxFilter
        const st = opts?.status ?? statusFilter
        const cat = opts?.category ?? categoryFilter
        const qVal = opts?.q ?? search
        if (mb && mb !== "all") params.set("mailbox", mb)
        if (st && st !== "all") params.set("status", st)
        if (cat && cat !== "all") params.set("category", cat)
        if (qVal.trim()) params.set("q", qVal.trim())

        const res = await fetch(`/api/ops/contacts?${params.toString()}`, {
          cache: "no-store",
        })
        if (!res.ok) {
          setLoadError("Nalaganje sporočil ni uspelo.")

          return
        }
        const data = (await res.json()) as {
          contacts?: ContactCrmItem[]
          unreadCount?: number
        }
        const list = data.contacts ?? []
        setContacts(list)
        if (typeof data.unreadCount === "number") {
          onUnreadCountChange?.(data.unreadCount)
        }
        const existing = selectedId
          ? list.find((c) => c.id === selectedId)
          : undefined
        if (existing) {
          setStatusDraft(existing.status)
          setNotesDraft(existing.internal_notes ?? "")
        } else {
          const first = list[0]
          if (first) {
            setSelectedId(first.id)
            syncSelectionDrafts(first)
          } else {
            setSelectedId(null)
          }
        }
      } catch {
        setLoadError("Omrežna napaka pri nalaganju sporočil.")
      } finally {
        setLoading(false)
      }
    },
    [
      categoryFilter,
      mailboxFilter,
      onUnreadCountChange,
      search,
      selectedId,
      statusFilter,
      syncSelectionDrafts,
    ]
  )

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        // eslint-disable-next-line unicorn/no-declarations-before-early-exit -- active flag checked after await
        const res = await fetch("/api/ops/contacts", { cache: "no-store" })
        if (!active) return
        if (!res.ok) {
          setLoadError("Nalaganje sporočil ni uspelo.")

          return
        }
        const data = (await res.json()) as {
          contacts?: ContactCrmItem[]
          unreadCount?: number
        }
        const list = data.contacts ?? []
        setContacts(list)
        if (typeof data.unreadCount === "number") {
          onUnreadCountChange?.(data.unreadCount)
        }
        const target =
          (initialContactId
            ? list.find((c) => c.id === initialContactId)
            : undefined) ?? list[0]
        if (target) {
          if (initialContactId && target.id === initialContactId) {
            setMailboxFilter("all")
            setStatusFilter("all")
            setCategoryFilter("all")
            setSearch("")
          }
          setSelectedId(target.id)
          syncSelectionDrafts(target)
        } else {
          setSelectedId(null)
        }
      } catch {
        if (active) setLoadError("Omrežna napaka pri nalaganju sporočil.")
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialContactId])

  const loadThread = useCallback(async (contactId: string) => {
    setThreadLoading(true)
    try {
      const res = await fetch(`/api/ops/contacts/${contactId}/thread`, {
        cache: "no-store",
      })
      if (res.ok) {
        const data = (await res.json()) as { thread?: ContactThreadItem[] }
        setThread(data.thread ?? [])
      } else {
        setThread([])
      }
    } catch {
      setThread([])
    } finally {
      setThreadLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!selectedId) return
    let active = true
    const run = async () => {
      setThreadLoading(true)
      setThread([])
      try {
        // eslint-disable-next-line unicorn/no-declarations-before-early-exit -- active flag checked after await
        const res = await fetch(`/api/ops/contacts/${selectedId}/thread`, {
          cache: "no-store",
        })
        if (!active) return
        if (!res.ok) {
          setThread([])

          return
        }
        const data = (await res.json()) as { thread?: ContactThreadItem[] }
        setThread(data.thread ?? [])
      } catch {
        if (active) setThread([])
      } finally {
        if (active) setThreadLoading(false)
      }
    }
    void run()

    return () => {
      active = false
    }
  }, [selectedId])

  useEffect(() => {
    if (threadLoading) return
    const el = threadScrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" })
  }, [selectedId, thread.length, threadLoading])

  const activeContact = contacts.find((c) => c.id === selectedId) ?? null
  const isAnonymousSuggestion =
    activeContact?.email.trim().toLowerCase() === "predlog@geopodatki.si"

  async function handleQuickAction(action: "read" | "archive") {
    if (!activeContact) return
    setQuickActionBusy(action)
    setMetaError(null)
    try {
      const payload =
        action === "read"
          ? { id: activeContact.id, markRead: true }
          : { id: activeContact.id, status: "archived", markRead: true }
      const res = await fetch("/api/ops/contacts", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        setMetaError(
          action === "read"
            ? "Označevanje kot prebrano ni uspelo."
            : "Arhiviranje sporočila ni uspelo."
        )

        return
      }
      await loadContacts()
    } catch {
      setMetaError("Omrežna napaka pri posodobitvi sporočila.")
    } finally {
      setQuickActionBusy(null)
    }
  }

  async function handleSaveMeta(markReplied = false) {
    if (!activeContact) return
    setSavingMeta(true)
    setMetaError(null)
    try {
      const res = await fetch("/api/ops/contacts", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: activeContact.id,
          status: statusDraft,
          internalNotes: notesDraft,
          markReplied,
        }),
      })
      if (!res.ok) {
        setMetaError("Shranjevanje statusa in opomb ni uspelo.")

        return
      }
      await loadContacts()
    } catch {
      setMetaError("Omrežna napaka pri shranjevanju statusa in opomb.")
    } finally {
      setSavingMeta(false)
    }
  }

  async function handleSendReply(nextStatus: "resolved" | "in_progress") {
    if (!activeContact) return
    if (!replySubject.trim() || !replyBody.trim()) {
      setReplyFeedback({
        tone: "err",
        text: "Vnesite zadevo in vsebino odgovora.",
      })

      return
    }

    setSendingReply(nextStatus)
    setReplyFeedback(null)
    try {
      const res = await fetch("/api/ops/contacts/reply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contactId: activeContact.id,
          fromEmail: replyFrom,
          signature: replySignature,
          subject: replySubject.trim(),
          body: replyBody.trim(),
          nextStatus,
          ...(replyAttachments.length > 0
            ? {
                attachments: replyAttachments.map((a) => ({
                  filename: a.filename,
                  contentType: a.contentType,
                  contentBase64: a.contentBase64,
                })),
              }
            : undefined),
        }),
      })
      let data: { error?: string; emailSent?: boolean } = {}
      try {
        data = (await res.json()) as { error?: string; emailSent?: boolean }
      } catch {
        data = {}
      }
      if (!res.ok) {
        setReplyFeedback({
          tone: "err",
          text: data.error ?? "Pošiljanje odgovora ni uspelo.",
        })

        return
      }
      setReplyBody("")
      setReplyAttachments([])
      setReplyFeedback({
        tone: "ok",
        text:
          nextStatus === "resolved"
            ? `Odgovor poslan prek ${replyFrom} · označeno kot rešeno.`
            : `Odgovor poslan prek ${replyFrom} · čaka na odgovor stranke.`,
      })
      await Promise.all([loadContacts(), loadThread(activeContact.id)])
    } catch {
      setReplyFeedback({
        tone: "err",
        text: "Omrežna napaka pri pošiljanju odgovora.",
      })
    } finally {
      setSendingReply(null)
    }
  }

  async function handleComposeSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!composeTo.trim() || !composeSubject.trim() || !composeBody.trim()) {
      setComposeError("Izpolnite prejemnika, zadevo in vsebino.")

      return
    }
    setComposing(true)
    setComposeError(null)
    try {
      const res = await fetch("/api/ops/emails/compose", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fromEmail: composeFrom,
          signature: composeSignature,
          toEmail: composeTo.trim(),
          toName: composeToName.trim() || undefined,
          subject: composeSubject.trim(),
          body: composeBody.trim(),
          ...(composeAttachments.length > 0
            ? {
                attachments: composeAttachments.map((a) => ({
                  filename: a.filename,
                  contentType: a.contentType,
                  contentBase64: a.contentBase64,
                })),
              }
            : undefined),
        }),
      })
      let data: { error?: string; contact?: ContactCrmItem } = {}
      try {
        data = (await res.json()) as {
          error?: string
          contact?: ContactCrmItem
        }
      } catch {
        data = {}
      }
      if (!res.ok) {
        setComposeError(data.error ?? "Pošiljanje sporočila ni uspelo.")

        return
      }
      setComposeOpen(false)
      setComposeTo("")
      setComposeToName("")
      setComposeSubject("")
      setComposeBody("")
      setComposeAttachments([])
      await loadContacts({ mailbox: "all", status: "all", category: "all" })
      if (data.contact?.id) {
        setSelectedId(data.contact.id)
        syncSelectionDrafts(data.contact)
      }
    } catch {
      setComposeError("Omrežna napaka pri pošiljanju sporočila.")
    } finally {
      setComposing(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--cp-text)]">
            Sporočila (CRM)
          </h1>
          <p className="mt-1 text-sm text-[var(--cp-text-muted)]">
            Dvosmerni nabiralnik za podpora@, info@ in racuni@geopodatki.si s
            celotnimi pogovornimi nitmi.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadContacts()}
            className="cp-btn cp-btn-secondary"
          >
            {loading ? "Osvežujem..." : "Osveži"}
          </button>
          <button
            type="button"
            onClick={() => {
              setComposeError(null)
              setComposeOpen(true)
            }}
            className="cp-btn cp-btn-primary"
          >
            + Novo sporočilo
          </button>
        </div>
      </div>

      {/* Mailbox Filter Chips */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["all", "Vsi nabiralniki"],
            ["podpora@geopodatki.si", "podpora@"],
            ["info@geopodatki.si", "info@"],
            ["racuni@geopodatki.si", "racuni@"],
          ] as const
        ).map(([val, label]) => {
          const active = mailboxFilter === val

          return (
            <button
              key={val}
              type="button"
              onClick={() => {
                setMailboxFilter(val)
                void loadContacts({ mailbox: val })
              }}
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

      {/* Search + Status + Category Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={statusFilter}
          aria-label="Filter statusa"
          onChange={(e) => {
            const v = e.target.value
            setStatusFilter(v)
            void loadContacts({ status: v })
          }}
          className="cp-input"
        >
          <option value="all">Vsi statusi</option>
          <option value="new">Novo</option>
          <option value="in_progress">V obdelavi</option>
          <option value="resolved">Rešeno</option>
          <option value="archived">Arhivirano</option>
        </select>

        <select
          value={categoryFilter}
          aria-label="Filter kategorije"
          onChange={(e) => {
            const v = e.target.value
            setCategoryFilter(v)
            void loadContacts({ category: v })
          }}
          className="cp-input"
        >
          <option value="all">Vse kategorije</option>
          <option value="direct_email">Neposredna e-pošta</option>
          <option value="splosno">Splošno</option>
          <option value="narocilo">Naročilo</option>
          <option value="b2b_ponudba">B2B ponudba</option>
          <option value="custom_offer">Ponudba po meri (B2B/B2G)</option>
          <option value="podatki_opn">Podatki / OPN</option>
          <option value="pravno_gdpr">Pravno / GDPR</option>
          <option value="tehnicno">Tehnično</option>
          <option value="predlog">Predlogi</option>
        </select>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void loadContacts()
          }}
          placeholder="Išči po imenu, e-naslovu ali zadevi..."
          aria-label="Išči sporočila"
          className="cp-input min-w-[220px] flex-1"
        />
      </div>

      {loadError ? (
        <p
          role="alert"
          className="rounded-lg border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] px-4 py-2.5 text-xs font-medium text-[var(--cp-err)]"
        >
          {loadError}
        </p>
      ) : null}

      {/* Two-column Inbox + Thread View */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left List */}
        <div className="space-y-2 lg:col-span-5 xl:col-span-4">
          <div className="max-h-[calc(100vh-18rem)] space-y-2 overflow-y-auto pr-1">
            {loading && contacts.length === 0 ? (
              <div className="cp-card p-6 text-center text-sm text-[var(--cp-text-muted)]">
                Nalagam sporočila...
              </div>
            ) : contacts.length === 0 ? (
              <div className="cp-card p-6 text-center text-sm text-[var(--cp-text-muted)]">
                Ni sporočil za izbrani filter.
              </div>
            ) : (
              contacts.map((c) => {
                const isSelected = c.id === selectedId
                const isUnread =
                  c.status !== "archived" &&
                  ((c.unread_count ?? 0) > 0 || c.status === "new")
                const ts = c.last_message_at ?? c.created_at

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id)
                      syncSelectionDrafts(c)
                    }}
                    className={`w-full rounded-xl border p-4 text-left transition ${
                      isSelected
                        ? "border-[var(--cp-accent)] bg-[var(--cp-surface-2)] shadow-[var(--cp-shadow-sm)]"
                        : isUnread
                          ? "border-l-4 border-[var(--cp-accent-border)] border-l-[var(--cp-accent)] bg-[var(--cp-surface-2)] hover:border-[var(--cp-accent)] hover:bg-[var(--cp-surface-hover)]"
                          : "border-[var(--cp-border)] bg-[var(--cp-surface)] hover:border-[var(--cp-border-strong)] hover:bg-[var(--cp-surface-hover)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {isUnread ? (
                          <span
                            aria-label="Neprebrano"
                            className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--cp-accent)] ring-2 ring-[var(--cp-accent-soft)]"
                          />
                        ) : null}
                        <span
                          className={`truncate text-sm ${
                            isUnread
                              ? "font-bold text-[var(--cp-text)]"
                              : "font-semibold text-[var(--cp-text-secondary)]"
                          }`}
                        >
                          {c.full_name}
                        </span>
                      </div>
                      <span className={statusBadgeClass(c.status)}>
                        {CONTACT_STATUS_LABELS[c.status]}
                      </span>
                    </div>

                    <p
                      className={`mt-1.5 truncate text-[14px] ${
                        isUnread
                          ? "font-semibold text-[var(--cp-text)]"
                          : "font-medium text-[var(--cp-text-secondary)]"
                      }`}
                    >
                      {c.subject}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--cp-text-muted)]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--cp-text-secondary)]">
                          {formatShortAlias(c.received_on)}
                        </span>
                        <span className="rounded-md border border-[var(--cp-border)] px-2 py-0.5 text-[11px]">
                          {CONTACT_CATEGORY_LABELS[c.category] ?? c.category}
                        </span>
                      </div>
                      <span className="cp-num text-[11px] whitespace-nowrap">
                        {formatDateTimeSl(ts)}
                      </span>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Right Thread + Inline Reply */}
        <div className="lg:col-span-7 xl:col-span-8">
          {activeContact ? (
            <div className="cp-card flex flex-col overflow-hidden">
              {/* Thread Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-6 py-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-[var(--cp-text)]">
                      {activeContact.subject}
                    </h2>
                    <span className={statusBadgeClass(activeContact.status)}>
                      {CONTACT_STATUS_LABELS[activeContact.status]}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyTicketId(
                          formatTicketId(activeContact.id)
                        )
                      }
                      title="Kopiraj oznako zahtevka"
                      className="rounded-md border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--cp-text-secondary)] transition hover:border-[var(--cp-accent-border)] hover:text-[var(--cp-text)]"
                    >
                      {copiedTicketId === formatTicketId(activeContact.id)
                        ? "Kopirano"
                        : formatTicketId(activeContact.id)}
                    </button>
                  </div>
                  <p className="text-sm text-[var(--cp-text-secondary)]">
                    {activeContact.full_name.trim() || activeContact.email}
                    {activeContact.full_name.trim() &&
                    activeContact.full_name.trim().toLowerCase() !==
                      activeContact.email.trim().toLowerCase() ? (
                      <>
                        {" "}
                        <span className="font-mono text-xs text-[var(--cp-text-muted)]">
                          &lt;{activeContact.email}&gt;
                        </span>
                      </>
                    ) : null}
                    {activeContact.company_name
                      ? ` · ${activeContact.company_name}`
                      : ""}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-[var(--cp-text-muted)]">
                    <span>
                      Nabiralnik:{" "}
                      <strong className="font-mono text-[var(--cp-text-secondary)]">
                        {activeContact.received_on ?? DEFAULT_MAILBOX_ALIAS}
                      </strong>
                    </span>
                    <span>·</span>
                    <span>
                      {CONTACT_CATEGORY_LABELS[activeContact.category] ??
                        activeContact.category}
                    </span>
                    {activeContact.ko_id && activeContact.parcel_number ? (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[var(--cp-accent)]">
                          k.o. {activeContact.ko_id} /{" "}
                          {activeContact.parcel_number}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {(activeContact.unread_count ?? 0) > 0 ? (
                    <button
                      type="button"
                      disabled={quickActionBusy !== null}
                      onClick={() => void handleQuickAction("read")}
                      className="cp-btn cp-btn-secondary !px-3 !py-1.5 !text-xs"
                    >
                      {quickActionBusy === "read"
                        ? "Označujem..."
                        : "Označi prebrano"}
                    </button>
                  ) : null}
                  {activeContact.status !== "archived" ? (
                    <button
                      type="button"
                      disabled={quickActionBusy !== null}
                      onClick={() => void handleQuickAction("archive")}
                      className="cp-btn cp-btn-secondary !px-3 !py-1.5 !text-xs"
                    >
                      {quickActionBusy === "archive"
                        ? "Arhiviram..."
                        : "Arhiviraj"}
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Chronological Messages */}
              <div
                ref={threadScrollRef}
                className="max-h-[40vh] min-h-[180px] space-y-4 overflow-y-auto px-6 py-5 pr-1"
              >
                {threadLoading ? (
                  <p className="text-sm text-[var(--cp-text-muted)]">
                    Nalagam nit pogovora...
                  </p>
                ) : thread.length > 0 ? (
                  thread.map((msg) => {
                    const isOutbound = msg.direction === "outbound"
                    const rel = formatRelativeTimeSl(msg.created_at)
                    const parsed = isOutbound
                      ? { main: msg.body_text, quoted: null }
                      : splitQuotedEmailBody(msg.body_text)
                    const isQuoteOpen = expandedQuotes.has(msg.id)
                    const attachments = extractAttachmentMetadata(
                      msg.attachments
                    )

                    return (
                      <div
                        key={msg.id}
                        className={`rounded-xl border p-4 ${
                          isOutbound
                            ? "ml-6 border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)]"
                            : "mr-6 border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)]"
                        }`}
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`font-semibold ${
                                isOutbound
                                  ? "text-[var(--cp-accent)]"
                                  : "text-[var(--cp-text)]"
                              }`}
                            >
                              {isOutbound
                                ? "Odgovor (Geopodatki.si)"
                                : "Stranka"}
                            </span>
                            <span className="font-mono text-[var(--cp-text-muted)]">
                              {msg.from_email} → {msg.to_email}
                            </span>
                          </div>
                          <span className="cp-num text-[var(--cp-text-muted)]">
                            {formatDateTimeSl(msg.created_at)}
                            {rel ? ` (${rel})` : ""}
                          </span>
                        </div>
                        <p className="text-[14px] leading-relaxed whitespace-pre-wrap text-[var(--cp-text)]">
                          {parsed.main}
                        </p>
                        {attachments.length > 0 ? (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {attachments.map((att, idx) => {
                              const sizeLabel = formatAttachmentSize(
                                att.sizeBytes
                              )
                              const downloadUrl =
                                buildAttachmentDownloadUrl(att)

                              if (downloadUrl) {
                                return (
                                  <a
                                    key={`${att.objectKey}-${idx}`}
                                    href={downloadUrl}
                                    title={
                                      att.contentType
                                        ? `Prenesi ${att.filename} (${att.contentType})`
                                        : `Prenesi ${att.filename}`
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] px-2 py-0.5 font-mono text-[11px] text-[var(--cp-accent)] transition hover:opacity-90"
                                  >
                                    <span className="max-w-[200px] truncate text-[var(--cp-text)]">
                                      {att.filename}
                                    </span>
                                    {sizeLabel ? (
                                      <span className="text-[var(--cp-text-muted)]">
                                        {sizeLabel}
                                      </span>
                                    ) : null}
                                    <span className="font-semibold">↓</span>
                                  </a>
                                )
                              }

                              return (
                                <span
                                  key={`${att.filename}-${idx}`}
                                  title="Metapodatki priloge (brez shranjene vsebine)"
                                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--cp-text-secondary)]"
                                >
                                  <span className="max-w-[200px] truncate text-[var(--cp-text)]">
                                    {att.filename}
                                  </span>
                                  {sizeLabel ? (
                                    <span className="text-[var(--cp-text-muted)]">
                                      {sizeLabel}
                                    </span>
                                  ) : null}
                                </span>
                              )
                            })}
                          </div>
                        ) : null}
                        {parsed.quoted ? (
                          <div className="mt-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedQuotes((prev) => {
                                  const next = new Set(prev)
                                  if (next.has(msg.id)) {
                                    next.delete(msg.id)
                                  } else {
                                    next.add(msg.id)
                                  }

                                  return next
                                })
                              }
                              className="rounded-md border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] px-2.5 py-1 text-xs font-medium text-[var(--cp-text-secondary)] transition hover:bg-[var(--cp-surface-hover)] hover:text-[var(--cp-text)]"
                            >
                              {isQuoteOpen
                                ? "Skrij citirano sporočilo"
                                : "⋯ Prikaži citirano sporočilo"}
                            </button>
                            {isQuoteOpen ? (
                              <pre className="mt-2 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-surface)] p-3 font-sans text-xs leading-relaxed whitespace-pre-wrap text-[var(--cp-text-muted)]">
                                {parsed.quoted}
                              </pre>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    )
                  })
                ) : (
                  /* Pre-0025 legacy fallback: render initial contact_message body */
                  <div className="rounded-xl border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--cp-text)]">
                        {activeContact.full_name} ({activeContact.email})
                      </span>
                      <span className="cp-num text-[var(--cp-text-muted)]">
                        {formatDateTimeSl(activeContact.created_at)}
                      </span>
                    </div>
                    <p className="text-[14px] leading-relaxed whitespace-pre-wrap text-[var(--cp-text)]">
                      {activeContact.message}
                    </p>
                  </div>
                )}
              </div>

              {/* Inline Reply Composer */}
              <div className="space-y-3 border-t border-[var(--cp-border)] bg-[var(--cp-surface-2)] px-6 py-5">
                {isAnonymousSuggestion ? (
                  <p
                    role="status"
                    className="rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--cp-text-secondary)]"
                  >
                    Anonimni predlog brez e-naslova — odgovor po e-pošti ni
                    mogoč.
                  </p>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="crm-reply-from"
                      className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
                    >
                      Od (pošiljatelj)
                    </label>
                    <select
                      id="crm-reply-from"
                      disabled={isAnonymousSuggestion}
                      value={replyFrom}
                      onChange={(e) =>
                        setReplyFrom(e.target.value as MailboxAlias)
                      }
                      className="cp-input w-full disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {MAILBOX_ALIASES.map((alias) => (
                        <option key={alias} value={alias}>
                          {SENDER_IDENTITIES[alias].displayName} ({alias})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="crm-reply-signature"
                      className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
                    >
                      Podpis
                    </label>
                    <select
                      id="crm-reply-signature"
                      disabled={isAnonymousSuggestion}
                      value={replySignature}
                      onChange={(e) =>
                        setReplySignature(e.target.value as SignaturePreset)
                      }
                      className="cp-input w-full disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {SIGNATURE_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {SIGNATURE_PRESET_LABELS[preset]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="crm-reply-subject"
                    className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
                  >
                    Zadeva
                  </label>
                  <input
                    id="crm-reply-subject"
                    type="text"
                    disabled={isAnonymousSuggestion}
                    value={replySubject}
                    onChange={(e) => setReplySubject(e.target.value)}
                    className="cp-input w-full disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>

                <div>
                  <label
                    htmlFor="crm-reply-body"
                    className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
                  >
                    Odgovor za {activeContact.email}
                  </label>
                  <textarea
                    id="crm-reply-body"
                    rows={5}
                    disabled={isAnonymousSuggestion}
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    placeholder="Napišite odgovor stranki..."
                    className="w-full rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface)] p-3 text-[14px] leading-relaxed text-[var(--cp-text)] placeholder:text-[var(--cp-text-muted)] focus:border-[var(--cp-accent)] focus:ring-2 focus:ring-[var(--cp-accent-soft)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      htmlFor="crm-reply-attachments"
                      className="cp-btn-sm cp-btn-secondary cursor-pointer"
                    >
                      + Priloži datoteko
                      <input
                        id="crm-reply-attachments"
                        type="file"
                        multiple
                        disabled={isAnonymousSuggestion}
                        onChange={(e) => {
                          void appendSelectedFiles(e.target.files, "reply")
                          e.target.value = ""
                        }}
                        className="sr-only"
                      />
                    </label>
                    <span className="text-[11px] text-[var(--cp-text-muted)]">
                      PDF, PNG, JPEG, WebP, CSV, TXT, DOCX, XLSX, ZIP, DXF, GPKG
                      (največ 10 MB)
                    </span>
                  </div>
                  {replyAttachments.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {replyAttachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] px-2 py-0.5 font-mono text-[11px] text-[var(--cp-text)]"
                        >
                          <span className="max-w-[180px] truncate">
                            {att.filename}
                          </span>
                          <span className="text-[var(--cp-text-muted)]">
                            {formatAttachmentSize(att.sizeBytes)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setReplyAttachments((prev) =>
                                prev.filter((item) => item.id !== att.id)
                              )
                            }
                            aria-label={`Odstrani ${att.filename}`}
                            className="ml-0.5 text-[var(--cp-err)] hover:opacity-75"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                {replyFeedback ? (
                  <p
                    role="status"
                    className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                      replyFeedback.tone === "ok"
                        ? "border-[var(--cp-ok-border)] bg-[var(--cp-ok-soft)] text-[var(--cp-ok)]"
                        : "border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] text-[var(--cp-err)]"
                    }`}
                  >
                    {replyFeedback.text}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={isAnonymousSuggestion || sendingReply !== null}
                    onClick={() => void handleSendReply("in_progress")}
                    className="cp-btn cp-btn-primary"
                  >
                    {sendingReply === "in_progress"
                      ? "Pošiljam..."
                      : "Pošlji (čaka na odgovor)"}
                  </button>
                  <button
                    type="button"
                    disabled={isAnonymousSuggestion || sendingReply !== null}
                    onClick={() => void handleSendReply("resolved")}
                    className="cp-btn cp-btn-success"
                  >
                    {sendingReply === "resolved"
                      ? "Pošiljam..."
                      : "Pošlji in zaključi"}
                  </button>
                </div>
              </div>

              {/* Status & Internal Notes */}
              <div className="space-y-3 border-t border-[var(--cp-border)] px-6 py-4">
                {metaError ? (
                  <p
                    role="alert"
                    className="rounded-lg border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] px-3 py-2 text-xs font-medium text-[var(--cp-err)]"
                  >
                    {metaError}
                  </p>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="crm-status-draft"
                      className="mb-1 block text-xs font-semibold text-[var(--cp-text-muted)]"
                    >
                      Status obdelave
                    </label>
                    <select
                      id="crm-status-draft"
                      value={statusDraft}
                      onChange={(e) =>
                        setStatusDraft(
                          e.target.value as ContactCrmItem["status"]
                        )
                      }
                      className="cp-input w-full"
                    >
                      <option value="new">Novo</option>
                      <option value="in_progress">V obdelavi</option>
                      <option value="resolved">Rešeno</option>
                      <option value="archived">Arhivirano</option>
                    </select>
                  </div>
                  <div className="flex items-end justify-end sm:col-span-2">
                    <button
                      type="button"
                      disabled={savingMeta}
                      onClick={() => void handleSaveMeta(false)}
                      className="cp-btn cp-btn-secondary"
                    >
                      {savingMeta ? "Shranjujem..." : "Shrani status in opombe"}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="crm-internal-notes"
                    className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--cp-text-muted)]"
                  >
                    <span>Interne opombe operaterja</span>
                    {activeContact.replied_at ? (
                      <span className="cp-num font-normal">
                        Zadnji odgovor:{" "}
                        {formatDateTimeSl(activeContact.replied_at)}
                      </span>
                    ) : null}
                  </label>
                  <textarea
                    id="crm-internal-notes"
                    rows={2}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Interni zapis obdelave..."
                    className="w-full rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-2.5 text-xs text-[var(--cp-text)] placeholder:text-[var(--cp-text-muted)] focus:border-[var(--cp-accent)] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="cp-card flex min-h-[280px] items-center justify-center p-8 text-sm text-[var(--cp-text-muted)]">
              Izberite sporočilo na levi strani za ogled celotne niti in
              odgovor.
            </div>
          )}
        </div>
      </div>

      {/* Compose Drawer (+ Novo sporočilo) */}
      <Drawer
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title="Novo sporočilo"
        subtitle="Pošljite neposredno e-pošto iz izbranega nabiralnika Geopodatki.si. Odgovori se samodejno povežejo v nit."
        widthClass="max-w-xl"
      >
        <form onSubmit={handleComposeSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="compose-from"
                className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
              >
                Od (pošiljatelj)
              </label>
              <select
                id="compose-from"
                value={composeFrom}
                onChange={(e) => setComposeFrom(e.target.value as MailboxAlias)}
                className="cp-input w-full"
              >
                {MAILBOX_ALIASES.map((alias) => (
                  <option key={alias} value={alias}>
                    {SENDER_IDENTITIES[alias].displayName} ({alias})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="compose-signature"
                className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
              >
                Podpis
              </label>
              <select
                id="compose-signature"
                value={composeSignature}
                onChange={(e) =>
                  setComposeSignature(e.target.value as SignaturePreset)
                }
                className="cp-input w-full"
              >
                {SIGNATURE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {SIGNATURE_PRESET_LABELS[preset]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="compose-to"
                className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
              >
                Prejemnik (e-pošta) *
              </label>
              <input
                id="compose-to"
                type="email"
                required
                value={composeTo}
                onChange={(e) => setComposeTo(e.target.value)}
                placeholder="stranka@podjetje.si"
                className="cp-input w-full"
              />
            </div>
            <div>
              <label
                htmlFor="compose-to-name"
                className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
              >
                Ime prejemnika
              </label>
              <input
                id="compose-to-name"
                type="text"
                value={composeToName}
                onChange={(e) => setComposeToName(e.target.value)}
                placeholder="Opcijsko"
                className="cp-input w-full"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="compose-subject"
              className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
            >
              Zadeva *
            </label>
            <input
              id="compose-subject"
              type="text"
              required
              value={composeSubject}
              onChange={(e) => setComposeSubject(e.target.value)}
              placeholder="Zadeva sporočila"
              className="cp-input w-full"
            />
          </div>

          <div>
            <label
              htmlFor="compose-body"
              className="mb-1 block text-xs font-semibold text-[var(--cp-text-secondary)]"
            >
              Sporočilo *
            </label>
            <textarea
              id="compose-body"
              rows={8}
              required
              value={composeBody}
              onChange={(e) => setComposeBody(e.target.value)}
              placeholder="Vpišite vsebino sporočila..."
              className="w-full rounded-lg border border-[var(--cp-border-strong)] bg-[var(--cp-surface-2)] p-3 text-[14px] leading-relaxed text-[var(--cp-text)] placeholder:text-[var(--cp-text-muted)] focus:border-[var(--cp-accent)] focus:ring-2 focus:ring-[var(--cp-accent-soft)] focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="compose-attachments"
                className="cp-btn-sm cp-btn-secondary cursor-pointer"
              >
                + Priloži datoteko
                <input
                  id="compose-attachments"
                  type="file"
                  multiple
                  onChange={(e) => {
                    void appendSelectedFiles(e.target.files, "compose")
                    e.target.value = ""
                  }}
                  className="sr-only"
                />
              </label>
              <span className="text-[11px] text-[var(--cp-text-muted)]">
                Največ 10 MB na datoteko (SVG/HTML blokirani)
              </span>
            </div>
            {composeAttachments.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {composeAttachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--cp-accent-border)] bg-[var(--cp-accent-soft)] px-2 py-0.5 font-mono text-[11px] text-[var(--cp-text)]"
                  >
                    <span className="max-w-[180px] truncate">
                      {att.filename}
                    </span>
                    <span className="text-[var(--cp-text-muted)]">
                      {formatAttachmentSize(att.sizeBytes)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setComposeAttachments((prev) =>
                          prev.filter((item) => item.id !== att.id)
                        )
                      }
                      aria-label={`Odstrani ${att.filename}`}
                      className="ml-0.5 text-[var(--cp-err)] hover:opacity-75"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          {composeError ? (
            <p className="rounded-lg border border-[var(--cp-err-border)] bg-[var(--cp-err-soft)] px-3 py-2 text-xs font-medium text-[var(--cp-err)]">
              {composeError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setComposeOpen(false)}
              className="cp-btn cp-btn-secondary"
            >
              Prekliči
            </button>
            <button
              type="submit"
              disabled={composing}
              className="cp-btn cp-btn-primary"
            >
              {composing ? "Pošiljam..." : "Pošlji sporočilo"}
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  )
}
