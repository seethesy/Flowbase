-- Custom SQL migration file, put your code below! --
-- FLOW-645: clear the Supabase security advisor warnings from the 2026-12-04
-- audit. Runs the same on dev, prod and CI's plain Postgres.

-- function_search_path_mutable: pin the search path of the four trigger
-- functions. Their bodies only name tables in public.
ALTER FUNCTION public.flow_375_leads_read_only() SET search_path = public, pg_temp;
--> statement-breakpoint
ALTER FUNCTION public.proposals_follow_event() SET search_path = public, pg_temp;
--> statement-breakpoint
ALTER FUNCTION public.events_sync_proposals() SET search_path = public, pg_temp;
--> statement-breakpoint
ALTER FUNCTION public.lead_warning_dismissals_follow_event() SET search_path = public, pg_temp;
--> statement-breakpoint
-- extension_in_public: pg_trgm moves to the `extensions` schema. Existing
-- trigram indexes keep their operator class (bound by oid). Unqualified
-- similarity(), word_similarity(), % and gin_trgm_ops (the app's search and
-- later migrations' indexes) resolve through the search path: Supabase's roles
-- already have `extensions` on it; elsewhere (CI, local Postgres) this role gets
-- it as its default and for the rest of this session.
CREATE SCHEMA IF NOT EXISTS extensions;
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm' AND n.nspname = 'public'
  ) THEN
    ALTER EXTENSION pg_trgm SET SCHEMA extensions;
  END IF;
  IF NOT ('extensions' = ANY (current_schemas(false))) THEN
    EXECUTE format('ALTER ROLE %I SET search_path = "$user", public, extensions', current_user);
    PERFORM set_config('search_path', '"$user", public, extensions', false);
  END IF;
END $$;
--> statement-breakpoint
-- anon / authenticated SECURITY DEFINER function executable: the sign-up hook
-- is for Supabase Auth only (supabase_auth_admin keeps EXECUTE from 0018), never
-- for POST /rest/v1/rpc/flowbase_before_user_created.
REVOKE EXECUTE ON FUNCTION public.flowbase_before_user_created(jsonb) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.flowbase_before_user_created(jsonb) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE EXECUTE ON FUNCTION public.flowbase_before_user_created(jsonb) FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    GRANT EXECUTE ON FUNCTION public.flowbase_before_user_created(jsonb) TO supabase_auth_admin;
  END IF;
END $$;
