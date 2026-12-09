-- ============================================================================
-- 0016_agent_scope_routing.sql
-- ============================================================================
-- Agent control plane, step 2 of 5: one store serves several consumers.
--
-- The agent tables stop belonging to the CRM alone. A frontbase site's
-- workspace agent and its visitor embeds become rows of the same tables, so
-- an agent is defined once and read everywhere. That needs an owner on every
-- row, and the two pieces of routing logic have to respect it:
--
--   agent_profiles.consumer   who owns the agent. 'crm' is this database's
--                             own agents — the default every existing row
--                             takes. Other consumers name themselves.
--   agent_profiles.tenant     a consumer's own subdivision (a frontbase site),
--                             NULL for the CRM.
--
--   resolve_agent_profile()   ported from the consumer (it was never
--                             captured) with one added filter and one added
--                             parameter, p_consumer (default 'crm'). The
--                             precedence rules are untouched: user > role >
--                             capability > contact_type > catch-all. The
--                             kernel's three-argument call keeps resolving
--                             exactly as before, because every existing row
--                             reads 'crm'.
--
--   assert_no_agent_channel_conflict()   the DEC-129 guard, ported and
--                             narrowed the same way: two agents may serve the
--                             same channel and audience as long as they
--                             belong to different consumers. With one consumer
--                             the compared set is identical.
--
-- Both bodies schema-qualify their tables. resolve_agent_profile is SECURITY
-- DEFINER and pg_temp is searched first unless it is placed last, so a caller
-- must not be able to shadow a table with a temporary one.
--
-- The three-argument resolve_agent_profile is dropped and replaced in the
-- same transaction: keeping it would leave two overloads that a three-argument
-- call could match. It has no dependents.
--
-- Producer + SQLite twin move in the SAME commit (DEC-001 ruling 2); the twin
-- has no functions, so it takes the two columns only.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Owner columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.agent_profiles ADD COLUMN IF NOT EXISTS consumer text NOT NULL DEFAULT 'crm';
ALTER TABLE public.agent_profiles ADD COLUMN IF NOT EXISTS tenant text;

CREATE INDEX IF NOT EXISTS agent_profiles_consumer_idx ON public.agent_profiles (consumer, tenant);

COMMENT ON COLUMN public.agent_profiles.consumer IS
  'Who owns this agent. ''crm'' = this database''s own agents (the default). Other consumers (frontbase sites) name themselves.';
COMMENT ON COLUMN public.agent_profiles.tenant IS
  'A consumer''s own subdivision, e.g. a frontbase site. NULL for the CRM.';

-- ---------------------------------------------------------------------------
-- Audience routing (STABLE SECURITY DEFINER — RLS is not applied inside)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.resolve_agent_profile(uuid, integer, text);

CREATE OR REPLACE FUNCTION public.resolve_agent_profile(
    p_auth_user_id uuid,
    p_contact_id integer DEFAULT NULL::integer,
    p_channel text DEFAULT 'app_chat'::text,
    p_consumer text DEFAULT 'crm'::text
)
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public, pg_temp'
AS $function$
    WITH me AS (
        -- The consumer's resolver reads contacts.owner_org_id. The bundle
        -- does not have that column: 0013 curated it away, so naming it here
        -- stopped the bundle at this file on an empty database. A bundle
        -- install has no owner organisation, so an agent scoped to one
        -- (org_id set) serves nobody there; every other agent routes exactly
        -- as on the consumer's database.
        SELECT c.contact_type, NULL::integer AS owner_org_id
        FROM public.contacts c
        WHERE (p_contact_id IS NOT NULL AND c.id = p_contact_id)
           OR (p_contact_id IS NULL AND c.auth_user_id = p_auth_user_id)
        LIMIT 1
    ),
    my_roles AS (
        SELECT ur.role_id::text AS rid
        FROM public.user_roles ur
        WHERE ur.auth_user_id = p_auth_user_id
    ),
    my_caps AS (
        SELECT DISTINCT rc.capability_key AS cap
        FROM public.user_roles ur
        JOIN public.role_capabilities rc ON rc.role_id = ur.role_id
        WHERE ur.auth_user_id = p_auth_user_id
    ),
    candidates AS (
        SELECT ap.id,
               ap.sort_order,
               ap.org_id,
               COALESCE(MIN(
                 CASE
                   WHEN a.kind = 'user' AND a.target = p_auth_user_id::text THEN 1
                   WHEN a.kind = 'role' AND a.target IN (SELECT rid FROM my_roles) THEN 2
                   WHEN a.kind = 'capability' AND a.target IN (SELECT cap FROM my_caps) THEN 3
                   WHEN a.kind = 'contact_type' AND a.target = (SELECT contact_type FROM me) THEN 4
                   ELSE NULL
                 END
               ), CASE WHEN COUNT(a.id) = 0 THEN 5 ELSE NULL END) AS priority
        FROM public.agent_profiles ap
        LEFT JOIN public.agent_profile_audiences a ON a.profile_id = ap.id
        WHERE ap.is_active
          AND ap.consumer = coalesce(p_consumer, 'crm')
          AND p_channel = ANY (ap.channels)
          AND (ap.org_id IS NULL OR ap.org_id = (SELECT owner_org_id FROM me))
        GROUP BY ap.id, ap.sort_order, ap.org_id
    )
    SELECT id
    FROM candidates
    WHERE priority IS NOT NULL
    ORDER BY priority ASC, (org_id IS NULL) ASC, sort_order ASC
    LIMIT 1;
