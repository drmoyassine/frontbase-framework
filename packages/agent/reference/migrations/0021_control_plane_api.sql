-- 0021 · The control-plane API's database side (DEC-011; studygram DEC-139, step A3).
--
-- The API's router is portable code (core/control-plane-api): it knows HTTP,
-- the definition contract, and one store port. These are what the Supabase
-- store puts behind that port. There are two doors, and one rule about them:
--
--   A function WITHOUT "_as" RUNS AS THE CALLER. Row-level security applies
--   to every statement inside it, so a signed-in person gets exactly what
--   their login's capabilities allow. Nothing about their rights is decided
--   in code here.
--
--   A function WITH "_as" IS SECURITY DEFINER, FOR THE SERVICE ROLE ONLY. It
--   is the door for a consumer key, and a key is not a login: the edge
--   function looks the key up (control_plane_authenticate) and calls these
--   with the key's (consumer, tenant). A definer function bypasses RLS, so
--   the scope is written INTO every statement of each one (the rule for
--   every definer RPC in this platform).
--
-- What the doors give the API:
--
--   1. ONE-TRANSACTION SAVES. A save writes the agent and its six link
--      tables together, so the revision trigger (0019) records one revision
--      per save, of the complete agent, and answers the revision and whether
--      the agent was created. The editor's own Save is five
--      separate requests, each its own transaction: up to five revisions,
--      with the agent half-saved in between. It moves onto this at A4.
--   2. READS that answer in one statement, so a reader never sees half of a
--      save: the list, one agent (live, or one stored revision), the history,
--      and the agent's id inside a scope.
--   3. CONSUMER KEYS, stored as a SHA-256 and never in the clear.
--   4. THE CATALOG other systems can grant from (agent_tool_catalog), which
--      the editor manages under RLS on the same table.
--
-- Forward-only and re-runnable: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE
-- FUNCTION, DROP POLICY IF EXISTS. The SQLite twin carries the keys table
-- and none of the functions, as it carries none of the others.

-- ---------------------------------------------------------------------------
-- 1. Consumer keys
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.control_plane_keys (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    consumer text NOT NULL,
    tenant text,
    -- sha256 of the key, in hex. The key itself is never stored.
    key_hash text NOT NULL,
    label text NOT NULL DEFAULT ''::text,
    -- 'read' always; 'write' to save and to mirror a catalog.
    scopes text[] NOT NULL DEFAULT ARRAY['read'::text],
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_used_at timestamp with time zone,
    revoked_at timestamp with time zone,
    CONSTRAINT control_plane_keys_pkey PRIMARY KEY (id),
    CONSTRAINT control_plane_keys_key_hash_key UNIQUE (key_hash),
    CONSTRAINT control_plane_keys_scopes_check CHECK (
        (scopes <@ ARRAY['read'::text, 'write'::text])
        AND ('read'::text = ANY (scopes))
    )
);

CREATE INDEX IF NOT EXISTS idx_control_plane_keys_scope
    ON public.control_plane_keys (consumer, tenant);

COMMENT ON TABLE public.control_plane_keys IS
    'Keys other systems call the control-plane API with (DEC-011): a SHA-256 of the key, the (consumer, tenant) it is confined to, and its scopes. Managed by settings.agent_config; a row''s revoked_at ends the key without deleting its history.';

-- GRANT, then ENABLE ROW LEVEL SECURITY, then the policy.
-- The platform grants a new table to anon and authenticated by default: RLS
-- is what makes the table nobody's but the capable, and anon gets nothing.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.control_plane_keys TO authenticated;
GRANT ALL ON public.control_plane_keys TO service_role;
REVOKE ALL ON public.control_plane_keys FROM anon;

ALTER TABLE public.control_plane_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "control_plane_keys_manage" ON public.control_plane_keys;
CREATE POLICY "control_plane_keys_manage"
  ON public.control_plane_keys FOR ALL TO authenticated
  USING (has_capability('settings.agent_config'::text))
  WITH CHECK (has_capability('settings.agent_config'::text));

-- ---------------------------------------------------------------------------
-- 2. The writer
-- ---------------------------------------------------------------------------
-- The agent-table columns a save writes. Anything else in the profile object
-- is refused by name: a column this version does not know is not written,
-- and the caller is told which.
-- confirm_writes is tolerated and not written: the kernel retired it
-- (studygram DEC-115) and the consumer's database no longer has it, while a
-- fresh install from this bundle still does.

CREATE OR REPLACE FUNCTION public._control_plane_write_agent(
    p_id uuid,
    p_profile jsonb,
    p_rows jsonb,
    p_create boolean,
    p_source text,
    p_author text
)
RETURNS integer
LANGUAGE plpgsql
NOT LEAKPROOF
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_unknown text;
    v_id uuid;
    v_revision integer;
    k text;
