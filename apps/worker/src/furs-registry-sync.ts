import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { inflateRawSync } from "node:zlib"

import type { SqlExecutor } from "@itservant/core/worker"

const DEFAULT_FURS_CSV_URL =
  "https://www.fu.gov.si/fileadmin/prenosi/DURS_zavezanci_PO_csv.zip"

const SP_OR_NATURAL_PERSON_RE =
  /(?:^|[\s,])s\.?\s*p\.?(?:$|[\s,.])|\bsamostojni\s+podjetnik|\bfizi[čc]na\s+oseba/i

export interface FursLegalEntityRow {
  taxId: string
  registrationNo: string | null
  name: string
  nameNormalized: string
  address: string | null
  postalCode: string | null
  city: string | null
  legalForm: string | null
  isVatPayer: boolean
}

export interface FursRegistrySyncResult {
  fetchedRows: number
  skippedNaturalPersons: number
  upsertedRows: number
}

export function normalizeCompanyName(raw: string): string {
  return raw
    .normalize("NFD")
    .replaceAll(/[\u{0300}-\u{036F}]/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, " ")
    .trim()
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = []
  let current = ""
  let inQuotes = false

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
      continue
    }
    if (ch === delimiter && !inQuotes) {
      fields.push(current.trim())
      current = ""
      continue
    }
    current += ch
  }
  fields.push(current.trim())

  return fields
}

function extractLegalForm(name: string, explicitForm?: string): string | null {
  if (explicitForm && explicitForm.trim()) {
    return explicitForm.trim()
  }
  const match =
    /\b(d\.o\.o\.|d\.d\.|k\.d\.|d\.n\.o\.|zavod|društvo|občina|zadruga|s\.p\.)\b/i.exec(
      name
    )

  return match ? match[1]!.toLowerCase() : null
}

function parseSlovenianAddress(rawAddress: string): {
  address: string | null
  postalCode: string | null
  city: string | null
} {
  const clean = rawAddress.trim()
  if (!clean) return { address: null, postalCode: null, city: null }
  const commaIdx = clean.lastIndexOf(",")
  if (commaIdx === -1) {
    return { address: clean, postalCode: null, city: null }
  }
  const street = clean.slice(0, commaIdx).trim() || null
  const tail = clean.slice(commaIdx + 1).trim()
  const postalMatch = /^(\d{4})\s+(.+)$/.exec(tail)
  if (postalMatch) {
    return {
      address: street,
      postalCode: postalMatch[1]!,
      city: postalMatch[2]!.trim() || null,
    }
  }

  return { address: clean, postalCode: null, city: null }
}

