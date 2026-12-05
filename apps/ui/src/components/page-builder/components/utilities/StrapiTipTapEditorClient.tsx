"use client"

import dynamic from "next/dynamic"
import type React from "react"

import type StrapiTipTapEditorContent from "@/components/page-builder/components/utilities/StrapiTipTapEditorContent"

// Tiptap editor relies on DOM APIs (Mark.create, etc.) and must be loaded
// only on the client to avoid server-side module evaluation errors.
const EditorContent = dynamic(
  () =>
    import("@/components/page-builder/components/utilities/StrapiTipTapEditorContent"),
  { ssr: false }
)

type StrapiTipTapEditorClientProps = React.ComponentProps<
  typeof StrapiTipTapEditorContent
>

export function StrapiTipTapEditorClient(props: StrapiTipTapEditorClientProps) {
  return <EditorContent {...props} />
}
