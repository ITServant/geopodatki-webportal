import fs from "node:fs"
import path from "node:path"

import { PRIMER_PRIKAZA_PARCELS } from "@itservant/mod-cadastre"
import { describe, expect, it } from "vitest"

const UI_ROOT = path.resolve(__dirname, "../../..")

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace("#", "")

  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ]
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((c) => {
    const s = c / 255

    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })

  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrastRatio(hex1: string, hex2: string): number {
  const l1 = relativeLuminance(hex1)
  const l2 = relativeLuminance(hex2)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)

  return (lighter + 0.05) / (darker + 0.05)
}

function extractTokens(block: string): Record<string, string> {
  const tokens: Record<string, string> = {}
  for (const match of block.matchAll(/(--gp-[\w-]+):\s*(#[0-9A-Fa-f]{6});/g)) {
    tokens[match[1]!] = match[2]!
  }

  return tokens
}

describe("design system CI gates", () => {
  it("passes WCAG 2.1 AA contrast matrix for Light and Dark tokens", () => {
    const css = fs.readFileSync(
      path.join(UI_ROOT, "src/styles/tokens.css"),
      "utf8"
    )
    const rootMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/)
    const darkMatch = css.match(/\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)
    expect(rootMatch).not.toBeNull()
    expect(darkMatch).not.toBeNull()

    const light = extractTokens(rootMatch![1]!)
    const dark = extractTokens(darkMatch![1]!)

    for (const palette of [light, dark]) {
      expect(
        contrastRatio(palette["--gp-ink"]!, palette["--gp-bg"]!)
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(palette["--gp-ink"]!, palette["--gp-surface"]!)
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(palette["--gp-ink-muted"]!, palette["--gp-surface"]!)
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(palette["--gp-accent-contrast"]!, palette["--gp-accent"]!)
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(
          palette["--gp-status-contrast"]!,
          palette["--gp-status-ok"]!
        )
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(
          palette["--gp-status-contrast"]!,
          palette["--gp-status-warn"]!
        )
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(
          palette["--gp-status-contrast"]!,
          palette["--gp-status-danger"]!
        )
      ).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(palette["--gp-line-control"]!, palette["--gp-surface"]!)
      ).toBeGreaterThanOrEqual(3)
    }
  })

  it("forbids --gp-* declarations and inline hex colors in (marcom) and brand components", () => {
    const filesToCheck = [
      "src/app/[locale]/(marcom)/page.tsx",
      "src/app/[locale]/(marcom)/pravno/page.tsx",
      "src/app/[locale]/(marcom)/_components/ParcelPreviewCard.tsx",
      "src/app/[locale]/(marcom)/_components/WaitlistForm.tsx",
      "src/components/brand/Logo.tsx",
      "src/components/elementary/CookieConsent.tsx",
      "src/components/theme/ThemeToggle.tsx",
    ]

    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(UI_ROOT, rel), "utf8")
      expect(content).not.toMatch(/--gp-[\w-]+\s*:/)
      expect(content).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/)
    }
  })

  it("enforces naming guard (no elaborat/izvod) in routes, SEO, and (marcom) copy", () => {
    const filesToCheck = [
      "src/app/[locale]/(marcom)/page.tsx",
      "src/app/[locale]/(marcom)/pravno/page.tsx",
      "src/app/[locale]/(marcom)/_components/ParcelPreviewCard.tsx",
      "src/app/[locale]/(marcom)/_components/WaitlistForm.tsx",
      "src/app/robots.ts",
      "src/app/sitemap.ts",
      "src/app/llms.txt/route.ts",
      "src/app/llms-full.txt/route.ts",
    ]

    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(UI_ROOT, rel), "utf8")
      expect(content.toLowerCase()).not.toMatch(/elaborat|izvod/)
    }
  })

  it("restricts public launch to Slovenian locale only", () => {
    const nav = fs.readFileSync(
      path.join(UI_ROOT, "src/lib/navigation.ts"),
      "utf8"
    )
    expect(nav).toMatch(/SUPPORTED_LOCALES\s*=\s*\["sl"\]/)
  })

  it("ensures all NRP fixture splits sum strictly to 100%", () => {
    for (const parcel of PRIMER_PRIKAZA_PARCELS) {
      const sum = parcel.nrpSplit.reduce((acc, s) => acc + s.pct, 0)
      expect(sum).toBe(100)
    }
  })

  it("forbids Unicode emojis across apps/ui/src/**", () => {
    const emojiRe = /[\p{Emoji_Presentation}\u{1F300}-\u{1FAFF}]/u
    const srcRoot = path.join(UI_ROOT, "src")

    function walk(dir: string): string[] {
      const files: string[] = []
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          files.push(...walk(full))
        } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
          files.push(full)
        }
      }

      return files
    }

    for (const file of walk(srcRoot)) {
      const content = fs.readFileSync(file, "utf8")
      expect(
        emojiRe.test(content),
        `Unicode emoji found in ${path.relative(UI_ROOT, file)}`
      ).toBe(false)
    }
  })

  it('keeps .gp-chip-positive-soft tokens isolated to :root and [data-theme="dark"] without .dark cascade leak', () => {
    const css = fs.readFileSync(
      path.join(UI_ROOT, "src/styles/tokens.css"),
      "utf8"
    )
    const rootMatch = css.match(/:root\s*\{([\s\S]*?)\n\}/)
    const darkMatch = css.match(/\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)
    expect(rootMatch).not.toBeNull()
    expect(darkMatch).not.toBeNull()

    // Ensure next-themes OS-derived `.dark` class cannot override Light Mode tokens
    expect(css).not.toMatch(/^\.dark\s*\{/m)

    const light = rootMatch![1]!
    expect(light).toMatch(/--gp-positive-soft-bg:\s*#ECFDF5;/i)
    expect(light).toMatch(/--gp-positive-soft-fg:\s*#065F46;/i)
    expect(light).toMatch(/--gp-positive-soft-border:\s*#A7F3D0;/i)
    expect(contrastRatio("#065F46", "#ECFDF5")).toBeGreaterThanOrEqual(4.5)

    const dark = darkMatch![1]!
    expect(dark).toMatch(
      /--gp-positive-soft-bg:\s*rgba\(6,\s*78,\s*59,\s*0\.55\);/i
    )
    expect(dark).toMatch(/--gp-positive-soft-fg:\s*#A7F3D0;/i)
    expect(dark).toMatch(/--gp-positive-soft-border:\s*#065F46;/i)

    expect(css).toMatch(
      /\.gp-chip-positive-soft\s*\{[^}]*background-color:\s*var\(--gp-positive-soft-bg\);[^}]*color:\s*var\(--gp-positive-soft-fg\);[^}]*border:\s*1px solid var\(--gp-positive-soft-border\);/
    )
  })

  it("defines unlayered terracotta checkbox rules with appearance: none, #C8431A border, and :checked SVG", () => {
    const css = fs.readFileSync(
      path.join(UI_ROOT, "src/styles/globals.css"),
      "utf8"
    )
    const baseRuleMatch = css.match(
      /input\[type="checkbox"\]:not\(\.sr-only\)\s*\{([^}]*)\}/
    )
    expect(baseRuleMatch).not.toBeNull()
    const baseBody = baseRuleMatch![1]!
    expect(baseBody).toMatch(/appearance:\s*none;/)
    expect(baseBody).toMatch(/-webkit-appearance:\s*none;/)
    expect(baseBody).toMatch(/border:\s*1\.5px solid #c8431a;/i)
    expect(baseBody).toMatch(
      /background-color:\s*var\(--gp-surface,\s*#ffffff\);/i
    )

    const checkedMatch = css.match(
      /input\[type="checkbox"\]:not\(\.sr-only\):checked\s*\{([^}]*)\}/
    )
    expect(checkedMatch).not.toBeNull()
    const checkedBody = checkedMatch![1]!
    expect(checkedBody).toMatch(/background-color:\s*#c8431a;/i)
    expect(checkedBody).toMatch(/border-color:\s*#c8431a;/i)
    expect(checkedBody).toMatch(
      /background-image:\s*url\("data:image\/svg\+xml,/
    )

    expect(css).toMatch(
      /input\[type="checkbox"\]:not\(\.sr-only\):focus-visible\s*\{[^}]*outline:\s*2px solid #c8431a;/i
    )
  })
})
