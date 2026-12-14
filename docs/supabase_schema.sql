-- Isolated schema and tables for PayrollGuard on shared or dedicated Supabase Postgres.
-- Run once in the Supabase SQL Editor, then configure environment variables:
--   SUPABASE_URL, SUPABASE_API_KEY, PAYROLLGUARD_SERVER_DB_SECRET

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE SCHEMA IF NOT EXISTS payrollguard_internal;
REVOKE ALL ON SCHEMA payrollguard_internal FROM PUBLIC;
GRANT USAGE ON SCHEMA payrollguard_internal TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS payrollguard_internal.app_config (
  key text PRIMARY KEY,
  secret_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE payrollguard_internal.app_config FROM PUBLIC, anon, authenticated;
ALTER TABLE payrollguard_internal.app_config ENABLE ROW LEVEL SECURITY;

-- Populate server secret hash (lowercase hex SHA-256 of PAYROLLGUARD_SERVER_DB_SECRET):
-- INSERT INTO payrollguard_internal.app_config (key, secret_hash)
-- VALUES ('server_secret', '<SHA256_OF_YOUR_PAYROLLGUARD_SERVER_DB_SECRET>')
-- ON CONFLICT (key) DO UPDATE SET secret_hash = EXCLUDED.secret_hash, updated_at = now();

CREATE OR REPLACE FUNCTION payrollguard_internal.verify_server_secret()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  provided text;
  expected_hash text;
BEGIN
  provided := coalesce(current_setting('request.headers', true)::jsonb ->> 'x-payrollguard-server-secret', '');
  IF provided = '' THEN
    RETURN false;
  END IF;
  SELECT secret_hash INTO expected_hash
  FROM payrollguard_internal.app_config
  WHERE key = 'server_secret'
  LIMIT 1;
  IF expected_hash IS NULL THEN
    RETURN false;
  END IF;
  RETURN encode(extensions.digest(convert_to(provided, 'UTF8'), 'sha256'), 'hex') = expected_hash;
END;
$$;

REVOKE ALL ON FUNCTION payrollguard_internal.verify_server_secret() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION payrollguard_internal.verify_server_secret() TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.payrollguard_workspaces (
  id text PRIMARY KEY,
  version int NOT NULL DEFAULT 1,
  active_batch_id text NOT NULL,
  rules jsonb NOT NULL,
  mask_ibans boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payrollguard_batches (
  workspace_id text NOT NULL REFERENCES public.payrollguard_workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  period_label text NOT NULL,
  period_start_date text NOT NULL,
  period_end_date text NOT NULL,
  scenario_kind text NOT NULL DEFAULT 'custom',
  current_rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  prior_rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  hr_events jsonb NOT NULL DEFAULT '[]'::jsonb,
  decisions jsonb NOT NULL DEFAULT '{}'::jsonb,
  hr_signoff jsonb,
  finance_signoff jsonb,
  ai_brief jsonb,
  manifest_sha256 text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS public.payrollguard_audit_log (
  workspace_id text NOT NULL REFERENCES public.payrollguard_workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  timestamp timestamptz NOT NULL,
  actor text NOT NULL,
  action text NOT NULL,
  target_id text,
  detail text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS public.payrollguard_outbox (
  workspace_id text NOT NULL REFERENCES public.payrollguard_workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  channel text NOT NULL,
  recipient text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  created_at timestamptz NOT NULL,
  dispatched_at timestamptz,
  PRIMARY KEY (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS public.payrollguard_rate_limits (
  bucket_key text PRIMARY KEY,
  hits int NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Enable Row Level Security on every exposed table
ALTER TABLE public.payrollguard_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payrollguard_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payrollguard_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payrollguard_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payrollguard_rate_limits ENABLE ROW LEVEL SECURITY;

-- Grant table privileges to PostgREST roles (RLS policies enforce server secret gate)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.payrollguard_workspaces,
  public.payrollguard_batches,
  public.payrollguard_audit_log,
  public.payrollguard_outbox,
  public.payrollguard_rate_limits
TO anon, authenticated, service_role;

CREATE POLICY payrollguard_workspaces_secret_policy
  ON public.payrollguard_workspaces FOR ALL
  TO anon, authenticated
  USING (payrollguard_internal.verify_server_secret())
  WITH CHECK (payrollguard_internal.verify_server_secret());

CREATE POLICY payrollguard_batches_secret_policy
  ON public.payrollguard_batches FOR ALL
  TO anon, authenticated
  USING (payrollguard_internal.verify_server_secret())
  WITH CHECK (payrollguard_internal.verify_server_secret());

CREATE POLICY payrollguard_audit_log_secret_policy
  ON public.payrollguard_audit_log FOR ALL
  TO anon, authenticated
  USING (payrollguard_internal.verify_server_secret())
  WITH CHECK (payrollguard_internal.verify_server_secret());

CREATE POLICY payrollguard_outbox_secret_policy
  ON public.payrollguard_outbox FOR ALL
  TO anon, authenticated
  USING (payrollguard_internal.verify_server_secret())
  WITH CHECK (payrollguard_internal.verify_server_secret());

CREATE POLICY payrollguard_rate_limits_secret_policy
  ON public.payrollguard_rate_limits FOR ALL
  TO anon, authenticated
  USING (payrollguard_internal.verify_server_secret())
  WITH CHECK (payrollguard_internal.verify_server_secret());
