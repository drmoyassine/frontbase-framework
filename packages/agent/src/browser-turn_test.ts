import assert from "node:assert/strict";
import { runBrowserAgentTurn } from "./browser-turn.ts";

Deno.test("device turn keeps the local transcript and executes a native tool through the shared harness", async () => {
  const history = [
    { role: "user", content: "Remember Orbit." },
    { role: "assistant", content: "I remember Orbit." },
    { role: "user", content: "List the workspace pages." },
  ] as const;
  const system = "You are the published Workspace Agent.";
  let modelRequests = 0;
  let toolCalls = 0;
  const response = await runBrowserAgentTurn({
    name: "Workspace Agent",
    systemPrompt: system,
    messages: [...history],
    signal: new AbortController().signal,
    tools: [{
      name: "pages_list",
      description: "List workspace pages.",
      run(args) {
        assert.deepEqual(args, {});
        toolCalls++;
        return [{ title: "Albireo Observatory" }];
      },
    }],
    async complete(input, init) {
      const request = new Request(input, init);
      assert.equal(request.url, "https://device.frontbase.invalid/v1/chat/completions");
      assert.equal(request.headers.has("authorization"), false);
      const body = await request.json();
      assert.deepEqual(body.messages.slice(0, 4), [{ role: "system", content: system }, ...history]);
      assert.deepEqual(body.tools.map((tool: { function: { name: string } }) => tool.function.name), ["pages_list"]);
      const first = ++modelRequests === 1;
      if (!first) {
        assert.equal(body.messages.at(-1).role, "tool");
        assert.match(body.messages.at(-1).content, /Albireo Observatory/);
      }
      const chunks = first ? [{ tool_calls: [{
        index: 0, id: "call_local", type: "function", function: { name: "pages_list", arguments: "{}" },
      }] }] : [{ content: "Albireo " }, { content: "Observatory." }];
      const events = [...chunks.map(delta => ({ delta, finish_reason: null })),
        { delta: {}, finish_reason: first ? "tool_calls" : "stop" }].map(choice => ({
        id: "local-chunk", object: "chat.completion.chunk", created: 1, model: "Qwen3.5-0.8B",
        choices: [{ index: 0, ...choice }],
      }));
      return new Response(events.map(event => "data: " + JSON.stringify(event) + "\n\n").join("") + "data: [DONE]\n\n", {
        headers: { "Content-Type": "text/event-stream" },
      });
    },
  });
  assert.equal(response.status, 200);
  const events = await response.text();
  assert.match(events, /"delta":"Albireo "/);
  assert.match(events, /"delta":"Observatory\."/);
  assert.equal(modelRequests, 2);
  assert.equal(toolCalls, 1);
});
