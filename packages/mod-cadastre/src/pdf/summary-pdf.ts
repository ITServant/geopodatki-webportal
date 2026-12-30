export interface SummaryPdfUtilityRow {
  kind: string
  nearestDistanceM: number | null
  operator: string | null
  opuscenost?: boolean
}

export interface SummaryPdfNrpRow {
  code: string
  label: string
  pct: number
}

export interface SummaryPdfDejanskaRabaRow {
  label: string
  pct: number
  areaM2: number
}

export interface SummaryPdfBuildingRow {
  stavbaEid?: string
  stStavbe: string
  yearBuilt: number | null
  floors: number | null
  areaM2: number | null
  typeLabel: string | null
  partsCount?: number | null
}

export interface SummaryPdfBonitetaRow {
  boniteta: number
  areaM2: number
}

export interface SummaryPdfInscribedRect {
  widthM: number
  heightM: number
  areaM2: number
  rectFillPct: number
  elongation: number
  orientationDeg: number
  polygonD96: [number, number][]
}

export interface SummaryPdfLinkedParcel {
  parcelNumber: string
  areaOfficialM2: number
  boundaryStatus?: "UREJENA" | "NEUREJENA" | "DELNO_UREJENA" | "UNKNOWN"
  ringD96?: [number, number][]
}

export interface SummaryPdfInput {
  eid: string
  koId: number
  koName: string
  parcelNumber: string
  municipality: string
  areaOfficialM2: number
  areaGeomM2: number
  areaDeltaPct: number
  boundaryStatus: string
  existingFz: number | null
  elevM: number | null
  slopeDeg: number | null
  aspect: string | null
  nrpSplit: SummaryPdfNrpRow[]
  utilities: SummaryPdfUtilityRow[]
  generatedDateSl: string
  dejanskaRaba?: SummaryPdfDejanskaRabaRow[]
  buildings?: SummaryPdfBuildingRow[]
  bonitete?: SummaryPdfBonitetaRow[]
  inscribedRect?: SummaryPdfInscribedRect | null
  linkedParcels?: SummaryPdfLinkedParcel[]
  parcelRingD96?: [number, number][]
  buildingRingsD96?: [number, number][][]
}

export function formatBoundaryStatusLabelSl(status?: string | null): string {
  switch (status) {
    case "UREJENA":
      return "Meja je urejena"
    case "NEUREJENA":
      return "Meja ni urejena"
    case "DELNO_UREJENA":
      return "Meja je delno urejena"

    default:
      return "Podatek ni voden v KN"
  }
}

const PDF_CHAR_MAP = new Map<string, string>([
  ["Č", String.raw`\310`],
  ["č", String.raw`\350`],
  ["Š", String.raw`\212`],
  ["š", String.raw`\232`],
  ["Ž", String.raw`\216`],
  ["ž", String.raw`\236`],
  ["Ć", "C"],
  ["ć", "c"],
  ["Đ", "D"],
  ["đ", "d"],
  ["€", String.raw`\200`],
  ["–", String.raw`\226`],
  ["—", String.raw`\227`],
  ["°", String.raw`\260`],
  ["²", String.raw`\262`],
  ["·", String.raw`\267`],
  ["×", String.raw`\327`],
])

function mapPdfChar(ch: string): string {
  if (ch === "\\") return "\\\\"
  if (ch === "(") return String.raw`\(`
  if (ch === ")") return String.raw`\)`
  const mapped = PDF_CHAR_MAP.get(ch)
  if (mapped) return mapped
  const code = ch.codePointAt(0) ?? 32

  return code >= 32 && code <= 126 ? ch : "?"
}

function escapePdfText(input: string): string {
  let out = ""
  for (const ch of input) {
    out += mapPdfChar(ch)
  }

  return out
}

function wrapSummaryLine(line: string, maxChars = 62): string[] {
  if (line.length <= maxChars) return [line]
  const indent = line.startsWith("  ") ? "  " : ""
  const words = line.trim().split(/\s+/)
  const out: string[] = []
  let current = indent
  for (const word of words) {
    const candidate =
      current === indent ? `${current}${word}` : `${current} ${word}`
    if (candidate.length <= maxChars) {
      current = candidate
    } else {
      if (current.trim().length > 0) out.push(current)
      current = `${indent}${word}`
    }
  }
  if (current.trim().length > 0) out.push(current)

  return out
}

