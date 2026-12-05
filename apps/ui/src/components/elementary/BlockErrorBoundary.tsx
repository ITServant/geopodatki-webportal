"use client"

import { ExclamationTriangleIcon } from "@radix-ui/react-icons"
import { XIcon } from "lucide-react"
import { useState } from "react"
import { ErrorBoundary } from "react-error-boundary"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/styles"

interface BlockErrorBoundaryProps {
  children: React.ReactNode
  blockName?: string
}

function BlockFallback({
  error,
  resetErrorBoundary,
  blockName,
}: {
  error: unknown
  resetErrorBoundary: (...args: unknown[]) => void
  blockName?: string
}) {
  const [hidden, setHidden] = useState(false)

  if (hidden) return null

  return (
    <div
      className={cn(
        "relative mx-auto my-4 max-w-3xl rounded-2xl border p-6",
        "bg-yellow-50/80 dark:bg-yellow-900/10",
        "border-yellow-200 dark:border-yellow-800",
        "backdrop-blur-sm"
      )}
    >
      <div className="flex items-start gap-3">
        <ExclamationTriangleIcon className="mt-0.5 size-5 shrink-0 text-yellow-600 dark:text-yellow-400" />
        <div className="flex-1">
          <p className="text-sm font-medium text-yellow-800 dark:text-yellow-200">
            {blockName ? (
              <>Section &ldquo;{blockName}&rdquo; could not be loaded</>
            ) : (
              <>A section could not be loaded</>
            )}
          </p>
          <p className="mt-1 text-xs text-yellow-600 dark:text-yellow-400">
            The content for this section is temporarily unavailable.
          </p>
          {process.env.NODE_ENV === "development" && (
            <pre className="mt-2 overflow-x-auto rounded bg-yellow-100/50 p-2 text-xs text-yellow-900 dark:bg-yellow-900/20 dark:text-yellow-200">
              {error instanceof Error ? error.message : String(error)}
            </pre>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={resetErrorBoundary}
            className="mt-3 text-xs"
          >
            Retry
          </Button>
        </div>
        <button
          type="button"
          onClick={() => setHidden(true)}
          className="shrink-0 rounded p-1 text-yellow-500 hover:bg-yellow-100 dark:hover:bg-yellow-800/30"
          aria-label="Dismiss"
        >
          <XIcon className="size-4" />
        </button>
      </div>
    </div>
  )
}

function GlassSkeleton() {
  return (
    <div className="container mx-auto animate-pulse px-4 py-16 md:py-24">
      <div className="mx-auto max-w-2xl space-y-6 text-center">
        <div className="mx-auto h-8 w-3/4 rounded-lg bg-white/10 dark:bg-black/10" />
        <div className="mx-auto h-4 w-1/2 rounded-lg bg-white/10 dark:bg-black/10" />
        <div className="grid grid-cols-1 gap-6 pt-8 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-40 rounded-2xl bg-white/10 backdrop-blur-sm dark:bg-black/10"
            />
          ))}
        </div>
      </div>
    </div>
  )
}

export function BlockErrorBoundary({
  children,
  blockName,
}: BlockErrorBoundaryProps) {
  return (
    <ErrorBoundary
      fallbackRender={(props) => (
        <BlockFallback {...props} blockName={blockName} />
      )}
      onError={(error) => {
        // Only log to console in dev; avoid Sentry noise for CMS content issues
        if (process.env.NODE_ENV === "development") {
          console.error(`[BlockErrorBoundary] ${blockName ?? "unknown"}`, error)
        }
      }}
    >
      {children}
    </ErrorBoundary>
  )
}

export function BlockSuspenseFallback() {
  return <GlassSkeleton />
}
