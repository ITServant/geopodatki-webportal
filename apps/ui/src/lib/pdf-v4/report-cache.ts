import { createHash } from "node:crypto"

import type { ReportV4CacheKeyParts, ReportV4Input } from "./types"

export const REPORT_V4_SCHEMA_VERSION = "v4.0.0"
export const REPORT_V4_RENDERER_VERSION = "pdf-v4-3pass-2.8.2"

export interface ReportCacheSqlClient {
  query: (
    sql: string,
    params?: readonly unknown[]
  ) => Promise<{ rows: Record<string, unknown>[] }>
}

export interface CachedReportArtifact {
  artifactKey: string
  artifactSha256: string
  renderedAt: string
}

export function computeSectionSetHash(sectionIds: readonly string[]): string {
  return createHash("sha256")
    .update(sectionIds.join("|"))
    .digest("hex")
    .slice(0, 16)
}

export interface ReportProvenanceSidecar {
  source_register?: string | null
  datum_stanja?: string | null
  pipeline_run_id?: string | null
  cadence_days?: number | null
}

export interface ReportPayloadKeyInput {
  subjectKey: string
  archetype?: string | null
  classifierVersion?: string | null
  parcelBundleHash?: string | null
  reportSchemaVersion?: string | null
  sectionSetHash?: string | null
  sectionPayloads?: Record<string, unknown> | null
  regimeIds?: readonly string[]
  provenance?: Record<string, ReportProvenanceSidecar | unknown> | null
  mapHashes?: readonly string[]
  branding?: Record<string, unknown> | string | null
  featureSetHash?: string | null
  rendererVersion?: string | null
}

/**
 * RFC 8785-style canonical JSON serialization with recursively sorted object
 * keys and `undefined` properties stripped (matching JSON.stringify semantics).
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || value === undefined) return "null"
  if (typeof value === "number") {
    return Number.isFinite(value) ? JSON.stringify(value) : "null"
  }
  if (typeof value !== "object") {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort((a, b) => a.localeCompare(b))
  const pairs = keys.map(
    (k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`
  )

  return `{${pairs.join(",")}}`
}

/**
 * Unified deterministic SHA-256 report payload key used by BOTH:
 *   1. Route S3 cache (`dokument.pdf/route.ts`)
 *   2. PostGIS `cadastre.report_cache` (`computeDataFingerprint`)
 *
 * Intentionally excludes `generatedAtIso` / render date so midnight rollovers
 * do not cause spurious cache misses.
 */
export function computeReportPayloadKey(input: ReportPayloadKeyInput): string {
  const regimeIds = Array.from(
    new Set(
      (input.regimeIds ?? [])
        .map((id) => String(id).trim())
        .filter((id) => id.length > 0)
    )
  ).sort((a, b) => a.localeCompare(b))

  const mapHashes = (input.mapHashes ?? [])
    .map((h) => String(h).trim())
    .filter((h) => h.length > 0)

  const canonicalPayload = canonicalizeJson({
    subjectKey: input.subjectKey,
    archetype: input.archetype ?? null,
    classifierVersion: input.classifierVersion ?? null,
    parcelBundleHash: input.parcelBundleHash ?? null,
    reportSchemaVersion: input.reportSchemaVersion ?? REPORT_V4_SCHEMA_VERSION,
    sectionSetHash: input.sectionSetHash ?? null,
    sectionPayloads: input.sectionPayloads ?? null,
    regimeIds,
    provenance: input.provenance ?? null,
    mapHashes,
    branding: input.branding ?? null,
    featureSetHash: input.featureSetHash ?? null,
    rendererVersion: input.rendererVersion ?? REPORT_V4_RENDERER_VERSION,
  })

  return createHash("sha256").update(canonicalPayload).digest("hex")
}

