/**
 * The engine's golden prompts (DEC-013): what `resolveSystemPrompt` renders
 * for the six cases in `inputs.json`, compared byte for byte with the texts
 * under `golden/`.
 *
 * The consumer keeps its own snapshot gate (studygram: twelve prompts under
 * its branding and tool pack). This one is the engine's, and it is neutral:
 * it travels with the engine, so a build that takes the engine as it is can
 * be held to the same six texts (`run.mjs`) without any consumer's data.
 *
 * A deliberate change to a prompt fails this test until the texts are
 * regenerated: run `deno task acceptance:golden` from core/, and read the
 * diff — it is the review gate.
 *
 * Run: deno task test (from core/)
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { getFallbackProfile, resolveSystemPrompt } from "../agent-profile.ts";
import {
  configureBranding,
  configureBuiltinTools,
  configureFieldLabels,
  getAlwaysOnToolNames,
  getBranding,
  getBuiltinToolMap,
  getFieldLabels,
} from "../kernel/consumer-config.ts";
import { goldenConfig, goldenInputs, goldenUrl } from "./inputs.ts";

Deno.test("the engine's golden prompts: six cases render byte for byte as they did at 0.5.0, and the same twice", async () => {
  // Another suite's configuration is in place by the time this runs; it is put back.
  const before = {
    branding: (() => {
      try {
        return getBranding();
      } catch {
        return null;
      }
    })(),
    labels: getFieldLabels(),
    alwaysOn: getAlwaysOnToolNames(),
    tools: getBuiltinToolMap(),
  };
  try {
    configureBranding(goldenConfig.branding);
    configureFieldLabels(goldenConfig.fieldLabels);
    configureBuiltinTools({}, goldenConfig.alwaysOn);
    const cases = goldenInputs(getFallbackProfile).cases;
    assertEquals(cases.length, 6);
    for (const one of cases) {
      const expected = Deno.readTextFileSync(goldenUrl(one.name));
      const rendered = await resolveSystemPrompt(one.profile, one.ctx);
      assertEquals(
        rendered,
        expected,
        `"${one.name}" no longer renders as its golden text. If the change to the prompt is deliberate, run "deno task acceptance:golden" from core/ and read the diff.`,
      );
      assertEquals(
        await resolveSystemPrompt(one.profile, one.ctx),
        expected,
        `"${one.name}": the render is not deterministic`,
      );
    }
  } finally {
    if (before.branding) configureBranding(before.branding);
    configureFieldLabels(before.labels);
    configureBuiltinTools(before.tools, before.alwaysOn);
  }
});
