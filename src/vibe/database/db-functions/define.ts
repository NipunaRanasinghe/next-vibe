/**
 * DB Functions - Definition with Drizzle Query Compilation
 *
 * `defineDbFunction()` creates type-safe PostgreSQL functions where:
 * - **Queries** are written in Drizzle (type-checked against db.ts schemas)
 * - **Logic** is a typed TypeScript function - full IDE support, no raw strings
 * - **Compilation** happens at deploy time: Drizzle → SQL → embedded in PL/v8
 * - **Execution** is a single typed `.call()` from repository.ts
 *
 * @example
 * ```typescript
 * // credits/db-functions.ts
 * export const getBalance = defineDbFunction({
 *   name: "credits_get_balance",
 *   tables: [creditWallets],
 *   params: { p_user_id: "uuid" } as const,
 *   returns: { balance: "numeric" } as const,
 *   queries: (p) => ({
 *     wallet: db.select({ balance: creditWallets.balance })
 *       .from(creditWallets)
 *       .where(eq(creditWallets.userId, p.p_user_id)),
 *   }),
 *   logic: (q, { p_user_id }) => {
 *     // q.wallet() is typed: { balance: number | string }[]
 *     const rows = q.wallet();
 *     if (rows.length === 0) return { balance: 0 };
 *     return { balance: Number(rows[0].balance) };
 *   },
 * });
 *
 * // credits/repository.ts
 * const result = await getBalance.call({ p_user_id: userId }, logger);
 * // result: { balance: number }
 * ```
 */

import "server-only";

import { getTableName, sql } from "drizzle-orm";
import type { PgTableWithColumns } from "drizzle-orm/pg-core";
import type { QueryResultRow } from "pg";
import { z } from "zod";

import { parseError } from "../../core/utils/parse-error";
import type { EndpointLogger } from "../../logger/types";
import { db, isPglite, supportsAdvancedSql } from "..";
import { pool } from "../client";
import type { CompiledQuery, PlaceholderParam, StaticParam } from "./context";
import { isPlaceholder } from "./context";
import type {
  InferRecord,
  PgType,
  QueryProxy,
  TypedQueryBuilder,
} from "./types";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Placeholder proxy - passed to the `queries` factory so Drizzle gets sql.placeholder() values */
type PlaceholderProxy<TParams extends Record<string, PgType>> = {
  [K in keyof TParams]: ReturnType<typeof sql.placeholder>;
};

/**
 * Definition input for defineDbFunction().
 */
interface DbFunctionDef<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Drizzle's PgTableWithColumns requires TableConfig which uses any internally
  // oxlint-disable-next-line no-explicit-any
  TTables extends PgTableWithColumns<any>[],
  TParams extends Record<string, PgType>,
  TReturn extends Record<string, PgType>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- query result types are inferred per-query
  // oxlint-disable-next-line no-explicit-any
  TQueries extends Record<string, TypedQueryBuilder<any>>,
> {
  /** SQL function name (e.g. "credits_deduct") */
  name: string;

  /** Drizzle table references this function is allowed to touch */
  tables: TTables;

  /** Parameter definitions - becomes SQL signature + TS call-site type */
  params: TParams;

  /** Return type - becomes SQL RETURNS + TS result type */
  returns: TReturn;

  /** Function volatility (default: VOLATILE) */
  volatility?: "VOLATILE" | "STABLE" | "IMMUTABLE";

  /**
   * Query definitions using Drizzle builders.
   * Receives a proxy object where each param key returns sql.placeholder().
   * These queries are compiled to SQL at deploy time, NOT executed in Node.
   *
   * @example
   * queries: (p) => ({
   *   wallets: db.select().from(creditWallets)
   *     .where(eq(creditWallets.userId, p.p_user_id))
   *     .for("update"),
   * })
   */
  queries: (p: PlaceholderProxy<TParams>) => TQueries;

  /**
   * Typed logic function - runs inside PostgreSQL's V8 engine.
   *
   * Receives:
   * - `q` - typed query proxy: `q.wallets()` returns typed row arrays
   * - `params` - typed function parameters
   *
   * Must return an object matching the `returns` declaration.
   *
   * Available globals (PL/v8 runtime):
   * - `plv8.execute(sql, params)` - raw SQL escape hatch
   * - `plv8.elog(NOTICE, msg)` - logging
   *
   * At deploy time this function is serialized via .toString() and embedded
   * into the PL/v8 function body. The `q` param becomes `__q` at runtime.
   *
   * @example
   * logic: (q, { p_user_id, p_amount }) => {
   *   const wallets = q.wallets();  // typed: CreditWallet[]
   *   if (wallets.length === 0) return { success: false, deducted: 0 };
   *   // ...
   *   return { success: true, deducted: p_amount };
   * }
   */
  logic: (
    q: QueryProxy<TQueries>,
    params: InferRecord<TParams>,
  ) => InferRecord<TReturn>;
}

