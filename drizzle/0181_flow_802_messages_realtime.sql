-- Custom SQL migration file, put your code below! --
-- FLOW-802: live delivery of messages. Each person listens on a private topic
-- of their own, `flowbase-messages:<users.id>`, and the Worker pings only a
-- conversation's members there, so someone outside a conversation never hears
-- of its messages. An active staff session may join only its own topic; nobody
-- may send on any topic (no insert policy), so only the Worker's secret key
-- broadcasts. The pings carry a conversation id, never a message's text.
--
-- install_realtime_policies() (drizzle/0142) is replaced so it installs both
-- receive policies; CI's plain Postgres has no `realtime` schema, so there the
-- functions are created and the policy step is skipped (the DB test runs it
-- against stand-ins).
CREATE OR REPLACE FUNCTION flowbase_private.own_messages_topic(auth_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT 'flowbase-messages:' || id::text FROM public.users
  WHERE auth_user IS NOT NULL AND auth_id = auth_user AND has_account AND status = 'active' AND archived_at IS NULL;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION flowbase_private.own_messages_topic(uuid) FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION flowbase_private.install_realtime_policies()
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  GRANT USAGE ON SCHEMA flowbase_private TO authenticated;
  GRANT EXECUTE ON FUNCTION flowbase_private.is_active_staff(uuid) TO authenticated;
  GRANT EXECUTE ON FUNCTION flowbase_private.own_messages_topic(uuid) TO authenticated;
  DROP POLICY IF EXISTS "flowbase staff receive changes" ON realtime.messages;
  CREATE POLICY "flowbase staff receive changes" ON realtime.messages
    FOR SELECT TO authenticated
    USING (
      realtime.messages.extension = 'broadcast'
      AND (SELECT realtime.topic()) = 'flowbase-changes'
      AND (SELECT flowbase_private.is_active_staff((SELECT auth.uid())))
    );
  DROP POLICY IF EXISTS "flowbase staff receive own message pings" ON realtime.messages;
  CREATE POLICY "flowbase staff receive own message pings" ON realtime.messages
    FOR SELECT TO authenticated
    USING (
      realtime.messages.extension = 'broadcast'
      AND (SELECT realtime.topic()) = (SELECT flowbase_private.own_messages_topic((SELECT auth.uid())))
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
