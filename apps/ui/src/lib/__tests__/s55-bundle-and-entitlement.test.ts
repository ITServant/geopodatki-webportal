import { describe, expect, it, vi } from "vitest"

import { assertEntitlement } from "../analiza-export-gate"
import {
  fetchSubjectBundleSingleQuery,
  recordSubjectLookupMiss,
  resolveSubjectKeyPhase1,
  type GeoPoolLike,
} from "../subject-bundle"

describe("S55 Entitlement Matrix & Two-Phase Single-Query Bundle", () => {
  it("enforces STANOVANJE and pdf_report_investor archetype rules with 403", async () => {
    const dxfStanovanje = await assertEntitlement(
      { orderId: null },
      "dxf",
      "10000001",
      "STANOVANJE"
    )
    expect(dxfStanovanje.allowed).toBe(false)
    expect(dxfStanovanje.status).toBe(403)
    expect(dxfStanovanje.reason).toBe("ARCHETYPE_FORBIDDEN_ARTIFACT")

    const gpkgStanovanje = await assertEntitlement(
      { orderId: null },
      "gpkg",
      "10000001",
      "STANOVANJE"
    )
    expect(gpkgStanovanje.status).toBe(403)

    const investorParcela = await assertEntitlement(
      { orderId: null },
      "pdf_report_investor",
      "10000001",
      "PARCELA"
    )
    expect(investorParcela.status).toBe(403)
    expect(investorParcela.reason).toBe("ARCHETYPE_FORBIDDEN_ARTIFACT")
  })

  it("deduplicates concurrent single-flight bundle lookups and honors 1h negative cache", async () => {
    let queryCalls = 0
    const mockPool = {
      query: vi.fn(async (sql: string) => {
        queryCalls++
        if (sql.includes("cadastre.fn_subject_bundle")) {
          await new Promise((r) => setTimeout(r, 15))

          return {
            rows: [
              {
                bundle: {
                  found: true,
                  advisory_lock_acquired: true,
                  subject_key: "parcel:9990001",
                  parcel: {
                    eid: "9990001",
                    ko_id: 9999,
                    ko_name: "TEST KO",
                    parcel_number: "1/1",
                    municipality: "Ljubljana",
                    area_official_m2: 500,
                    area_geom_m2: 500,
                    boundary_status: "UREJENA",
                    centroid_d96_x: 461500,
                    centroid_d96_y: 100500,
                    existing_fz: 0.2,
                    elev_m: 300,
                    slope_deg: 2,
                  },
                },
              },
            ],
          }
        }

        return { rows: [] }
      }),
    } as unknown as GeoPoolLike

    const [a, b] = await Promise.all([
      fetchSubjectBundleSingleQuery(mockPool, "parcel", "9990001"),
      fetchSubjectBundleSingleQuery(mockPool, "parcel", "9990001"),
    ])

    expect(a?.found).toBe(true)
    expect(b?.found).toBe(true)
    expect(queryCalls).toBe(1)

    await recordSubjectLookupMiss(mockPool, "ko:9999:999/9")
    const phase1Miss = await resolveSubjectKeyPhase1(mockPool, {
      type: "parcel",
      koId: 9999,
      parcelNumber: "999/9",
    })
    expect(phase1Miss).toEqual({
      kind: "miss",
      subjectKey: "ko:9999:999/9",
    })
  })
})
