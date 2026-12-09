/**
 * Tool-scope MECHANICS (TASK-245 phase 1, seams S1/S3, DEC-103 amendment 1).
 *
 * The type vocabulary for consumer tool metadata + the scope-resolution
 * function. Domain-free: the DATA (which tool has which resource/action/
 * selfArg) lives in the consumer's pack — crm-tools/tool-meta.ts for
 * Studygram — and is injected via configureBuiltinTools({ toolMeta }).
 * resolveToolScope is a pure function of its inputs; the former
 * map-reading variant (mcp-tool-meta.ts) died in the split.
 */

export type ToolAction = "read" | "write";

export type ToolScope = "self" | "owned" | "territory" | "all";

export interface McpToolMeta {
  /** Grouping used in the UI and for bulk enable/disable. */
  resource: string;
  action: ToolAction;
  /**
   * Argument that pins the tool to a single subject contact.
   * When a profile scopes the tool to `self`, this argument is forced to the
   * conversation's contact id and removed from the model-visible schema.
   */
  selfArg?: string;
  /**
   * Reference/catalog tools that carry no per-record data (schemas, programs,
   * institutions, whoami). Always available regardless of scope.
   */
  global?: boolean;
  /** Destructive tools are excluded from `self` scope. */
  destructive?: boolean;
}

/**
 * Decide whether a tool can run under a given scope, and what arguments must
 * be forced. Returns null when the tool must be withheld from the model.
 * `meta` is the consumer's metadata for `name` (undefined ⇒ withheld, the
 * same verdict the former map-reading variant gave unknown tools).
 */
export function resolveToolScope(
  meta: McpToolMeta | undefined,
  scope: ToolScope,
  subjectContactId: number | null,
): { forced: Record<string, unknown> } | null {
  if (!meta) return null;
  if (meta.global) return { forced: {} };
  if (scope !== "self") return { forced: {} };
  if (meta.destructive) return null;
  if (!meta.selfArg || subjectContactId == null) return null;
  return {
    forced:
      meta.selfArg === "ids"
        ? { ids: [subjectContactId] }
        : { [meta.selfArg]: subjectContactId },
  };
}
