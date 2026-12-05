export type BilingualOpsColumn<T> = {
  key: string
  header: string
  canonicalCode?: string
  render: (row: T) => string
}

export function BilingualOpsTable<T>({
  rows,
  columns,
  getRowKey,
}: {
  rows: T[]
  columns: BilingualOpsColumn<T>[]
  getRowKey: (row: T) => string
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#131519]">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-white/[0.08] text-xs text-zinc-400">
            {columns.map((col) => (
              <th key={col.key} className="px-4 py-3 font-medium">
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">
          {rows.map((row) => (
            <tr key={getRowKey(row)} className="hover:bg-white/[0.02]">
              {columns.map((col) => (
                <td key={col.key} className="px-4 py-3 text-zinc-200">
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
