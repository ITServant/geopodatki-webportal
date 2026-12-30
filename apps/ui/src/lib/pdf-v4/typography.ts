import type { PDFFont, PDFPage, RGB } from "pdf-lib"

/**
 * Strips raw LaTeX/math tokens ($...$, ~, ^{2}, \\) so LLM/Markdown math
 * never leaks into rendered PDFs.
 */
export function stripLatexMathTokens(raw: string): string {
  return raw
    .replaceAll(/\$\s*([^$]*?)\s*\$/g, (_m, inner: string) => {
      const cleaned = inner
        .replaceAll(/\\(?:mathfrak|mathrm|text)\{([^}]*)\}/g, " $1")
        .replaceAll(/;+\s*$/g, "")
        .replaceAll(/\s*=\s*/g, " = ")
        .replaceAll(/\s+/g, " ")
        .trim()

      return cleaned
    })
    .replaceAll("$", "")
    .replaceAll(/\^\{2\}|\^2/g, "²")
    .replaceAll(/\^\{3\}|\^3/g, "³")
    .replaceAll(/\\(?:mathfrak|mathrm|text)\{([^}]*)\}/g, " $1")
    .replaceAll("\\", "")
    .replaceAll("~", " ")
    .replaceAll(/\s+/g, " ")
    .trim()
}

/**
 * Strips characters unsupported by DejaVuSans, raw LaTeX/math tokens,
 * or control glyphs and normalizes spaces.
 */
export function sanitizePdfV4Text(raw: string | null | undefined): string {
  if (!raw) return ""

  return stripLatexMathTokens(raw)
    .replaceAll(/\r?\n/g, " ")
    .replaceAll(/(\d)\s*Ø\s*(\d)/g, "$1 – $2")
    .replaceAll(/\bØ\b/g, "–")
    .replaceAll(/(\d[\d.,]*)\s*[§¤]\s*\/\s*m[²2]/g, "$1 €/m²")
    .replaceAll(/(\d[\d.,]*\s*€)\s*[-–—]\s*(\d)/g, "$1 – $2")
    .replaceAll(/\bRazred\s+([A-D])rok\b/gi, "Razred $1 — rok")
    .replaceAll(/\bRazred\s+([A-D])\s+rok\b/gi, "Razred $1 — rok")
    .replaceAll(/\b([A-D])rok(?=\s|$)/gi, "Razred $1 — rok")
    .replaceAll(/\b([A-D])\s*·\s*rok\b/gi, "Razred $1 — rok")
    .replaceAll(/<{2,}|>{2,}|<\/>/g, "")
    .replaceAll(/\s*<\/?[a-zA-Z][^>]*>\s*/g, " ")
    .replaceAll(/\s*[<>]+\s*$/g, "")
    .replaceAll(/^\s*[<>]+\s*/g, "")
    .split("")
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0

      return code >= 32 && code !== 127
    })
    .join("")
    .replaceAll(/\s+/g, " ")
    .trim()
}

/**
 * Pre-encodes digits 0-9 on both regular and bold fonts so "Stran X od Y"
 * footers never drop digits when font subsetting is active.
 */
export function assertDigitsPreEncoded(regular: PDFFont, bold: PDFFont): void {
  regular.encodeText("0123456789€²³–—·")
  bold.encodeText("0123456789€²³–—·")
}

/**
 * Width-measured multi-line text wrapper using exact font.widthOfTextAtSize().
 * Never allows any output line to exceed maxWidth (splits oversized tokens if needed).
 */
export function wrapTextToWidth(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const clean = sanitizePdfV4Text(rawText)
  if (!clean) return []
  if (maxWidth <= 0) return [clean]

  const words = clean.split(" ")
  const lines: string[] = []
  let current = ""

  const pushTokenHardSplit = (token: string) => {
    let chunk = ""
    for (const ch of token) {
      const candidate = chunk + ch
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || !chunk) {
        chunk = candidate
      } else {
        lines.push(chunk)
        chunk = ch
      }
    }
    if (chunk) {
      current = chunk
    }
  }

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate
      continue
    }

    if (current) {
      lines.push(current)
      current = ""
    }

    if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
      current = word
    } else {
      pushTokenHardSplit(word)
    }
  }

  if (current) {
    lines.push(current)
  }

  return lines
}

export function decodeBase64Bytes(base64: string): Uint8Array {
  const encoding: BufferEncoding = "base64"

  return new Uint8Array(Buffer.from(base64, encoding))
}

export function drawWrappedLines(
  page: PDFPage,
  lines: readonly string[],
  opts: {
    x: number
    topY: number
    font: PDFFont
    size: number
    lineHeight: number
    color: RGB
  }
): number {
  let y = opts.topY
  for (const line of lines) {
    page.drawText(line, {
      x: opts.x,
      y,
      size: opts.size,
      font: opts.font,
      color: opts.color,
    })
    y -= opts.lineHeight
  }

  return y
}
