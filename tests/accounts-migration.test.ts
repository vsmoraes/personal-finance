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

it("moves theme and date format to each person, and gives old categories the current looks", async () => {
  const directory = mkdtempSync(join(tmpdir(), "preferences-migration-"));
  const filename = join(directory, "finance.db");
  try {
    // A database as it was after accounts: migrations 1 to 5 and some data.
    const before = new Database(filename);
    before.exec(
      "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, checksum TEXT NOT NULL)",
    );
    for (const [version, name] of [
      [1, "0001_initial.sql"],
      [2, "0002_native_currency.sql"],
      [3, "0003_users.sql"],
      [4, "0004_oauth.sql"],
      [5, "0005_accounts.sql"],
    ] as const) {
      const sql = readFileSync(`packages/database/migrations/${name}`, "utf8");
      before.exec(sql);
      before
        .prepare("INSERT INTO schema_migrations VALUES (?, ?)")
        .run(version, createHash("sha256").update(sql).digest("hex"));
    }
    const now = "2026-01-01T00:00:00Z";
    before.exec(`
      INSERT INTO users (id, google_sub, display_name, picture_url, created_at) VALUES ('u1', 's1', 'Ana', '', '${now}'), ('u2', 's2', 'Bia', '', '${now}');
      INSERT INTO accounts (id, kind, name, created_at) VALUES ('a1', 'personal', '', '${now}'), ('a2', 'personal', '', '${now}');
      INSERT INTO account_members (account_id, user_id, kind, joined_at) VALUES ('a1', 'u1', 'personal', '${now}'), ('a2', 'u2', 'personal', '${now}');
      INSERT INTO application_settings (account_id, payload, version, created_at) VALUES
        ('a1', '{"theme":"custom","customMode":"dark","dateFormat":"dd/MM/yyyy"}', 1, '${now}'),
        ('a2', '{"theme":"light","dateFormat":"yyyy-MM-dd"}', 1, '${now}');
      INSERT INTO categories (account_id, id, payload, version, created_by_user_id, created_at) VALUES
        ('a1', 'groceries', '{"slug":"groceries","builtin":true,"icon":"●","color":"#3959A8"}', 1, 'system', '${now}'),
        ('a1', 'dining', '{"slug":"dining","builtin":true,"icon":"●","color":"#123456"}', 1, 'system', '${now}'),
        ('a1', 'c1', '{"name":"Gifts","icon":"GiftOutlined","color":"#AA0000"}', 1, 'u1', '${now}');
    `);
    before.close();
    const database = await openDatabase({
      driver: "sqlite",
      url: `file:${filename}`,
    });
    try {
      const engine = engineOf(database);
      const people = await engine.all(
        "SELECT id, theme, date_format FROM users WHERE id IN ('u1', 'u2') ORDER BY id",
        [],
      );
      expect(people).toEqual([
        { id: "u1", theme: "dark", date_format: "dd/MM/yyyy" },
        { id: "u2", theme: "light", date_format: "yyyy-MM-dd" },
      ]);
      const looks = Object.fromEntries(
        (
          await engine.all(
            "SELECT id, json_extract(payload, '$.icon') AS icon, json_extract(payload, '$.color') AS color FROM categories ORDER BY id",
            [],
          )
        ).map((row) => [String(row["id"]), [row["icon"], row["color"]]]),
      );
      // Untouched built-ins get their palette look; a colour someone chose is kept.
      expect(looks).toEqual({
        groceries: ["cart", "#FF8D28"],
        dining: ["fork", "#123456"],
        c1: ["gift", "#AA0000"],
      });
    } finally {
      database.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
