-- 0020 · Loop settings on the agent (DEC-010; studygram DEC-139 point 10).
--
-- How an agent's turn loop behaves where the runtime lets it choose. Before
-- this, those limits were a constant in the engine (50 tool steps), an
-- environment variable (MAX_TURN_MS) and constants in frontbase's browser
-- loop; an agent could not choose, and they did not travel with an import.
--
--   toolCalling   native | text | auto
--                 `native` is the engine's function calling and the only mode
--                 this runtime has. `text` is the protocol of frontbase's
--                 browser loop (the model writes <tool>{json}</tool>): an agent
--                 that asks for it here is answered with native calling, and a
--                 warning names the substitution. `auto` = what this runtime
--                 supports.
--   maxToolSteps  tool steps one main turn may take
--   turnBudgetMs  wall-clock budget for one main turn, in milliseconds
--
-- An agent can only TIGHTEN: a step cap or a budget above the runtime's own is
-- cut to it. A missing key, or a value that is not a whole number above zero,
-- means the runtime's default.
--
-- '{}' is the default and what every agent had before this migration: no
-- agent changes behaviour when it lands.
--
-- Forward-only and re-runnable. A CHECK cannot be added IF NOT EXISTS, so it
-- is guarded the way 0015's is.
--
-- No change to agent_snapshot(): it builds the profile with
-- to_jsonb(p) - 'updated_at', so the column flows into each new revision by
-- itself. The first save of an agent after this lands records one revision
-- that differs from its last by the new key.
--
-- No grant to add: the table's policies cover the column.

ALTER TABLE public.agent_profiles
    ADD COLUMN IF NOT EXISTS loop_config jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'agent_profiles_loop_config_type'
          AND conrelid = 'public.agent_profiles'::regclass
    ) THEN
        ALTER TABLE public.agent_profiles
            ADD CONSTRAINT agent_profiles_loop_config_type
            CHECK ((jsonb_typeof(loop_config) = 'object'));
    END IF;
END
$$;

COMMENT ON COLUMN public.agent_profiles.loop_config IS
    'Loop settings (DEC-010): toolCalling (native | text | auto), maxToolSteps, turnBudgetMs. '
    'A missing key is the runtime''s default; an agent can only tighten what the runtime allows.';
