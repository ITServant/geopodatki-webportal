-- core.config_state: Database-anchored epoch floor (F15)
-- Prevents rollback / replay attacks even after pod restarts or empty local volumes.

CREATE SCHEMA IF NOT EXISTS core;

CREATE TABLE IF NOT EXISTS core.config_state (
  tenant_id      text PRIMARY KEY,
  epoch_floor    bigint      NOT NULL,
  content_hash   text        NOT NULL,
  issued_at      timestamptz NOT NULL,
  ratcheted_at   timestamptz NOT NULL DEFAULT now(),
  crl_serial     bigint      NOT NULL DEFAULT 0
);

-- Atomic ratchet function:
-- Accepts update if epoch > epoch_floor OR (epoch == epoch_floor AND content_hash == stored AND issued_at >= stored).
-- Returns true if ratcheted / accepted, false if rejected.
CREATE OR REPLACE FUNCTION core.ratchet_epoch(
  p_tenant_id    text,
  p_epoch        bigint,
  p_content_hash text,
  p_issued_at    timestamptz,
  p_crl_serial   bigint
) RETURNS boolean AS $$
DECLARE
  v_current core.config_state%ROWTYPE;
BEGIN
  SELECT * INTO v_current FROM core.config_state WHERE tenant_id = p_tenant_id FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO core.config_state (tenant_id, epoch_floor, content_hash, issued_at, crl_serial, ratcheted_at)
    VALUES (p_tenant_id, p_epoch, p_content_hash, p_issued_at, p_crl_serial, now());
    RETURN true;
  END IF;

  IF p_epoch > v_current.epoch_floor THEN
    UPDATE core.config_state
    SET epoch_floor = p_epoch,
        content_hash = p_content_hash,
        issued_at = p_issued_at,
        crl_serial = GREATEST(v_current.crl_serial, p_crl_serial),
        ratcheted_at = now()
    WHERE tenant_id = p_tenant_id;
    RETURN true;
  ELSIF p_epoch = v_current.epoch_floor AND p_content_hash = v_current.content_hash AND p_issued_at >= v_current.issued_at THEN
    RETURN true;
  ELSE
    RETURN false;
  END IF;
END;
$$ LANGUAGE plpgsql;