BEGIN
    -- Who writes, said BEFORE the first statement. The revision trigger
    -- (0019) reads both settings when it opens a revision, and it opens one
    -- at the first statement that changes the agent.
    PERFORM set_config('agent.revision_source', CASE WHEN p_source = 'editor' THEN 'editor' ELSE 'api' END, true);
    PERFORM set_config('agent.revision_author', coalesce(p_author, ''), true);

    IF p_profile IS NULL OR jsonb_typeof(p_profile) <> 'object' THEN
        RAISE EXCEPTION 'invalid_rows: the profile must be an object' USING ERRCODE = '22023';
    END IF;

    -- only known columns
    SELECT string_agg(col, ', ' ORDER BY col) INTO v_unknown
      FROM jsonb_object_keys(p_profile) AS col
     WHERE col NOT IN (
        'id', 'slug', 'name', 'consumer', 'tenant', 'is_active', 'created_at', 'org_id',
        'persona', 'objectives', 'guardrails', 'static_context', 'system_prompt_template',
        'context_config', 'llm_account_id', 'model', 'fallback_llm_account_id', 'vision_llm_account_id',
        'daily_turn_limit', 'daily_token_limit', 'passthrough_mode', 'show_tool_calls',
        'expose_as_tool', 'tool_label', 'tool_description', 'sort_order', 'avatar', 'channels',
        'loop_config', 'confirm_writes'
     );
    IF v_unknown IS NOT NULL THEN
        RAISE EXCEPTION 'unknown_columns: this version cannot write these profile columns: %', v_unknown
            USING ERRCODE = '22023';
    END IF;

    -- the link lists are arrays
    FOREACH k IN ARRAY ARRAY['tools', 'skills', 'subagents', 'external_tools', 'audiences', 'bindings'] LOOP
        IF p_rows ? k AND jsonb_typeof(p_rows -> k) <> 'array' THEN
            RAISE EXCEPTION 'invalid_rows: "%" must be an array', k USING ERRCODE = '22023';
        END IF;
    END LOOP;

    -- The agent goes in INACTIVE, its rows are written, and the last
    -- statement sets the real is_active. The channel-conflict guard
    -- (0016) evaluates an agent whenever its profile row or an audience row
    -- changes, and it skips an inactive agent: ordered this way it sees the
    -- agent only once, complete. Written profile-first, it would judge a new
    -- agent by audiences it does not have yet and refuse it as a catch-all.
    IF p_create THEN
        -- The id is the database's to give. An id in the rows is ignored.
        INSERT INTO public.agent_profiles (
            slug, name, avatar, persona, llm_account_id, model, passthrough_mode, channels, org_id,
            is_active, sort_order, created_at, show_tool_calls, system_prompt_template, context_config,
            objectives, guardrails, static_context, expose_as_tool, tool_label, tool_description,
            vision_llm_account_id, daily_turn_limit, daily_token_limit, fallback_llm_account_id,
            consumer, tenant, loop_config
        ) VALUES (
            p_profile ->> 'slug', p_profile ->> 'name', p_profile ->> 'avatar',
            COALESCE(p_profile ->> 'persona', ''), (p_profile ->> 'llm_account_id')::uuid, p_profile ->> 'model',
            COALESCE((p_profile ->> 'passthrough_mode')::boolean, false),
            CASE WHEN jsonb_typeof(p_profile -> 'channels') = 'array'
                 THEN ARRAY(SELECT jsonb_array_elements_text(p_profile -> 'channels')) END,
            (p_profile ->> 'org_id')::integer,
            false,
            COALESCE((p_profile ->> 'sort_order')::integer, 100),
            COALESCE((p_profile ->> 'created_at')::timestamptz, now()),
            COALESCE((p_profile ->> 'show_tool_calls')::boolean, true),
            p_profile ->> 'system_prompt_template', NULLIF(p_profile -> 'context_config', 'null'::jsonb),
            COALESCE(p_profile ->> 'objectives', ''), COALESCE(p_profile ->> 'guardrails', ''),
            COALESCE(p_profile ->> 'static_context', ''),
            COALESCE((p_profile ->> 'expose_as_tool')::boolean, false),
            p_profile ->> 'tool_label', p_profile ->> 'tool_description',
            (p_profile ->> 'vision_llm_account_id')::uuid,
            (p_profile ->> 'daily_turn_limit')::integer, (p_profile ->> 'daily_token_limit')::bigint,
            (p_profile ->> 'fallback_llm_account_id')::uuid,
            COALESCE(p_profile ->> 'consumer', 'crm'), p_profile ->> 'tenant',
            CASE WHEN jsonb_typeof(p_profile -> 'loop_config') = 'object' THEN p_profile -> 'loop_config' ELSE '{}'::jsonb END
        )
        RETURNING id INTO v_id;
    ELSE
        v_id := p_id;
        UPDATE public.agent_profiles SET
            name = p_profile ->> 'name',
            avatar = p_profile ->> 'avatar',
            persona = COALESCE(p_profile ->> 'persona', ''),
            llm_account_id = (p_profile ->> 'llm_account_id')::uuid,
            model = p_profile ->> 'model',
            passthrough_mode = COALESCE((p_profile ->> 'passthrough_mode')::boolean, false),
            channels = CASE WHEN jsonb_typeof(p_profile -> 'channels') = 'array'
                            THEN ARRAY(SELECT jsonb_array_elements_text(p_profile -> 'channels')) END,
            org_id = (p_profile ->> 'org_id')::integer,
            is_active = false,
            sort_order = COALESCE((p_profile ->> 'sort_order')::integer, 100),
            show_tool_calls = COALESCE((p_profile ->> 'show_tool_calls')::boolean, true),
            system_prompt_template = p_profile ->> 'system_prompt_template',
            context_config = NULLIF(p_profile -> 'context_config', 'null'::jsonb),
            objectives = COALESCE(p_profile ->> 'objectives', ''),
            guardrails = COALESCE(p_profile ->> 'guardrails', ''),
            static_context = COALESCE(p_profile ->> 'static_context', ''),
            expose_as_tool = COALESCE((p_profile ->> 'expose_as_tool')::boolean, false),
            tool_label = p_profile ->> 'tool_label',
            tool_description = p_profile ->> 'tool_description',
            vision_llm_account_id = (p_profile ->> 'vision_llm_account_id')::uuid,
            daily_turn_limit = (p_profile ->> 'daily_turn_limit')::integer,
            daily_token_limit = (p_profile ->> 'daily_token_limit')::bigint,
            fallback_llm_account_id = (p_profile ->> 'fallback_llm_account_id')::uuid,
            consumer = COALESCE(p_profile ->> 'consumer', 'crm'),
            tenant = p_profile ->> 'tenant',
            loop_config = CASE WHEN jsonb_typeof(p_profile -> 'loop_config') = 'object' THEN p_profile -> 'loop_config' ELSE '{}'::jsonb END
        WHERE id = v_id;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'not_found: no agent has the id %', v_id USING ERRCODE = 'P0001';
        END IF;
    END IF;

    -- The link rows: what the definition lists, and nothing else. Each list
    -- replaces the rows of its table, so a grant removed in the editor is
    -- removed here too. Order: delete, then insert, inside this transaction.
    -- A JSON null is not a SQL NULL. A gate that is JSON null in the rows (a
    -- grant with no `activeWhen`, a binding with no `config`) is written as
    -- the column's own empty value: the tools table refuses a JSON null.
    DELETE FROM public.agent_profile_tools WHERE profile_id = v_id;
    INSERT INTO public.agent_profile_tools (profile_id, tool_name, enabled, scope, active_when, approval_mode)
    SELECT v_id, t ->> 'tool_name', COALESCE((t ->> 'enabled')::boolean, true),
           COALESCE(t ->> 'scope', 'self'), NULLIF(t -> 'active_when', 'null'::jsonb), NULLIF(t ->> 'approval_mode', '')::text
      FROM jsonb_array_elements(coalesce(p_rows -> 'tools', '[]'::jsonb)) AS t;

    DELETE FROM public.agent_profile_skills WHERE profile_id = v_id;
    INSERT INTO public.agent_profile_skills (profile_id, skill_id, enabled, active_when)
    SELECT v_id, (t ->> 'skill_id')::uuid, COALESCE((t ->> 'enabled')::boolean, true), NULLIF(t -> 'active_when', 'null'::jsonb)
      FROM jsonb_array_elements(coalesce(p_rows -> 'skills', '[]'::jsonb)) AS t;

    DELETE FROM public.agent_profile_subagents WHERE profile_id = v_id;
    INSERT INTO public.agent_profile_subagents (profile_id, subagent_profile_id, enabled, description_override, deadline_ms, max_steps)
    SELECT v_id, (t ->> 'subagent_profile_id')::uuid, COALESCE((t ->> 'enabled')::boolean, true),
           t ->> 'description_override', (t ->> 'deadline_ms')::integer, (t ->> 'max_steps')::integer
      FROM jsonb_array_elements(coalesce(p_rows -> 'subagents', '[]'::jsonb)) AS t;

    DELETE FROM public.agent_profile_external_tools WHERE profile_id = v_id;
    INSERT INTO public.agent_profile_external_tools (profile_id, tool_id, enabled)
    SELECT v_id, (t ->> 'tool_id')::uuid, COALESCE((t ->> 'enabled')::boolean, true)
      FROM jsonb_array_elements(coalesce(p_rows -> 'external_tools', '[]'::jsonb)) AS t;

    DELETE FROM public.agent_profile_audiences WHERE profile_id = v_id;
    INSERT INTO public.agent_profile_audiences (profile_id, kind, target)
    SELECT v_id, t ->> 'kind', t ->> 'target'
      FROM jsonb_array_elements(coalesce(p_rows -> 'audiences', '[]'::jsonb)) AS t;

    -- Bindings are keyed (kind, key): those listed are written, those not listed are removed.
    DELETE FROM public.agent_bindings b
     WHERE b.profile_id = v_id
       AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(coalesce(p_rows -> 'bindings', '[]'::jsonb)) AS t
             WHERE t ->> 'kind' = b.kind AND COALESCE(t ->> 'key', '') = b.key
       );
    INSERT INTO public.agent_bindings (profile_id, kind, key, config, enabled)
    SELECT v_id, t ->> 'kind', COALESCE(t ->> 'key', ''), CASE WHEN jsonb_typeof(t -> 'config') = 'object' THEN t -> 'config' ELSE '{}'::jsonb END,
           COALESCE((t ->> 'enabled')::boolean, true)
      FROM jsonb_array_elements(coalesce(p_rows -> 'bindings', '[]'::jsonb)) AS t
        ON CONFLICT (profile_id, kind, key) DO UPDATE
           SET config = EXCLUDED.config, enabled = EXCLUDED.enabled;

    -- Now, and only now, the agent is what the definition says it is.
    UPDATE public.agent_profiles
       SET is_active = COALESCE((p_profile ->> 'is_active')::boolean, true)
     WHERE id = v_id;

    -- The revision this save is. Every statement above ran in the one
    -- transaction of this call, so the trigger recorded it; a save that
    -- changes nothing takes its revision back out and leaves the number.
    SELECT max(r.revision) INTO v_revision FROM public.agent_revisions r WHERE r.profile_id = v_id;
    IF v_revision IS NULL THEN
        -- Only possible where no trigger records revisions (a database without 0019).
        RAISE EXCEPTION 'no_revision: the save was written but no revision was recorded for agent %', v_id
            USING ERRCODE = 'P0001';
    END IF;
    RETURN v_revision;
