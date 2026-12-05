import { describe, expect, it } from "vitest"

import {
  assertNoCrossSchemaForeignKeys,
  CMS_SCHEMA,
  commerceSchema,
  coreSchema,
  DRIZZLE_SCHEMA_FILTER,
  opsSchema,
} from "./dual-plane.js"

describe("dual-plane Drizzle schema isolation", () => {
  it("isolates Drizzle schemas from public", () => {
    expect(CMS_SCHEMA).toBe("public")
    expect(DRIZZLE_SCHEMA_FILTER).toEqual(["core", "ops", "commerce"])
    expect(coreSchema.schemaName).toBe("core")
    expect(opsSchema.schemaName).toBe("ops")
    expect(commerceSchema.schemaName).toBe("commerce")
  })

  it("allows intra-plane foreign keys and rejects public.* foreign keys", () => {
    expect(() =>
      assertNoCrossSchemaForeignKeys(
        "CREATE TABLE ops.allocations (asset_id uuid REFERENCES ops.assets(id));"
      )
    ).not.toThrow()

    expect(() =>
      assertNoCrossSchemaForeignKeys(
        'CREATE TABLE ops.bad (client_id integer REFERENCES "public".clients(id));'
      )
    ).toThrow(/Dual-plane violation/)
  })
})