export function parseFursLegalEntityCsv(csvText: string): {
  entities: FursLegalEntityRow[]
  skippedNaturalPersons: number
} {
  const lines = csvText
    .replace(/^\u{FEFF}/u, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    return { entities: [], skippedNaturalPersons: 0 }
  }

  const firstLine = lines[0]!
  const delimiter = firstLine.includes(";") ? ";" : ","
  const headerFields = splitCsvLine(firstLine, delimiter).map((h) =>
    h.toLowerCase()
  )
  const isOfficialFursLayout =
    headerFields.some((h) => h.includes("ime zavezanca")) &&
    headerFields.some(
      (h) => h.includes("davčna številka") || h.includes("davcna stevilka")
    )

  const hasHeader =
    isOfficialFursLayout ||
    headerFields.some(
      (h) => h.includes("davc") || h.includes("davč") || h.includes("tax")
    ) ||
    headerFields.some((h) => h.includes("naziv") || h.includes("name"))

  const startIndex = hasHeader ? 1 : 0
  const entities: FursLegalEntityRow[] = []
  let skippedNaturalPersons = 0

  for (let i = startIndex; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]!, delimiter)
    if (cols.length < 3) continue

    let rawTax: string
    let rawReg: string | null
    let name: string
    let address: string | null
    let postalCode: string | null
    let city: string | null
    let rawForm: string | undefined
    let isVatPayer: boolean

    if (isOfficialFursLayout && cols.length >= 8) {
      rawTax = (cols[2] ?? "").replace(/^SI/i, "").replaceAll(/\s+/g, "")
      if (!/^\d{8}$/.test(rawTax)) continue
      rawReg = (cols[3] ?? "").replaceAll(/\s+/g, "") || null
      name = (cols[6] ?? "").trim()
      if (!name) continue
      const parsedAddr = parseSlovenianAddress(cols[7] ?? "")
      address = parsedAddr.address
      postalCode = parsedAddr.postalCode
      city = parsedAddr.city
      isVatPayer = (cols[1] ?? "").trim() === "*"
    } else {
      rawTax = (cols[0] ?? "").replace(/^SI/i, "").replaceAll(/\s+/g, "")
      if (!/^\d{8}$/.test(rawTax)) continue
      rawReg = (cols[1] ?? "").replaceAll(/\s+/g, "") || null
      name = (cols[2] ?? "").trim()
      if (!name) continue
      address = (cols[3] ?? "").trim() || null
      postalCode = (cols[4] ?? "").trim() || null
      city = (cols[5] ?? "").trim() || null
      rawForm = (cols[6] ?? "").trim() || undefined
      const rawVat = (cols[7] ?? cols.at(-1) ?? "").trim().toUpperCase()
      isVatPayer = ["1", "D", "DA", "TRUE", "ZAVEZANEC"].includes(rawVat)
    }

    if (
      SP_OR_NATURAL_PERSON_RE.test(name) ||
      (rawForm && SP_OR_NATURAL_PERSON_RE.test(rawForm))
    ) {
      skippedNaturalPersons += 1
      continue
    }

    const legalForm = extractLegalForm(name, rawForm)
    if (legalForm && SP_OR_NATURAL_PERSON_RE.test(legalForm)) {
      skippedNaturalPersons += 1
      continue
    }

    entities.push({
      taxId: rawTax,
      registrationNo: rawReg,
      name,
      nameNormalized: normalizeCompanyName(name),
      address,
      postalCode,
      city,
      legalForm,
      isVatPayer,
    })
  }

  return { entities, skippedNaturalPersons }
}

function decodeFursPayload(buf: Buffer): string {
  let raw = buf
  if (
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    buf[2] === 0x03 &&
    buf[3] === 0x04
  ) {
    // Locate End of Central Directory (0x06054b50) to support streaming ZIP descriptors
    let eocd = -1
    for (
      let i = buf.length - 22;
      i >= Math.max(0, buf.length - 65_557);
      i -= 1
    ) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        eocd = i
        break
      }
    }
    if (eocd >= 0) {
      const cdOffset = buf.readUInt32LE(eocd + 16)
      if (buf.readUInt32LE(cdOffset) === 0x02014b50) {
        const method = buf.readUInt16LE(cdOffset + 10)
        const compSize = buf.readUInt32LE(cdOffset + 20)
        const localOffset = buf.readUInt32LE(cdOffset + 42)
        const fnLen = buf.readUInt16LE(localOffset + 26)
        const exLen = buf.readUInt16LE(localOffset + 28)
        const dataStart = localOffset + 30 + fnLen + exLen
        const compressed = buf.subarray(dataStart, dataStart + compSize)
        raw = method === 8 ? inflateRawSync(compressed) : compressed
      }
    }
  }
  try {
    const utf8Decoder = new TextDecoder("utf-8", { fatal: true })

    return utf8Decoder.decode(raw)
  } catch {
    const win1250Decoder = new TextDecoder("windows-1250")

    return win1250Decoder.decode(raw)
  }
}