END
$$;

-- ---------------------------------------------------------------------------
-- 3. Saves
-- ---------------------------------------------------------------------------
-- For a signed-in person. An ordinary function: it runs as the caller, so
-- every statement meets the table's RLS policy. A login without
-- settings.agent_config finds no agent to update and cannot insert one.

CREATE OR REPLACE FUNCTION public.control_plane_save_agent(
    p_slug text,
    p_rows jsonb,
    p_expected_revision integer DEFAULT NULL,
    p_source text DEFAULT 'api'
)
RETURNS jsonb
LANGUAGE plpgsql
NOT LEAKPROOF
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_profile jsonb;
    v_id uuid;
    v_current integer;
    v_revision integer;
    v_create boolean := false;
BEGIN
    IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'object' THEN
        RAISE EXCEPTION 'invalid_rows: the rows must be an object' USING ERRCODE = '22023';
    END IF;
    v_profile := p_rows -> 'profile';
    IF v_profile IS NULL OR jsonb_typeof(v_profile) <> 'object' THEN
        RAISE EXCEPTION 'invalid_rows: the rows must hold a profile object' USING ERRCODE = '22023';
    END IF;
    IF v_profile ->> 'slug' IS DISTINCT FROM p_slug THEN
        RAISE EXCEPTION 'slug_mismatch: the profile names slug "%" but was sent to "%"', v_profile ->> 'slug', p_slug
            USING ERRCODE = '22023';
    END IF;

    -- Lock the row this save updates, so two saves of one agent run one after the other.
    SELECT a.id INTO v_id FROM public.agent_profiles a WHERE a.slug = p_slug FOR UPDATE;
    IF v_id IS NULL THEN
        v_create := true;
    END IF;

    IF v_create THEN
        IF p_expected_revision IS NOT NULL THEN
            RAISE EXCEPTION 'revision_conflict: this save was prepared against revision %, but the agent does not exist yet. Send it with no revision to create it.', p_expected_revision
                USING ERRCODE = 'P0001';
        END IF;
    ELSE
        SELECT max(r.revision) INTO v_current FROM public.agent_revisions r WHERE r.profile_id = v_id;
        IF p_expected_revision IS NOT NULL AND p_expected_revision IS DISTINCT FROM v_current THEN
            RAISE EXCEPTION 'revision_conflict: the agent is at revision %, and this save was prepared against %. Read it again and reapply the change.', v_current, p_expected_revision
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    -- Under this function everything runs as the caller: if the login cannot
    -- see the agent, the row lock above found nothing and this INSERT is
    -- refused by the table's policy. No author is taken from the argument:
    -- the revision trigger records the login itself.
    -- It answers {"revision": n, "created": true|false}.
    v_revision := public._control_plane_write_agent(v_id, v_profile, p_rows, v_create, p_source, NULL);
    RETURN jsonb_build_object('revision', v_revision, 'created', v_create);
