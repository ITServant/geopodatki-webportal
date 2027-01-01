"use client"

import { useEffect } from "react"

export interface ToastMessage {
  id: number
  tone: "ok" | "err"
  text: string
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null
  onDismiss: () => void
}) {
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(onDismiss, 5000)

    return () => clearTimeout(timer)
  }, [toast, onDismiss])

  if (!toast) return null

  return (
    <div
      role={toast.tone === "err" ? "alert" : "status"}
      className={`fixed right-5 bottom-5 z-50 flex max-w-md items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-[var(--cp-shadow-lg)] ${
        toast.tone === "ok"
          ? "border-[var(--cp-ok-border)] bg-[var(--cp-surface)] text-[var(--cp-ok)]"
          : "border-[var(--cp-err-border)] bg-[var(--cp-surface)] text-[var(--cp-err)]"
      }`}
    >
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
          toast.tone === "ok" ? "bg-[var(--cp-ok)]" : "bg-[var(--cp-err)]"
        }`}
      />
      <span className="flex-1 text-[var(--cp-text)]">{toast.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Zapri obvestilo"
        className="text-xs text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]"
      >
        ✕
      </button>
    </div>
  )
}