function drawVectorRing(
  ring: [number, number][],
  toPdf: (x: number, y: number) => [number, number]
): string {
  if (ring.length < 3) return ""
  const pts = ring.map(([x, y]) => toPdf(x, y))
  const cmds: string[] = [`${pts[0]![0].toFixed(2)} ${pts[0]![1].toFixed(2)} m`]
  for (let i = 1; i < pts.length; i++) {
    cmds.push(`${pts[i]![0].toFixed(2)} ${pts[i]![1].toFixed(2)} l`)
  }
  cmds.push("h")

  return cmds.join(" ")
}

function buildVectorDiagramOps(input: SummaryPdfInput): string[] {
  const boxX = 315
  const boxY = 562
  const boxW = 240
  const boxH = 180

  const allPts: [number, number][] = []
  for (const pt of input.parcelRingD96 ?? []) allPts.push(pt)
  for (const lp of input.linkedParcels ?? []) {
    for (const pt of lp.ringD96 ?? []) allPts.push(pt)
  }
  for (const bRing of input.buildingRingsD96 ?? []) {
    for (const pt of bRing) allPts.push(pt)
  }

  if (allPts.length < 3) {
    return [
      "q",
      "0.97 0.98 0.99 rg",
      "0.82 0.85 0.89 RG",
      "0.8 w",
      `${String(boxX)} ${String(boxY)} ${String(boxW)} ${String(boxH)} re B`,
      "BT /F2 8.5 Tf 0.25 0.30 0.38 rg",
      `${String(boxX + 10)} ${String(boxY + boxH - 14)} Td (${escapePdfText("Katastrski izris (EPSG:3794)")}) Tj ET`,
      "0.91 0.35 0.05 RG 1.5 w",
      `${String(boxX + 44)} ${String(boxY + 42)} ${String(boxW - 88)} ${String(boxH - 84)} re S`,
      "0.09 0.64 0.29 RG 1 w [4 2] 0 d",
      `${String(boxX + 64)} ${String(boxY + 56)} ${String(boxW - 128)} ${String(boxH - 112)} re S`,
      "BT /F1 8 Tf 0.40 0.45 0.52 rg",
      `${String(boxX + 58)} ${String(boxY + 86)} Td (${escapePdfText("Geometrija parcele ni bila posredovana")}) Tj ET`,
      "Q",
    ]
  }

  const pad = 16
  const ops: string[] = [
    "q",
    "0.97 0.98 0.99 rg",
    "0.82 0.85 0.89 RG",
    "0.8 w",
    `${String(boxX)} ${String(boxY)} ${String(boxW)} ${String(boxH)} re B`,
    "BT /F2 8.5 Tf 0.25 0.30 0.38 rg",
    `${String(boxX + 10)} ${String(boxY + boxH - 14)} Td (${escapePdfText("Katastrski izris (EPSG:3794)")}) Tj ET`,
  ]

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of allPts) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  const spanX = Math.max(1, maxX - minX)
  const spanY = Math.max(1, maxY - minY)
  const availW = boxW - pad * 2
  const availH = boxH - pad * 2 - 22
  const scale = Math.min(availW / spanX, availH / spanY)
  const offsetX = boxX + pad + (availW - spanX * scale) / 2
  const offsetY = boxY + pad + 14 + (availH - spanY * scale) / 2

  const toPdf = (x: number, y: number): [number, number] => [
    offsetX + (x - minX) * scale,
    offsetY + (y - minY) * scale,
  ]

  // Linked parcels (dashed amber/slate)
  for (const lp of input.linkedParcels ?? []) {
    if (lp.ringD96 && lp.ringD96.length >= 3) {
      ops.push(
        "0.99 0.95 0.90 rg 0.85 0.42 0.12 RG 1.1 w [3 2] 0 d",
        `${drawVectorRing(lp.ringD96, toPdf)} B`
      )
    }
  }

  // Primary parcel
  if (input.parcelRingD96 && input.parcelRingD96.length >= 3) {
    ops.push(
      "[] 0 d 0.99 0.93 0.86 rg 0.92 0.35 0.05 RG 1.8 w",
      `${drawVectorRing(input.parcelRingD96, toPdf)} B`
    )
  }

  // Buildings
  for (const bRing of input.buildingRingsD96 ?? []) {
    if (bRing.length >= 3) {
      ops.push(
        "[] 0 d 0.28 0.33 0.41 rg 0.15 0.20 0.27 RG 0.9 w",
        `${drawVectorRing(bRing, toPdf)} B`
      )
    }
  }

  // Rotated inscribed rectangle
  if (
    input.inscribedRect?.polygonD96 &&
    input.inscribedRect.polygonD96.length >= 4
  ) {
    ops.push(
      "0.09 0.64 0.29 RG 1.4 w [4 2] 0 d",
      `${drawVectorRing(input.inscribedRect.polygonD96, toPdf)} S`
    )
  }

  // Scale bar & North indicator
  const targetMeters = spanX > 60 ? 20 : spanX > 25 ? 10 : 5
  const barPt = Math.max(18, Math.min(70, targetMeters * scale))
  const barX = boxX + 10
  const barY = boxY + 10
  ops.push(
    "[] 0 d 0.20 0.25 0.33 RG 1.2 w",
    `${String(barX)} ${String(barY)} m ${(barX + barPt).toFixed(1)} ${String(barY)} l S`,
    `BT /F1 7.5 Tf 0.25 0.30 0.38 rg ${String(barX)} ${String(barY + 4)} Td (${escapePdfText(`${String(targetMeters)} m`)}) Tj ET`,
    `BT /F2 8 Tf 0.25 0.30 0.38 rg ${String(boxX + boxW - 18)} ${String(boxY + boxH - 14)} Td (N) Tj ET`,
    `BT /F1 7 Tf 0.35 0.40 0.48 rg ${String(boxX + 76)} ${String(barY + 3)} Td (${escapePdfText("Oranžna: parcela · Zelena: včrtani okvir")}) Tj ET`,
    "Q"
  )

  return ops
}