export function computeDataFingerprint(
  input: ReportV4Input,
  sectionSetHash: string
): string {
  const brandingFingerprint = input.branding
    ? {
        mode: input.branding.mode ?? "standard",
        companyName: input.branding.companyName ?? null,
        subtitle: input.branding.subtitle ?? null,
        contactLine: input.branding.contactLine ?? null,
        accentHex: input.branding.accentHex ?? null,
        updatedAt: input.branding.updatedAt ?? null,
        logoSha256: input.branding.logoBytes
          ? createHash("sha256")
              .update(input.branding.logoBytes)
              .digest("hex")
              .slice(0, 16)
          : input.branding.logoDataUrl
            ? createHash("sha256")
                .update(input.branding.logoDataUrl)
                .digest("hex")
                .slice(0, 16)
            : (input.branding.logoUrl ?? null),
      }
    : null

  const provenanceSidecars: Record<string, ReportProvenanceSidecar> = {}
  for (const [datasetKey, entry] of Object.entries(input.provenance)) {
    if (!entry) continue
    const ext = entry as unknown as Record<string, unknown>
    provenanceSidecars[datasetKey] = {
      source_register:
        typeof ext.source_register === "string"
          ? ext.source_register
          : (entry.source ?? null),
      datum_stanja:
        typeof ext.datum_stanja === "string"
          ? ext.datum_stanja
          : (entry.as_of ?? null),
      pipeline_run_id:
        typeof ext.pipeline_run_id === "string" ? ext.pipeline_run_id : null,
      cadence_days: entry.cadence_days ?? null,
    }
  }

  const regimeIds = input.regimes.map((r) => {
    const rec = r as unknown as Record<string, unknown>
    if (typeof rec.id === "string" && rec.id.trim().length > 0) return rec.id
    if (
      typeof rec.externalId === "string" &&
      rec.externalId.trim().length > 0
    ) {
      return rec.externalId
    }

    return `${r.source}:${r.kind}:${r.nameSl}`
  })

  const featureSetHash = createHash("sha256")
    .update(
      canonicalizeJson({
        deepOpnUnlocked: Boolean(input.deepOpn),
        hasInvestorMetrics: Boolean(input.investorMetrics),
        hasRenValuation: Boolean(input.renValuation),
        hasEtnSales: Boolean(input.etnSales),
        hasEtnRentals: Boolean(input.etnRentals),
        hasS55Perks: Boolean(input.s55Perks),
      })
    )
    .digest("hex")
    .slice(0, 16)

  const j3aFingerprint = input.j3a
    ? {
        consentZoneIds: input.j3a.consentZones
          .map((z) => z.eidOmejit)
          .sort((a, b) => a.localeCompare(b)),
        regimeZoneIds: input.j3a.regimeZones
          .map((z) => z.posebniReId)
          .sort((a, b) => a.localeCompare(b)),
        bonitetaIds: input.j3a.bonitete
          .map((b) => `${b.eidBonite}:${String(b.boniteta)}`)
          .sort((a, b) => a.localeCompare(b)),
        provenance: {
          kn155: input.j3a.provenance.kn155,
          kn156: input.j3a.provenance.kn156,
          kn124: input.j3a.provenance.kn124,
        },
      }
    : null

  const j2Fingerprint = input.j2
    ? {
        ev: {
          matchMethod: input.j2.ev.matchMethod,
          eid: input.j2.ev.eid,
          modelCode: input.j2.ev.modelCode,
          valueLevel: input.j2.ev.valueLevel,
          generalizedValueEur: input.j2.ev.generalizedValueEur,
          refDate: input.j2.ev.refDate,
          subjectType: input.j2.ev.subjectType,
          provenance: input.j2.ev.provenance,
        },
        emvZoneIds: input.j2.emvZones
          .map((z) => `${z.modelCode}:${z.zoneId}:${z.refDate}`)
          .sort((a, b) => a.localeCompare(b)),
        provenance: input.j2.provenance,
      }
    : null

  return computeReportPayloadKey({
    subjectKey: input.subjectKey,
    archetype: input.archetype,
    classifierVersion: input.classifierVersion,
    parcelBundleHash: input.parcelBundleHash,
    reportSchemaVersion: REPORT_V4_SCHEMA_VERSION,
    sectionSetHash,
    sectionPayloads: {
      areaM2: input.parcelAreaM2 ?? null,
      drsvHazardsCount: input.drsvHazards?.length ?? 0,
      opnParameters: input.opnParameters ?? null,
      deepOpnArticles:
        input.deepOpn?.articles?.map(
          (a) => `${a.articleNo}:${a.paragraphNo}`
        ) ?? null,
      hasBuildableHeadroom: Boolean(input.buildableHeadroom),
      knockoutCount: input.knockoutFlags?.length ?? 0,
      j3a: j3aFingerprint,
      j2: j2Fingerprint,
    },
    regimeIds,
    provenance: provenanceSidecars,
    mapHashes: input.maps.map((m) => m.contentHash),
    branding: brandingFingerprint,
    featureSetHash,
    rendererVersion: REPORT_V4_RENDERER_VERSION,
  })
}

