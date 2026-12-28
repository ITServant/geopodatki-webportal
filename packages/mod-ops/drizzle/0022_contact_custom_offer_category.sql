-- Allow 'custom_offer' category on ops.contact_message for /ponudba-po-meri intake submissions
DO $$
DECLARE
  v_conname text;
BEGIN
  SELECT c.conname INTO v_conname
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'ops'
    AND t.relname = 'contact_message'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) LIKE '%category%';

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE ops.contact_message DROP CONSTRAINT %I', v_conname);
  END IF;

  ALTER TABLE ops.contact_message
    ADD CONSTRAINT contact_message_category_check
    CHECK (category IN (
      'splosno',
      'narocilo',
      'b2b_ponudba',
      'podatki_opn',
      'pravno_gdpr',
      'tehnicno',
      'predlog',
      'custom_offer'
    ));
END
$$;
