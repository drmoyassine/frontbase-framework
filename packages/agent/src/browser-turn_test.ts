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
    modelId: "LFM2.5-230M Q4_K_M",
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
      assert.equal(body.model, "LFM2.5-230M Q4_K_M");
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

Deno.test("workspace profile limit bounds tool execution and leaves a final answer step", async () => {
  for (const [cap, passesAllowed] of [[1,2], [3,4], [3,2]]) {
    let executed = 0;
    let passes = 0;
    const result = await runBrowserAgentTurn({
      name: "Capped agent", systemPrompt: "Use the supplied tool.", signal: new AbortController().signal,
      messages: [{ role: "user", content: "Check the engine." }], loop: { maxToolSteps: cap, maxModelPasses: passesAllowed },
      tools: [{ name: "engine_status", description: "Check engine health.", run() { return ++executed; } }],
      async complete(input, init) {
        const request = await new Request(input, init).json();
        passes++;
        const final = request.tool_choice === "none";
        const delta = final ? { content: "Healthy." } : { tool_calls: [{
          index: 0, id: "call_" + passes, type: "function", function: { name: "engine_status", arguments: "{}" },
        }] };
        const chunk = { id: "test", model: "Qwen3.5-0.8B", created: 1, choices: [{ index: 0, delta, finish_reason: final ? "stop" : "tool_calls" }] };
        return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
      },
    });
    assert.match(await result.text(), /Healthy/);
    assert.equal(executed, passesAllowed - 1);
    assert.equal(passes, passesAllowed);
  }
});

Deno.test("the last model pass cannot dispatch a tool even if the model ignores tool_choice", async () => {
  let passes = 0, executed = 0;
  const result = await runBrowserAgentTurn({
    name: "Strict agent", systemPrompt: "Read.", signal: new AbortController().signal,
    messages: [{role:"user",content:"Read."}], loop:{maxToolSteps:4,maxModelPasses:2,parallelReads:true},
    tools: [{name:"read",write:false,description:"Read.",run(){ return ++executed; }}],
    async complete(input,init) {
      const request = await new Request(input,init).json();
      ++passes;
      if (passes === 2) assert.equal(request.tool_choice,"none");
      const tool_calls = [0,1].map(index=>({
        index, id: "read_" + passes + "_" + index, type:"function", function:{name:"read",arguments:"{}"},
      }));
      const chunk = {id:"test",model:"test",created:1,choices:[{index:0,delta:{tool_calls},finish_reason:"tool_calls"}]};
      return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {headers:{"Content-Type":"text/event-stream"}});
    },
  });
  await result.text();
  assert.equal(passes,2);
  assert.equal(executed,2);
});

Deno.test("explicit browser turn deadline aborts the provider signal", async () => {
  let reason: unknown;
  const result = await runBrowserAgentTurn({
    name: "Short task", systemPrompt: "Answer briefly.", signal: new AbortController().signal,
    messages: [{ role: "user", content: "Wait." }], tools: [], loop: { turnBudgetMs: 100 },
    complete(input, init) {
      const signal = new Request(input, init).signal;
      return new Promise((_, reject) => {
        const abort = () => { reason = signal.reason; reject(reason); };
        if (signal.aborted) abort();
        else signal.addEventListener("abort", abort, { once: true });
      });
    },
  });
  await result.text();
  assert.match(String(reason), /turn deadline reached/);
});