END
$$;

-- For a consumer key. SECURITY DEFINER, because a key is not a login; the
-- scope is applied HERE, in every statement, in place of RLS. A slug is
-- unique across the whole table, so an agent of another consumer under the
-- same slug is answered as "not found" and never written. It answers
-- {"revision": n, "created": true|false}, as the other door does.
CREATE OR REPLACE FUNCTION public.control_plane_save_agent_as(
    p_consumer text,
    p_tenant text,
    p_slug text,
    p_rows jsonb,
    p_expected_revision integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
NOT LEAKPROOF
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_profile jsonb;
    v_id uuid;
    v_current integer;
    v_revision integer;
    v_create boolean := false;
BEGIN
    IF p_consumer IS NULL OR p_consumer = '' THEN
        RAISE EXCEPTION 'invalid_scope: a consumer is required' USING ERRCODE = '22023';
    END IF;
    IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'object' THEN
        RAISE EXCEPTION 'invalid_rows: the rows must be an object' USING ERRCODE = '22023';
    END IF;
    v_profile := p_rows -> 'profile';
    IF v_profile IS NULL OR jsonb_typeof(v_profile) <> 'object' THEN
        RAISE EXCEPTION 'invalid_rows: the rows must hold a profile object' USING ERRCODE = '22023';
    END IF;
    IF v_profile ->> 'slug' IS DISTINCT FROM p_slug THEN
        RAISE EXCEPTION 'slug_mismatch: the profile names slug "%" but was sent to "%"', v_profile ->> 'slug', p_slug
            USING ERRCODE = '22023';
    END IF;

    SELECT a.id INTO v_id
      FROM public.agent_profiles a
     WHERE a.slug = p_slug
       AND a.consumer = p_consumer
       AND a.tenant IS NOT DISTINCT FROM p_tenant
       FOR UPDATE;
    IF v_id IS NULL THEN
        IF EXISTS (SELECT 1 FROM public.agent_profiles a WHERE a.slug = p_slug) THEN
            RAISE EXCEPTION 'not_found: an agent with the slug "%" exists and is not this key''s to write', p_slug
                USING ERRCODE = 'P0001';
        END IF;
        v_create := true;
    END IF;

    IF v_create THEN
        IF p_expected_revision IS NOT NULL THEN
            RAISE EXCEPTION 'revision_conflict: this save was prepared against revision %, but the agent does not exist yet. Send it with no revision to create it.', p_expected_revision
                USING ERRCODE = 'P0001';
        END IF;
    ELSE
        SELECT max(r.revision) INTO v_current FROM public.agent_revisions r WHERE r.profile_id = v_id;
        IF p_expected_revision IS NOT NULL AND p_expected_revision IS DISTINCT FROM v_current THEN
            RAISE EXCEPTION 'revision_conflict: the agent is at revision %, and this save was prepared against %. Read it again and reapply the change.', v_current, p_expected_revision
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    -- The scope owns these two columns, whatever the rows say. A tenant of
    -- NULL is a JSON null, not a SQL NULL: jsonb_set answers NULL to one of
    -- those, and the profile would be gone.
    v_profile := jsonb_set(jsonb_set(v_profile, '{consumer}', to_jsonb(p_consumer)), '{tenant}', coalesce(to_jsonb(p_tenant), 'null'::jsonb));

    -- The key's consumer is the author: a key has no login to record.
    v_revision := public._control_plane_write_agent(v_id, v_profile, p_rows, v_create, 'api', p_consumer);
    RETURN jsonb_build_object('revision', v_revision, 'created', v_create);
END
$$;

-- ---------------------------------------------------------------------------
-- 4. Reads, as the caller (row-level security in every statement)
-- ---------------------------------------------------------------------------
-- The most agents one listing answers. There are a handful per database today.
CREATE OR REPLACE FUNCTION public.control_plane_list_agents()
RETURNS TABLE(slug text, name text, revision integer, is_active boolean, updated_at timestamp with time zone)
LANGUAGE sql STABLE
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT a.slug, a.name,
           (SELECT max(r.revision) FROM public.agent_revisions r WHERE r.profile_id = a.id)::integer,
           a.is_active, a.updated_at
      FROM public.agent_profiles a
     ORDER BY a.slug
     LIMIT 500
$$;

-- One agent's rows as they are now, or those of one stored revision.
CREATE OR REPLACE FUNCTION public.control_plane_read_agent(p_slug text, p_revision integer DEFAULT NULL)
RETURNS TABLE(snapshot jsonb, revision integer)
LANGUAGE plpgsql STABLE
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_id uuid;
BEGIN
    -- Row-level security decides whether there is such an agent for this caller.
    SELECT a.id INTO v_id FROM public.agent_profiles a WHERE a.slug = p_slug;
    IF v_id IS NULL THEN
        RETURN;
    END IF;
    IF p_revision IS NULL THEN
        RETURN QUERY
            SELECT public.agent_snapshot(v_id),
                   (SELECT max(r.revision) FROM public.agent_revisions r WHERE r.profile_id = v_id)::integer;
    ELSE
        RETURN QUERY
            SELECT r.snapshot, r.revision::integer
              FROM public.agent_revisions r
             WHERE r.profile_id = v_id AND r.revision = p_revision;
    END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.control_plane_list_revisions(p_slug text)
RETURNS TABLE(revision integer, source text, author text, created_at timestamp with time zone)
LANGUAGE sql STABLE
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT r.revision::integer, r.source, r.author, r.created_at
      FROM public.agent_revisions r
      JOIN public.agent_profiles a ON a.id = r.profile_id
     WHERE a.slug = p_slug
     ORDER BY r.revision
$$;

-- The id of an agent, for reading its own rows by id afterwards.
CREATE OR REPLACE FUNCTION public.control_plane_resolve_id(p_slug text)
RETURNS uuid
LANGUAGE sql STABLE
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT a.id FROM public.agent_profiles a WHERE a.slug = p_slug
$$;

-- ---------------------------------------------------------------------------
-- 5. Reads, as a consumer key (the scope in every statement)
-- ---------------------------------------------------------------------------
-- The same four reads with a scope where the caller's rights were. A scope
-- with no consumer sees nothing: there is no such scope.

CREATE OR REPLACE FUNCTION public.control_plane_list_agents_as(p_consumer text, p_tenant text)
RETURNS TABLE(slug text, name text, revision integer, is_active boolean, updated_at timestamp with time zone)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT a.slug, a.name,
           (SELECT max(r.revision) FROM public.agent_revisions r WHERE r.profile_id = a.id)::integer,
           a.is_active, a.updated_at
      FROM public.agent_profiles a
     WHERE p_consumer IS NOT NULL AND p_consumer <> ''
       AND a.consumer = p_consumer
       AND a.tenant IS NOT DISTINCT FROM p_tenant
     ORDER BY a.slug
     LIMIT 500
$$;

CREATE OR REPLACE FUNCTION public.control_plane_read_agent_as(p_consumer text, p_tenant text, p_slug text, p_revision integer DEFAULT NULL)
RETURNS TABLE(snapshot jsonb, revision integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_id uuid;
BEGIN
    IF p_consumer IS NULL OR p_consumer = '' THEN
        RETURN;
    END IF;
    SELECT a.id INTO v_id
      FROM public.agent_profiles a
     WHERE a.slug = p_slug AND a.consumer = p_consumer AND a.tenant IS NOT DISTINCT FROM p_tenant;
    IF v_id IS NULL THEN
        RETURN;
    END IF;
    IF p_revision IS NULL THEN
        RETURN QUERY
            SELECT public.agent_snapshot(v_id),
                   (SELECT max(r.revision) FROM public.agent_revisions r WHERE r.profile_id = v_id)::integer;
    ELSE
        RETURN QUERY
            SELECT r.snapshot, r.revision::integer
              FROM public.agent_revisions r
             WHERE r.profile_id = v_id AND r.revision = p_revision;
    END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.control_plane_list_revisions_as(p_consumer text, p_tenant text, p_slug text)
RETURNS TABLE(revision integer, source text, author text, created_at timestamp with time zone)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT r.revision::integer, r.source, r.author, r.created_at
      FROM public.agent_revisions r
      JOIN public.agent_profiles a ON a.id = r.profile_id
     WHERE p_consumer IS NOT NULL AND p_consumer <> ''
       AND a.slug = p_slug AND a.consumer = p_consumer AND a.tenant IS NOT DISTINCT FROM p_tenant
     ORDER BY r.revision
$$;

CREATE OR REPLACE FUNCTION public.control_plane_resolve_id_as(p_consumer text, p_tenant text, p_slug text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT a.id
      FROM public.agent_profiles a
     WHERE p_consumer IS NOT NULL AND p_consumer <> ''
       AND a.slug = p_slug AND a.consumer = p_consumer AND a.tenant IS NOT DISTINCT FROM p_tenant
$$;

-- ---------------------------------------------------------------------------
-- 6. The catalog
-- ---------------------------------------------------------------------------
-- Entries are the definition's catalog entries, spelled its way (alwaysOn);
-- the table's column is always_on. An entry replaces the one with the same
-- (consumer, name); what is not named stays.

CREATE OR REPLACE FUNCTION public._control_plane_write_catalog(p_consumer text, p_entries jsonb)
RETURNS integer
LANGUAGE plpgsql
NOT LEAKPROOF
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_count integer;
    v_bad text;
BEGIN
    IF p_consumer IS NULL OR p_consumer = '' THEN
        RAISE EXCEPTION 'invalid_scope: a consumer is required' USING ERRCODE = '22023';
    END IF;
    IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' THEN
        RAISE EXCEPTION 'invalid_catalog: the entries must be an array' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_entries) > 2000 THEN
        RAISE EXCEPTION 'invalid_catalog: at most 2000 entries at a time' USING ERRCODE = '22023';
    END IF;
    -- Every entry is checked before anything is written.
    SELECT string_agg(e.name, ', ') INTO v_bad
      FROM jsonb_to_recordset(p_entries) AS e(name text, action text, scopes jsonb, "alwaysOn" jsonb, meta jsonb)
     WHERE e.name IS NULL OR e.name = ''
        OR (e.action IS NOT NULL AND e.action NOT IN ('read', 'write'))
        OR (e.scopes IS NOT NULL AND (jsonb_typeof(e.scopes) <> 'array'
             OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(e.scopes) AS s WHERE s NOT IN ('self', 'owned', 'territory', 'all'))))
        OR (e."alwaysOn" IS NOT NULL AND e."alwaysOn" NOT IN ('true'::jsonb, 'false'::jsonb))
        OR (e.meta IS NOT NULL AND jsonb_typeof(e.meta) <> 'object');
    IF v_bad IS NOT NULL THEN
        RAISE EXCEPTION 'invalid_catalog: these entries have no name, an action outside read/write, a scope outside self/owned/territory/all, an alwaysOn that is not true or false, or a meta that is not an object: %', v_bad
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.agent_tool_catalog (consumer, name, label, description, action, scopes, always_on, meta, updated_at)
    SELECT p_consumer, e.name, e.label, e.description, e.action,
           coalesce(ARRAY(SELECT jsonb_array_elements_text(e.scopes)), '{}'::text[]),
           coalesce((e."alwaysOn")::text::boolean, false),
           coalesce(e.meta, '{}'::jsonb), now()
      FROM jsonb_to_recordset(p_entries) AS e(
               name text, label text, description text, action text, scopes jsonb, "alwaysOn" jsonb, meta jsonb)
        ON CONFLICT (consumer, name) DO UPDATE SET
            label = EXCLUDED.label, description = EXCLUDED.description, action = EXCLUDED.action,
            scopes = EXCLUDED.scopes, always_on = EXCLUDED.always_on, meta = EXCLUDED.meta, updated_at = now();
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END
$$;

-- For a signed-in person: it runs as the caller, and the catalog table's
-- RLS policy decides every row.
CREATE OR REPLACE FUNCTION public.control_plane_put_catalog(p_consumer text, p_entries jsonb)
RETURNS integer
LANGUAGE sql
NOT LEAKPROOF
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT public._control_plane_write_catalog(p_consumer, p_entries);
$$;

-- For a consumer key.
CREATE OR REPLACE FUNCTION public.control_plane_put_catalog_as(p_consumer text, p_entries jsonb)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
NOT LEAKPROOF
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT public._control_plane_write_catalog(p_consumer, p_entries);
$$;

-- For a signed-in person. No consumer names every consumer their login can see.
CREATE OR REPLACE FUNCTION public.control_plane_get_catalog(p_consumer text DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'consumer', c.consumer, 'name', c.name, 'label', c.label, 'description', c.description,
               'action', c.action, 'scopes', to_jsonb(c.scopes), 'alwaysOn', c.always_on, 'meta', c.meta)
               ORDER BY c.consumer, c.name), '[]'::jsonb)
      FROM public.agent_tool_catalog c
     WHERE p_consumer IS NULL OR c.consumer = p_consumer
