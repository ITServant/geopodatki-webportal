"use client"

import { Download, Share, Smartphone } from "lucide-react"
import { useEffect, useState, useSyncExternalStore } from "react"

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

export interface PwaInstallActionLabels {
  readonly compactLabel?: string
  readonly compactTitle?: string
  readonly eyebrow?: string
  readonly title?: string
  readonly promptDescription?: string
  readonly iosDescriptionPrefix?: string
  readonly iosShareLabel?: string
  readonly iosAddHomeLabel?: string
  readonly fallbackChromePrefix?: string
  readonly fallbackChromeAction?: string
  readonly fallbackIosPrefix?: string
  readonly fallbackIosAction?: string
  readonly installButtonLabel?: string
}

export interface PwaInstallActionProps {
  readonly variant?: "compact" | "card"
  readonly onInstalled?: (trigger: "browser_event" | "prompt_button") => void
  readonly labels?: PwaInstallActionLabels
}

const emptySubscribe = () => () => {}

function getIsStandaloneSnapshot(): boolean {
  if (typeof window === "undefined") return false

  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true
  )
}

function getIsIosSafariSnapshot(): boolean {
  if (typeof window === "undefined") return false
  const ua = window.navigator.userAgent
  const isIos = /iPad|iPhone|iPod/.test(ua)
  const isWebkit = /WebKit/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua)

  return isIos && isWebkit
}

/**
 * Cross-platform PWA install action supporting Chromium `beforeinstallprompt`,
 * iOS Safari Share → Add to Home Screen instructions, and standalone hiding.
 */
export function PwaInstallAction({
  variant = "card",
  onInstalled,
  labels,
}: PwaInstallActionProps) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(false)

  const isStandalone = useSyncExternalStore(
    emptySubscribe,
    getIsStandaloneSnapshot,
    () => false
  )
  const isIosSafari = useSyncExternalStore(
    emptySubscribe,
    getIsIosSafariSnapshot,
    () => false
  )

  useEffect(() => {
    if (typeof window === "undefined") return

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setDeferredPrompt(event as BeforeInstallPromptEvent)
    }

    const handleAppInstalled = () => {
      setInstalled(true)
      setDeferredPrompt(null)
      onInstalled?.("browser_event")
    }

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt)
    window.addEventListener("appinstalled", handleAppInstalled)

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      )
      window.removeEventListener("appinstalled", handleAppInstalled)
    }
  }, [onInstalled])

  const handleInstall = async () => {
    if (!deferredPrompt) return
    await deferredPrompt.prompt()
    const choice = await deferredPrompt.userChoice
    if (choice.outcome === "accepted") {
      setInstalled(true)
      onInstalled?.("prompt_button")
    }
    setDeferredPrompt(null)
  }

  if (variant === "compact") {
    if (isStandalone || installed || !deferredPrompt) {
      return null
    }

    return (
      <button
        type="button"
        onClick={() => {
          void handleInstall()
        }}
        className="border-gold-hairline bg-surface-raised text-accent-brand hover:bg-surface-overlay flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors sm:hidden"
        title={labels?.compactTitle ?? "Install app"}
      >
        <Download className="h-3.5 w-3.5" />
        <span>{labels?.compactLabel ?? "Install"}</span>
      </button>
    )
  }

  if (isStandalone || installed) {
    return null
  }

  return (
    <section className="border-hairline bg-surface-raised rounded-2xl border p-6 sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <div className="text-accent-brand flex items-center gap-2 font-mono text-xs tracking-wider uppercase">
            <Smartphone className="h-3.5 w-3.5" />
            <span>{labels?.eyebrow ?? "Desktop & mobile app"}</span>
          </div>
          <h2 className="text-text-primary text-lg font-medium">
            {labels?.title ?? "Install application"}
          </h2>
          {deferredPrompt ? (
            <p className="text-text-secondary max-w-2xl text-sm leading-relaxed">
              {labels?.promptDescription ??
                "Install the portal directly on your home screen for quick full-screen access."}
            </p>
          ) : isIosSafari ? (
            <p className="text-text-secondary flex max-w-2xl flex-wrap items-center gap-1.5 text-sm leading-relaxed">
              <span>{labels?.iosDescriptionPrefix ?? "In Safari, tap"}</span>
              <Share
                className="text-accent-brand inline h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>
                ({labels?.iosShareLabel ?? "Share"}) and select{" "}
                <strong className="text-text-primary font-medium">
                  {labels?.iosAddHomeLabel ?? "Add to Home Screen"}
                </strong>
                .
              </span>
            </p>
          ) : (
            <p className="text-text-secondary max-w-2xl text-sm leading-relaxed">
              {labels?.fallbackChromePrefix ??
                "To install in Chrome or Edge, open the browser menu and select"}{" "}
              <strong className="text-text-primary font-medium">
                {labels?.fallbackChromeAction ?? "Install app"}
              </strong>
              . {labels?.fallbackIosPrefix ?? "In Safari on iOS, select"}{" "}
              <strong className="text-text-primary font-medium">
                {labels?.fallbackIosAction ?? "Add to Home Screen"}
              </strong>
              .
            </p>
          )}
        </div>

        {deferredPrompt ? (
          <button
            type="button"
            onClick={() => {
              void handleInstall()
            }}
            className="border-gold-hairline bg-surface-page text-accent-brand hover:bg-surface-overlay inline-flex min-h-[40px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border px-5 py-2 text-xs font-medium tracking-wide transition-colors"
          >
            <Download className="h-4 w-4" />
            <span>{labels?.installButtonLabel ?? "Install app"}</span>
          </button>
        ) : null}
      </div>
    </section>
  )
}
