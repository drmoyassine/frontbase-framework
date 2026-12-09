/**
 * core/auto-crud/types — the T2 auto-CRUD config types + validation
 * (ROADMAP-005 / DEC-103 lineage; design: docs/designs/T2-AUTO-CRUD-DESIGN.md).
 *
 * PURE module — no I/O, no imports. The kernel never reads tenant config from
 * anywhere; a HOST registers it via the S7 seam (consumer-config.configureAutoCrud)
 * as data or a loader closure, and only the VALIDATED shape flows further.
 *
 * Fail-safe rulings baked in (all from the attack-hardened design):
 *  - Columns are OPT-IN: an introspected column absent from the config is
 *    excluded from schemas AND read projections (a diverged tenant's unruled
 *    column never surfaces).
 *  - Write verbs REQUIRE a capability key; tables without one degrade to
 *    read-only. `side_effect_class: "read"` suppresses write verbs entirely;
 *    absent/unrecognized defaults to "write" (carded), never the reverse.
 *  - There is no delete field to configure — NO DELETE is structural.
 *  - `required` id_strategy (model-supplied PKs) is an explicit opt-in that
 *    emits a warning issue; integer PKs without a default derive
 *    `tool_mint_int`.
 *  - Row caps and max_tools clamp to kernel ceilings; exceeding max_tools
 *    withholds tools beyond the cap (fail-safe to fewer tools).
 */

/** Identifiers (table/column names) — relaxed rule from the attack pass:
 * leading letter/underscore, then digits allowed (tenant columns like
 * `address2` must work — per-tenant divergence is the thesis). */
export const AUTO_CRUD_IDENT = /^[a-z_][a-z0-9_]*$/;

/** Kernel ceilings (clamps, not suggestions). */
export const AUTO_CRUD_CEILINGS = {
  list_default: 20,
  list_max: 100,
  max_in_values: 50,
  max_tools: 64,
  offset_max: 10_000,
  description_chars: 1024,
} as const;

/** The schema versions this build understands. Unknown versions yield ONE
 * issue row (`auto_crud:config_version`) naming the range, and per-table
 * parsing proceeds under documented compatibility policy (the pack's tooling
 * owns the migration ledger). */
export const AUTO_CRUD_SUPPORTED_VERSIONS = ["1"] as const;

export type AutoCrudColumnType =
  | "text"
  | "integer"
  | "real"
  | "boolean"
  | "timestamp"
  | "json";

export type IdStrategy =
  | "db_default"
  | "tool_uuid"
  | "tool_mint_int"
  | "required";
export type SideEffectClass = "read" | "write";

export type AutoCrudFilterOp = "eq" | "in" | "isNull" | "notIsNull" | "like";

/** What a host registers through the S7 seam (static config or a loader). */
export interface AutoCrudRegistration {
  config?: AutoCrudTenantConfig;
  loader?: () => Promise<AutoCrudTenantConfig | null>;
  /** Config cache TTL in ms (the contributor's cache, not this module's). */
  cacheTtlMs?: number;
}

export interface AutoCrudTenantConfig {
  schema_version: string;
  /** Cap on contributed tools per profile — kernel-clamped to 64. */
  max_tools?: number;
  tables: Record<string, AutoCrudTableConfig>;
}

export interface AutoCrudTableConfig {
  summary?: string;
  /** Per-column map. OPT-IN: absent-from-config columns are excluded from
   *  schemas AND read projections. */
  columns: Record<string, AutoCrudColumnConfig>;
  /** null read = policy/RLS-gated only. Write verbs REQUIRE a key. */
  capabilities: { read?: string | null; insert?: string; update?: string };
  id_strategy: IdStrategy;
  /** Absent/unrecognized => "write" (write verbs synthesized + carded).
   *  EXPLICIT "read" suppresses write-verb synthesis entirely. */
  side_effect_class?: SideEffectClass;
  row_caps?: {
    list_default?: number;
    list_max?: number;
    max_in_values?: number;
  };
  /** DEFAULT TRUE; honored via the pack's DEC-115 predicate. */
  confirm_writes?: boolean;
  filters?: Record<string, { ops?: AutoCrudFilterOp[] }>;
  order?: { columns: string[]; default: { column: string; asc: boolean } };
  /** Stable page slices (default true). */
  default_order_tiebreak_pk?: boolean;
}

export interface AutoCrudColumnConfig {
  type: AutoCrudColumnType;
  /** Column allowlist — false/absent = read-only for the model, enforced at
   *  EXECUTE, not just omitted from the schema. */
  writable?: boolean;
  generated?: "id" | "created_at" | "updated_at" | "attribution" | "custom";
  /** Protected mask: absent from schemas AND results. */
  protected?: boolean;
  /** Column-level key: writing ALSO requires this. */
  capability?: string;
  /** Admin-authored description (prompt content). */
  note?: string;
}

/** One validation problem — table-scoped so one bad table degrades alone. */
export interface AutoCrudIssue {
  kind: string;
  table?: string;
  detail: string;
}