export async function syncFursLegalEntityRegistry(input: {
  sql: SqlExecutor
  csvUrl?: string
  fetchFn?: typeof fetch
  logger?: {
    info: (msg: string, meta?: Record<string, unknown>) => void
    warn: (msg: string, meta?: Record<string, unknown>) => void
  }
}): Promise<FursRegistrySyncResult> {
  const url =
    input.csvUrl?.trim() ||
    process.env.FURS_LEGAL_ENTITIES_CSV_URL?.trim() ||
    DEFAULT_FURS_CSV_URL
  const fetchImpl = input.fetchFn ?? fetch

  let payloadBuf: Buffer | null = null
  if (url.startsWith("file://")) {
    payloadBuf = await readFile(fileURLToPath(url))
  } else {
    let lastErr: unknown
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const res = await fetchImpl(url, {
          headers: {
            "user-agent":
              "Mozilla/5.0 (compatible; geopodatki.si/1.0; +https://geopodatki.si)",
            accept: "application/zip,text/csv,text/plain;q=0.9,*/*;q=0.8",
            connection: "close",
          },
          signal: AbortSignal.timeout(60_000),
        })
        if (!res.ok) {
          throw new Error(
            `FURS CSV fetch failed with HTTP ${String(res.status)}`
          )
        }
        payloadBuf = Buffer.from(await res.arrayBuffer())
        break
      } catch (err) {
        lastErr = err
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, attempt * 1500))
        }
      }
    }
    if (!payloadBuf) {
      throw lastErr instanceof Error
        ? lastErr
        : new Error("FURS CSV fetch failed after 3 attempts")
    }
  }

  const csvText = decodeFursPayload(payloadBuf)
  const { entities, skippedNaturalPersons } = parseFursLegalEntityCsv(csvText)

  const dedupedMap = new Map<string, FursLegalEntityRow>()
  for (const row of entities) {
    dedupedMap.set(row.taxId, row)
  }
  const deduped = Array.from(dedupedMap.values())

  const BATCH_SIZE = 5000
  let upsertedRows = 0
  for (let i = 0; i < deduped.length; i += BATCH_SIZE) {
    const batch = deduped.slice(i, i + BATCH_SIZE)
    await input.sql(
      `INSERT INTO ops.furs_registry (
         tax_id, registration_no, name, name_normalized,
         address, postal_code, city, legal_form, is_vat_payer, synced_at
       )
       SELECT
         u.tax_id, u.registration_no, u.name, u.name_normalized,
         u.address, u.postal_code, u.city, u.legal_form, u.is_vat_payer, now()
       FROM UNNEST(
         $1::text[], $2::text[], $3::text[], $4::text[],
         $5::text[], $6::text[], $7::text[], $8::text[], $9::boolean[]
       ) AS u(
         tax_id, registration_no, name, name_normalized,
         address, postal_code, city, legal_form, is_vat_payer
       )
       ON CONFLICT (tax_id) DO UPDATE SET
         registration_no = EXCLUDED.registration_no,
         name = EXCLUDED.name,
         name_normalized = EXCLUDED.name_normalized,
         address = EXCLUDED.address,
         postal_code = EXCLUDED.postal_code,
         city = EXCLUDED.city,
         legal_form = EXCLUDED.legal_form,
         is_vat_payer = EXCLUDED.is_vat_payer,
         synced_at = now()`,
      [
        batch.map((r) => r.taxId),
        batch.map((r) => r.registrationNo),
        batch.map((r) => r.name),
        batch.map((r) => r.nameNormalized),
        batch.map((r) => r.address),
        batch.map((r) => r.postalCode),
        batch.map((r) => r.city),
        batch.map((r) => r.legalForm),
        batch.map((r) => r.isVatPayer),
      ]
    )
    upsertedRows += batch.length
  }

  input.logger?.info("FURS legal entity registry synced", {
    fetchedRows: entities.length,
    skippedNaturalPersons,
    upsertedRows,
  })

  return {
    fetchedRows: entities.length,
    skippedNaturalPersons,
    upsertedRows,
  }
}