$$;

-- For a consumer key: its consumer's entries, and no other's.
CREATE OR REPLACE FUNCTION public.control_plane_get_catalog_as(p_consumer text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'consumer', c.consumer, 'name', c.name, 'label', c.label, 'description', c.description,
               'action', c.action, 'scopes', to_jsonb(c.scopes), 'alwaysOn', c.always_on, 'meta', c.meta)
               ORDER BY c.name), '[]'::jsonb)
      FROM public.agent_tool_catalog c
     WHERE p_consumer IS NOT NULL AND c.consumer = p_consumer
$$;

-- ---------------------------------------------------------------------------
-- 7. Key lookup
-- ---------------------------------------------------------------------------
-- Called by the edge function with the key a request carried. The key is
-- hashed and compared; nothing is logged. last_used_at moves at most once a
-- minute per key, so a busy key does not write on every request.
CREATE OR REPLACE FUNCTION public.control_plane_authenticate(p_key text)
RETURNS TABLE(consumer text, tenant text, scopes text[])
LANGUAGE plpgsql SECURITY DEFINER
NOT LEAKPROOF
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
    v_hash text;
    v_id uuid;
BEGIN
    IF p_key IS NULL OR length(p_key) < 16 OR length(p_key) > 200 THEN
        RETURN;
    END IF;
    v_hash := encode(sha256(p_key::bytea), 'hex');
    SELECT k.id, k.consumer, k.tenant, k.scopes INTO v_id, consumer, tenant, scopes
      FROM public.control_plane_keys k
     WHERE k.key_hash = v_hash AND k.revoked_at IS NULL;
    IF v_id IS NULL THEN
        RETURN;
    END IF;
    UPDATE public.control_plane_keys
       SET last_used_at = now()
     WHERE id = v_id
       AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute');
    RETURN NEXT;
