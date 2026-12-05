export interface MigrationSql {
  query: (text: string, params?: unknown[]) => Promise<unknown>
}

export interface MigrationContext {
  sql: MigrationSql
  schema: string
}

export default {
  id: "mod-forms/202611051204_form_records",
  module: "mod-forms" as const,
  description: "Create mod_forms schema and dynamic form submission records",
  mode: "tx" as const,
  phase: "expand" as const,
  up: async (ctx: MigrationContext): Promise<void> => {
    await ctx.sql.query(`
      CREATE SCHEMA IF NOT EXISTS mod_forms;

      CREATE TABLE IF NOT EXISTS mod_forms.form_submissions (
        id           text PRIMARY KEY,
        form_id      text NOT NULL,
        version      text NOT NULL,
        stage        text NOT NULL,
        answers      jsonb NOT NULL,
        created_at   timestamptz NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS form_submissions_form_idx
        ON mod_forms.form_submissions (form_id, version);
    `)
  },
}
