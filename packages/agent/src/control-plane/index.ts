/**
 * @drmoyassine/agent-kernel/control-plane — the agent control plane's contract.
 *
 * One agent definition, read by every system (DEC-009; studygram DEC-139):
 *
 *   parseAgentDefinition   is this a well-formed definition?
 *   compileKernel          the definition as the turn engine receives it
 *   compileWorkspace       as frontbase's workspace agent receives it
 *   compileVisitor         as a published frontbase visitor embed receives it
 *   compilePrompt          as a consumer that receives text only
 *
 * Each compile returns a bundle and a report. The report says, for every
 * field of the definition, whether that runtime honoured it, approximated it
 * or ignored it, and why.
 *
 * Adapters turn what each system stores today into a definition and back:
 *   row-snapshot   the JSON the revision trigger stores per agent revision
 *   store-rows     the rows the kernel's TurnStore returns
 *   frontbase      frontbase's workspace draft and visitor profile
 *
 * This folder has no dependencies and no runtime API: it imports nothing from
 * the kernel and uses no Deno or Node feature, so it runs unchanged wherever
 * the package runs and can be copied into another repository as it is.
 */
export * from "./types.ts";
export * from "./memory.ts";
export * from "./context-permissions.ts";
export * from "./embeddings.ts";
export * from "./workspace-discovery.ts";
export * from "./minilm.ts";
export * from "./context-budget.ts";
export * from "./working-state.ts";
export * from "./episodes.ts";
export * from "./intelligence.ts";
export * from "./proposals.ts";
export * from "./knowledge.ts";
export * from "./knowledge-discovery.ts";
export * from "./learning.ts";
export * from "./verification.ts";
export * from "./workspace-policy.ts";
export * from "./active-when.ts";
export * from "./validate.ts";
export * from "./fields.ts";
export * from "./compile-kernel.ts";
export * from "./compile-browser.ts";
export * from "./compile-prompt.ts";
export * from "./adapters/row-snapshot.ts";
export * from "./adapters/store-rows.ts";
export * from "./adapters/kernel-profile.ts";
export * from "./adapters/frontbase.ts";
export * from "./offline-memory.ts";
export * from "./workspace-requests.ts";
export * from "./workspace-routing.ts";
export * from "./workspace-views.ts";
export * from "./workspace-graph.ts";
export * from "./screen-inspector.ts";
export * from "./workspace-inspection.ts";
export * from "./workspace-resolution.ts";
export { COPY_REQUEST, EXTRACTION_INSTRUCTIONS, prepareExtraction, type FieldExtraction } from "./workspace-extraction.ts";
export * from "./visitor-turn.ts";

export * from "./workspace-stream.ts";
