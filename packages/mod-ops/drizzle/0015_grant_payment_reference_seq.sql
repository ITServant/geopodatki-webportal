-- Grant runtime role usage/select on ops.payment_reference_seq so SEPA checkout
-- can call nextval('ops.payment_reference_seq') when migrations run under a
-- superuser/owner role different from the application DB user.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geopodatki_app') THEN
    GRANT USAGE, SELECT ON SEQUENCE ops.payment_reference_seq TO geopodatki_app;
  END IF;
END $$;