export interface ValidatedAutoCrudConfig {
  config: AutoCrudTenantConfig;
  issues: AutoCrudIssue[];
  /** Deterministic hash of the RAW config blob — failure-row dedup key. */
  epoch: string;
}

/** Non-crypto deterministic hash (FNV-1a) — an epoch is a dedup key, not a
 *  security primitive. */
export function autoCrudEpoch(value: unknown): string {
  const s = JSON.stringify(value) ?? "null";
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

function clampCeil(n: number, ceil: number, fallback: number): number {
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), ceil) : fallback;
}

/**
 * Validate + normalize a raw tenant config. PURE. Per-table issues degrade
 * tables alone; table-level validation failures REMOVE the table (the builder
 * only sees surviving entries). Clamps apply in-place on the returned copy.
 */
export function validateAutoCrudConfig(raw: unknown): ValidatedAutoCrudConfig {
  const issues: AutoCrudIssue[] = [];
  const cfg = (raw && typeof raw === "object" ? raw : {}) as Partial<
    AutoCrudTenantConfig
  >;
  const version = typeof cfg.schema_version === "string"
    ? cfg.schema_version
    : "";
  if (!(AUTO_CRUD_SUPPORTED_VERSIONS as readonly string[]).includes(version)) {
    issues.push({
      kind: "auto_crud:config_version",
      detail: `schema_version "${version}" not in supported [${
        AUTO_CRUD_SUPPORTED_VERSIONS.join(", ")
      }] — parsing proceeded under compatibility policy`,
    });
  }

  const tablesOut: Record<string, AutoCrudTableConfig> = {};
  const tables =
    (cfg.tables && typeof cfg.tables === "object" ? cfg.tables : {}) as Record<
      string,
      Partial<AutoCrudTableConfig> & {
        columns?: Record<string, Partial<AutoCrudColumnConfig>>;
      }
    >;
  for (const [table, tRaw] of Object.entries(tables)) {
    if (!AUTO_CRUD_IDENT.test(table)) {
      issues.push({
        kind: "auto_crud:ident",
        table,
        detail: `table name fails ${AUTO_CRUD_IDENT}`,
      });
      continue;
    }
    const cols = (tRaw.columns && typeof tRaw.columns === "object"
      ? tRaw.columns
      : {}) as Record<
        string,
        Partial<AutoCrudColumnConfig>
      >;
    const columns: Record<string, AutoCrudColumnConfig> = {};
    for (const [col, cRaw] of Object.entries(cols)) {
      if (!AUTO_CRUD_IDENT.test(col)) {
        issues.push({
          kind: "auto_crud:ident",
          table,
          detail: `column "${col}" fails ${AUTO_CRUD_IDENT} — column dropped`,
        });
        continue;
      }
      const type = cRaw?.type;
      if (
        type !== "text" && type !== "integer" && type !== "real" &&
        type !== "boolean" &&
        type !== "timestamp" && type !== "json"
      ) {
        issues.push({
          kind: "auto_crud:column_type",
          table,
          detail: `column "${col}" has no valid type — column dropped`,
        });
        continue;
      }
      columns[col] = {
        type,
        ...(cRaw.writable === true ? { writable: true } : {}),
        ...(cRaw.generated ? { generated: cRaw.generated } : {}),
        ...(cRaw.protected === true ? { protected: true } : {}),
        ...(typeof cRaw.capability === "string" && cRaw.capability
          ? { capability: cRaw.capability }
          : {}),
        ...(typeof cRaw.note === "string" && cRaw.note
          ? { note: cRaw.note }
          : {}),
      };
      // Design §security_model: a secret-NAMED column that is writable or
      // visible gets a loud (non-fatal) warning — the name is the strongest
      // free signal a tenant config is about to leak credentials.
      if (
        /token|secret|password|credential/i.test(col) && cRaw.protected !== true
      ) {
        issues.push({
          kind: "auto_crud:secret_named_column",
          table,
          detail: `column "${col}" looks like a secret and is ${
            cRaw.writable === true ? "writable" : "visible"
          } — protect it or confirm`,
        });
      }
    }
    if (Object.keys(columns).length === 0) {
      issues.push({
        kind: "auto_crud:no_columns",
        table,
        detail: "no valid columns — table withheld",
      });
      continue;
    }
    const caps =
      (tRaw.capabilities ?? {}) as AutoCrudTableConfig["capabilities"];
    if (caps.insert !== undefined && typeof caps.insert !== "string") {
      issues.push({
        kind: "auto_crud:capability",
        table,
        detail: "capabilities.insert must be a string key",
      });
    }
    if (caps.update !== undefined && typeof caps.update !== "string") {
      issues.push({
        kind: "auto_crud:capability",
        table,
        detail: "capabilities.update must be a string key",
      });
    }
    if (
      caps.read !== undefined && caps.read !== null &&
      typeof caps.read !== "string"
    ) {
      issues.push({
        kind: "auto_crud:capability",
        table,
        detail:
          "capabilities.read must be a string key or null — treating as null (policy-gated)",
      });
    }
    // Validate the authored filters blob: keys must be IDENT columns, ops a
    // subset — malformed entries DROP (fail-safe to fewer filter columns).
    let filtersOut: AutoCrudTableConfig["filters"] | undefined;
    if (tRaw.filters && typeof tRaw.filters === "object") {
      filtersOut = {};
      for (
        const [fcol, fdef] of Object.entries(
          tRaw.filters as Record<string, { ops?: unknown }>,
        )
      ) {
        if (!AUTO_CRUD_IDENT.test(fcol)) {
          issues.push({
            kind: "auto_crud:filter",
            table,
            detail: `filter column "${fcol}" fails IDENT — dropped`,
          });
          continue;
        }
        const ops = Array.isArray(fdef?.ops)
          ? (fdef.ops as unknown[]).filter((o): o is AutoCrudFilterOp =>
            o === "eq" || o === "in" || o === "isNull" || o === "notIsNull" ||
            o === "like"
          )
          : undefined;
        filtersOut[fcol] = ops && ops.length > 0 ? { ops } : {};
      }
    }
    let orderOut: AutoCrudTableConfig["order"] | undefined;
    if (
      tRaw.order && typeof tRaw.order === "object" &&
      Array.isArray(tRaw.order.columns)
    ) {
      const cols = (tRaw.order.columns as unknown[]).filter(
        (c): c is string =>
          typeof c === "string" && AUTO_CRUD_IDENT.test(c),
      );
      const dflt =
        (tRaw.order as { default?: { column?: unknown; asc?: unknown } })
          .default;
      if (cols.length > 0 && typeof dflt?.column === "string") {
        orderOut = {
          columns: cols,
          default: { column: dflt.column, asc: dflt.asc !== false },
        };
      } else {
        issues.push({
          kind: "auto_crud:order",
          table,
          detail: "order block malformed — dropped (id default applies)",
        });
      }
    }
    const idStrategy = tRaw.id_strategy;
    if (
      idStrategy !== "db_default" && idStrategy !== "tool_uuid" &&
      idStrategy !== "tool_mint_int" &&
      idStrategy !== "required"
    ) {
      issues.push({
        kind: "auto_crud:id_strategy",
        table,
        detail: `id_strategy "${String(idStrategy)}" invalid — table withheld`,
      });
      continue;
    }
    if (idStrategy === "required") {
      issues.push({
        kind: "auto_crud:id_required_optin",
        table,
        detail:
          "id_strategy 'required' (model-supplied PKs) is an anti-pattern opt-in — proceed with care",
      });
    }
    const sec = tRaw.side_effect_class;
    if (sec !== undefined && sec !== "read" && sec !== "write") {
      issues.push({
        kind: "auto_crud:side_effect",
        table,
        detail: `side_effect_class "${
          String(sec)
        }" unrecognized — defaulting to "write" (carded)`,
      });
    }
    const capsRaw = tRaw.row_caps ?? {};
    tablesOut[table] = {
      ...(typeof tRaw.summary === "string" && tRaw.summary
        ? { summary: tRaw.summary }
        : {}),
      columns,
      capabilities: {
        read: typeof caps.read === "string" ? caps.read : null,
        ...(typeof caps.insert === "string" && caps.insert
          ? { insert: caps.insert }
          : {}),
        ...(typeof caps.update === "string" && caps.update
          ? { update: caps.update }
          : {}),
      },
      id_strategy: idStrategy,
      ...(sec === "read" || sec === "write" ? { side_effect_class: sec } : {}),
      row_caps: {
        list_default: clampCeil(
          Number(capsRaw.list_default ?? 0),
          AUTO_CRUD_CEILINGS.list_default,
          20,
        ),
        list_max: clampCeil(
          Number(capsRaw.list_max ?? 0),
          AUTO_CRUD_CEILINGS.list_max,
          100,
        ),
        max_in_values: clampCeil(
          Number(capsRaw.max_in_values ?? 0),
          AUTO_CRUD_CEILINGS.max_in_values,
          50,
        ),
      },
      confirm_writes: tRaw.confirm_writes !== false,
      ...(filtersOut && Object.keys(filtersOut).length > 0
        ? { filters: filtersOut }
        : {}),
      ...(orderOut ? { order: orderOut } : {}),
      default_order_tiebreak_pk: tRaw.default_order_tiebreak_pk !== false,
    };
  }

  const out: AutoCrudTenantConfig = {
    schema_version: version,
    max_tools: clampCeil(
      Number(cfg.max_tools ?? 0),
      AUTO_CRUD_CEILINGS.max_tools,
      AUTO_CRUD_CEILINGS.max_tools,
    ),
    tables: tablesOut,
  };
  return { config: out, issues, epoch: autoCrudEpoch(raw) };
}
