import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { GET as sqlSchemaGet } from "@/app/api/ops/sql/route"
import {
  buildColumnSnippet,
  buildTableSelectSnippet,
  filterAndGroupSchemaRows,
  filterSchemasByQuery,
  isExcludedSystemSchema,
  quoteSqlIdentifier,
} from "@/lib/sql-schema"

const mockAuth = vi.fn()
const mockQuery = vi.fn()

vi.mock("@/lib/operator-auth", () => ({
  authorizeControlPlaneOperator: (...args: unknown[]) => mockAuth(...args),
}))

vi.mock("@/lib/ops-db", () => ({
  getOpsSqlExecutor: () => ({
    query: (...args: unknown[]) => mockQuery(...args),
  }),
}))

describe("sql-schema helpers", () => {
  it("excludes PostgreSQL system and temp schemas", () => {
    expect(isExcludedSystemSchema("pg_catalog")).toBe(true)
    expect(isExcludedSystemSchema("information_schema")).toBe(true)
    expect(isExcludedSystemSchema("pg_toast")).toBe(true)
    expect(isExcludedSystemSchema("pg_temp_12")).toBe(true)
    expect(isExcludedSystemSchema("ops")).toBe(false)
    expect(isExcludedSystemSchema("cadastre")).toBe(false)
  })

  it("quotes unsafe SQL identifiers safely", () => {
    expect(quoteSqlIdentifier("ops")).toBe("ops")
    expect(quoteSqlIdentifier("contact_message")).toBe("contact_message")
    expect(quoteSqlIdentifier("My Table")).toBe('"My Table"')
    expect(quoteSqlIdentifier('bad"name')).toBe('"bad""name"')
  })

  it("builds safe SELECT and column snippets", () => {
    expect(buildTableSelectSnippet("ops", "contact_message")).toBe(
      "SELECT *\nFROM ops.contact_message\nLIMIT 50"
    )
    expect(buildTableSelectSnippet("ops", "Bad Name", 20)).toBe(
      'SELECT *\nFROM ops."Bad Name"\nLIMIT 20'
    )
    expect(buildColumnSnippet("created_at")).toBe("created_at")
  })

  it("groups and sorts information_schema rows while filtering out system schemas", () => {
    const schemas = filterAndGroupSchemaRows([
      {
        table_schema: "pg_catalog",
        table_name: "pg_class",
        table_type: "BASE TABLE",
        column_name: "relname",
        data_type: "name",
        is_nullable: "NO",
        ordinal_position: 1,
      },
      {
        table_schema: "ops",
        table_name: "contact_message",
        table_type: "BASE TABLE",
        column_name: "email",
        data_type: "text",
        is_nullable: "NO",
        ordinal_position: 2,
      },
      {
        table_schema: "ops",
        table_name: "contact_message",
        table_type: "BASE TABLE",
        column_name: "id",
        data_type: "uuid",
        is_nullable: "NO",
        ordinal_position: 1,
      },
      {
        table_schema: "cadastre",
        table_name: "parcel_public_view",
        table_type: "VIEW",
        column_name: "parcel_number",
        data_type: "text",
        is_nullable: "YES",
        ordinal_position: 1,
      },
    ])

    expect(schemas.map((s) => s.name)).toEqual(["cadastre", "ops"])
    expect(schemas[0]?.tables[0]?.type).toBe("view")
    expect(schemas[1]?.tables[0]?.columns.map((c) => c.name)).toEqual([
      "id",
      "email",
    ])
  })

  it("filters schemas by schema, table, or column name", () => {
    const schemas = filterAndGroupSchemaRows([
      {
        table_schema: "ops",
        table_name: "contact_message",
        table_type: "BASE TABLE",
        column_name: "email",
        data_type: "text",
        is_nullable: "NO",
        ordinal_position: 1,
      },
      {
        table_schema: "core",
        table_name: "job_queue",
        table_type: "BASE TABLE",
        column_name: "queue",
        data_type: "text",
        is_nullable: "NO",
        ordinal_position: 1,
      },
    ])

    expect(filterSchemasByQuery(schemas, "email")).toHaveLength(1)
    expect(filterSchemasByQuery(schemas, "email")[0]?.name).toBe("ops")
    expect(filterSchemasByQuery(schemas, "job_queue")[0]?.name).toBe("core")
    expect(filterSchemasByQuery(schemas, "nonexistent")).toHaveLength(0)
  })
})

describe("GET /api/ops/sql schema endpoint", () => {
  beforeEach(() => {
    mockAuth.mockReset()
    mockQuery.mockReset()
  })

  it("rejects unauthorized operators", async () => {
    mockAuth.mockResolvedValueOnce({
      authorized: false,
      status: 401,
      error: "Unauthorized",
    })
    const req = new NextRequest("https://admin.geopodatki.si/api/ops/sql")
    const res = await sqlSchemaGet(req)
    expect(res.status).toBe(401)
  })

  it("returns grouped schemas for authorized operators", async () => {
    mockAuth.mockResolvedValueOnce({ authorized: true, actor: "admin" })
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          table_schema: "ops",
          table_name: "order_ext",
          table_type: "BASE TABLE",
          column_name: "order_id",
          data_type: "uuid",
          is_nullable: "NO",
          ordinal_position: 1,
        },
      ],
    })
    const req = new NextRequest("https://admin.geopodatki.si/api/ops/sql")
    const res = await sqlSchemaGet(req)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { schemas: { name: string }[] }
    expect(body.schemas).toHaveLength(1)
    expect(body.schemas[0]?.name).toBe("ops")
  })
})
