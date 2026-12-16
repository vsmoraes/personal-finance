import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3";
import { expect, it } from "vitest";

import { openDatabase } from "../packages/database/src/index.js";
import { accountTables, engineOf } from "../packages/database/src/testing.js";

it("drops pre-account data, keeps people and sessions, and gives each person a personal account", async () => {
  const directory = mkdtempSync(join(tmpdir(), "accounts-migration-"));
  const filename = join(directory, "finance.db");
  try {
    // A database as it was before accounts: migrations 1 to 4 and some data.
    const legacy = new Database(filename);
    legacy.exec(
      "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, checksum TEXT NOT NULL)",
    );
    for (const [version, name] of [
      [1, "0001_initial.sql"],
      [2, "0002_native_currency.sql"],
      [3, "0003_users.sql"],
      [4, "0004_oauth.sql"],
    ] as const) {
      const sql = readFileSync(`packages/database/migrations/${name}`, "utf8");
      legacy.exec(sql);
      legacy
        .prepare("INSERT INTO schema_migrations VALUES (?, ?)")
        .run(version, createHash("sha256").update(sql).digest("hex"));
    }
    legacy
      .prepare(
        "INSERT INTO users (id, google_sub, display_name, picture_url, created_at) VALUES ('u1', 'sub-1', 'Ana', '', '2026-01-01T00:00:00Z')",
      )
      .run();
    legacy
      .prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('h', 'u1', '2999-01-01T00:00:00Z')",
      )
      .run();
    legacy
      .prepare(
        "INSERT INTO categories (id, payload, version) VALUES ('old', '{}', 1)",
      )
      .run();
    legacy
      .prepare(
        "INSERT INTO transactions (id, category_id, date, type, currency, amount, counterparty, payload, version) VALUES ('t', 'old', '2026-01-01', 2, 'BRL', '100', '', '{}', 1)",
      )
      .run();
    legacy.close();

    const database = await openDatabase({
      driver: "sqlite",
      url: `file:${filename}`,
    });
    try {
      const engine = engineOf(database);
      for (const table of accountTables.filter(
        (name) => name !== "application_settings" && name !== "categories",
      ))
        expect(await engine.all(`SELECT 1 FROM ${table}`), table).toEqual([]);
      expect(await engine.all("SELECT id FROM users ORDER BY id")).toEqual([
        { id: "system" },
        { id: "u1" },
      ]);
      expect(await engine.all("SELECT user_id FROM sessions")).toEqual([
        { user_id: "u1" },
      ]);
      const accountId = await database.directory.personalAccountId("u1");
      const store = database.account(
        await database.directory.membership("u1", accountId),
      );
      expect(await store.repositories.categories.list()).toHaveLength(22);
      expect((await store.settings()).defaultCurrency).toBe("EUR");
      expect(await store.repositories.transactions.list()).toEqual([]);
    } finally {
      database.close();
    }
    // Opening again changes nothing.
    const reopened = await openDatabase({
      driver: "sqlite",
      url: `file:${filename}`,
    });
    expect(
      await engineOf(reopened).all("SELECT COUNT(*) AS n FROM accounts"),
    ).toEqual([{ n: 1 }]);
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
