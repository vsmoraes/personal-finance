import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { type Client, createClient, type InStatement } from "@libsql/client";
import Database from "better-sqlite3";

import { DomainError } from "../../domain/src/money.js";

/**
 * The engine-neutral connection used inside this package only. Nothing
 * outside `packages/database` may import it: finance code reaches data
 * through an account connection, which always carries its account.
 */
export type Value = string | number | bigint | null;
export type Params = Value[] | Record<string, Value>;
export type Row = Record<string, unknown>;
export interface Sql {
  all(sql: string, params?: Params): Promise<Row[]>;
  /** Runs a write and returns the number of changed rows. */
  run(sql: string, params?: Params): Promise<number>;
  /**
   * Runs `work` in one write transaction on SQLite; nested calls join the
   * outer one. Turso runs it without one, as the app always has: an
   * interactive transaction over HTTP would hold a stream for every row.
   */
  transaction<T>(work: (sql: Sql) => Promise<T>): Promise<T>;
  /** Runs every statement atomically: all of them apply, or none. */
  batch(statements: { sql: string; params?: Params }[]): Promise<void>;
}
export interface Engine extends Sql {
  readonly kind: "sqlite" | "turso";
  ping(): Promise<void>;
  close(): void;
}

const migrations = [
  [1, "0001_initial.sql"],
  [2, "0002_native_currency.sql"],
  [3, "0003_users.sql"],
  [4, "0004_oauth.sql"],
  [5, "0005_accounts.sql"],
  [6, "0006_user_preferences.sql"],
  [7, "0007_category_looks.sql"],
  [8, "0008_color_schemes.sql"],
] as const;

function busy(error: unknown): boolean {
  const visited = new Set<unknown>();
  let cause = error;
  while (cause instanceof Error && !visited.has(cause)) {
    visited.add(cause);
    if (
      "code" in cause &&
      (cause.code === "SQLITE_BUSY" || cause.code === "SQLITE_LOCKED")
    )
      return true;
    cause = cause.cause;
  }
  return false;
}

export function sqliteEngine(filename: string): Engine & {
  readonly sqlite: Database.Database;
} {
  if (filename !== ":memory:")
    mkdirSync(dirname(resolve(filename)), { recursive: true });
  const sqlite = new Database(filename);
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 5000");
  const bind = (params?: Params) =>
    params === undefined ? [] : Array.isArray(params) ? params : [params];
  const direct = {
    all: (sql: string, params?: Params) =>
      Promise.resolve(sqlite.prepare(sql).all(...bind(params)) as Row[]),
    run: (sql: string, params?: Params) =>
      Promise.resolve(sqlite.prepare(sql).run(...bind(params)).changes),
  };
  // better-sqlite3 keeps one connection; awaits inside a transaction would
  // let another request interleave, so writers queue behind each other.
  let tail: Promise<void> = Promise.resolve();
  let depth = 0;
  const engine: Engine & { readonly sqlite: Database.Database } = {
    kind: "sqlite",
    sqlite,
    ...direct,
    async transaction(work) {
      if (depth > 0) return work(engine);
      const previous = tail;
      let release!: () => void;
      tail = new Promise<void>((done) => {
        release = done;
      });
      await previous;
      depth += 1;
      try {
        sqlite.exec("BEGIN IMMEDIATE");
        const value = await work(engine);
        sqlite.exec("COMMIT");
        return value;
      } catch (error) {
        try {
          sqlite.exec("ROLLBACK");
        } catch {
          // BEGIN itself failed, so there is nothing to roll back.
        }
        if (busy(error)) throw new DomainError("DATABASE_BUSY", 503);
        throw error;
      } finally {
        depth -= 1;
        release();
      }
    },
    batch: (statements) =>
      engine.transaction(async (tx) => {
        for (const { sql, params } of statements) await tx.run(sql, params);
      }),
    ping: () => Promise.resolve(void sqlite.prepare("SELECT 1").get()),
    close: () => sqlite.close(),
  };
  return engine;
}

export function libsqlEngine(url: string, authToken?: string): Engine {
  const client: Client = createClient({
    url,
    ...(authToken ? { authToken } : {}),
  });
  const statement = (sql: string, params?: Params): InStatement => ({
    sql,
    args: params ?? [],
  });
  const engine: Engine = {
    kind: "turso",
    all: async (text, params) =>
      (await client.execute(statement(text, params))).rows,
    run: async (text, params) =>
      (await client.execute(statement(text, params))).rowsAffected,
    transaction: (work) => work(engine),
    batch: async (statements) => {
      try {
        await client.batch(
          statements.map(({ sql, params }) => statement(sql, params)),
          "write",
        );
      } catch (error) {
        if (busy(error)) throw new DomainError("DATABASE_BUSY", 503);
        throw error;
      }
    },
    ping: async () => void (await client.execute("SELECT 1")),
    close: () => client.close(),
  };
  return engine;
}

/** Applies every migration once, in order, and refuses edited migrations. */
export async function migrate(engine: Engine): Promise<void> {
  await engine.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, checksum TEXT NOT NULL)",
  );
  for (const [version, filename] of migrations) {
    const migration = readFileSync(
      resolve("packages/database/migrations", filename),
      "utf8",
    );
    const checksum = createHash("sha256").update(migration).digest("hex");
    const [applied] = await engine.all(
      "SELECT checksum FROM schema_migrations WHERE version = ?",
      [version],
    );
    if (applied) {
      if (applied["checksum"] !== checksum)
        throw new Error("MIGRATION_CHECKSUM_MISMATCH");
      continue;
    }
    const statements = migration
      .replace(/^--.*$/gm, "")
      .split(";")
      .map((sql) => sql.trim())
      .filter(Boolean);
    // Dropping and rebuilding tables needs foreign keys off for SQLite.
    if (engine.kind === "sqlite") await engine.run("PRAGMA foreign_keys = OFF");
    try {
      await engine.batch([
        ...statements.map((sql) => ({ sql })),
        {
          sql: "INSERT INTO schema_migrations VALUES (?, ?)",
          params: [version, checksum],
        },
      ]);
    } finally {
      if (engine.kind === "sqlite")
        await engine.run("PRAGMA foreign_keys = ON");
    }
  }
}
