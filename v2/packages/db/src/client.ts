/**
 * Drizzle + postgres.js client for schema `v2`.
 * Hard-law paths must call requireDb() — no silent memory fallback.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export type Db = ReturnType<typeof createDb>;

let singleton: Db | null = null;
let sqlClient: ReturnType<typeof postgres> | null = null;

function stripQuotes(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

export function getDatabaseUrl(): string | undefined {
  const internal = process.env.SUPABASE_INTERNAL_URL;
  if (internal) {
    const url = stripQuotes(internal);
    if (url) return url;
  }
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  const url = stripQuotes(raw);
  return url || undefined;
}

export function createDb(url: string) {
  const client = postgres(url, { max: 10, prepare: false });
  return drizzle(client, { schema });
}

/** Bind process-wide singleton from DATABASE_URL. Returns null when unset. */
export function initDbFromEnv(): Db | null {
  const url = getDatabaseUrl();
  if (!url) {
    singleton = null;
    sqlClient = null;
    return null;
  }
  sqlClient = postgres(url, { max: 10, prepare: false });
  singleton = drizzle(sqlClient, { schema });
  return singleton;
}

export function getDb(): Db | null {
  return singleton;
}

export type RequireDbResult =
  | { ok: true; db: Db }
  | { ok: false; error: "DATABASE_REQUIRED" };

export function requireDb(): RequireDbResult {
  if (!singleton) return { ok: false, error: "DATABASE_REQUIRED" };
  return { ok: true, db: singleton };
}

/** Raw SQL runner for ADR-001 public.bookings guard and legacy queries. */
export async function queryRaw(sqlText: string): Promise<unknown> {
  if (!sqlClient) {
    throw new Error("DATABASE_REQUIRED");
  }
  return sqlClient.unsafe(sqlText);
}

/** Parameterized SQL runner ($1, $2, ...) — preferred over string interpolation. */
export async function queryParams<T = Record<string, unknown>>(
  sqlText: string,
  params: ReadonlyArray<unknown> = [],
): Promise<T[]> {
  if (!sqlClient) {
    throw new Error("DATABASE_REQUIRED");
  }
  return (await sqlClient.unsafe(sqlText, params as never[])) as T[];
}

export type TxQueryFn = <T = Record<string, unknown>>(
  sqlText: string,
  params?: ReadonlyArray<unknown>,
) => Promise<T[]>;

/** Execute a callback inside a single atomic PostgreSQL transaction. */
export async function withSqlTransaction<R>(fn: (txQuery: TxQueryFn) => Promise<R>): Promise<R> {
  if (!sqlClient) {
    throw new Error("DATABASE_REQUIRED");
  }
  return (await sqlClient.begin(async (tx) => {
    const run: TxQueryFn = async <T = Record<string, unknown>>(
      sqlText: string,
      params: ReadonlyArray<unknown> = [],
    ) => {
      return (await (tx as unknown as typeof sqlClient & { unsafe: Function }).unsafe(
        sqlText,
        params as never[],
      )) as T[];
    };
    return fn(run);
  })) as R;
}

export async function closeDb(): Promise<void> {
  if (sqlClient) {
    await sqlClient.end({ timeout: 5 });
  }
  sqlClient = null;
  singleton = null;
}
