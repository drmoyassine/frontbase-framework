import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createOpenAI } from "@ai-sdk/openai";

const LOVABLE_AIG_RUN_ID_HEADER = "X-Lovable-AIG-Run-ID";

/**
 * DEC-088: wrap a fetch impl so a JSON-body patch rides EVERY request — the
 * guaranteed way to carry per-account request params (reasoning_effort …)
 * regardless of SDK settings whitelists. Non-JSON bodies pass through
 * untouched; never throws.
 */
export function createBodyParamFetch(
  baseFetch: typeof fetch,
  patch: (body: Record<string, unknown>) => void,
): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.body && typeof init.body === "string") {
      try {
        const parsed = JSON.parse(init.body) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const body = parsed as Record<string, unknown>;
          patch(body);
          return await baseFetch(input, { ...init, body: JSON.stringify(body) });
        }
      } catch {
        // Not JSON — pass through untouched.
      }
    }
    return baseFetch(input, init);
  };
}

/** chat/completions knob: top-level `reasoning_effort` (DEC-088). */
export function patchReasoningEffortChat(effort: string) {
  return (body: Record<string, unknown>) => {
    body.reasoning_effort = effort;
  };
}

/** /v1/responses knob: nested `reasoning: { effort }` (DEC-088). */
export function patchReasoningEffortResponses(effort: string) {
  return (body: Record<string, unknown>) => {
    body.reasoning = { effort };
  };
}

/** chat/completions output-budget knob: top-level `max_tokens`.
 *
 * THE TRUNCATION FIX (2026-11-20): reasoning models share ONE output budget
 * between reasoning tokens and content tokens. Without an explicit ceiling
 * the provider default applies — and on long agentic turns (deep context +
 * tool loop + a final report) the budget runs out BEFORE the final message,
 * so the turn truncates mid-verdict (the tasks-runner "final-mile" failure:
 * work done, verdict lost). Riding the DEC-088 body-param channel means the
 * ceiling applies to every request the provider makes, regardless of SDK
 * settings whitelists. */
export function patchMaxTokensChat(n: number) {
  return (body: Record<string, unknown>) => {
    body.max_tokens = n;
  };
}

/** /v1/responses output-budget knob: `max_output_tokens`. */
export function patchMaxTokensResponses(n: number) {
  return (body: Record<string, unknown>) => {
    body.max_output_tokens = n;
  };
}

/** Compose body patches into one (order = application order). */
export function combineBodyPatches(
  ...patches: Array<(body: Record<string, unknown>) => void>
): (body: Record<string, unknown>) => void {
  return (body) => {
    for (const p of patches) p(body);
  };
}

export function createLovableAiGatewayRunIdFetch(initialRunId?: string) {
  let runId = initialRunId?.trim() || undefined;
  let resolveRunId: (value: string | undefined) => void = () => {};
  let runIdResolved = false;
  const runIdReady = new Promise<string | undefined>((resolve) => {
    resolveRunId = resolve;
  });

  const publishRunId = (value?: string) => {
    const nextRunId = value?.trim() || undefined;
    if (!runId && nextRunId) {
      runId = nextRunId;
    }
    if (!runIdResolved) {
      runIdResolved = true;
      resolveRunId(runId);
    }
  };
  if (runId) publishRunId(runId);

  return {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (runId && !headers.has(LOVABLE_AIG_RUN_ID_HEADER)) {
        headers.set(LOVABLE_AIG_RUN_ID_HEADER, runId);
      }

      try {
        const response = await fetch(input, { ...init, headers });
        publishRunId(response.headers.get(LOVABLE_AIG_RUN_ID_HEADER) ?? undefined);
        return response;
      } catch (error) {
        publishRunId(undefined);
        throw error;
      }
    },
    getRunId: () => runId,
    waitForRunId: () => (runId ? Promise.resolve(runId) : runIdReady),
  };
}

export function createLovableAiGatewayProvider(
  lovableApiKey: string,
  initialRunId?: string,
  opts?: { maxOutputTokens?: number | null },
) {
  const runIdFetch = createLovableAiGatewayRunIdFetch(initialRunId);

  const provider = createOpenAICompatible({
    name: "lovable",
    baseURL: "https://ai.gateway.lovable.dev/v1",
    headers: {
      "Lovable-API-Key": lovableApiKey,
      "X-Lovable-AIG-SDK": "vercel-ai-sdk",
    },
    fetch: opts?.maxOutputTokens
      ? createBodyParamFetch(runIdFetch.fetch, patchMaxTokensChat(opts.maxOutputTokens))
      : runIdFetch.fetch,
  });

  return Object.assign(provider, {
    getRunId: runIdFetch.getRunId,
    waitForRunId: runIdFetch.waitForRunId,
  });
}