/**
 * Returned by defineDbFunction(). Provides:
 * - `.call()` for type-safe execution from repository.ts
 * - `.toSQL()` for deployment via CREATE OR REPLACE FUNCTION
 */
export interface DbFunction<
  TParams extends Record<string, PgType>,
  TReturn extends Record<string, PgType>,
> {
  readonly name: string;
  readonly tableNames: readonly string[];

  call(
    params: InferRecord<TParams>,
    logger: EndpointLogger,
  ): Promise<InferRecord<TReturn>>;

  toSQL(): string;
}

// ---------------------------------------------------------------------------
// In-process execution without PL/v8
// ---------------------------------------------------------------------------

/** snake_case → camelCase mapper for PGlite query results (mirrors Drizzle's field naming) */
function snakeToCamel(
  row: Record<string, string | number | boolean | null>,
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const k of Object.keys(row)) {
    const camel = k
      .split("_")
      .map((part, i) =>
        i === 0 ? part : part[0]?.toUpperCase() + part.slice(1),
      )
      .join("");
    out[camel] = row[k];
  }
  return out;
}

/**
 * Execute a database function in the application when the database lacks PL/v8.
 *
 * Strategy:
 * - Build async versions of each compiled query using the active PostgreSQL connection
 * - Provide a plv8 shim whose .execute() runs queries on the same connection
 * - Serialize the whole logic function as an async function (see serializeLogic)
 *   whose `q.<query>()` and `plv8.execute()` calls are awaited
 */
async function callWithoutPlv8(
  name: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- logic has complex generic signature
  // oxlint-disable-next-line no-explicit-any
  logic: (...args: any[]) => any,
  compiledQueries: Record<string, CompiledQuery>,
  paramEntries: [string, PgType][],
  returnEntries: [string, PgType][],
  params: Record<string, string | number | boolean | null>,
  logger: EndpointLogger,
): Promise<Record<string, string | number | boolean | null>> {
  // Build async query functions — resolve placeholders from params
  const asyncQ: Record<
    string,
    (
      extra?: Record<string, string | number | boolean | null>,
    ) => Promise<Record<string, string | number | boolean | null>[]>
  > = {};
  for (const [queryName, compiled] of Object.entries(compiledQueries)) {
    asyncQ[queryName] = async (
      extra?: Record<string, string | number | boolean | null>,
    ): Promise<Record<string, string | number | boolean | null>[]> => {
      const values: (string | number | boolean | null)[] = compiled.params.map(
        (p) => {
          if (isPlaceholder(p)) {
            const fromParams = params[p.name];
            if (fromParams !== undefined) {
              return fromParams ?? null;
            }
            return extra?.[p.name] ?? null;
          }
          return p;
        },
      );
      // PGlite uses $1, $2 positional params — Drizzle emits those already
      const result = await client.query<
        Record<string, string | number | boolean | null>
      >(compiled.sql, values);
      return result.rows.map(snakeToCamel);
    };
  }

  // plv8 shim — execute() runs raw SQL via the loopback pool
  const plv8Shim = {
    async execute<
      TRow extends QueryResultRow = Record<
        string,
        string | number | boolean | null
      >,
    >(
      querySql: string,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mirrors plv8.execute signature
      // oxlint-disable-next-line no-explicit-any
      queryParams?: any[],
    ): Promise<TRow[]> {
      const result = await client.query<TRow>(querySql, queryParams);
      return result.rows;
    },
    // eslint-disable-next-line no-unused-vars -- _level is PL/v8 log severity (NOTICE/WARNING); not mapped to Node log levels
    elog(_level: number, msg: string): void {
      logger.debug(`[plv8.elog] ${msg}`);
    },
    quote_literal(value: string): string {
      return `'${value.replaceAll("'", "''")}'`;
    },
    quote_ident(value: string): string {
      return `"${value.replaceAll('"', '""')}"`;
    },
  };

  // Async variant of the logic: query calls and plv8.execute() are awaited
  const logicCall = serializeLogic(logic, Object.keys(compiledQueries), {
    async: true,
  });

  // Only the declared params reach the logic, exactly as in PL/v8
  const declaredParams = Object.fromEntries(
    paramEntries.map(([n]) => [n, params[n] ?? null]),
  );

  // PostgreSQL needs one connection to hold row locks until the ledger write
  // commits. PGlite already serializes queries through its loopback pool.
  const transaction = isPglite ? undefined : await pool.connect();
  const client = transaction ?? pool;
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- intentional: executes serialized logic in async context for PGlite mode
    const fn = new Function("__q", "plv8", "__params", `return ${logicCall};`);
    // NOT wrapped in serialisePgliteAccess: every q.*() / plv8.execute() goes
    // over the loopback pool, whose socket server serialises each statement
    // on the same FIFO queue. Holding the queue here while awaiting those
    // statements deadlocked the whole PGlite instance ("queue is blocked:
    // direct") on the first credit balance read.
    if (transaction) {
      await transaction.query("BEGIN");
    }
    const rawResult = pgRowSchema.safeParse(
      await fn(asyncQ, plv8Shim, declaredParams),
    );
    const result = rawResult.success ? rawResult.data : undefined;
    if (transaction) {
      await transaction.query("COMMIT");
    }
    return mapRow(result, returnEntries);
  } catch (error) {
    logger.error(`Database function ${name} failed`, parseError(error));
    if (transaction) {
      await transaction.query("ROLLBACK");
      // Match a failed PostgreSQL function call so the caller can report or retry it.
      return Promise.reject(error);
    }
    return buildDefaults(returnEntries);
  } finally {
    transaction?.release();
  }
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

