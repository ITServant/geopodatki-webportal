import type { ReactNode } from "react"

export type QuoteReviewItem = {
  id: string
  referenceId: string
  projectTitle: string
  companyName: string
  shootWindow: string
  estimatedTotalLabel: string
  transportEstimateLabel: string
  status: "pending" | "allocated" | "conflict"
}

export function QuoteReviewDrawer({
  quote,
  attachmentsSlot,
  onConvert,
  convertLabel = "Convert to locked allocation",
}: {
  quote: QuoteReviewItem
  attachmentsSlot?: ReactNode
  onConvert?: () => void
  convertLabel?: string
}) {
  return (
    <article className="space-y-4 rounded-xl border border-white/[0.08] bg-[#131519] p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/[0.06] pb-3">
        <div>
          <p className="text-xs text-zinc-500">{quote.referenceId}</p>
          <h3 className="text-lg font-medium text-zinc-100">
            {quote.projectTitle}
          </h3>
        </div>
        <span className="rounded-full border border-white/[0.12] px-3 py-1 text-xs text-zinc-200">
          {quote.status}
        </span>
      </div>

      <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-zinc-500">Client</dt>
          <dd className="text-zinc-200">{quote.companyName}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Shoot window</dt>
          <dd className="text-zinc-200">{quote.shootWindow}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Estimated total</dt>
          <dd className="text-zinc-200">{quote.estimatedTotalLabel}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Advisory transport</dt>
          <dd className="text-zinc-200">{quote.transportEstimateLabel}</dd>
        </div>
      </dl>

      {attachmentsSlot ? (
        <div className="border-t border-white/[0.06] pt-4">
          {attachmentsSlot}
        </div>
      ) : null}

      {onConvert ? (
        <div className="pt-2">
          <button
            type="button"
            onClick={onConvert}
            className="rounded-md bg-zinc-100 px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-white"
          >
            {convertLabel}
          </button>
        </div>
      ) : null}
    </article>
  )
}