function buildTextStream(
  lines: readonly string[],
  startX: number,
  startY: number,
  lineHeight: number,
  maxLines = 42
): string[] {
  const ops: string[] = [
    "BT",
    "/F1 9.5 Tf",
    "0.08 0.11 0.17 rg",
    `${String(startX)} ${String(startY)} Td`,
    `${String(lineHeight)} TL`,
  ]
  for (const line of lines.slice(0, maxLines)) {
    ops.push(`(${escapePdfText(line)}) Tj T*`)
  }
  ops.push("ET")

  return ops
}

function buildPage1Stream(input: SummaryPdfInput): string {
  const statusLabel = formatBoundaryStatusLabelSl(input.boundaryStatus)
  const linkedSummary =
    input.linkedParcels && input.linkedParcels.length > 1
      ? `Povezane parcele stavbe (${String(input.linkedParcels.length)}): ${input.linkedParcels.map((p) => `${p.parcelNumber} (${String(p.areaOfficialM2)} m²)`).join(", ")}`
      : null

  const leftTopLines = [
    `Katastrska občina: ${input.koName} (${String(input.koId)})`,
    `Parcelna številka: ${input.parcelNumber}`,
    `Občina: ${input.municipality}`,
    `EID: ${input.eid}`,
    `Uradna površina: ${String(input.areaOfficialM2)} m²`,
    `Geometrijska površina: ${String(input.areaGeomM2)} m²`,
    `Odstopanje: ${input.areaDeltaPct.toFixed(2)} %${Math.abs(input.areaDeltaPct) > 1 ? " (> 1 %)" : ""}`,
    `Urejenost meje: ${statusLabel}`,
    `Obstoječi FZ: ${input.existingFz === null ? "ni podatka" : `${(input.existingFz * 100).toFixed(1)} % (${input.existingFz.toFixed(2)})`}`,
  ].flatMap((l) => wrapSummaryLine(l, 42))

  const bodyLines: string[] = []
  if (linkedSummary) {
    bodyLines.push(...wrapSummaryLine(linkedSummary, 88))
  }

  if (input.inscribedRect) {
    const r = input.inscribedRect
    bodyLines.push(
      `Geometrija parcele: največji včrtani pravokotnik ${r.widthM.toFixed(1)} m × ${r.heightM.toFixed(1)} m (${r.areaM2.toFixed(1)} m² · izkoristek ${r.rectFillPct.toFixed(1)} % · podolgovatost ${r.elongation.toFixed(2)} · orientacija ${r.orientationDeg.toFixed(1)}°)`
    )
  }

  bodyLines.push("Namenska raba prostora (NRP):")
  if (input.nrpSplit.length > 0) {
    for (const n of input.nrpSplit) {
      bodyLines.push(`  · ${n.code} (${n.label}): ${String(n.pct)} %`)
    }
  } else {
    bodyLines.push("  · Podatek občinskega akta še ni digitaliziran")
  }

  if (input.dejanskaRaba && input.dejanskaRaba.length > 0) {
    bodyLines.push("Dejanska raba zemljišča (GURS KN):")
    for (const dr of input.dejanskaRaba) {
      bodyLines.push(
        `  · ${dr.label}: ${String(dr.pct)} % (${String(dr.areaM2)} m²)`
      )
    }
    if (
      input.dejanskaRaba.some((dr) =>
        dr.label.toLowerCase().includes("tloris stavbe")
      )
    ) {
      bodyLines.push(
        "  Opomba: Dejanska raba – tloris stavbe lahko presega evidentirane tlorise stavb zaradi nadstreškov, napuščev ali neevidentiranih objektov."
      )
    }
  }

  if (input.buildings && input.buildings.length > 0) {
    bodyLines.push("Stavbe na parceli:")
    for (const b of input.buildings) {
      const details = [
        b.typeLabel ?? "Stavba",
        b.yearBuilt ? `zgrajena ${String(b.yearBuilt)}` : null,
        b.floors ? `${String(b.floors)} etaž` : null,
        b.areaM2 ? `tloris ${String(b.areaM2)} m²` : null,
        b.partsCount ? `${String(b.partsCount)} delov stavbe` : null,
      ]
        .filter(Boolean)
        .join(" · ")
      bodyLines.push(`  · Št. ${b.stStavbe}: ${details}`)
    }
  }

  if (input.bonitete && input.bonitete.length > 0) {
    bodyLines.push(
      `Boniteta zemljišča: ${input.bonitete.map((b) => `${String(b.boniteta)} (${String(b.areaM2)} m²)`).join(", ")}`
    )
  }

  const wrappedBody = bodyLines.flatMap((l) => wrapSummaryLine(l, 88))

  const ops: string[] = [
    // Top bar
    "0.96 0.97 0.98 rg 40 786 515 28 re f",
    `BT /F2 12 Tf 0.06 0.09 0.16 rg 48 796 Td (${escapePdfText(`Povzetek parcele ${input.parcelNumber} – k.o. ${input.koName} (${String(input.koId)})`)}) Tj ET`,
    `BT /F1 8 Tf 0.40 0.45 0.52 rg 40 770 Td (${escapePdfText("informativni povzetek · geopodatki.si · brezplačni vpogled brez prijave")}) Tj ET`,
    ...buildTextStream(leftTopLines, 42, 742, 15, 13),
    ...buildVectorDiagramOps(input),
    "0.85 0.88 0.91 RG 0.7 w 40 544 m 555 544 l S",
    ...buildTextStream(wrappedBody, 42, 526, 14, 34),
    `BT /F1 8 Tf 0.45 0.48 0.54 rg 40 34 Td (${escapePdfText(`Stran 1/2 · Datum priprave: ${input.generatedDateSl} · Vir: GURS KN, RPE, MNVP PIS (CC BY 4.0)`)}) Tj ET`,
  ]

  return ops.join("\n")
}