export function buildReportV4CacheKey(
  input: ReportV4Input,
  sectionIds: readonly string[]
): ReportV4CacheKeyParts {
  const sectionSetHash = computeSectionSetHash(sectionIds)
  const dataFingerprint = computeDataFingerprint(input, sectionSetHash)

  return {
    subjectKey: input.subjectKey,
    archetype: input.archetype,
    classifierVersion: input.classifierVersion,
    parcelBundleHash: input.parcelBundleHash,
    reportSchemaVersion: REPORT_V4_SCHEMA_VERSION,
    sectionSetHash,
    rendererVersion: REPORT_V4_RENDERER_VERSION,
    dataFingerprint,
  }
}

export async function lookupReportCache(
  db: ReportCacheSqlClient | null | undefined,
  key: ReportV4CacheKeyParts
): Promise<CachedReportArtifact | null> {
  if (!db) return null
  const res = await db.query(
    `SELECT artifact_key, artifact_sha256, rendered_at::text
     FROM cadastre.report_cache
     WHERE subject_key = $1
       AND data_fingerprint = $2
       AND classifier_version = $3
       AND parcel_bundle_hash = $4
       AND report_schema_version = $5
       AND section_set_hash = $6
       AND renderer_version = $7
     LIMIT 1`,
    [
      key.subjectKey,
      key.dataFingerprint,
      key.classifierVersion,
      key.parcelBundleHash,
      key.reportSchemaVersion,
      key.sectionSetHash,
      key.rendererVersion,
    ]
  )
  const row = res.rows[0]
  if (!row) return null

  return {
    artifactKey: String(row.artifact_key),
    artifactSha256: String(row.artifact_sha256),
    renderedAt: String(row.rendered_at),
  }
}

export async function upsertReportCache(
  db: ReportCacheSqlClient | null | undefined,
  key: ReportV4CacheKeyParts,
  artifactKey: string,
  artifactSha256: string
): Promise<void> {
  if (!db) return
  await db.query(
    `INSERT INTO cadastre.report_cache (
       subject_key,
       data_fingerprint,
       archetype,
       classifier_version,
       parcel_bundle_hash,
       report_schema_version,
       section_set_hash,
       renderer_version,
       artifact_key,
       artifact_sha256
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (subject_key, data_fingerprint) DO UPDATE SET
       archetype = EXCLUDED.archetype,
       classifier_version = EXCLUDED.classifier_version,
       parcel_bundle_hash = EXCLUDED.parcel_bundle_hash,
       report_schema_version = EXCLUDED.report_schema_version,
       section_set_hash = EXCLUDED.section_set_hash,
       renderer_version = EXCLUDED.renderer_version,
       artifact_key = EXCLUDED.artifact_key,
       artifact_sha256 = EXCLUDED.artifact_sha256,
       rendered_at = now()`,
    [
      key.subjectKey,
      key.dataFingerprint,
      key.archetype,
      key.classifierVersion,
      key.parcelBundleHash,
      key.reportSchemaVersion,
      key.sectionSetHash,
      key.rendererVersion,
      artifactKey,
      artifactSha256,
    ]
  )
}