/**
 * Define a type-safe database function with Drizzle-compiled queries.
 */
export function defineDbFunction<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Drizzle's PgTableWithColumns requires TableConfig which uses any internally
  // oxlint-disable-next-line no-explicit-any
  TTables extends PgTableWithColumns<any>[],
  TParams extends Record<string, PgType>,
  TReturn extends Record<string, PgType>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- query result types are inferred per-query
  // oxlint-disable-next-line no-explicit-any
  TQueries extends Record<string, TypedQueryBuilder<any>>,
>(
  def: DbFunctionDef<TTables, TParams, TReturn, TQueries>,
): DbFunction<TParams, TReturn> {
  const paramEntries = Object.entries<PgType>(def.params);
  const returnEntries = Object.entries<PgType>(def.returns);

  // Extract SQL table names from Drizzle table objects
  const tableNames = def.tables.map((t) => getTableName(t));

  // Build placeholder proxy: { p_user_id: sql.placeholder("p_user_id"), ... }
  const placeholderProxy = z
    .custom<PlaceholderProxy<TParams>>(
      (val) => typeof val === "object" && val !== null,
    )
    .parse(
      Object.fromEntries(
        paramEntries.map(([name]) => [name, sql.placeholder(name)]),
      ),
    );

  // Compile all queries at definition time
  const queryBuilders = def.queries(placeholderProxy);
  const compiledQueries: Record<string, CompiledQuery> = {};
  for (const queryName of Object.keys(queryBuilders)) {
    const compiled = queryBuilders[queryName].toSQL();
    compiledQueries[queryName] = {
      sql: compiled.sql,
      params: compiled.params.map(toCompiledParam),
    };
  }

  // Serialized logic call, embedded in the PL/v8 body
  const logicCall = serializeLogic(def.logic, Object.keys(compiledQueries), {
    async: false,
  });

  const validateReturn = z.custom<InferRecord<TReturn>>(
    (val) => typeof val === "object" && val !== null,
  );

  return {
    name: def.name,
    tableNames,

    async call(params, logger) {
      if (!supportsAdvancedSql) {
        const raw = await callWithoutPlv8(
          def.name,
          def.logic,
          compiledQueries,
          paramEntries,
          returnEntries,
          // Object.entries/fromEntries erases the branded type → plain Record
          Object.fromEntries(
            Object.entries(params).map(([k, v]) => [k, v ?? null]),
          ),
          logger,
        );
        return validateReturn.parse(raw);
      }

      try {
        // Build: SELECT * FROM fn_name($1::type, $2::type, ...)
        const castParts = paramEntries.map(
          ([, type], i) => `$${String(i + 1)}::${type}`,
        );
        const values: (string | number | boolean | null | undefined)[] = [];
        for (const key in def.params) {
          if (Object.hasOwn(def.params, key)) {
            const val = params[key];
            values.push(val === undefined ? undefined : val);
          }
        }

        const queryText = `SELECT * FROM ${def.name}(${castParts.join(", ")})`;

        // Inline values into sql.raw() - Drizzle's sql.raw doesn't support $N params
        const inlinedSql = inlineParams(queryText, values);
        const result = await db.execute(sql.raw(inlinedSql));

        const parsedRows = z.array(pgRowSchema).safeParse(result.rows);
        const rows = parsedRows.success ? parsedRows.data : [];
        if (rows.length === 0) {
          logger.error(`DB function ${def.name} returned no rows`);
          return validateReturn.parse(buildDefaults(returnEntries));
        }

        return validateReturn.parse(mapRow(rows[0], returnEntries));
      } catch (error) {
        logger.error(`DB function ${def.name} failed`, parseError(error));
        // eslint-disable-next-line restricted/restricted-syntax -- DB function wrapper must propagate DB errors
        throw error;
      }
    },

    toSQL() {
      // SQL parameter list
      const sqlParams = paramEntries
        .map(([name, type]) => `${name} ${type}`)
        .join(", ");

      // SQL return type
      let sqlReturn: string;
      if (returnEntries.length === 1 && returnEntries[0]) {
        sqlReturn = returnEntries[0][1];
      } else {
        const cols = returnEntries
          .map(([name, type]) => `${name} ${type}`)
          .join(", ");
        sqlReturn = `TABLE(${cols})`;
      }

      // Generate the PL/v8 body with compiled queries + extracted logic
      const body = generateBody(compiledQueries, paramEntries, logicCall);

      const volatility = def.volatility ?? "VOLATILE";

      return [
        `CREATE OR REPLACE FUNCTION ${def.name}(${sqlParams})`,
        `RETURNS ${sqlReturn}`,
        `LANGUAGE plv8`,
        volatility,
        `AS $plv8$`,
        body,
        `$plv8$;`,
      ].join("\n");
    },
  };
}

