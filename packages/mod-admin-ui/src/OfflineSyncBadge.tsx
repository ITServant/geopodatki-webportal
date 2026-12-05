export function OfflineSyncBadge({
  pendingCount,
  isSyncing = false,
}: {
  pendingCount: number
  isSyncing?: boolean
}) {
  let label = "Synced"

  if (isSyncing) {
    label = "Syncing queued entries"
  } else if (pendingCount > 0) {
    label = `Queued offline (${pendingCount})`
  }

  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.14] bg-[#131519] px-3 py-1 text-xs font-medium text-zinc-200">
      <span
        aria-hidden="true"
        className={`h-2 w-2 rounded-full ${
          pendingCount > 0 ? "bg-amber-400" : "bg-emerald-400"
        }`}
      />
      {label}
    </span>
  )
}
