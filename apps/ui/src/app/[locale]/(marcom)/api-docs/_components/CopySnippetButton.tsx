"use client"

import { Check, Copy } from "lucide-react"
import { useState } from "react"

export function CopySnippetButton({
  text,
  label = "Kopiraj",
}: {
  readonly text: string
  readonly label?: string
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => {
        setCopied(false)
      }, 1800)
    } catch {
      // ignore clipboard restrictions
    }
  }

  return (
    <button
      type="button"
      onClick={() => {
        void handleCopy()
      }}
      className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2.5 py-1 text-xs font-medium text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
    >
      {copied ? (
        <>
          <Check
            className="h-3.5 w-3.5 text-[var(--gp-status-ok)]"
            aria-hidden="true"
          />
          Kopirano
        </>
      ) : (
        <>
          <Copy
            className="h-3.5 w-3.5 text-[var(--gp-ink-muted)]"
            aria-hidden="true"
          />
          {label}
        </>
      )}
    </button>
  )
}
