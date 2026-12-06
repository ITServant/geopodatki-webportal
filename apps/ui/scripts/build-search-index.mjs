import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"

import { z } from "zod"

const FrontmatterSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  updatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slug: z.string().min(1),
  category: z.enum(["pravno", "vodnik", "cenik", "splosno"]),
})

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/

function parseYamlScalarMap(raw) {
  const out = {}
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const idx = trimmed.indexOf(":")
    if (idx === -1) continue
    const key = trimmed.slice(0, idx).trim()
    let val = trimmed.slice(idx + 1).trim()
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

function walkMdx(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) {
      walkMdx(full, out)
    } else if (entry.endsWith(".mdx")) {
      out.push(full)
    }
  }

  return out
}

const uiRoot = path.resolve(import.meta.dirname ?? ".", "..")
const contentDir = path.join(uiRoot, "content")
const outFile = path.join(uiRoot, "public", "search-index.json")

const documents = walkMdx(contentDir)
  .toSorted((a, b) => a.localeCompare(b))
  .map((filePath) => {
    const raw = readFileSync(filePath, "utf8")
    const match = FRONTMATTER_RE.exec(raw)
    if (!match) {
      throw new Error(`Missing frontmatter in ${filePath}`)
    }
    const frontmatter = FrontmatterSchema.parse(parseYamlScalarMap(match[1]))
    const plainBody = match[2]
      .replaceAll(/^#+\s+/gm, "")
      .replaceAll(/\s+/g, " ")
      .trim()

    return {
      id: frontmatter.slug,
      slug: frontmatter.slug,
      title: frontmatter.title,
      description: frontmatter.description,
      category: frontmatter.category,
      updatedAt: frontmatter.updatedAt,
      body: plainBody,
    }
  })

mkdirSync(path.dirname(outFile), { recursive: true })
writeFileSync(outFile, `${JSON.stringify({ documents }, null, 2)}\n`, "utf8")
process.stdout.write(
  `Compiled ${documents.length} MDX document(s) -> ${path.relative(uiRoot, outFile)}\n`
)
