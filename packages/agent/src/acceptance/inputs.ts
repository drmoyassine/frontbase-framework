/**
 * acceptance/inputs — the golden prompts' inputs, resolved for one engine.
 *
 * `inputs.json` holds a consumer-neutral configuration and six cases: for
 * each, a profile and the exact context a turn would hold. Three of its
 * shorthand references name things only an engine can supply, so they are
 * resolved here, against whichever engine is being checked:
 *
 *   `"profile": null`        the engine's own fallback profile
 *   `"$staff"`, `"$lead"`    a caller, from the `callers` table
 *   `"$own"`                 the case's profile: its name or its persona
 *   `"$fallback"`            the fallback profile's name or persona
 *
 * This module imports nothing at run time, so it loads under Deno (which
 * strips nothing) and under Node 22.18 or later (which strips the types).
 */
import raw from "./inputs.json" with { type: "json" };
import type { AgentProfile, PromptContext } from "../agent-profile.ts";
import type { ConsumerBranding } from "../kernel/consumer-config.ts";

export interface GoldenCase {
  name: string;
  why: string;
  /** The profile the prompt is compiled from. */
  profile: AgentProfile;
  /** The context the turn holds. */
  ctx: PromptContext;
}

export interface GoldenInputs {
  config: {
    branding: ConsumerBranding;
    fieldLabels: Record<string, string>;
    alwaysOn: string[];
  };
  cases: GoldenCase[];
}

type RawCase = {
  name: string;
  why: string;
  profile: string | null;
  ctx: Record<string, unknown>;
};

/** The consumer configuration the golden prompts are compiled under. Give it to the engine before anything else here. */
export const goldenConfig: GoldenInputs["config"] =
  (raw as unknown as { config: GoldenInputs["config"] }).config;

/** The inputs, with every shorthand resolved against `fallbackProfile` (the engine's own). */
export function goldenInputs(
  fallbackProfile: () => AgentProfile,
): GoldenInputs {
  const input = raw as unknown as {
    config: GoldenInputs["config"];
    profiles: Record<string, AgentProfile>;
    callers: Record<string, PromptContext["caller"]>;
    cases: RawCase[];
  };
  const fallback = fallbackProfile();
  const cases: GoldenCase[] = input.cases.map((one) => {
    const own = one.profile === null ? null : input.profiles[one.profile];
    if (one.profile !== null && !own) {
      throw new Error(
        `case "${one.name}" names a profile that is not in the table: "${one.profile}"`,
      );
    }
    const profile = own ?? fallback;
    const ctx = structuredClone(one.ctx) as unknown as PromptContext;
    const caller = String(one.ctx.caller);
    if (!caller.startsWith("$") || !input.callers[caller.slice(1)]) {
      throw new Error(
        `case "${one.name}" names a caller that is not in the table: ${caller}`,
      );
    }
    ctx.caller = structuredClone(input.callers[caller.slice(1)]!);
    const saidOf = one.ctx.profile as Record<string, unknown>;
    for (const field of ["name", "persona"] as const) {
      const said = String(saidOf[field]);
      if (said === "$own") ctx.profile[field] = profile[field];
      else if (said === "$fallback") ctx.profile[field] = fallback[field];
      else if (said.startsWith("$")) {
        throw new Error(
          `case "${one.name}": ${said} is not a reference this module knows`,
        );
      } else ctx.profile[field] = said;
    }
    return { name: one.name, why: one.why, profile, ctx };
  });
  return { config: input.config, cases };
}

/** Where the golden texts are, beside this module. */
export function goldenUrl(name: string): URL {
  return new URL(`./golden/${name}.txt`, import.meta.url);
}
