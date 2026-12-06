import type { ElaborateV1 } from "../contracts/elaborate-v1.js"
import { computeArtifactSha256 } from "../export/content-hash.js"

export interface AnalizaReportPdfResult {
  pdfBytes: Uint8Array
  contentHash: string
  objectKey: string
}

const MAX_PDF_LINE_CHARS = 84
const LINES_PER_PAGE = 44

function wrapSingleLine(line: string, maxChars = MAX_PDF_LINE_CHARS): string[] {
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
      if (current.trim().length > 0) {
        out.push(current)
      }
      current = `${indent}${word}`
    }
  }
  if (current.trim().length > 0) {
    out.push(current)
  }

  return out
}

function wrapAndPaginateLines(
  sections: readonly (readonly string[])[],
  header: string
): string[] {
  const streams: string[] = []
  for (const section of sections) {
    const wrapped = section.flatMap((l) => wrapSingleLine(l))
    for (let i = 0; i < wrapped.length; i += LINES_PER_PAGE) {
      streams.push(
        buildTextPageStream(wrapped.slice(i, i + LINES_PER_PAGE), header)
      )
    }
  }

  return streams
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

function buildTextPageStream(lines: readonly string[], header: string): string {
  const ops: string[] = [
    "BT",
    "/F1 9 Tf",
    "0.42 0.45 0.50 rg",
    "50 805 Td",
    `(${escapePdfText(header)}) Tj`,
    "ET",
    "BT",
    "/F1 10 Tf",
    "0.06 0.09 0.16 rg",
    "50 775 Td",
    "15 TL",
  ]

  for (const line of lines) {
    ops.push(`(${escapePdfText(line)}) Tj T*`)
  }
  ops.push("ET")

  return ops.join("\n")
}

function assemblePdfPages(streams: readonly string[]): Uint8Array {
  const encoder = new TextEncoder()
  const byteLength = (s: string): number => encoder.encode(s).length

  const pageCount = streams.length
  const firstPageObjId = 3
  const fontObjId = firstPageObjId + pageCount
  const firstStreamObjId = fontObjId + 1

  const pageRefs = Array.from(
    { length: pageCount },
    (_, i) => `${String(firstPageObjId + i)} 0 R`
  ).join(" ")

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    `2 0 obj\n<< /Type /Pages /Kids [${pageRefs}] /Count ${String(pageCount)} >>\nendobj\n`,
  ]

  for (let i = 0; i < pageCount; i += 1) {
    const pageObjId = firstPageObjId + i
    const streamObjId = firstStreamObjId + i
    objects.push(
      `${String(pageObjId)} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${String(fontObjId)} 0 R >> >> /Contents ${String(streamObjId)} 0 R >>\nendobj\n`
    )
  }

  objects.push(
    `${String(fontObjId)} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`
  )

  for (let i = 0; i < pageCount; i += 1) {
    const stream = streams[i] ?? ""
    const streamObjId = firstStreamObjId + i
    objects.push(
      `${String(streamObjId)} 0 obj\n<< /Length ${String(byteLength(stream))} >>\nstream\n${stream}\nendstream\nendobj\n`
    )
  }

  let pdf = "%PDF-1.4\n"
  const offsets: number[] = [0]
  for (const obj of objects) {
    offsets.push(byteLength(pdf))
    pdf += obj
  }

  const xrefOffset = byteLength(pdf)
  pdf += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`
  }

  pdf += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xrefOffset)}\n%%EOF\n`

  return encoder.encode(pdf)
}

/**
 * Renders the deterministic paid `Porocilo o nepremicnini` PDF from `ElaborateV1`
 * and keys the export path by `computeArtifactSha256(elaborate, exporterVersion)`.
 */
