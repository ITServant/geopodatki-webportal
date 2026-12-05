export type IntakeAttachmentItem = {
  id: string
  fileName: string
  mimeType: string
  sizeLabel: string
  status: "quarantined" | "promoted"
}

export function IntakeAttachmentViewer({
  files,
  onPromote,
}: {
  files: IntakeAttachmentItem[]
  onPromote?: (fileId: string) => void
}) {
  if (files.length === 0) {
    return (
      <p className="text-xs text-zinc-500">No intake attachments uploaded.</p>
    )
  }

  return (
    <ul className="space-y-2">
      {files.map((file) => (
        <li
          key={file.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-[#0B0C0E] px-3 py-2 text-xs"
        >
          <div>
            <p className="font-medium text-zinc-200">{file.fileName}</p>
            <p className="text-zinc-500">
              {file.mimeType} · {file.sizeLabel} · {file.status}
            </p>
          </div>
          {file.status === "quarantined" && onPromote ? (
            <button
              type="button"
              onClick={() => onPromote(file.id)}
              className="rounded-md border border-white/[0.14] px-2.5 py-1 text-zinc-200 hover:border-white/30"
            >
              Promote to receipts
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