// Build a provider that points at an arbitrary OpenAI-compatible endpoint.
// Used when an llm_account has kind = 'openai_compatible'.
export function createCustomOpenAICompatibleProvider(opts: {
  baseURL: string;
  apiKey?: string;
  headers?: Record<string, string>;
  /** DEC-088: optional reasoning knob; injected as top-level `reasoning_effort`. */
  reasoningEffort?: string | null;
  /** Output budget; injected as `max_tokens` (the truncation fix). */
  maxOutputTokens?: number | null;
}) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.apiKey && !headers["Authorization"] && !headers["authorization"]) {
    headers["Authorization"] = `Bearer ${opts.apiKey}`;
  }

  const patches: Array<(body: Record<string, unknown>) => void> = [];
  if (opts.reasoningEffort) patches.push(patchReasoningEffortChat(opts.reasoningEffort));
  if (opts.maxOutputTokens) patches.push(patchMaxTokensChat(opts.maxOutputTokens));

  const runIdFetch = createLovableAiGatewayRunIdFetch(undefined);
  const provider = createOpenAICompatible({
    name: "custom",
    baseURL: opts.baseURL,
    headers,
    fetch: patches.length
      ? createBodyParamFetch(runIdFetch.fetch, combineBodyPatches(...patches))
      : runIdFetch.fetch,
  });

  return Object.assign(provider, {
    getRunId: runIdFetch.getRunId,
    waitForRunId: runIdFetch.waitForRunId,
  });
}

/**
 * DEC-088: provider for llm_accounts rows with api_shape = 'responses'.
 * Speaks OpenAI's Responses API via the official AI SDK provider, so reasoning
 * models keep function tools WITHOUT forcing reasoning_effort to 'none'.
 * The returned gateway is CALLABLE (`gateway(modelId)` → a responses model)
 * and carries the same getRunId/waitForRunId surface as the chat providers,
 * so every downstream consumer (turn pipeline, response header plumbing,
 * fallback composer) is unchanged.
 */
export function createResponsesProvider(opts: {
  baseURL: string;
  apiKey?: string;
  headers?: Record<string, string>;
  /** DEC-088: optional reasoning knob; injected as `reasoning: { effort }`. */
  reasoningEffort?: string | null;
  /** Output budget; injected as `max_output_tokens` (the truncation fix). */
  maxOutputTokens?: number | null;
}): ((modelId: string) => ReturnType<ReturnType<typeof createOpenAI>['responses']>) &
  Pick<ReturnType<typeof createLovableAiGatewayRunIdFetch>, 'getRunId' | 'waitForRunId'> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.apiKey && !headers["Authorization"] && !headers["authorization"]) {
    headers["Authorization"] = `Bearer ${opts.apiKey}`;
  }

  const patches: Array<(body: Record<string, unknown>) => void> = [];
  if (opts.reasoningEffort) patches.push(patchReasoningEffortResponses(opts.reasoningEffort));
  if (opts.maxOutputTokens) patches.push(patchMaxTokensResponses(opts.maxOutputTokens));

  const runIdFetch = createLovableAiGatewayRunIdFetch(undefined);
  const provider = createOpenAI({
    // The key rides our Authorization header (and may legitimately be absent
    // when a proxy is used); loadApiKey needs a non-empty value regardless.
    apiKey: opts.apiKey ?? "header-auth",
    baseURL: opts.baseURL,
    headers,
    fetch: patches.length
      ? createBodyParamFetch(runIdFetch.fetch, combineBodyPatches(...patches))
      : runIdFetch.fetch,
  });

  return Object.assign((modelId: string) => provider.responses(modelId), {
    getRunId: runIdFetch.getRunId,
    waitForRunId: runIdFetch.waitForRunId,
  });
}

export function getLovableAiGatewayRunId(request: Request) {
  return request.headers.get(LOVABLE_AIG_RUN_ID_HEADER)?.trim() || undefined;
}

export function getLovableAiGatewayResponseHeaders(
  providerHeaders: HeadersInit | undefined,
  init?: HeadersInit,
) {
  const headers = new Headers(init);
  const exposedHeaders = new Set(
    (headers.get("Access-Control-Expose-Headers") ?? "")
      .split(",")
      .map((header) => header.trim())
      .filter(Boolean),
  );

  new Headers(providerHeaders).forEach((value, name) => {
    if (name.toLowerCase().startsWith("x-lovable-aig-")) {
      headers.set(name, value);
      exposedHeaders.add(name);
    }
  });

  headers.forEach((_, name) => {
    if (name.toLowerCase().startsWith("x-lovable-aig-")) {
      exposedHeaders.add(name);
    }
  });

  if (exposedHeaders.size > 0) {
    headers.set("Access-Control-Expose-Headers", Array.from(exposedHeaders).join(", "));
  }

  return headers;
}

export async function withLovableAiGatewayRunIdHeader(
  response: Response,
  gateway: {
    getRunId: () => string | undefined;
    waitForRunId: () => Promise<string | undefined>;
  },
  init?: HeadersInit,
) {
  if (!response.body) {
    const runId = gateway.getRunId();
    const headers = getLovableAiGatewayResponseHeaders(undefined, response.headers);
    new Headers(init).forEach((value, name) => headers.set(name, value));
    if (runId) headers.set(LOVABLE_AIG_RUN_ID_HEADER, runId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: getLovableAiGatewayResponseHeaders(undefined, headers),
    });
  }

  const reader = response.body.getReader();
  const firstChunk = reader.read();
  const runId = await gateway.waitForRunId();
  const headers = getLovableAiGatewayResponseHeaders(undefined, response.headers);
  new Headers(init).forEach((value, name) => headers.set(name, value));
  if (runId) headers.set(LOVABLE_AIG_RUN_ID_HEADER, runId);

  const body = new ReadableStream({
    async start(controller) {
      try {
        const first = await firstChunk;
        if (first.done) {
          controller.close();
          return;
        }
        controller.enqueue(first.value);
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          controller.enqueue(chunk.value);
        }
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    },
    cancel(reason?: unknown) {
      return reader.cancel(reason);
    },
  });

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: getLovableAiGatewayResponseHeaders(undefined, headers),
  });
}
