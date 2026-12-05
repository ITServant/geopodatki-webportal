export interface CrmActivitySummary {
  id: string
  activityType: string
  summary: string
  occurredAt: string
  monetaryValueCents?: number | null
}

export interface CrmContextDrawerProps {
  capability: {
    allowUi: boolean
    moduleId?: string
    state?: string
  }
  contactName?: string | null
  primaryEmail?: string | null
  accountName?: string | null
  vatId?: string | null
  lifecycleStage?: string
  activities?: readonly CrmActivitySummary[]
  emptyLabel?: string
}

export function CrmContextDrawer({
  capability,
  contactName,
  primaryEmail,
  accountName,
  vatId,
  lifecycleStage = "lead",
  activities = [],
  emptyLabel = "No recorded activity",
}: CrmContextDrawerProps) {
  if (!capability.allowUi) {
    return null
  }

  return (
    <aside
      aria-label="Contact context"
      className="rounded-xl border border-white/[0.08] bg-[#131519] p-5 text-zinc-100"
    >
      <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div>
          <p className="text-xs text-zinc-400">Contact context</p>
          <h3 className="mt-1 text-base font-medium text-zinc-100">
            {contactName ?? primaryEmail ?? "Unassigned contact"}
          </h3>
          {primaryEmail ? (
            <p className="mt-0.5 text-xs text-zinc-400">{primaryEmail}</p>
          ) : null}
        </div>
        <span className="rounded-md border border-white/[0.12] bg-[#0B0C0E] px-2.5 py-1 text-xs text-zinc-300">
          {lifecycleStage}
        </span>
      </div>

      {accountName || vatId ? (
        <div className="mt-4 grid grid-cols-2 gap-3 border-b border-white/[0.08] pb-4 text-xs">
          <div>
            <p className="text-zinc-500">Account</p>
            <p className="mt-0.5 text-zinc-200">{accountName ?? "—"}</p>
          </div>
          <div>
            <p className="text-zinc-500">VAT ID</p>
            <p className="mt-0.5 text-zinc-200">{vatId ?? "—"}</p>
          </div>
        </div>
      ) : null}

      <div className="mt-4">
        <p className="text-xs font-medium text-zinc-300">Recent activity</p>
        {activities.length === 0 ? (
          <p className="mt-2 text-xs text-zinc-500">{emptyLabel}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {activities.map((activity) => (
              <li
                key={activity.id}
                className="rounded-lg border border-white/[0.06] bg-[#0B0C0E] px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-zinc-200">
                    {activity.summary}
                  </span>
                  <span className="text-zinc-500">{activity.occurredAt}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}
