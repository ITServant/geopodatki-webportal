import type { ReactNode } from "react"

export type TimelineAllocationRow = {
  id: string
  assetName: string
  assetKind: string
  projectTitle: string
  periodLabel: string
  status: "confirmed" | "tentative" | "dispatched" | "blackout"
  credentialWarning?: string
}

export function DispatchTimelineGrid({
  rows,
  actionSlot,
}: {
  rows: TimelineAllocationRow[]
  actionSlot?: (row: TimelineAllocationRow) => ReactNode
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#131519]">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-white/[0.08] text-xs text-zinc-400">
            <th className="px-4 py-3 font-medium">Asset</th>
            <th className="px-4 py-3 font-medium">Project or window</th>
            <th className="px-4 py-3 font-medium">Period</th>
            <th className="px-4 py-3 font-medium">Status</th>
            {actionSlot ? (
              <th className="px-4 py-3 font-medium">Action</th>
            ) : null}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">
          {rows.map((row) => (
            <tr key={row.id} className="hover:bg-white/[0.02]">
              <td className="px-4 py-3">
                <p className="font-medium text-zinc-100">{row.assetName}</p>
                <p className="text-xs text-zinc-500">{row.assetKind}</p>
              </td>
              <td className="px-4 py-3 text-zinc-300">
                <p>{row.projectTitle}</p>
                {row.credentialWarning ? (
                  <p className="mt-1 text-xs text-amber-400">
                    {row.credentialWarning}
                  </p>
                ) : null}
              </td>
              <td className="px-4 py-3 text-xs text-zinc-400">
                {row.periodLabel}
              </td>
              <td className="px-4 py-3">
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${
                    row.status === "blackout"
                      ? "border-amber-500/40 text-amber-300"
                      : "border-white/[0.12] text-zinc-200"
                  }`}
                >
                  {row.status === "blackout"
                    ? "Maintenance blackout"
                    : row.status}
                </span>
              </td>
              {actionSlot ? (
                <td className="px-4 py-3">{actionSlot(row)}</td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