export function buildAnalizaReportPdf(
  elaborate: ElaborateV1,
  options?: { exporterVersion?: string; generatedDateSl?: string }
): AnalizaReportPdfResult {
  const exporterVersion = options?.exporterVersion ?? "1.0.0"
  const contentHash = computeArtifactSha256(elaborate, exporterVersion)
  const objectKey = `geopodatki-exports/pdf/${contentHash}.pdf`
  const dateLabel =
    options?.generatedDateSl ?? elaborate.generatedAt.slice(0, 10)

  const {
    parcel,
    terrain,
    zoning,
    legalizationReadiness,
    hazardsAndCivilProtection,
  } = elaborate
  const deltaCallout =
    Math.abs(parcel.areaDeltaPct) > 1
      ? `POZOR: Odstopanje povrsine je ${parcel.areaDeltaPct.toFixed(2)} % (|odstopanje| > 1 %). Priporocamo geodetsko ureditev meje.`
      : `Odstopanje povrsine: ${parcel.areaDeltaPct.toFixed(2)} % (znotraj 1 % tolerance).`

  const page1Lines = [
    `Porocilo o nepremicnini - k.o. ${parcel.koName} (${String(parcel.koId)}), parcela ${parcel.parcelNumber}`,
    `Obcina: ${parcel.municipality} | EID: ${parcel.eid} | Posnetek: ${elaborate.snapshotId}`,
    `Uradna povrsina: ${String(parcel.areaOfficialM2)} m2 | Geometrijska povrsina: ${String(parcel.areaGeomM2)} m2`,
    deltaCallout,
    `Urejenost meje: ${parcel.boundaryStatus ?? "ni podatka"} | NRP: ${zoning.nrpCode ?? "ni podatka"} (${zoning.nrpLabel ?? "ni podatka"})`,
    `Teren: nadmorska visina ${terrain.elevM === null ? "ni podatka" : `${String(terrain.elevM)} m`}, naklon ${terrain.slopeDeg === null ? "ni podatka" : `${String(terrain.slopeDeg)} deg`}`,
    "Pravila OPN in viri:",
    ...(zoning.opnRules.length > 0
      ? zoning.opnRules.map(
          (r) =>
            `  - ${r.parameter}: ${r.value} [${r.confidence}] (${r.citationLocator ?? r.sourceAct})`
        )
      : ["  - Pravila OPN za to enoto: ni podatka"]),
    "Aktivna komunalna infrastruktura (opuscenost = false):",
    ...(elaborate.utilities.length > 0
      ? elaborate.utilities.map(
          (u) =>
            `  - ${u.kind}: ${u.nearestDistanceM === null ? "ni podatka" : `${String(u.nearestDistanceM)} m`} (${u.operator ?? "ni podatka"})`
        )
      : ["  - Aktivni vodi GJI v neposredni blizini: ni podatka"]),
  ]

  const dofEvidence = legalizationReadiness.evidence.find(
    (e) => e.kind === "dof_photo"
  )
  const page2Lines = [
    "Ocena pripravljenosti za legalizacijo (GZ-1C) in tveganja",
    `Status roka (GZ-1C): ${legalizationReadiness.cutoffStatus} | Razred dokazov: ${legalizationReadiness.evidenceClass}`,
    `Test obstoja 2005: ${legalizationReadiness.existenceTest2005} | Domneva 2006: ${legalizationReadiness.permitPresumption2006}`,
    `Arhivski DOF (1997-2001): ${dofEvidence?.available ? "na voljo" : "ni na voljo"}`,
    `Potresna nevarnost (ag): ${hazardsAndCivilProtection.seismicAgG === null ? "ni na voljo" : `${String(hazardsAndCivilProtection.seismicAgG)} g`}`,
    `Poplavna nevarnost: ${hazardsAndCivilProtection.floodHazard ?? "ni na voljo"} | Plazljivost: ${hazardsAndCivilProtection.landslideRisk ?? "ni na voljo"}`,
    `VVO (vodovarstveno obmocje): ${hazardsAndCivilProtection.waterProtectionVvo ?? "ni na voljo"} | Natura 2000: ${hazardsAndCivilProtection.natura2000 ? "DA" : "NE"}`,
    `Seveso obmocje: ${hazardsAndCivilProtection.sevesoZone ?? "ni na voljo"} | Drzavna cesta: ${hazardsAndCivilProtection.roadCorridor ?? "ni podatka"}`,
    `Najblizje zaklonisce: ${hazardsAndCivilProtection.nearestShelterDistanceM === null ? "ni na voljo" : `${String(hazardsAndCivilProtection.nearestShelterDistanceM)} m`} | Sirena: ${hazardsAndCivilProtection.nearestSirenDistanceM === null ? "ni na voljo" : `${String(hazardsAndCivilProtection.nearestSirenDistanceM)} m`}`,
    "Pristojni mnenjedajalci:",
    ...legalizationReadiness.mnenjedajalci.map(
      (m) => `  - ${m.agency} [${m.severity}]: ${m.basis}`
    ),
  ]

  const page3Lines = [
    "Obvezna stroskovna opozorila, eZK koraki in pravno obvestilo",
    "Obvezni stroski postopka:",
    "  - Komunalni prispevek: pred izdajo odlocbe ali gradbenega dovoljenja je treba poravnati komunalni prispevek obcini.",
    "  - Nadomestilo za degradacijo in uzurpacijo prostora (GZ-1, 106. clen): odmeri se pri legalizaciji nedovoljenega objekta.",
    "Vodeni koraki za preveritev v eZK (elektronska zemljiska knjiga):",
    "  1. V portalu eZK (evidenca.sodisce.si) vnesite k.o. in stevilko parcele za vpogled v list A, B in C.",
    "  2. Preverite lastninski delez (list B) ter morebitne sluznosti, hipoteke ali plombe (list C).",
    "  3. V primeru odstopanja povrsine ali neurejene meje narocite geodetsko preveritev pred oddajo vloge.",
    `Pravno obvestilo (Safe Harbor): ${legalizationReadiness.safeHarborNoticeSl}`,
    `Viri podatkov: ${elaborate.attribution.sources.join(", ")} (${elaborate.attribution.license}).`,
    `Datum priprave: ${dateLabel} | SHA-256: ${contentHash}`,
  ]

  const header = `geopodatki.si - Porocilo o nepremicnini | ${parcel.koName} ${parcel.parcelNumber}`
  const pdfBytes = assemblePdfPages(
    wrapAndPaginateLines([page1Lines, page2Lines, page3Lines], header)
  )

  return {
    pdfBytes,
    contentHash,
    objectKey,
  }
}
