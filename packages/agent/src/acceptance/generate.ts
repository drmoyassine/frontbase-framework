/**
 * acceptance/generate — write the engine's golden prompts.
 *
 * Runs the engine in this tree on `inputs.json` and writes what it renders
 * under `golden/`, one text per case. Run it only for a deliberate change to
 * a prompt, and read the diff: the texts are what the engine says, and
 * `acceptance_test.ts` and `run.mjs` hold every build to them.
 *
 *   deno task acceptance:golden     (from core/)
 */
import { getFallbackProfile, resolveSystemPrompt } from "../agent-profile.ts";
import {
  configureBranding,
  configureBuiltinTools,
  configureFieldLabels,
} from "../kernel/consumer-config.ts";
import { goldenConfig, goldenInputs, goldenUrl } from "./inputs.ts";

// The configuration first: the fallback profile is built from the branding.
configureBranding(goldenConfig.branding);
configureFieldLabels(goldenConfig.fieldLabels);
configureBuiltinTools({}, goldenConfig.alwaysOn);

Deno.mkdir(new URL("./golden/", import.meta.url), { recursive: true });
for (const one of goldenInputs(getFallbackProfile).cases) {
  const prompt = await resolveSystemPrompt(one.profile, one.ctx);
  Deno.writeTextFileSync(goldenUrl(one.name), prompt);
  console.log(`${one.name}: ${prompt.length} characters`);
}
