import { describe, expect, it, vi } from "vitest"

import {
  parseFursLegalEntityCsv,
  syncFursLegalEntityRegistry,
} from "../furs-registry-sync.js"
import { detectMissingEorOutage } from "../minimax-outbox-worker.js"
import { runPisrsWatchdog } from "../pisrs-watch.js"
import {
  buildEpcSepaQrPayload,
  runSepaProformaLifecycle,
} from "../sepa-proforma-lifecycle.js"

describe("S47.2 Worker Scheduled & Lifecycle Jobs", () => {
  it("parses FURS CSV and strictly filters out s.p. / natural persons", async () => {
    const csv = [
      "Davčna številka;Matična številka;Naziv;Naslov;Poštna številka;Kraj;Pravna oblika;Zavezanec za DDV",
      "SI41827295;3955109000;ECO-VIVO d.o.o.;Krakovska ulica 35;1000;Ljubljana;d.o.o.;0",
      "SI12345678;9876543000;Janez Novak s.p.;Dunajska 1;1000;Ljubljana;s.p.;1",
      "SI87654321;1122334000;Geodetski zavod d.d.;Celovška 20;1000;Ljubljana;d.d.;1",
    ].join("\n")

    const parsed = parseFursLegalEntityCsv(csv)
    expect(parsed.skippedNaturalPersons).toBe(1)
    expect(parsed.entities).toHaveLength(2)
    expect(parsed.entities[0]?.taxId).toBe("41827295")
    expect(parsed.entities[0]?.nameNormalized).toBe("eco vivo d o o")
    expect(parsed.entities[0]?.isVatPayer).toBe(false)
    expect(parsed.entities[1]?.isVatPayer).toBe(true)

    const queries: { text: string; params?: readonly unknown[] }[] = []
    const sql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      queries.push({ text, params })

      return []
    }

    const fetchFn = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: async () => csv,
      arrayBuffer: async () => Buffer.from(csv, "utf8"),
    } as unknown as Response)

    const res = await syncFursLegalEntityRegistry({
      sql,
      csvUrl: "https://fu.gov.si/test.csv",
      fetchFn: fetchFn as unknown as typeof fetch,
    })

    expect(res).toEqual({
      fetchedRows: 2,
      skippedNaturalPersons: 1,
      upsertedRows: 2,
    })
    expect(queries).toHaveLength(1)
    expect(queries[0]?.text).toContain("INSERT INTO ops.furs_registry")
  })

  it("runs weekly PISRS watchdog and flags legislative diff", async () => {
    const inserted: unknown[][] = []
    const geoSql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      if (text.includes("FROM cadastre_meta.legalization_regime")) {
        return [
          {
            id: "gz1-art-150",
            act: "GZ-1",
            article: "150. člen",
            status: "enacted",
            cutoff_date: "2005-01-01",
            effective_from: "2022-06-01",
            repealed_at: null,
            reviewed_by: null,
          },
        ] as unknown as readonly T[]
      }
      if (text.includes("FROM cadastre_meta.legalization_verification_log")) {
        return [
          {
            pisrs_diff_summary:
              "Brez sprememb: Gradbeni zakon (GZ-1) (ZAKO8244:2025-11-01:veljaven)",
            pisrs_checked_at: "2026-12-01T06:00:00Z",
          },
        ] as unknown as readonly T[]
      }
      if (
        text.includes("INSERT INTO cadastre_meta.legalization_verification_log")
      ) {
        inserted.push([...(params ?? [])])
      }

      return []
    }

    const fetchFn = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: "ZAKO8244",
        naziv: "Gradbeni zakon (GZ-1)",
        datumZadnjeSpremembe: "2026-12-10",
        veljavnost: "veljaven",
      }),
    } as Response)

    const res = await runPisrsWatchdog({
      geoSql,
      fetchFn: fetchFn as unknown as typeof fetch,
      now: new Date("2026-12-12T06:00:00Z"),
    })

    expect(res.diffDetected).toBe(true)
    expect(res.diffSummary).toContain("SPREMEMBA ZAKONODAJE")
    expect(res.rulesSha256).toHaveLength(64)
    expect(inserted).toHaveLength(1)
  })

  it("sends SEPA reminder at due_date - 3 days with EPC QR (BCD) and expires overdue proformas", async () => {
    const queries: { text: string; params?: readonly unknown[] }[] = []
    const now = new Date("2026-12-12T10:00:00Z")

    const sql = async <T = Record<string, unknown>>(
      text: string,
      params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      queries.push({ text, params })
      if (text.includes("FROM ops.order_ext")) {
        return [
          {
            order_id: "11111111-2222-3333-4444-555555555555",
            proforma_status: "awaiting_payment",
            created_at: "2026-11-30T09:00:00Z",
            expires_at: "2026-12-14T09:00:00Z",
            reminder_sent_at: null,
            unit_amount_cents: 1900,
            buyer_email: "kupec@example.si",
          },
          {
            order_id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
            proforma_status: "reminded",
            created_at: "2026-12-01T09:00:00Z",
            expires_at: "2026-12-11T09:00:00Z",
            reminder_sent_at: "2026-12-04T09:00:00Z",
            unit_amount_cents: 4900,
            buyer_email: "poteklo@example.si",
          },
        ] as unknown as readonly T[]
      }

      return []
    }

    const res = await runSepaProformaLifecycle({ sql, now })
    expect(res).toEqual({ reminded: 1, expired: 1 })

    const epc = buildEpcSepaQrPayload({
      amountEurCents: 1900,
      reference: "SI00 11111111",
    })
    expect(epc).toContain("BCD\n002\n1\nSCT\nREVOLT21\nECO-VIVO d.o.o.")
    expect(epc).toContain("LT063250086207963485\nEUR19.00")

    expect(
      queries.some((q) => q.text.includes("proforma_status = 'reminded'"))
    ).toBe(true)
    expect(
      queries.some((q) => q.text.includes("proforma_status = 'expired_unpaid'"))
    ).toBe(true)
  })

  it("flags 48-hour missing-EOR FURS outage alert when stale card items exist", async () => {
    const sql = async <T = Record<string, unknown>>(
      _text: string,
      _params?: readonly unknown[]
    ): Promise<readonly T[]> => {
      return [{ cnt: 2 }] as unknown as readonly T[]
    }

    const res = await detectMissingEorOutage({
      sql,
      now: new Date("2026-12-12T10:00:00Z"),
    })
    expect(res).toEqual({ outageAlert: true, missingEorCount: 2 })
  })
})
