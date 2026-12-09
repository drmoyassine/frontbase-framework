-- ============================================================================
-- 0019_agent_revision_capture.sql
-- ============================================================================
-- Agent control plane, step 5 of 5: the trigger that writes agent_revisions.
--
-- A row trigger on the profile and on every table that changes what an agent
-- is. It is the only place that sees every write path: the editor's direct
-- writes today, the control-plane API next. The rules:
--
--   - One revision per transaction. A save that rewrites the profile and
--     re-inserts its tool and audience rows opens one revision; each later
--     trigger in the same transaction refreshes its snapshot, and a save that
--     nets out to no change takes its revision back out.
--   - A new agent's first snapshot IS revision 1.
--   - Captures are serialised per agent by a FOR NO KEY UPDATE lock on the
--     profile row. Not FOR UPDATE: that would deadlock against the KEY SHARE
--     locks the link rows' foreign key already holds in a concurrent save.
--   - Deleting an agent leaves its history: the cascade's triggers find the
--     profile gone and return.
--   - A writer may tag its revisions with transaction-local settings:
--     SET LOCAL agent.revision_source = 'editor' | 'api' and
--     SET LOCAL agent.revision_author = '…'. Untagged rows read 'db'.
--
-- The capture never updates the profile row, so it cannot trip the updated_at
-- or the channel-conflict triggers.
--
-- The SQLite twin has no triggers: its writer records revisions in the store
-- layer (DEC-001 ruling 2).
-- ============================================================================

-- SECURITY DEFINER so a writer's RLS never blocks its own history. Every
-- reference is schema-qualified and pg_temp is searched last.
CREATE OR REPLACE FUNCTION public.agent_revision_capture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public, pg_temp'
AS $function$
DECLARE
    v_row record;
    v_profile_id uuid;
    v_slug text;
    v_present integer;
    v_snapshot jsonb;
    v_revision integer;
    v_current jsonb;
    v_tx text;
    v_tx_row text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_row := old;
    ELSE
        v_row := new;
    END IF;
    IF TG_TABLE_NAME = 'agent_profiles' THEN
        v_profile_id := v_row.id;
    ELSE
        v_profile_id := v_row.profile_id;
    END IF;

    -- Serialises captures per agent. A second writer waits here and then
    -- reads the first writer's committed state.
    SELECT 1 INTO v_present
      FROM public.agent_profiles
     WHERE id = v_profile_id
       FOR NO KEY UPDATE;
    IF v_present IS NULL THEN
        RETURN NULL; -- the agent was deleted; its history stays
    END IF;
    SELECT slug INTO v_slug FROM public.agent_profiles WHERE id = v_profile_id;

    v_snapshot := public.agent_snapshot(v_profile_id);

    -- "Ours" is decided by comparing transaction ids as text: xmin is a 32-bit
    -- xid and there is no cast from it to the 64-bit xid8.
    v_tx := (pg_current_xact_id()::text::bigint & 4294967295)::text;

    SELECT r.revision, r.snapshot, r.xmin::text
      INTO v_revision, v_current, v_tx_row
      FROM public.agent_revisions r
     WHERE r.profile_id = v_profile_id
     ORDER BY r.revision DESC
     LIMIT 1;

    IF v_current = v_snapshot THEN
        RETURN NULL; -- nothing that defines the agent changed
    END IF;

    IF v_revision IS NULL THEN
        v_revision := 1; -- a new agent: its first revision
    ELSIF v_tx_row = v_tx THEN
        -- This transaction already opened this revision.
        IF EXISTS (
            SELECT 1 FROM public.agent_revisions r
             WHERE r.profile_id = v_profile_id
               AND r.revision = v_revision - 1
               AND r.snapshot = v_snapshot
        ) THEN
            -- The save nets out to no change: take the revision back out.
            DELETE FROM public.agent_revisions
             WHERE profile_id = v_profile_id AND revision = v_revision;
        ELSE
            UPDATE public.agent_revisions
               SET snapshot = v_snapshot
             WHERE profile_id = v_profile_id AND revision = v_revision;
        END IF;
        RETURN NULL;
    ELSE
        v_revision := v_revision + 1;
    END IF;

    INSERT INTO public.agent_revisions (profile_id, slug, revision, snapshot, source, author)
    VALUES (
        v_profile_id,
        v_slug,
        v_revision,
        v_snapshot,
        coalesce(nullif(current_setting('agent.revision_source', true), ''), 'db'),
        coalesce(auth.uid()::text, nullif(current_setting('agent.revision_author', true), ''))
    );
    RETURN NULL;
END;
$function$;

-- Executable by the owner and service_role only. A trigger function does not
-- need EXECUTE for the writers it fires for: Postgres checks that privilege
-- when the trigger is created, not when it fires (proved on a live database —
-- a signed-in writer without EXECUTE still produced its revision row). On a
-- SECURITY DEFINER function the grant would only be surface.
REVOKE EXECUTE ON FUNCTION public.agent_revision_capture() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agent_revision_capture() TO service_role;

COMMENT ON FUNCTION public.agent_revision_capture() IS
  'Row trigger: records one agent_revisions row per transaction that changes an agent. See migrations/0019_agent_revision_capture.sql.';

DROP TRIGGER IF EXISTS trg_agent_profiles_revision ON public.agent_profiles;
CREATE TRIGGER trg_agent_profiles_revision
    AFTER INSERT OR UPDATE OR DELETE ON public.agent_profiles
    FOR EACH ROW EXECUTE FUNCTION public.agent_revision_capture();

DROP TRIGGER IF EXISTS trg_agent_profile_tools_revision ON public.agent_profile_tools;
CREATE TRIGGER trg_agent_profile_tools_revision
    AFTER INSERT OR UPDATE OR DELETE ON public.agent_profile_tools
    FOR EACH ROW EXECUTE FUNCTION public.agent_revision_capture();

DROP TRIGGER IF EXISTS trg_agent_profile_skills_revision ON public.agent_profile_skills;
CREATE TRIGGER trg_agent_profile_skills_revision
    AFTER INSERT OR UPDATE OR DELETE ON public.agent_profile_skills
    FOR EACH ROW EXECUTE FUNCTION public.agent_revision_capture();

DROP TRIGGER IF EXISTS trg_agent_profile_subagents_revision ON public.agent_profile_subagents;
CREATE TRIGGER trg_agent_profile_subagents_revision
    AFTER INSERT OR UPDATE OR DELETE ON public.agent_profile_subagents
    FOR EACH ROW EXECUTE FUNCTION public.agent_revision_capture();

DROP TRIGGER IF EXISTS trg_agent_profile_external_tools_revision ON public.agent_profile_external_tools;
CREATE TRIGGER trg_agent_profile_external_tools_revision
    AFTER INSERT OR UPDATE OR DELETE ON public.agent_profile_external_tools
    FOR EACH ROW EXECUTE FUNCTION public.agent_revision_capture();

DROP TRIGGER IF EXISTS trg_agent_audiences_revision ON public.agent_profile_audiences;
CREATE TRIGGER trg_agent_audiences_revision
    AFTER INSERT OR UPDATE OR DELETE ON public.agent_profile_audiences
    FOR EACH ROW EXECUTE FUNCTION public.agent_revision_capture();

DROP TRIGGER IF EXISTS trg_agent_bindings_revision ON public.agent_bindings;
CREATE TRIGGER trg_agent_bindings_revision
    AFTER INSERT OR UPDATE OR DELETE ON public.agent_bindings
    FOR EACH ROW EXECUTE FUNCTION public.agent_revision_capture();
