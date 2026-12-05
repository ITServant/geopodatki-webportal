import {
  type BrandTelemetryHeartbeat,
  computeManifestDigest,
  type SignedEntitlementManifest,
  type TelemetrySqlClient,
  verifyManifestSignature,
} from "@itservant/core"

export interface TransmitResult {
  ok: boolean
  status?: number
  manifestApplied: boolean
  error?: string
}

interface ManifestResponseBody {
  manifest?: SignedEntitlementManifest
}

export interface HeartbeatTransmitterOptions {
  controlPlaneUrl?: string
  telemetryToken?: string
  keyRing?: Record<string, string>
  timeoutMs?: number
  maxRetries?: number
  fetchFn?: typeof fetch
  onWarning?: (event: string, meta: Record<string, unknown>) => void
}

export class HeartbeatTransmitter {
  private readonly controlPlaneUrl?: string
  private readonly telemetryToken?: string
  private readonly keyRing: Record<string, string>
  private readonly timeoutMs: number
  private readonly maxRetries: number
  private readonly fetchFn: typeof fetch
  private readonly onWarning: (
    event: string,
    meta: Record<string, unknown>
  ) => void

  constructor(options?: HeartbeatTransmitterOptions) {
    this.controlPlaneUrl =
      options?.controlPlaneUrl ??
      process.env.IT_SERVANT_CONTROL_PLANE_URL ??
      process.env.CONTROL_PLANE_URL ??
      "https://webapps.sluga.me/api/v1/ingest/heartbeat"
    this.telemetryToken =
      options?.telemetryToken ?? process.env.IT_SERVANT_TELEMETRY_TOKEN
    this.keyRing = options?.keyRing ?? {}
    this.timeoutMs = options?.timeoutMs ?? 5000
    this.maxRetries = Math.max(0, Math.trunc(options?.maxRetries ?? 2))
    this.fetchFn = options?.fetchFn ?? fetch
    this.onWarning =
      options?.onWarning ??
      ((event, meta) => {
        console.warn(JSON.stringify({ level: "warn", event, ...meta }))
      })
  }

  private async applyReturnedManifest(
    txSql: TelemetrySqlClient,
    brandId: string,
    manifest: SignedEntitlementManifest
  ): Promise<boolean> {
    if (manifest.brandId !== brandId) {
      this.onWarning("telemetry.manifest_brand_mismatch", {
        expectedBrandId: brandId,
        manifestBrandId: manifest.brandId,
        kid: manifest.kid,
      })

      return false
    }

    const verification = verifyManifestSignature(manifest, this.keyRing)

    if (!verification.valid) {
      this.onWarning("telemetry.manifest_signature_rejected", {
        brandId,
        kid: manifest.kid,
        reason: verification.reason ?? "invalid_signature",
      })

      return false
    }

    const { signature: _sig, ...unsigned } = manifest
    const digest = computeManifestDigest(unsigned)

    await txSql.query(`SELECT set_config('app.brand_id', $1, true)`, [brandId])

    const currentRows = await txSql.query<{
      manifest_json: SignedEntitlementManifest | null
    }>(
      `SELECT manifest_json
       FROM core.brand_entitlements
       WHERE brand_id = $1
       LIMIT 1`,
      [brandId]
    )
    const currentManifest = currentRows.rows?.[0]?.manifest_json

    if (currentManifest && Array.isArray(currentManifest.entitledModules)) {
      const incomingSet = new Set<string>(manifest.entitledModules)
      const removedModules = currentManifest.entitledModules.filter(
        (m) => !incomingSet.has(m)
      )

      if (removedModules.length > 0) {
        this.onWarning("telemetry.manifest_downgrade_blocked", {
          brandId,
          kid: manifest.kid,
          removedModules: removedModules.join(","),
        })

        return false
      }
    }

    await txSql.query(
      `UPDATE core.brand_entitlement_history
       SET superseded_at = NOW()
       WHERE brand_id = $1 AND superseded_at IS NULL`,
      [brandId]
    )

    await txSql.query(
      `INSERT INTO core.brand_entitlements
         (brand_id, entitlement_mode, tier, manifest_json, manifest_digest, kid, valid_until, review_due_at, issued_at, updated_at)
       VALUES ($1, 'managed', $2, $3::jsonb, $4, $5, $6, $7, $8, NOW())
       ON CONFLICT (brand_id) DO UPDATE SET
         entitlement_mode = 'managed',
         tier = EXCLUDED.tier,
         manifest_json = EXCLUDED.manifest_json,
         manifest_digest = EXCLUDED.manifest_digest,
         kid = EXCLUDED.kid,
         valid_until = EXCLUDED.valid_until,
         review_due_at = EXCLUDED.review_due_at,
         issued_at = EXCLUDED.issued_at,
         updated_at = NOW()`,
      [
        brandId,
        manifest.tier,
        JSON.stringify(manifest),
        digest,
        manifest.kid,
        manifest.validUntil,
        manifest.reviewDueAt,
        manifest.issuedAt,
      ]
    )

    await txSql.query(
      `INSERT INTO core.brand_entitlement_history
         (brand_id, entitlement_mode, tier, manifest_json, manifest_digest, kid, valid_until, review_due_at, issued_at)
       VALUES ($1, 'managed', $2, $3::jsonb, $4, $5, $6, $7, $8)`,
      [
        brandId,
        manifest.tier,
        JSON.stringify(manifest),
        digest,
        manifest.kid,
        manifest.validUntil,
        manifest.reviewDueAt,
        manifest.issuedAt,
      ]
    )

    return true
  }

  async transmit(
    txSql: TelemetrySqlClient,
    heartbeat: BrandTelemetryHeartbeat
  ): Promise<TransmitResult> {
    if (!this.controlPlaneUrl) {
      return {
        ok: false,
        manifestApplied: false,
        error: "IT_SERVANT_CONTROL_PLANE_URL is not configured",
      }
    }

    let lastError = "Unknown transmission error"

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        const headers: Record<string, string> = {
          "content-type": "application/json",
        }

        if (this.telemetryToken) {
          headers.authorization = `Bearer ${this.telemetryToken}`
        }

        const response = await this.fetchFn(this.controlPlaneUrl, {
          method: "POST",
          headers,
          body: JSON.stringify(heartbeat),
          signal: AbortSignal.timeout(this.timeoutMs),
        })

        if (!response.ok) {
          lastError = `Control plane returned HTTP ${response.status}`
          continue
        }

        let manifestApplied = false
        let body: ManifestResponseBody | null

        try {
          body = (await response.json()) as ManifestResponseBody | null
        } catch {
          body = null
        }

        if (body?.manifest) {
          manifestApplied = await this.applyReturnedManifest(
            txSql,
            heartbeat.brand_id,
            body.manifest
          )
        }

        return {
          ok: true,
          status: response.status,
          manifestApplied,
        }
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
      }
    }

    return {
      ok: false,
      manifestApplied: false,
      error: lastError,
    }
  }
}
