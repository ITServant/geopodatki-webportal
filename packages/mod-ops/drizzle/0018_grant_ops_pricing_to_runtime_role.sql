-- Migration 0018: Idempotent runtime role grants for ops and pricing schemas.
-- Ensures geopodatki_app can read/write ops.* tables, read pricing.* tables,
-- and use sequences created by migrations run under a privileged role (postgres).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geopodatki_app') THEN
    GRANT USAGE ON SCHEMA ops, pricing TO geopodatki_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ops TO geopodatki_app;
    GRANT SELECT ON ALL TABLES IN SCHEMA pricing TO geopodatki_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ops, pricing TO geopodatki_app;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA ops
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO geopodatki_app;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA ops
        GRANT USAGE, SELECT ON SEQUENCES TO geopodatki_app;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA pricing
        GRANT SELECT ON TABLES TO geopodatki_app;
    END IF;
  END IF;
END $$;