$function$;

REVOKE EXECUTE ON FUNCTION public.resolve_agent_profile(uuid, integer, text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.resolve_agent_profile(uuid, integer, text, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.resolve_agent_profile(uuid, integer, text, text) IS
  'Returns the profile id serving (user, subject contact, channel) for one consumer. Precedence: user > role > capability > contact_type > catch-all.';

-- ---------------------------------------------------------------------------
-- One active agent per (channel, audience), within a consumer (DEC-129)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assert_no_agent_channel_conflict()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
DECLARE
    v_profile_id uuid;
    v_consumer text;
    v_channels text[];
    v_is_active boolean;
    v_name text;
    r record;
    my_auds text[];
    shared_aud text;
BEGIN
    IF TG_TABLE_NAME = 'agent_profiles' THEN
        v_profile_id := new.id;
    ELSE
        v_profile_id := new.profile_id;
    END IF;

    SELECT consumer, coalesce(channels, '{}'), is_active, name
      INTO v_consumer, v_channels, v_is_active, v_name
      FROM public.agent_profiles
     WHERE id = v_profile_id;
    IF NOT FOUND OR NOT v_is_active OR v_channels IS NULL OR array_length(v_channels, 1) IS NULL THEN
        RETURN NULL; -- inactive or channelless profiles cannot conflict
    END IF;

    SELECT coalesce(array_agg(kind || ':' || target), '{}') INTO my_auds
      FROM public.agent_profile_audiences
     WHERE profile_id = v_profile_id;

    FOR r IN
        SELECT p2.id, p2.name,
               coalesce(array_agg(a.kind || ':' || a.target) FILTER (WHERE a.id IS NOT NULL), '{}') AS auds
          FROM public.agent_profiles p2
          LEFT JOIN public.agent_profile_audiences a ON a.profile_id = p2.id
         WHERE p2.id <> v_profile_id
           AND p2.consumer = v_consumer
           AND p2.is_active
           AND v_channels && coalesce(p2.channels, '{}')
         GROUP BY p2.id, p2.name
    LOOP
        -- (a) the same audience on a shared channel
        FOREACH shared_aud IN ARRAY my_auds LOOP
            IF shared_aud = ANY (r.auds) THEN
                RAISE EXCEPTION 'CHANNEL CONFLICT: "%" and "%" both serve channel(s) % for the same audience (%) — routing would silently fall to the lower sort_order. Change the audience or the channel.',
                    v_name, r.name, v_channels, shared_aud;
            END IF;
        END LOOP;
        -- (b) two catch-all agents on a shared channel
        IF array_length(my_auds, 1) IS NULL AND array_length(r.auds, 1) IS NULL THEN
            RAISE EXCEPTION 'CHANNEL CONFLICT: "%" and "%" are BOTH catch-all agents (no audiences) on channel(s) % — routing would silently fall to the lower sort_order. Give one of them an audience or change the channel.',
                v_name, r.name, v_channels;
        END IF;
    END LOOP;
    RETURN NULL;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.assert_no_agent_channel_conflict() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.assert_no_agent_channel_conflict() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_agent_channels_conflict ON public.agent_profiles;
CREATE TRIGGER trg_agent_channels_conflict
    AFTER INSERT OR UPDATE ON public.agent_profiles
    FOR EACH ROW EXECUTE FUNCTION public.assert_no_agent_channel_conflict();

DROP TRIGGER IF EXISTS trg_agent_audiences_conflict ON public.agent_profile_audiences;
CREATE TRIGGER trg_agent_audiences_conflict
    AFTER INSERT OR UPDATE ON public.agent_profile_audiences
    FOR EACH ROW EXECUTE FUNCTION public.assert_no_agent_channel_conflict();