END
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
-- The platform grants EXECUTE on a new function to PUBLIC. Each function ends
-- with its own privilege lines.

-- A signed-in person saves under their own login.
REVOKE EXECUTE ON FUNCTION public._control_plane_write_agent(uuid, jsonb, jsonb, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._control_plane_write_agent(uuid, jsonb, jsonb, boolean, text, text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_save_agent(text, jsonb, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_plane_save_agent(text, jsonb, integer, text) TO authenticated, service_role;

-- …reads under it…
REVOKE EXECUTE ON FUNCTION public.control_plane_list_agents() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_plane_list_agents() TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_read_agent(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_plane_read_agent(text, integer) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_list_revisions(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_plane_list_revisions(text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_resolve_id(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_plane_resolve_id(text) TO authenticated, service_role;

-- …and manages the catalog under it.
REVOKE EXECUTE ON FUNCTION public._control_plane_write_catalog(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._control_plane_write_catalog(text, jsonb) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_put_catalog(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_plane_put_catalog(text, jsonb) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_get_catalog(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.control_plane_get_catalog(text) TO authenticated, service_role;

-- Everything with "_as" is the service role's: the edge function's own
-- channel to the database, reached only after it has settled who is calling.
REVOKE EXECUTE ON FUNCTION public.control_plane_save_agent_as(text, text, text, jsonb, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.control_plane_save_agent_as(text, text, text, jsonb, integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_list_agents_as(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.control_plane_list_agents_as(text, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_read_agent_as(text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.control_plane_read_agent_as(text, text, text, integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_list_revisions_as(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.control_plane_list_revisions_as(text, text, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_resolve_id_as(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.control_plane_resolve_id_as(text, text, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_put_catalog_as(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.control_plane_put_catalog_as(text, jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public.control_plane_get_catalog_as(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.control_plane_get_catalog_as(text) TO service_role;

-- Never callable by a signed-in client: it would let one test keys.
REVOKE EXECUTE ON FUNCTION public.control_plane_authenticate(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.control_plane_authenticate(text) TO service_role;

COMMENT ON FUNCTION public.control_plane_save_agent(text, jsonb, integer, text) IS
    'DEC-011. Saves an agent and its link rows in one transaction, as the calling login (RLS applies to every statement). Returns {revision, created}. Refuses with revision_conflict when p_expected_revision is not the current one; p_source is editor or api.';
COMMENT ON FUNCTION public.control_plane_save_agent_as(text, text, text, jsonb, integer) IS
    'DEC-011. The same save for a consumer key: SECURITY DEFINER, so the (consumer, tenant) scope is applied inside — the agent is resolved through it and those two columns are forced from it. The key''s consumer is the author. Service role only.';
COMMENT ON FUNCTION public.control_plane_authenticate(text) IS
    'DEC-011. Looks a consumer key up by its SHA-256 and returns its (consumer, tenant, scopes), or no row. Service role only.';
