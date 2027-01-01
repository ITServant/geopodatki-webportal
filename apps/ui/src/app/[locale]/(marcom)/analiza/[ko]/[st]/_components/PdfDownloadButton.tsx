"use client"

import { FileDown, Loader2 } from "lucide-react"
import { useCallback, useState } from "react"

import { captureUmamiException, trackUmamiEvent } from "@/lib/analytics"

interface PdfDownloadButtonProps {
  href: string
  label: string
  source?: "analiza" | "racun"
  className?: string
  iconClassName?: string
}

const MAX_POLL_ATTEMPTS = 40
const DEFAULT_RETRY_AFTER_MS = 3000

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 10_000)
}

async function safeReadJson<T>(res: Response): Promise<Partial<T>> {
  try {
    return (await res.json()) as Partial<T>
  } catch {
    return {}
  }
}

function extractFilename(
  contentDisposition: string | null,
  fallback: string
): string {
  if (!contentDisposition) return fallback
  const match = /filename="?([^";]+)"?/i.exec(contentDisposition)

  return match?.[1]?.trim() || fallback
}

export function PdfDownloadButton({
  href,
  label,
  source = "analiza",
  className,
  iconClassName = "h-4 w-4",
}: PdfDownloadButtonProps) {
  const [pending, setPending] = useState(false)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleClick = useCallback(async () => {
    if (pending) return
    setPending(true)
    setErrorMsg(null)
    setStatusNote(null)

    try {
      const res = await fetch(href, {
        method: "GET",
        credentials: "same-origin",
        headers: {
          Accept: "application/pdf, application/json",
        },
      })

      if (res.ok && res.status === 200) {
        const blob = await res.blob()
        const filename = extractFilename(
          res.headers.get("content-disposition"),
          "porocilo.pdf"
        )
        triggerBlobDownload(blob, filename)
        trackUmamiEvent("paid_report_download", { source, type: "pdf" })
        setPending(false)
        setStatusNote(null)

        return
      }

      if (res.status === 202) {
        const locationHeader = res.headers.get("location")
        const retryHeader = Number(res.headers.get("retry-after") ?? "3")
        const baseDelayMs =
          Number.isFinite(retryHeader) && retryHeader > 0
            ? Math.min(retryHeader * 1000, 10_000)
            : DEFAULT_RETRY_AFTER_MS

        const body = await safeReadJson<{
          statusUrl?: string
          payloadKey?: string
        }>(res)
        const statusUrl = locationHeader || body.statusUrl
        if (!statusUrl) {
          throw new Error("Manjka naslov za preverjanje priprave PDF poročila.")
        }

        setStatusNote("Pripravljam poročilo PDF …")

        for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
          await sleep(baseDelayMs)
          const pollRes = await fetch(statusUrl, {
            method: "GET",
            credentials: "same-origin",
            headers: { Accept: "application/json" },
          })

          if (pollRes.status === 200) {
            const pdfRes = await fetch(href, {
              method: "GET",
              credentials: "same-origin",
              headers: { Accept: "application/pdf, application/json" },
            })
            if (pdfRes.ok && pdfRes.status === 200) {
              const blob = await pdfRes.blob()
              const filename = extractFilename(
                pdfRes.headers.get("content-disposition"),
                "porocilo.pdf"
              )
              triggerBlobDownload(blob, filename)
              trackUmamiEvent("paid_report_download", { source, type: "pdf" })
              setPending(false)
              setStatusNote(null)

              return
            }
          }

          if (pollRes.status !== 202 && !pollRes.ok) {
            throw new Error(
              "Priprava poročila PDF trenutno ni uspela. Poskusite znova."
            )
          }
        }

        throw new Error(
          "Priprava poročila traja dlje kot običajno. Prosimo, poskusite znova čez nekaj trenutkov."
        )
      }

      const errBody = await safeReadJson<{ error?: string }>(res)
      throw new Error(errBody.error || "Prenos poročila PDF trenutno ni mogoč.")
    } catch (err) {
      const reason =
        err instanceof Error ? err.message.slice(0, 64) : "download_failed"
      trackUmamiEvent("paid_report_download_error", { reason })
      captureUmamiException(err, "pdf_download")
      setErrorMsg(
        err instanceof Error ? err.message : "Napaka pri prenosu PDF."
      )
    } finally {
      setPending(false)
      setStatusNote(null)
    }
  }, [href, pending, source])

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => {
          void handleClick()
        }}
        disabled={pending}
        className={className}
      >
        {pending ? (
          <Loader2
            className={`${iconClassName} animate-spin`}
            aria-hidden="true"
          />
        ) : (
          <FileDown className={iconClassName} aria-hidden="true" />
        )}
        <span>{statusNote ?? label}</span>
      </button>
      {errorMsg ? (
        <span className="text-[11px] text-[var(--gp-status-err)]">
          {errorMsg}
        </span>
      ) : null}
    </div>
  )
}