function buildPage2Stream(input: SummaryPdfInput): string {
  const activeUtilities = input.utilities.filter((u) => !u.opuscenost)
  const slug = input.parcelNumber.replaceAll("/", "-")
  const lines = [
    `Teren in komunalna infrastruktura: parcela ${input.parcelNumber} (k.o. ${input.koName})`,
    `Nadmorska višina: ${input.elevM === null ? "ni podatka" : `${String(input.elevM)} m`} | Naklon: ${input.slopeDeg === null ? "ni podatka" : `${String(input.slopeDeg)}°`} | Ekspozicija: ${input.aspect ?? "ni podatka"}`,
    "Bližina komunalne infrastrukture (samo aktivni vodi, opuščenost = false):",
    ...(activeUtilities.length > 0
      ? activeUtilities.map(
          (u) =>
            `  · ${u.kind}: ${u.nearestDistanceM === null ? "ni podatka" : `${String(u.nearestDistanceM)} m`} (${u.operator ?? "ni podatka"})`
        )
      : ["  · Podatki komunalnih vodov za to parcelo še niso vključeni"]),
    "",
    "Kaj je vključeno v celotnem poročilu o nepremičnini:",
    "  · Preverjanje pogojev gradnje, legalizacije in občinskih pravil OPN s citati",
    "  · Preverjanje poplavne, plazovite, potresne in varovalne cone (ARSO, ZVKD, ZGS)",
    "  · Georeferenciran CAD načrt (DXF v EPSG:3794) in GPKG za projektante",
    `  · Celotna analiza na voljo na: https://geopodatki.si/analiza/${String(input.koId)}/${slug}`,
    "",
    "Viri podatkov: GURS Kataster nepremičnin, DOF025, RPE in MNVP PIS (CC BY 4.0).",
    `Datum priprave: ${input.generatedDateSl} · Ta dokument je informativni povzetek.`,
  ]

  const wrapped = lines.flatMap((l) => wrapSummaryLine(l, 88))

  const ops: string[] = [
    "0.96 0.97 0.98 rg 40 786 515 28 re f",
    `BT /F2 12 Tf 0.06 0.09 0.16 rg 48 796 Td (${escapePdfText(`Teren, infrastruktura in nadaljnji koraki – parcela ${input.parcelNumber}`)}) Tj ET`,
    `BT /F1 8 Tf 0.40 0.45 0.52 rg 40 770 Td (${escapePdfText("informativni povzetek · geopodatki.si")}) Tj ET`,
    ...buildTextStream(wrapped, 42, 740, 15, 42),
    `BT /F1 8 Tf 0.45 0.48 0.54 rg 40 34 Td (${escapePdfText(`Stran 2/2 · Datum priprave: ${input.generatedDateSl} · Vir: GURS KN, RPE, MNVP PIS (CC BY 4.0)`)}) Tj ET`,
  ]

  return ops.join("\n")
}

