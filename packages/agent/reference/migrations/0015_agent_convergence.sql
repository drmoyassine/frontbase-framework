-- ============================================================================
-- 0015_agent_convergence.sql
-- ============================================================================
-- Agent control plane, step 1 of 5: the bundle catches up with what the
-- kernel's turn path already reads. The other four add what the control
-- plane needs: 0016 the consumer scope and routing, 0017 bindings and the
-- tool catalog, 0018 revisions, 0019 the trigger that records them.
--
-- The kernel gained these objects between 0.3.0 and 0.4.8, and each one
-- reached the first consumer through ITS OWN forward migrations — never
-- through a capture — so a fresh install from this bundle cannot run the
-- turn path the npm package ships:
--
--   agent_profile_tools.approval_mode      kernel 0.3.0 reads it (DEC-115);
--                                          a fresh install never cards a write
--   agent_profile_subagents.deadline_ms    kernel 0.4.3 SELECTs it; on a
--   agent_profile_subagents.max_steps      kernel 0.4.4   bundle-only database
--                                          the sub-agent read fails (42703)
--   llm_accounts.max_output_tokens         kernel 0.4.2 reads it
--   resolve_agent_profile()                see 0016 — moves there, next to the
--                                          consumer column it filters on
--   assert_no_agent_channel_conflict()     the DEC-129 guard: one active agent
--                                          per (channel, audience)
--   read_service_secrets()                 DEC-094 Vault reader
--
-- Every statement is additive and idempotent, so the same file applies to a
-- fresh install and to a database that already carries the objects (the
-- consumer's). A CHECK cannot be added IF NOT EXISTS, hence the catalog guard.
--
-- Two deliberate non-changes:
-- - agent_profiles.confirm_writes is still created by 0004. DEC-115 retired it
--   and the consumer dropped it on 2026-11-10; the kernel types it optional,
--   so it is inert here. Dropping it is destructive and is its own decision.
-- - assert_no_agent_channel_conflict() and resolve_agent_profile() compare
--   within a consumer (they read agent_profiles.consumer, added by 0016) — so
--   they are created there, where the column exists. This file carries the
--   four columns and the Vault reader.
--
-- Supabase-only dependency: read_service_secrets() reads
-- vault.decrypted_secrets (the Vault extension). On a Postgres without it the
-- function is created and raises at call time.
--
-- Producer + SQLite twin move in the SAME commit (DEC-001 ruling 2).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Columns the kernel reads
-- ---------------------------------------------------------------------------
ALTER TABLE public.agent_profile_tools     ADD COLUMN IF NOT EXISTS approval_mode text;
ALTER TABLE public.agent_profile_subagents ADD COLUMN IF NOT EXISTS deadline_ms integer;
ALTER TABLE public.agent_profile_subagents ADD COLUMN IF NOT EXISTS max_steps integer;
ALTER TABLE public.llm_accounts            ADD COLUMN IF NOT EXISTS max_output_tokens integer;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'agent_profile_tools_approval_mode_check'
          AND conrelid = 'public.agent_profile_tools'::regclass
    ) THEN
        ALTER TABLE public.agent_profile_tools
            ADD CONSTRAINT agent_profile_tools_approval_mode_check
            CHECK ((approval_mode = ANY (ARRAY['off'::text, 'always'::text, 'smart'::text])));
    END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- Vault reader (DEC-094). Verbatim from the consumer's 2026-09-11 migration.
-- vault.decrypted_secrets is never exposed through the API: this SECURITY
-- DEFINER RPC is the only sanctioned read path, and the privilege check is
-- INSIDE the body — the grants are defense in depth.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.read_service_secrets(_names text[])
RETURNS TABLE (name text, value text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF coalesce(auth.jwt() ->> 'role', '') <> 'service_role' THEN
        RAISE EXCEPTION 'forbidden: service_role token required';
    END IF;
    RETURN QUERY
        SELECT ds.name, ds.decrypted_secret
        FROM vault.decrypted_secrets ds
        WHERE ds.name = ANY(_names);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.read_service_secrets(text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_service_secrets(text[]) TO service_role;

COMMENT ON FUNCTION public.read_service_secrets(text[]) IS
  'DEC-094: batch Vault secret reader for internal services. service_role JWT only; names are logged, values never leave the RPC result.';
