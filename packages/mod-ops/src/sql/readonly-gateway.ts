import type { OpsSqlExecutor } from "../commands/command-bus.js"

const FORBIDDEN_SQL_RE =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|COPY|EXECUTE|CALL|SET|RESET|PREPARE|DEALLOCATE|PG_SLEEP|DBLINK|LO_IMPORT|LO_EXPORT|PG_READ_FILE)\b/i

export interface PinnedOpsSqlExecutor extends OpsSqlExecutor {
  withConnection?: <R>(
    fn: (pinnedSql: OpsSqlExecutor) => Promise<R>
  ) => Promise<R>
}

export async function executeReadOnlySql<T = Record<string, unknown>>(
  sql: PinnedOpsSqlExecutor,
  actorId: string,
  rawSql: string,
  params: unknown[] = []
): Promise<{ rows: T[]; capped: boolean }> {
  const trimmed = rawSql.trim().replaceAll(/;+$/g, "").trim()
  if (!/^SELECT\b/i.test(trimmed)) {
    throw new Error("Read-only SQL gateway accepts SELECT queries only")
  }
  if (trimmed.includes(";") || FORBIDDEN_SQL_RE.test(trimmed)) {
    throw new Error("Read-only SQL gateway rejected forbidden SQL keywords")
  }

  const runOnConnection = async (conn: OpsSqlExecutor) => {
    await conn.query("BEGIN")
    try {
      await conn.query("SET TRANSACTION READ ONLY")
      await conn.query("SET LOCAL statement_timeout = '5000ms'")
      const wrapped = `SELECT * FROM (${trimmed}) AS _gw LIMIT 1001`
      const res = await conn.query<T>(wrapped, params)
      await conn.query("COMMIT")

      const capped = res.rows.length > 1000
      const rows = capped ? res.rows.slice(0, 1000) : res.rows

      return { rows, capped }
    } catch (err) {
      await conn.query("ROLLBACK")
      throw err
    }
  }

  try {
    return sql.withConnection
      ? await sql.withConnection(runOnConnection)
      : await runOnConnection(sql)
  } finally {
    try {
      await sql.query(
        `INSERT INTO ops.command_event (command_id, event_type, actor_id, detail)
         SELECT id, 'readonly_sql_gateway', $1, $2::jsonb
         FROM ops.command
         ORDER BY created_at DESC
         LIMIT 1`,
        [actorId, JSON.stringify({ sqlPreview: trimmed.slice(0, 120) })]
      )
    } catch {
      // ignore if ops.command has no rows in unit tests
    }
  }
}
