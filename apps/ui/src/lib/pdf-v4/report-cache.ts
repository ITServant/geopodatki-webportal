import { createHash } from "node:crypto"

import type { ReportV4CacheKeyParts, ReportV4Input } from "./types"

export const REPORT_V4_SCHEMA_VERSION = "v4.0.0"
export const REPORT_V4_RENDERER_VERSION = "pdf-v4-3pass-2.6.1"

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
  const payload = JSON.stringify({
    subjectKey: input.subjectKey,
    archetype: input.archetype,
    classifierVersion: input.classifierVersion,
    parcelBundleHash: input.parcelBundleHash,
    reportSchemaVersion: REPORT_V4_SCHEMA_VERSION,
    sectionSetHash,
    rendererVersion: REPORT_V4_RENDERER_VERSION,
    provenance: input.provenance,
    regimeCount: input.regimes.length,
    maps: input.maps.map((m) => m.contentHash),
    generatedAtIso: input.generatedAtIso,
    branding: brandingFingerprint,
  })

  return createHash("sha256").update(payload).digest("hex")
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
