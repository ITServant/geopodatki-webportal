import type { Metadata } from "next"

import { OfflineReloadButton } from "@/components/elementary/OfflineReloadButton"

export const metadata: Metadata = {
  title: "Offline",
  robots: { index: false, follow: false },
}

export default function OfflinePage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4">
      <div className="mx-auto max-w-md text-center">
        {/* Glass card offline indicator */}
        <div className="rounded-2xl border border-white/20 bg-white/10 p-8 shadow-xl backdrop-blur-md dark:bg-black/10">
          <div className="mb-6 flex justify-center">
            <div className="bg-brand-500/20 flex h-16 w-16 items-center justify-center rounded-full">
              <svg
                className="text-brand-400 h-8 w-8"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M18.364 5.636a9 9 0 010 12.728m-2.829-2.829a5 5 0 000-7.07m-4.243 4.243a1 1 0 010-1.414"
                />
              </svg>
            </div>
          </div>

          <h1 className="mb-3 text-2xl font-bold">You&rsquo;re offline</h1>
          <p className="text-muted-foreground mb-6">
            It looks like you&rsquo;ve lost your internet connection.
            Don&rsquo;t worry &mdash; once you&rsquo;re back online, everything
            will work as normal.
          </p>

          <OfflineReloadButton />
        </div>
      </div>
    </div>
  )
}
