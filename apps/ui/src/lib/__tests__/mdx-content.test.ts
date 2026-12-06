import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import { loadMdxDocument, parseMdxDocument } from "../mdx-content"

describe("MDX-as-code pipeline", () => {
  it("loads and validates content/pravno.mdx frontmatter and sections", () => {
    const doc = loadMdxDocument("pravno")

    expect(doc.frontmatter).toMatchObject({
      slug: "pravno",
      category: "pravno",
      title: "Pravno obvestilo in viri podatkov",
    })
    expect(doc.sections.length).toBeGreaterThanOrEqual(2)
  })

  it("rejects MDX documents with missing or invalid frontmatter", () => {
    expect(() => parseMdxDocument("# No frontmatter")).toThrow(
      /missing YAML frontmatter/
    )
    expect(() =>
      parseMdxDocument(
        '---\ntitle: "Test"\n---\n\nBody without required fields'
      )
    ).toThrow()
  })

  it("includes pravno in compiled public/search-index.json", () => {
    const indexPath = path.resolve(process.cwd(), "public", "search-index.json")
    const parsed = JSON.parse(readFileSync(indexPath, "utf8")) as {
      documents: { slug: string; title: string }[]
    }

    expect(
      parsed.documents.some(
        (d) =>
          d.slug === "pravno" && d.title === "Pravno obvestilo in viri podatkov"
      )
    ).toBe(true)
  })
})
