-- ============================================================================
-- 0017_agent_bindings_catalog.sql
-- ============================================================================
-- Agent control plane, step 3 of 5: where an agent is attached, and what it
-- can be given.
--
-- agent_bindings — a binding is a way an agent is woken or a surface it
-- serves (the DEC-121 meaning: no agent_type enum, and an agent's editor
-- composes its tabs from its bindings). It is the home for binding kinds that
-- had none: a frontbase workspace, a published visitor embed, a workflow's
-- agent node. The kinds that already have a home stay there and are read from
-- there — channels[] on the profile, the scheduled jobs — so no fact is
-- stored twice.
--
--   (profile_id, kind, key) identifies one binding. key is whatever tells two
--   bindings of a kind apart (a site, a job) and '' for a kind an agent has
--   one of. config is the kind's own shape: the definition contract validates
--   it, so a new kind needs no migration.
--
-- agent_tool_catalog — each consumer's mirror of the tools it can grant. A
-- frontbase-bound agent holds frontbase's tools, and the editor needs their
-- names and labels to render the toggles. Consumers write it with their
-- service key; people read it. Which tools an agent holds, and with what
-- scope, stays on agent_profile_tools.
--
-- Access: one policy per table, FOR ALL for signed-in users with
-- settings.agent_config. No separate read policy — FOR ALL already covers
-- SELECT for the same role and predicate, and a second permissive policy
-- only doubles the check. service_role bypasses RLS.
--
-- Producer + SQLite twin move in the SAME commit (DEC-001 ruling 2).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Bindings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agent_bindings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    kind text NOT NULL,
    key text NOT NULL DEFAULT ''::text,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_bindings_pkey PRIMARY KEY (id),
    CONSTRAINT agent_bindings_profile_id_kind_key_key UNIQUE (profile_id, kind, key),
    CONSTRAINT agent_bindings_profile_id_fkey FOREIGN KEY (profile_id)
        REFERENCES public.agent_profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_agent_bindings_profile ON public.agent_bindings (profile_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_bindings TO authenticated;
GRANT ALL ON public.agent_bindings TO service_role;

ALTER TABLE public.agent_bindings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agent_bindings_manage" ON public.agent_bindings;
CREATE POLICY "agent_bindings_manage"
  ON public.agent_bindings FOR ALL TO authenticated
  USING (has_capability('settings.agent_config'::text))
  WITH CHECK (has_capability('settings.agent_config'::text));

COMMENT ON TABLE public.agent_bindings IS
  'How an agent is attached to a surface: (profile, kind, key). config is the kind''s own shape, validated by the definition contract.';

-- ---------------------------------------------------------------------------
-- Tool catalog (one row per tool a consumer can grant)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agent_tool_catalog (
    consumer text NOT NULL,
    name text NOT NULL,
    label text,
    description text,
    action text,
    scopes text[] DEFAULT '{}'::text[] NOT NULL,
    always_on boolean DEFAULT false NOT NULL,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT agent_tool_catalog_pkey PRIMARY KEY (consumer, name)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_tool_catalog TO authenticated;
GRANT ALL ON public.agent_tool_catalog TO service_role;

ALTER TABLE public.agent_tool_catalog ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agent_tool_catalog_manage" ON public.agent_tool_catalog;
CREATE POLICY "agent_tool_catalog_manage"
  ON public.agent_tool_catalog FOR ALL TO authenticated
  USING (has_capability('settings.agent_config'::text))
  WITH CHECK (has_capability('settings.agent_config'::text));

COMMENT ON TABLE public.agent_tool_catalog IS
  'Each consumer''s mirror of the tools it can grant: name, label, read/write, supported scopes. Consumers write it with their service key.';
