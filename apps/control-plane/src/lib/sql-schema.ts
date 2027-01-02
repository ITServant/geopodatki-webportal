export interface SqlColumnInfo {
  name: string
  dataType: string
  isNullable: boolean
  ordinalPosition: number
}

export interface SqlTableInfo {
  name: string
  type: "table" | "view"
  columns: SqlColumnInfo[]
}

export interface SqlSchemaInfo {
  name: string
  tables: SqlTableInfo[]
}

export interface RawSchemaColumnRow {
  table_schema: string
  table_name: string
  table_type: string
  column_name: string
  data_type: string
  is_nullable: string
  ordinal_position: number | string
}

const EXCLUDED_SCHEMAS = new Set([
  "pg_catalog",
  "information_schema",
  "pg_toast",
])

const SIMPLE_IDENTIFIER_RE = /^[a-z_][a-z0-9_]*$/

export function isExcludedSystemSchema(schemaName: string): boolean {
  const normalized = schemaName.trim().toLowerCase()
  if (!normalized) return true
  if (EXCLUDED_SCHEMAS.has(normalized)) return true

  return (
    normalized.startsWith("pg_temp_") || normalized.startsWith("pg_toast_temp_")
  )
}

export function quoteSqlIdentifier(identifier: string): string {
  const trimmed = identifier.trim()
  if (SIMPLE_IDENTIFIER_RE.test(trimmed)) {
    return trimmed
  }

  return `"${trimmed.replaceAll('"', '""')}"`
}

export function buildTableSelectSnippet(
  schemaName: string,
  tableName: string,
  limit = 50
): string {
  const safeLimit =
    Number.isSafeInteger(limit) && limit > 0 && limit <= 1000 ? limit : 50

  return `SELECT *\nFROM ${quoteSqlIdentifier(schemaName)}.${quoteSqlIdentifier(tableName)}\nLIMIT ${safeLimit}`
}

export function buildColumnSnippet(columnName: string): string {
  return quoteSqlIdentifier(columnName)
}

export function filterAndGroupSchemaRows(
  rows: RawSchemaColumnRow[]
): SqlSchemaInfo[] {
  const schemaMap = new Map<string, Map<string, SqlTableInfo>>()

  for (const row of rows) {
    const schemaName = row.table_schema?.trim()
    const tableName = row.table_name?.trim()
    const columnName = row.column_name?.trim()
    if (!schemaName || !tableName || !columnName) continue
    if (isExcludedSystemSchema(schemaName)) continue

    let tableMap = schemaMap.get(schemaName)
    if (!tableMap) {
      tableMap = new Map<string, SqlTableInfo>()
      schemaMap.set(schemaName, tableMap)
    }

    let tableInfo = tableMap.get(tableName)
    if (!tableInfo) {
      const normalizedType = (row.table_type ?? "").trim().toUpperCase()
      tableInfo = {
        name: tableName,
        type: normalizedType.includes("VIEW") ? "view" : "table",
        columns: [],
      }
      tableMap.set(tableName, tableInfo)
    }

    tableInfo.columns.push({
      name: columnName,
      dataType: (row.data_type ?? "unknown").trim(),
      isNullable: (row.is_nullable ?? "").trim().toUpperCase() === "YES",
      ordinalPosition: Number(row.ordinal_position) || 0,
    })
  }

  const schemas: SqlSchemaInfo[] = []
  for (const [schemaName, tableMap] of schemaMap) {
    // eslint-disable-next-line unicorn/prefer-iterator-to-array -- TS lib target is ES2022
    const tables = [...tableMap.values()]
      .map((table) => ({
        ...table,
        columns: [...table.columns].sort(
          (a, b) =>
            a.ordinalPosition - b.ordinalPosition ||
            a.name.localeCompare(b.name)
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
    schemas.push({ name: schemaName, tables })
  }

  return schemas.sort((a, b) => a.name.localeCompare(b.name))
}

function filterTablesByQuery(
  tables: SqlTableInfo[],
  q: string
): SqlTableInfo[] {
  const matchedTables: SqlTableInfo[] = []
  for (const table of tables) {
    if (table.name.toLowerCase().includes(q)) {
      matchedTables.push(table)
      continue
    }
    const matchedColumns = table.columns.filter(
      (col) =>
        col.name.toLowerCase().includes(q) ||
        col.dataType.toLowerCase().includes(q)
    )
    if (matchedColumns.length > 0) {
      matchedTables.push({ ...table, columns: matchedColumns })
    }
  }

  return matchedTables
}

export function filterSchemasByQuery(
  schemas: SqlSchemaInfo[],
  query: string
): SqlSchemaInfo[] {
  const q = query.trim().toLowerCase()
  if (!q) return schemas

  const result: SqlSchemaInfo[] = []
  for (const schema of schemas) {
    if (schema.name.toLowerCase().includes(q)) {
      result.push(schema)
      continue
    }

    const matchedTables = filterTablesByQuery(schema.tables, q)
    if (matchedTables.length > 0) {
      result.push({ name: schema.name, tables: matchedTables })
    }
  }

  return result
}
