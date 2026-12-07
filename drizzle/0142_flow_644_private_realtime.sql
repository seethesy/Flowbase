-- Custom SQL migration file, put your code below! --
-- FLOW-644: live updates on a private Realtime channel. Only an active Flowbase
-- staff member's session may listen on `flowbase-changes`; nobody may send on
-- it (no insert policy), so only the Worker's secret key broadcasts.
--
-- The checks live in `flowbase_private`, a schema the Data API doesn't expose,
-- so the SECURITY DEFINER staff check can't be called through /rest/v1/rpc.
-- CI's plain Postgres has no `realtime` schema or Supabase roles: there the
-- functions are created and the policy step is skipped (the DB test runs it
-- against stand-ins).
CREATE SCHEMA IF NOT EXISTS flowbase_private;
--> statement-breakpoint
REVOKE ALL ON SCHEMA flowbase_private FROM PUBLIC;
--> statement-breakpoint
-- Whether a Supabase auth user is an active Flowbase staff member with an
-- account (as the Worker's sign-in check): deactivated, archived, pending and
-- unknown users are refused.
CREATE OR REPLACE FUNCTION flowbase_private.is_active_staff(auth_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth_user IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.users
    WHERE auth_id = auth_user AND has_account AND status = 'active' AND archived_at IS NULL
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION flowbase_private.is_active_staff(uuid) FROM PUBLIC;
--> statement-breakpoint
-- Grants the signed-in role the staff check and installs the receive policy on
-- realtime.messages for the changes topic. Idempotent; run by this migration on
-- Supabase, and by tests/db/core/realtime-policies.test.ts against stand-ins.
CREATE OR REPLACE FUNCTION flowbase_private.install_realtime_policies()
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  GRANT USAGE ON SCHEMA flowbase_private TO authenticated;
  GRANT EXECUTE ON FUNCTION flowbase_private.is_active_staff(uuid) TO authenticated;
  DROP POLICY IF EXISTS "flowbase staff receive changes" ON realtime.messages;
  CREATE POLICY "flowbase staff receive changes" ON realtime.messages
    FOR SELECT TO authenticated
    USING (
      realtime.messages.extension = 'broadcast'
      AND (SELECT realtime.topic()) = 'flowbase-changes'
      AND (SELECT flowbase_private.is_active_staff((SELECT auth.uid())))
    );
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION flowbase_private.install_realtime_policies() FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    PERFORM flowbase_private.install_realtime_policies();
  END IF;
END $$;
