-- ============================================================================
-- 0018_agent_revisions.sql
-- ============================================================================
-- Agent control plane, step 4 of 5: every change to an agent is versioned.
--
-- agent_revisions holds one immutable row per revision: the agent's
-- definition-relevant rows as a JSON snapshot, in a stable order. A consumer
-- names the revision it runs (an ETag), caches against it, and can be pinned
-- to one. A person can read what an agent looked like before an edit.
--
-- The rows are written by a trigger (0019) — the only place that sees every
-- write path: the editor's direct writes today, the control-plane API next.
--
--   - History outlives the agent: no foreign key to agent_profiles.
--   - History is read-only for people: authenticated has SELECT and a read
--     policy, and no write policy. Only the capture, running as the table
--     owner, inserts.
--   - source says who wrote it: 'migration' (the backfill below), 'editor',
--     'api', or 'db' when a writer did not tag itself.
--
-- Not snapshotted: skills, model accounts and external tools are their own
-- entities with their own identities; a revision references them. Versioning
-- their content is separate work.
--
-- The SQLite twin has no triggers: its writer records revisions in the store
-- layer. It carries the table (DEC-001 ruling 2).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.agent_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    slug text NOT NULL,
    revision integer NOT NULL,
    snapshot jsonb NOT NULL,
    source text NOT NULL DEFAULT 'db'::text,
    author text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_revisions_pkey PRIMARY KEY (id),
    CONSTRAINT agent_revisions_profile_id_revision_key UNIQUE (profile_id, revision),
    CONSTRAINT agent_revisions_revision_check CHECK ((revision > 0)),
    CONSTRAINT agent_revisions_source_check CHECK (
        (source = ANY (ARRAY['migration'::text, 'editor'::text, 'api'::text, 'db'::text]))
    )
);

-- Read-only for people: SELECT only, and no write policy below.
GRANT SELECT ON public.agent_revisions TO authenticated;
GRANT ALL ON public.agent_revisions TO service_role;

ALTER TABLE public.agent_revisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agent_revisions_read" ON public.agent_revisions;
CREATE POLICY "agent_revisions_read"
  ON public.agent_revisions FOR SELECT TO authenticated
  USING (has_capability('settings.agent_config'::text));

COMMENT ON TABLE public.agent_revisions IS
  'One immutable row-snapshot per revision of an agent, captured by agent_revision_capture. Outlives the agent.';

-- ---------------------------------------------------------------------------
-- The snapshot: the rows that define the agent, in a stable order.
-- Field lists are explicit on purpose — a new column changes snapshots only
-- when it is added here. profile carries all of its columns but updated_at.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.agent_snapshot(p_profile_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'public, pg_temp'
AS $function$
    SELECT jsonb_build_object(
        'profile', to_jsonb(p) - 'updated_at',
        'tools', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'tool_name', t.tool_name, 'enabled', t.enabled, 'scope', t.scope,
                'active_when', t.active_when, 'approval_mode', t.approval_mode)
                ORDER BY t.tool_name)
            FROM public.agent_profile_tools t WHERE t.profile_id = p.id), '[]'::jsonb),
        'skills', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'skill_id', s.skill_id, 'enabled', s.enabled, 'active_when', s.active_when)
                ORDER BY s.skill_id)
            FROM public.agent_profile_skills s WHERE s.profile_id = p.id), '[]'::jsonb),
        'subagents', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'subagent_profile_id', u.subagent_profile_id, 'enabled', u.enabled,
                'description_override', u.description_override,
                'deadline_ms', u.deadline_ms, 'max_steps', u.max_steps)
                ORDER BY u.subagent_profile_id)
            FROM public.agent_profile_subagents u WHERE u.profile_id = p.id), '[]'::jsonb),
        'external_tools', coalesce((
            SELECT jsonb_agg(jsonb_build_object('tool_id', e.tool_id, 'enabled', e.enabled)
                ORDER BY e.tool_id)
            FROM public.agent_profile_external_tools e WHERE e.profile_id = p.id), '[]'::jsonb),
        'audiences', coalesce((
            SELECT jsonb_agg(jsonb_build_object('kind', a.kind, 'target', a.target)
                ORDER BY a.kind, a.target)
            FROM public.agent_profile_audiences a WHERE a.profile_id = p.id), '[]'::jsonb),
        'bindings', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                'kind', b.kind, 'key', b.key, 'config', b.config, 'enabled', b.enabled)
                ORDER BY b.kind, b.key)
            FROM public.agent_bindings b WHERE b.profile_id = p.id), '[]'::jsonb)
    )
    FROM public.agent_profiles p
    WHERE p.id = p_profile_id;
$function$;

REVOKE EXECUTE ON FUNCTION public.agent_snapshot(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.agent_snapshot(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.agent_snapshot(uuid) IS
  'The rows that define one agent, as a stable JSON object: profile, tools, skills, subagents, external_tools, audiences, bindings.';

-- Every existing agent is revision 1. Runs before the capture triggers exist
-- (0019), so the backfill records itself only.
INSERT INTO public.agent_revisions (profile_id, slug, revision, snapshot, source)
SELECT p.id, p.slug, 1, public.agent_snapshot(p.id), 'migration'
  FROM public.agent_profiles p
ON CONFLICT (profile_id, revision) DO NOTHING;