/**
 * Builds a deterministic 2-page PDF (`application/pdf`) for `/povzetek/[ko]/[st]/pdf`.
 * Enforces `"informativni povzetek"` watermark, Slovenian glyphs, vector diagram, and CC BY 4.0 GURS attribution.
 */
export function buildSummaryPdf(input: SummaryPdfInput): Uint8Array {
  const stream1 = buildPage1Stream(input)
  const stream2 = buildPage2Stream(input)

  const encoder = new TextEncoder()
  const byteLength = (s: string): number => encoder.encode(s).length

  const fontEncoding =
    "<< /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [200 /Ccaron 232 /ccaron] >>"

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 7 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 8 0 R >>\nendobj\n",
    `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding ${fontEncoding} >>\nendobj\n`,
    `6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding ${fontEncoding} >>\nendobj\n`,
    `7 0 obj\n<< /Length ${String(byteLength(stream1))} >>\nstream\n${stream1}\nendstream\nendobj\n`,
    `8 0 obj\n<< /Length ${String(byteLength(stream2))} >>\nstream\n${stream2}\nendstream\nendobj\n`,
  ]

  let pdf = "%PDF-1.4\n"
  const offsets: number[] = [0]
  for (const obj of objects) {
    offsets.push(byteLength(pdf))
    pdf += obj
  }

  const xrefOffset = byteLength(pdf)
  pdf += `xref\n0 ${String(objects.length + 1)}\n`
  pdf += "0000000000 65535 f \n"
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i] ?? 0).padStart(10, "0")} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xrefOffset)}\n%%EOF\n`

  return encoder.encode(pdf)
}