// ---------------------------------------------------------------------------
// Logic extraction
// ---------------------------------------------------------------------------

/**
 * Serialize the logic function into a call expression: `(<fn>)(__q, __params)`.
 *
 * The WHOLE function is embedded, not just its body: its own parameter list
 * binds `__q` and `__params`, whatever the param names are. Production builds
 * minify the logic - params get renamed (`{ p_user_id: b }`) and short names
 * are reused inside the body (`for (let a of ...)`), so any rewrite of param
 * names inside the body text breaks it.
 *
 * `async: true` (PGlite) turns the function async and awaits the query calls
 * (`<q>.<queryName>(` and `plv8.execute(`). Only real query names on the first
 * param are awaited, so a minified inner variable that reuses the q name is
 * never touched.
 */
function serializeLogic(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- logic function has complex generic signature
  // oxlint-disable-next-line no-explicit-any
  logicFn: (...args: any[]) => any,
  queryNames: string[],
  options: { async: boolean },
): string {
  let src = logicFn.toString().trim();

  // Method shorthand (`logic(q, p) { ... }`) is not an expression on its own.
  if (!/^(async\b|function\b|\(|[\w$]+\s*=>)/.test(src)) {
    src = `function ${src}`;
  }

  if (options.async) {
    const qParamName =
      /^(?:async\s*)?(?:function\s*[\w$]*\s*)?\(\s*([\w$]+)/.exec(src)?.[1];
    if (qParamName && queryNames.length > 0) {
      const queryCall = new RegExp(
        `\\b${escapeRegex(qParamName)}\\.(${queryNames.map(escapeRegex).join("|")})\\s*\\(`,
        "g",
      );
      src = src.replaceAll(queryCall, `await ${qParamName}.$1(`);
    }
    src = src.replaceAll(/\bplv8\.execute\s*\(/g, "await plv8.execute(");
    if (!src.startsWith("async")) {
      src = `async ${src}`;
    }
  }

  return `(${src})(__q, __params)`;
}

/** Escape a string for use in a RegExp */
function escapeRegex(str: string): string {
  return str.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Both node-postgres and PGlite can decode jsonb and timestamps before the
// declared function return types (serialized JSON and timestamps) are applied.
const pgCellSchema = z.preprocess(
  (value) => {
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (typeof value === "object" && value !== null) {
      return JSON.stringify(value);
    }
    return value;
  },
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
const pgRowSchema = z.record(z.string(), pgCellSchema);

const compiledParamSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.object({ name: z.string() }),
]);

function toCompiledParam(
  param: Parameters<typeof compiledParamSchema.safeParse>[0],
): PlaceholderParam | StaticParam {
  const parsed = compiledParamSchema.safeParse(param);
  if (parsed.success) {
    return parsed.data;
  }
  if (param === undefined) {
    return null;
  }
  if (typeof param === "object" && param !== null && param instanceof Date) {
    return param.toISOString();
  }
  return JSON.stringify(param);
}

/** Inline parameter values into a SQL string for sql.raw() */
function inlineParams(
  queryText: string,
  values: (string | number | boolean | null | undefined)[],
): string {
  return queryText.replaceAll(/\$(\d+)::\w+/g, (...args) => {
    const idx = typeof args[1] === "string" ? args[1] : "";
    const value = values[Number(idx) - 1];
    if (value === null || value === undefined) {
      return "NULL";
    }
    if (typeof value === "string") {
      return `'${value.replaceAll("'", "''")}'`;
    }
    if (typeof value === "boolean") {
      return value ? "TRUE" : "FALSE";
    }
    return String(value);
  });
}

/** Build default return values (null/0/false) for empty results */
function buildDefaults(
  returnEntries: [string, PgType][],
): Record<string, string | number | boolean | null> {
  return Object.fromEntries(
    returnEntries.map(([key, type]) => {
      if (type === "boolean") {
        return [key, false];
      }
      if (type === "numeric" || type === "integer" || type === "bigint") {
        return [key, 0];
      }
      return [key, null];
    }),
  );
}

/** Map a raw PG result row to typed values */
function mapRow(
  row: Record<string, string | number | boolean | null> | undefined,
  returnEntries: [string, PgType][],
): Record<string, string | number | boolean | null> {
  if (!row) {
    return buildDefaults(returnEntries);
  }
  return Object.fromEntries(
    returnEntries.map(([key, type]) => {
      const raw = row[key];
      if (raw === null || raw === undefined) {
        return [key, null];
      }
      if (
        (type === "numeric" || type === "integer" || type === "bigint") &&
        typeof raw === "string"
      ) {
        return [key, Number(raw)];
      }
      return [key, raw];
    }),
  );
}

/**
 * Generate the PL/v8 function body.
 *
 * Embeds compiled Drizzle queries as a `__q` object where each key is a function
 * that calls plv8.execute() with the pre-compiled SQL. Named placeholders are
 * resolved from the function params at runtime.
 *
 * Also injects `__params` object for named-params-object compatibility.
 */
function generateBody(
  compiledQueries: Record<string, CompiledQuery>,
  paramEntries: [string, PgType][],
  logicCall: string,
): string {
  const paramNames = paramEntries.map(([name]) => name);

  // Build __q object: { queryName: function(extra) { return plv8.execute(sql, params); }, ... }
  const queryFunctions: string[] = [];
  for (const [queryName, compiled] of Object.entries(compiledQueries)) {
    const resolvedParams = compiled.params.map(
      (p: PlaceholderParam | StaticParam) => {
        if (isPlaceholder(p)) {
          // Named placeholder → resolve from function params or extra params
          if (paramNames.includes(p.name)) {
            return p.name; // direct function param reference
          }
          // Runtime param passed via extra arg
          return `(extra && extra["${p.name}"] !== undefined ? extra["${p.name}"] : null)`;
        }
        // Static value → inline as literal
        if (typeof p === "string") {
          return `"${p.replaceAll('"', '\\"')}"`;
        }
        if (p === null) {
          return "null";
        }
        return String(p);
      },
    );

    const paramsArray = `[${resolvedParams.join(", ")}]`;
    const escapedSql = compiled.sql
      .replaceAll("\\", "\\\\")
      .replaceAll('"', '\\"')
      .replaceAll(/\r?\n/g, "\\n")
      .replaceAll("	", "\\t");

    // Drizzle generates snake_case column names in SQL, but the TypeScript
    // type uses camelCase (Drizzle's field names). Map snake_case → camelCase
    // so `q.latestFreeGrant()[0].createdAt` works at both type and runtime level.
    queryFunctions.push(
      `  ${queryName}: function(extra) { return plv8.execute("${escapedSql}", ${paramsArray}).map(__toCamel); }`,
    );
  }

  // Build __params shim for (q, params) style logic functions
  const paramsShimEntries = paramNames
    .map((name) => `  "${name}": ${name}`)
    .join(",\n");
  const paramsShim = `var __params = {\n${paramsShimEntries}\n};`;

  return `
// --- snake_case → camelCase mapper for Drizzle query results ---
// Drizzle compiles field names to snake_case SQL columns; PL/v8 returns snake_case.
// This maps results back to camelCase so q.*() results match TypeScript types.
function __toCamel(row) {
  var out = {};
  for (var k in row) {
    var camel = k.replace(/_([a-z])/g, function(_, c) { return c.toUpperCase(); });
    out[camel] = row[k];
  }
  return out;
}

// --- Compiled Drizzle queries (generated at deploy time) ---
var __q = {
${queryFunctions.join(",\n")}
};

// --- Params shim (for named params object access) ---
${paramsShim}

// --- User logic ---
return ${logicCall};
`;
}
