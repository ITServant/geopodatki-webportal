"use client"

export function OfflineReloadButton() {
  return (
    <button
      onClick={() => window.location.reload()}
      className="bg-brand text-brand-foreground hover:bg-brand/80 inline-flex items-center gap-2 rounded-lg px-6 py-3 text-sm font-medium transition-colors"
    >
      <svg
        className="h-4 w-4"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
        />
      </svg>
      Try again
    </button>
  )
}

OfflineReloadButton.displayName = "OfflineReloadButton"
