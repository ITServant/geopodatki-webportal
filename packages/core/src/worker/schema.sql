CREATE SCHEMA IF NOT EXISTS core;

CREATE TABLE IF NOT EXISTS core.job_queue (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  queue        text        NOT NULL,
  dedupe_key   text,
  payload      jsonb       NOT NULL,
  run_at       timestamptz NOT NULL DEFAULT now(),
  attempts     int         NOT NULL DEFAULT 0,
  max_attempts int         NOT NULL DEFAULT 8,
  locked_by    text,
  locked_until timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL DEFAULT now()
) WITH (
  fillfactor = 70,
  autovacuum_vacuum_scale_factor = 0.01,
  autovacuum_vacuum_threshold    = 200,
  autovacuum_vacuum_cost_limit   = 2000,
  autovacuum_analyze_scale_factor = 0.02
);

CREATE INDEX IF NOT EXISTS job_queue_ready ON core.job_queue (queue, run_at, id);
CREATE UNIQUE INDEX IF NOT EXISTS job_queue_dedupe ON core.job_queue (queue, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS core.job_archive (
  id           bigint      NOT NULL,
  queue        text        NOT NULL,
  dedupe_key   text,
  payload      jsonb       NOT NULL,
  run_at       timestamptz NOT NULL,
  attempts     int         NOT NULL,
  max_attempts int         NOT NULL,
  locked_by    text,
  locked_until timestamptz,
  last_error   text,
  created_at   timestamptz NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  outcome      text        NOT NULL,
  PRIMARY KEY (id, completed_at)
) PARTITION BY RANGE (completed_at);

CREATE TABLE IF NOT EXISTS core.cron_state (
  name         text PRIMARY KEY,
  next_run_at  timestamptz NOT NULL,
  last_run_at  timestamptz
);

