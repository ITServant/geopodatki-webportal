import { readFileSync } from "node:fs"
import path from "node:path"

import { z } from "zod"

export const MdxFrontmatterSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  updatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slug: z.string().min(1),
  category: z.enum(["pravno", "vodnik", "cenik", "splosno"]),
})

export type MdxFrontmatter = z.infer<typeof MdxFrontmatterSchema>

export interface MdxSection {
  heading: string
  paragraphs: string[]
}

export interface MdxDocument {
  frontmatter: MdxFrontmatter
  body: string
  sections: MdxSection[]
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/

function parseYamlScalarMap(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const colonIdx = trimmed.indexOf(":")
    if (colonIdx === -1) continue
    const key = trimmed.slice(0, colonIdx).trim()
    let val = trimmed.slice(colonIdx + 1).trim()
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    out[key] = val
  }

  return out
}

function splitSections(body: string): MdxSection[] {
  const sections: MdxSection[] = []
  let current: MdxSection | null = null

  for (const block of body.trim().split(/\r?\n\r?\n+/)) {
    const trimmed = block.trim()
    if (!trimmed) continue
    if (trimmed.startsWith("## ")) {
      const heading = trimmed
        .slice(3)
        .replace(/\s*\{#[a-zA-Z0-9_-]+\}\s*$/, "")
        .trim()
      current = { heading, paragraphs: [] }
      sections.push(current)
    } else if (current) {
      current.paragraphs.push(trimmed)
    } else {
      current = { heading: "", paragraphs: [trimmed] }
      sections.push(current)
    }
  }

  return sections
}

export function parseMdxDocument(rawContent: string): MdxDocument {
  const match = FRONTMATTER_RE.exec(rawContent)
  if (!match) {
    throw new Error("Invalid MDX document: missing YAML frontmatter block")
  }

  const rawFrontmatter = parseYamlScalarMap(match[1] ?? "")
  const frontmatter = MdxFrontmatterSchema.parse(rawFrontmatter)
  const body = (match[2] ?? "").trim()

  return {
    frontmatter,
    body,
    sections: splitSections(body),
  }
}

export function loadMdxDocument(
  slug: string,
  contentRoot = path.resolve(process.cwd(), "content")
): MdxDocument {
  const filePath = path.join(contentRoot, `${slug}.mdx`)
  const raw = readFileSync(filePath, "utf8")

  return parseMdxDocument(raw)
}
