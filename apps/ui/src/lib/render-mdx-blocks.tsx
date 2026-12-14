import type { ReactNode } from "react"

import { Link } from "@/lib/navigation"

const INLINE_TOKEN_RE =
  /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g

function renderCodeSpans(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`)/g)

  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={`${keyPrefix}-code-${String(idx)}`}
          className="rounded bg-[var(--gp-surface-muted)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--gp-ink)]"
        >
          {part.slice(1, -1)}
        </code>
      )
    }

    return <span key={`${keyPrefix}-txt-${String(idx)}`}>{part}</span>
  })
}

export function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens = text.split(INLINE_TOKEN_RE)

  return tokens.map((token, idx) => {
    const key = `${String(idx)}:${token.slice(0, 16)}`
    if (token.startsWith("**") && token.endsWith("**")) {
      return (
        <strong key={key} className="font-semibold text-[var(--gp-ink)]">
          {renderCodeSpans(token.slice(2, -2), key)}
        </strong>
      )
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      return (
        <em key={key} className="italic">
          {renderCodeSpans(token.slice(1, -1), key)}
        </em>
      )
    }
    if (token.startsWith("`") && token.endsWith("`")) {
      return (
        <code
          key={key}
          className="rounded bg-[var(--gp-surface-muted)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--gp-ink)]"
        >
          {token.slice(1, -1)}
        </code>
      )
    }
    if (token.startsWith("[") && token.includes("](") && token.endsWith(")")) {
      const splitIdx = token.indexOf("](")
      const label = token.slice(1, splitIdx)
      const href = token.slice(splitIdx + 2, -1)
      if (href.startsWith("http")) {
        return (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--gp-accent)] underline underline-offset-2"
          >
            {label}
          </a>
        )
      }

      return (
        <Link
          key={key}
          href={href}
          className="font-medium text-[var(--gp-accent)] underline underline-offset-2"
        >
          {label}
        </Link>
      )
    }

    return <span key={key}>{token}</span>
  })
}

function parseHeadingWithAnchor(rawHeading: string): {
  text: string
  id: string
} {
  const anchorMatch = /\s*\{#([a-zA-Z0-9_-]+)\}\s*$/.exec(rawHeading)
  const text = (
    anchorMatch ? rawHeading.slice(0, anchorMatch.index) : rawHeading
  ).trim()
  const id =
    anchorMatch?.[1] ??
    text
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-|-$/g, "")

  return { text, id }
}

export function renderMdxBlocks(rawContent: string): ReactNode[] {
  const body = rawContent.replace(/^---[\s\S]*?---\s*/, "").trim()
  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0 && !b.startsWith("# "))

  return blocks.map((block, idx) => {
    const blockKey = `blk-${String(idx)}-${block.slice(0, 20)}`
    if (block.startsWith("## ")) {
      const { text, id } = parseHeadingWithAnchor(block.slice(3))

      return (
        <h2
          key={blockKey}
          id={id}
          className="pt-4 text-xl font-bold tracking-tight text-[var(--gp-ink)]"
        >
          {renderInlineMarkdown(text)}
        </h2>
      )
    }
    if (block.startsWith("### ")) {
      const { text, id } = parseHeadingWithAnchor(block.slice(4))

      return (
        <h3
          key={blockKey}
          id={id}
          className="pt-2 text-base font-semibold text-[var(--gp-ink)]"
        >
          {renderInlineMarkdown(text)}
        </h3>
      )
    }
    if (block.startsWith("#### ")) {
      const { text, id } = parseHeadingWithAnchor(block.slice(5))

      return (
        <h4
          key={blockKey}
          id={id}
          className="pt-1 text-sm font-semibold text-[var(--gp-ink)]"
        >
          {renderInlineMarkdown(text)}
        </h4>
      )
    }

    const lines = block.split("\n").map((l) => l.trim())
    if (lines.every((l) => l.startsWith("- "))) {
      return (
        <ul key={blockKey} className="space-y-3 pl-1">
          {lines.map((l, liIdx) => (
            <li
              key={`${blockKey}-ul-${String(liIdx)}`}
              className="flex items-start gap-3 leading-relaxed"
            >
              <span
                aria-hidden="true"
                className="mt-2.5 h-0.5 w-3 shrink-0 rounded-full bg-[var(--gp-accent)]"
              />
              <span className="min-w-0 flex-1">
                {renderInlineMarkdown(l.slice(2))}
              </span>
            </li>
          ))}
        </ul>
      )
    }
    if (lines.every((l) => /^\d+\.\s+/.test(l))) {
      return (
        <ol key={blockKey} className="list-decimal space-y-2 pl-5">
          {lines.map((l, liIdx) => (
            <li key={`${blockKey}-ol-${String(liIdx)}`}>
              {renderInlineMarkdown(l.replace(/^\d+\.\s+/, ""))}
            </li>
          ))}
        </ol>
      )
    }

    if (
      lines.length >= 2 &&
      lines[0]?.startsWith("|") &&
      /^\|[\s:|-]+\|$/.test(lines[1] ?? "")
    ) {
      const parseRow = (row: string) =>
        row
          .slice(1, -1)
          .split("|")
          .map((cell) => cell.trim())
      const headers = parseRow(lines[0])
      const rows = lines.slice(2).map(parseRow)

      return (
        <div
          key={blockKey}
          className="overflow-x-auto rounded-xl border border-[var(--gp-line)]"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-[var(--gp-surface-muted)] text-xs font-semibold text-[var(--gp-ink)] uppercase">
              <tr>
                {headers.map((header, hIdx) => (
                  <th
                    key={`${blockKey}-th-${String(hIdx)}`}
                    className="border-b border-[var(--gp-line)] px-4 py-3"
                  >
                    {renderInlineMarkdown(header)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--gp-line)] bg-[var(--gp-surface)]">
              {rows.map((cells, rIdx) => (
                <tr key={`${blockKey}-tr-${String(rIdx)}`}>
                  {cells.map((cell, cIdx) => (
                    <td
                      key={`${blockKey}-td-${String(rIdx)}-${String(cIdx)}`}
                      className="px-4 py-3 align-top text-[var(--gp-ink-muted)]"
                    >
                      {renderInlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }

    return <p key={blockKey}>{renderInlineMarkdown(block)}</p>
  })
}
