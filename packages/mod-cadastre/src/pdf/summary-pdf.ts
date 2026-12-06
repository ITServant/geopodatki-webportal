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
}

function escapePdfText(input: string): string {
  const ascii = input
    .replaceAll("č", "c")
    .replaceAll("Č", "C")
    .replaceAll("š", "s")
    .replaceAll("Š", "S")
    .replaceAll("ž", "z")
    .replaceAll("Ž", "Z")
    .replaceAll("–", "-")
    .replaceAll("—", "-")
    .replaceAll("€", "EUR")

  return ascii
    .replaceAll("\\", "\\\\")
    .replaceAll("(", String.raw`\(`)
    .replaceAll(")", String.raw`\)`)
}

function wrapSummaryLine(line: string, maxChars = 82): string[] {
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

function buildTextPageStream(lines: readonly string[]): string {
  const ops: string[] = [
    "BT",
    "/F1 9 Tf",
    "0.45 0.45 0.45 rg",
    "50 805 Td",
    `(${escapePdfText("informativni povzetek - geopodatki.si")}) Tj`,
    "ET",
    "BT",
    "/F1 11 Tf",
    "0.06 0.09 0.16 rg",
    "50 770 Td",
    "16 TL",
  ]

  for (const line of lines) {
    ops.push(`(${escapePdfText(line)}) Tj T*`)
  }
  ops.push("ET")

  return ops.join("\n")
}

/**
 * Builds a deterministic 2-page PDF (`application/pdf`) for `/povzetek/[ko]/[st]/pdf`.
 * Enforces `"informativni povzetek"` watermark and CC BY 4.0 GURS attribution.
 */
export function buildSummaryPdf(input: SummaryPdfInput): Uint8Array {
  const page1Lines = [
    `Povzetek nepremicnine: k.o. ${input.koName} (${String(input.koId)}), parcela ${input.parcelNumber}`,
    `Obcina: ${input.municipality} | EID: ${input.eid}`,
    `Uradna povrsina: ${String(input.areaOfficialM2)} m2 | Geometrijska povrsina: ${String(input.areaGeomM2)} m2`,
    `Odstopanje povrsine: ${input.areaDeltaPct.toFixed(2)} %${Math.abs(input.areaDeltaPct) > 1 ? " (POZOR: odstopanje > 1 %)" : ""}`,
    `Urejenost meje: ${input.boundaryStatus}`,
    `Obstojeci faktor zazidanosti (FZ): ${input.existingFz === null ? "ni podatka" : input.existingFz.toFixed(2)}`,
    "Namenska raba prostora (NRP):",
    ...input.nrpSplit.map(
      (n) => `  - ${n.code} (${n.label}): ${String(n.pct)} %`
    ),
  ]

  const activeUtilities = input.utilities.filter((u) => !u.opuscenost)
  const page2Lines = [
    `Teren in komunalna infrastruktura: parcela ${input.parcelNumber} (k.o. ${input.koName})`,
    `Nadmorska visina: ${input.elevM === null ? "ni podatka" : `${String(input.elevM)} m`} | Naklon: ${input.slopeDeg === null ? "ni podatka" : `${String(input.slopeDeg)} deg`} | Ekspozicija: ${input.aspect ?? "ni podatka"}`,
    "Blizina komunalne infrastrukture (samo aktivni vodi, opuscenost = false):",
    ...(activeUtilities.length > 0
      ? activeUtilities.map(
          (u) =>
            `  - ${u.kind}: ${u.nearestDistanceM === null ? "ni podatka" : `${String(u.nearestDistanceM)} m`} (${u.operator ?? "ni podatka"})`
        )
      : ["  - ni podatka"]),
    "Viri podatkov: GURS Kataster nepremicnin, DOF025, RPE in MNVP PIS (CC BY 4.0).",
    `Datum priprave: ${input.generatedDateSl} | Ta dokument je informativni povzetek.`,
  ]

  const stream1 = buildTextPageStream(
    page1Lines.flatMap((l) => wrapSummaryLine(l))
  )
  const stream2 = buildTextPageStream(
    page2Lines.flatMap((l) => wrapSummaryLine(l))
  )

  const encoder = new TextEncoder()
  const byteLength = (s: string): number => encoder.encode(s).length

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    `6 0 obj\n<< /Length ${String(byteLength(stream1))} >>\nstream\n${stream1}\nendstream\nendobj\n`,
    `7 0 obj\n<< /Length ${String(byteLength(stream2))} >>\nstream\n${stream2}\nendstream\nendobj\n`,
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
