import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../apps/api/src/app.js";
import { openDatabase } from "../packages/database/src/index.js";
import {
  accountTables,
  assertAccountStatement,
  engineOf,
  observeAccountStatements,
} from "../packages/database/src/testing.js";

const origin = "http://localhost:8080";
const clientId = "test-web-client.apps.googleusercontent.com";
let directory: string;
let context: Awaited<ReturnType<typeof buildApp>>;

type Person = { cookie: string; id: string; personal: string };
const claim = (sub: string, verified = true) => ({
  sub,
  aud: clientId,
  iss: "https://accounts.google.com",
  exp: Math.floor(Date.now() / 1000) + 3600,
  name: sub,
  picture: "https://lh3.googleusercontent.com/test-photo",
  email: `${sub.toUpperCase()}@Example.com`,
  emailVerified: verified,
});
function sessionCookie(header: string | string[] | undefined) {
  const entries = Array.isArray(header) ? header : [header ?? ""];
  return (
    entries
      .find((entry) => entry.startsWith("finance_session="))
      ?.split(";")[0] ?? ""
  );
}
async function signIn(name: string): Promise<Person> {
  const csrf = await context.app.inject("/api/v1/auth/csrf");
  const login = await context.app.inject({
    method: "POST",
    url: "/api/v1/auth/google",
    headers: {
      origin,
      cookie: String(csrf.headers["set-cookie"]).split(";")[0] ?? "",
      "x-csrf-token": (JSON.parse(csrf.body) as { csrfToken: string })
        .csrfToken,
    },
    payload: { credential: name },
  });
  expect(login.statusCode, login.body).toBe(200);
  const cookie = sessionCookie(login.headers["set-cookie"]);
  const accounts = await context.app.inject({
    url: "/api/v1/accounts",
    headers: { cookie },
  });
  const body = JSON.parse(accounts.body) as {
    personalAccountId: string;
    user: { id: string };
  };
  return { cookie, id: body.user.id, personal: body.personalAccountId };
}
function as(person: Person, account?: string) {
  return (options: InjectOptions & { url: string }) =>
    context.app.inject({
      ...options,
      headers: {
        origin,
        cookie: person.cookie,
        ...(account ? { "x-account-id": account } : {}),
        ...(options.method === "POST" && options.url === "/api/v1/transactions"
          ? { "idempotency-key": randomUUID() }
          : {}),
        ...options.headers,
      },
    });
}
const expense = (minorUnits = "1250") => ({
  date: { year: 2026, month: 3, day: 2 },
  type: "TRANSACTION_TYPE_EXPENSE",
  categoryId: "groceries",
  amount: { minorUnits, currencyCode: "EUR" },
  includeInBudget: true,
});
async function accountsOf(person: Person) {
  const response = await as(person)({ url: "/api/v1/accounts" });
  return JSON.parse(response.body) as {
    accounts: {
      id: string;
      kind: string;
      name: string;
      members: { id: string; displayName: string }[];
      invites: { id: string; email: string }[];
    }[];
    invites: { id: string; householdName: string; invitedBy: string }[];
  };
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "finance-accounts-"));
  context = await buildApp({
    database: join(directory, "data.db"),
    webRoot: join(directory, "missing"),
    origin,
    clientId,
    verifyGoogle: (token) =>
      Promise.resolve(token === "mallory" ? claim(token, false) : claim(token)),
  });
});
afterEach(async () => {
  await context.app.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("personal accounts are private", () => {
  it("gives every new person an empty personal account of their own", async () => {
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    expect(alice.personal).not.toBe(bob.personal);
    for (const person of [alice, bob]) {
      const categories = await as(
        person,
        person.personal,
      )({
        url: "/api/v1/categories",
      });
      expect(
        (JSON.parse(categories.body) as { categories: unknown[] }).categories,
      ).toHaveLength(22);
    }
  });

  it("never shows or changes another person's data, whatever the request says", async () => {
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    const created = await as(
      alice,
      alice.personal,
    )({
      method: "POST",
      url: "/api/v1/transactions",
      payload: expense(),
    });
    expect(created.statusCode, created.body).toBe(201);
    const id = (JSON.parse(created.body) as { id: string }).id;
    const scenario = await as(
      alice,
      alice.personal,
    )({
      method: "POST",
      url: "/api/v1/scenarios",
      payload: { name: "Alice's plan" },
    });
    expect(scenario.statusCode, scenario.body).toBe(201);

    // Bob in his own account sees none of it, even by ID.
    const bobsOwn = as(bob, bob.personal);
    const list = await bobsOwn({ url: "/api/v1/transactions" });
    expect(
      (JSON.parse(list.body) as { transactions?: unknown[] }).transactions ??
        [],
    ).toHaveLength(0);
    expect(
      (await bobsOwn({ url: `/api/v1/transactions/${id}` })).statusCode,
    ).toBe(404);
    expect(
      (
        await bobsOwn({
          method: "DELETE",
          url: `/api/v1/transactions/${id}`,
          headers: { "if-match": "1" },
        })
      ).statusCode,
    ).toBe(404);
    const exported = await bobsOwn({ url: "/api/v1/export?format=json" });
    expect(exported.body).not.toContain(id);
    expect(exported.body).not.toContain("Alice's plan");

    // Naming Alice's account gets "not found" everywhere, never her data.
    const intruder = as(bob, alice.personal);
    for (const url of [
      "/api/v1/transactions",
      `/api/v1/transactions/${id}`,
      "/api/v1/categories",
      "/api/v1/settings",
      "/api/v1/scenarios",
      "/api/v1/export?format=json",
      "/api/v1/connections",
      `/api/v1/reports/dashboard?year=2026&month=3&currencyCode=EUR`,
    ]) {
      const response = await intruder({ url });
      expect(response.statusCode, url).toBe(404);
      expect(response.body).toContain("ACCOUNT_NOT_FOUND");
    }
    const viaQuery = await as(bob)({
      url: `/api/v1/export?format=csv&account=${alice.personal}`,
    });
    expect(viaQuery.statusCode).toBe(404);
    for (const options of [
      {
        method: "POST" as const,
        url: "/api/v1/transactions",
        payload: expense(),
      },
      {
        method: "DELETE" as const,
        url: `/api/v1/transactions/${id}`,
        headers: { "if-match": "1" },
      },
      { method: "PATCH" as const, url: "/api/v1/settings", payload: {} },
    ]) {
      const response = await intruder(options);
      expect(response.statusCode, options.url).toBe(404);
    }
    // Alice's data is untouched.
    expect(
      (await as(alice, alice.personal)({ url: `/api/v1/transactions/${id}` }))
        .statusCode,
    ).toBe(200);
  });

  it("refuses finance requests that name no account", async () => {
    const alice = await signIn("alice");
    const response = await as(alice)({ url: "/api/v1/transactions" });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain("ACCOUNT_REQUIRED");
  });

  it("keeps idempotency keys per account", async () => {
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    for (const person of [alice, bob]) {
      const response = await as(
        person,
        person.personal,
      )({
        method: "POST",
        url: "/api/v1/transactions",
        payload: expense(),
        headers: { "idempotency-key": "same-key-for-both-0001" },
      });
      expect(response.statusCode, response.body).toBe(201);
    }
  });

  it("keeps settings per account and preferences per person", async () => {
    const alice = await signIn("alice");
    const settings = async (person: Person, account: string) =>
      JSON.parse(
        (await as(person, account)({ url: "/api/v1/settings" })).body,
      ) as Record<string, unknown> & { version: number };
    const current = await settings(alice, alice.personal);
    const saved = await as(
      alice,
      alice.personal,
    )({
      method: "PATCH",
      url: "/api/v1/settings",
      payload: { ...current, defaultCurrency: "BRL", locale: "pt-BR" },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const preferences = await as(alice)({
      method: "PATCH",
      url: "/api/v1/preferences",
      payload: { language: "pt-BR", theme: "dark", dateFormat: "dd/MM/yyyy" },
    });
    expect(preferences.statusCode, preferences.body).toBe(200);
    const household = await as(alice)({
      method: "POST",
      url: "/api/v1/households",
      payload: { name: "Casa" },
    });
    const householdId = (JSON.parse(household.body) as { id: string }).id;
    // The household has its own money settings…
    const shared = await settings(alice, householdId);
    expect(shared["defaultCurrency"]).toBe("EUR");
    expect(shared["locale"] ?? "").toBe("");
    // …while Alice's language follows her everywhere.
    expect(shared["language"]).toBe("pt-BR");
    expect((await settings(alice, alice.personal))["defaultCurrency"]).toBe(
      "BRL",
    );
    expect(
      JSON.parse((await as(alice)({ url: "/api/v1/preferences" })).body),
    ).toEqual({
      language: "pt-BR",
      theme: "dark",
      dateFormat: "dd/MM/yyyy",
    });
    // Colours are a person's own; a household keeps its own colours too.
    const colours = await as(alice)({
      method: "PATCH",
      url: "/api/v1/preferences",
      payload: {
        language: "pt-BR",
        theme: "dark",
        dateFormat: "dd/MM/yyyy",
        colorScheme: "custom:slate:150:vivid",
        sameColorsEverywhere: true,
      },
    });
    expect(colours.statusCode, colours.body).toBe(200);
    expect(
      JSON.parse((await as(alice)({ url: "/api/v1/preferences" })).body),
    ).toMatchObject({
      colorScheme: "custom:slate:150:vivid",
      sameColorsEverywhere: true,
    });
    const householdColours = await as(
      alice,
      householdId,
    )({
      method: "PATCH",
      url: "/api/v1/settings",
      payload: { ...shared, colorScheme: "stone-teal" },
    });
    expect(householdColours.statusCode, householdColours.body).toBe(200);
    expect((await settings(alice, householdId))["colorScheme"]).toBe(
      "stone-teal",
    );
    expect((await settings(alice, alice.personal))["colorScheme"] ?? "").toBe(
      "",
    );
    for (const colorScheme of [
      "neon",
      "custom:zinc:400:vivid",
      "custom:mud:10:soft",
    ]) {
      const bad = await as(
        alice,
        householdId,
      )({
        method: "PATCH",
        url: "/api/v1/settings",
        payload: {
          ...(await settings(alice, householdId)),
          colorScheme,
        },
      });
      expect(bad.statusCode, colorScheme).toBe(400);
      expect(
        (
          await as(alice)({
            method: "PATCH",
            url: "/api/v1/preferences",
            payload: { colorScheme },
          })
        ).statusCode,
        colorScheme,
      ).toBe(400);
    }
    // Someone else's preferences are their own.
    const bob = await signIn("bob");
    expect(
      JSON.parse((await as(bob)({ url: "/api/v1/preferences" })).body),
    ).toMatchObject({ theme: "system" });
  });

  it("deletes a person's account, data and sign-in on request", async () => {
    const alice = await signIn("alice");
    await as(
      alice,
      alice.personal,
    )({
      method: "POST",
      url: "/api/v1/transactions",
      payload: expense(),
    });
    const removed = await as(alice)({
      method: "DELETE",
      url: "/api/v1/profile",
    });
    expect(removed.statusCode, removed.body).toBe(204);
    expect(String(removed.headers["set-cookie"])).toContain("Max-Age=0");
    expect((await as(alice)({ url: "/api/v1/accounts" })).statusCode).toBe(401);
    const again = await signIn("alice");
    expect(again.personal).not.toBe(alice.personal);
    const list = await as(
      again,
      again.personal,
    )({ url: "/api/v1/transactions" });
    expect(
      (JSON.parse(list.body) as { transactions?: unknown[] }).transactions ??
        [],
    ).toHaveLength(0);
  });

  it("signs out by revoking the session", async () => {
    const alice = await signIn("alice");
    await as(alice)({ method: "POST", url: "/api/v1/auth/logout" });
    expect(
      (await as(alice, alice.personal)({ url: "/api/v1/categories" }))
        .statusCode,
    ).toBe(401);
  });
});

describe("households", () => {
  async function household(alice: Person, bob: Person) {
    const created = await as(alice)({
      method: "POST",
      url: "/api/v1/households",
      payload: { name: "Casa Moraes" },
    });
    expect(created.statusCode, created.body).toBe(201);
    const id = (JSON.parse(created.body) as { id: string }).id;
    const invited = await as(alice)({
      method: "POST",
      url: `/api/v1/accounts/${id}/invites`,
      payload: { email: "  Bob@example.COM " },
    });
    expect(invited.statusCode, invited.body).toBe(204);
    const [invite] = (await accountsOf(bob)).invites;
    expect(invite).toMatchObject({
      householdName: "Casa Moraes",
      invitedBy: "alice",
    });
    const accepted = await as(bob)({
      method: "POST",
      url: `/api/v1/invites/${invite?.id}/accept`,
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    return id;
  }

  it("shares one ledger between members and nobody else", async () => {
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    const carla = await signIn("carla");
    const id = await household(alice, bob);
    const created = await as(
      alice,
      id,
    )({
      method: "POST",
      url: "/api/v1/transactions",
      payload: expense("4200"),
    });
    const transaction = JSON.parse(created.body) as { id: string };
    const seen = await as(
      bob,
      id,
    )({
      url: `/api/v1/transactions/${transaction.id}`,
    });
    expect(JSON.parse(seen.body)).toMatchObject({
      createdByUserId: alice.id,
      creatorDisplayName: "alice",
    });
    // Neither member's personal account, nor an outsider, sees it.
    for (const [person, account] of [
      [bob, bob.personal],
      [alice, alice.personal],
    ] as const)
      expect(
        (
          await as(
            person,
            account,
          )({
            url: `/api/v1/transactions/${transaction.id}`,
          })
        ).statusCode,
      ).toBe(404);
    expect(
      (await as(carla, id)({ url: "/api/v1/transactions" })).statusCode,
    ).toBe(404);
    expect((await accountsOf(bob)).accounts.map((a) => a.kind)).toEqual([
      "personal",
      "household",
    ]);
  });

  it("allows one household per person", async () => {
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    await household(alice, bob);
    const second = await as(bob)({
      method: "POST",
      url: "/api/v1/households",
      payload: { name: "Another" },
    });
    expect(second.statusCode).toBe(409);
    expect(second.body).toContain("ALREADY_IN_HOUSEHOLD");
    const carla = await signIn("carla");
    const other = await as(carla)({
      method: "POST",
      url: "/api/v1/households",
      payload: { name: "Carla's" },
    });
    const otherId = (JSON.parse(other.body) as { id: string }).id;
    await as(carla)({
      method: "POST",
      url: `/api/v1/accounts/${otherId}/invites`,
      payload: { email: "bob@example.com" },
    });
    const pending = (await accountsOf(bob)).invites.find(
      (invite) => invite.householdName === "Carla's",
    );
    const accept = await as(bob)({
      method: "POST",
      url: `/api/v1/invites/${pending?.id}/accept`,
    });
    expect(accept.statusCode).toBe(409);
  });

  it("matches invites to verified emails only", async () => {
    const alice = await signIn("alice");
    const mallory = await signIn("mallory");
    const created = await as(alice)({
      method: "POST",
      url: "/api/v1/households",
      payload: { name: "Casa" },
    });
    const id = (JSON.parse(created.body) as { id: string }).id;
    await as(alice)({
      method: "POST",
      url: `/api/v1/accounts/${id}/invites`,
      payload: { email: "mallory@example.com" },
    });
    expect((await accountsOf(mallory)).invites).toEqual([]);
    const bad = await as(alice)({
      method: "POST",
      url: `/api/v1/accounts/${id}/invites`,
      payload: { email: "not-an-email" },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("lets people decline, and members cancel, invites", async () => {
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    const carla = await signIn("carla");
    const created = await as(alice)({
      method: "POST",
      url: "/api/v1/households",
      payload: { name: "Casa" },
    });
    const id = (JSON.parse(created.body) as { id: string }).id;
    for (const email of ["bob@example.com", "carla@example.com"])
      await as(alice)({
        method: "POST",
        url: `/api/v1/accounts/${id}/invites`,
        payload: { email },
      });
    const [forBob] = (await accountsOf(bob)).invites;
    expect(
      (
        await as(bob)({
          method: "POST",
          url: `/api/v1/invites/${forBob?.id}/decline`,
        })
      ).statusCode,
    ).toBe(204);
    const pending = (await accountsOf(alice)).accounts.find(
      (account) => account.id === id,
    )?.invites;
    expect(pending?.map((invite) => invite.email)).toEqual([
      "carla@example.com",
    ]);
    await as(alice)({
      method: "DELETE",
      url: `/api/v1/accounts/${id}/invites/${pending?.[0]?.id}`,
    });
    expect((await accountsOf(carla)).invites).toEqual([]);
    // Someone else cannot accept an invite that is not addressed to them.
    await as(alice)({
      method: "POST",
      url: `/api/v1/accounts/${id}/invites`,
      payload: { email: "carla@example.com" },
    });
    const [forCarla] = (await accountsOf(carla)).invites;
    expect(
      (
        await as(bob)({
          method: "POST",
          url: `/api/v1/invites/${forCarla?.id}/accept`,
        })
      ).statusCode,
    ).toBe(404);
  });

  it("gives every member every right, and deletes the household with its last member", async () => {
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    const id = await household(alice, bob);
    const renamed = await as(bob)({
      method: "PATCH",
      url: `/api/v1/accounts/${id}`,
      payload: { name: "Nossa casa" },
    });
    expect(renamed.statusCode).toBe(204);
    // Bob removes Alice; she loses access at once.
    expect(
      (
        await as(bob)({
          method: "DELETE",
          url: `/api/v1/accounts/${id}/members/${alice.id}`,
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (await as(alice, id)({ url: "/api/v1/categories" })).statusCode,
    ).toBe(404);
    // Bob leaves as the last member: the household is gone.
    await as(bob)({
      method: "DELETE",
      url: `/api/v1/accounts/${id}/members/${bob.id}`,
    });
    expect((await as(bob, id)({ url: "/api/v1/categories" })).statusCode).toBe(
      404,
    );
    expect((await accountsOf(bob)).accounts).toHaveLength(1);
  });

  it("lets any member delete the household and its data", async () => {
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    const id = await household(alice, bob);
    await as(
      alice,
      id,
    )({
      method: "POST",
      url: "/api/v1/transactions",
      payload: expense(),
    });
    expect(
      (await as(bob)({ method: "DELETE", url: `/api/v1/accounts/${id}` }))
        .statusCode,
    ).toBe(204);
    for (const person of [alice, bob])
      expect((await accountsOf(person)).accounts).toHaveLength(1);
    const engine = engineOf(context.database);
    for (const table of accountTables)
      expect(
        await engine.all(`SELECT 1 FROM ${table} WHERE account_id = ?`, [id]),
        table,
      ).toEqual([]);
  });

  it("keeps a household's data when a member deletes their own account", async () => {
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    const id = await household(alice, bob);
    const created = await as(
      bob,
      id,
    )({
      method: "POST",
      url: "/api/v1/transactions",
      payload: expense(),
    });
    const transaction = JSON.parse(created.body) as { id: string };
    await as(bob)({ method: "DELETE", url: "/api/v1/profile" });
    const kept = await as(
      alice,
      id,
    )({
      url: `/api/v1/transactions/${transaction.id}`,
    });
    expect(kept.statusCode).toBe(200);
    expect((await accountsOf(alice)).accounts[1]?.members).toHaveLength(1);
  });
});

describe("the account-bound connection", () => {
  it("rejects any statement not limited to its account", () => {
    for (const sql of [
      "SELECT payload FROM transactions",
      "SELECT payload FROM transactions WHERE id = :id",
      "UPDATE transactions SET payload = :payload WHERE id = :id",
      "DELETE FROM categories WHERE id = :id",
      "INSERT INTO categories (id, payload) VALUES (:id, :payload)",
    ])
      expect(() => assertAccountStatement(sql), sql).toThrow(
        /ACCOUNT_FILTER_MISSING/,
      );
    expect(() =>
      assertAccountStatement(
        "SELECT payload FROM categories WHERE account_id = :account",
      ),
    ).not.toThrow();
  });

  it("limits every statement the app runs to the request's account", async () => {
    const statements: string[] = [];
    const stop = observeAccountStatements((sql) => statements.push(sql));
    try {
      const alice = await signIn("alice");
      const request = as(alice, alice.personal);
      await request({
        method: "POST",
        url: "/api/v1/transactions",
        payload: expense(),
      });
      await request({ url: "/api/v1/transactions" });
      await request({ url: "/api/v1/export?format=json" });
      await request({
        url: "/api/v1/reports/dashboard?year=2026&month=3&currencyCode=EUR",
      });
    } finally {
      stop();
    }
    expect(statements.length).toBeGreaterThan(5);
    for (const sql of statements)
      expect(() => assertAccountStatement(sql), sql).not.toThrow();
  });

  it("cannot be opened without a membership the directory issued", () => {
    const forged = {
      accountId: "acct_x",
      userId: "u",
      kind: "personal" as const,
    };
    expect(() => context.database.account(forged)).toThrow(/ACCOUNT_REQUIRED/);
  });

  it("puts the account first in every finance table's key and reference", async () => {
    const engine = engineOf(context.database);
    for (const table of accountTables) {
      const columns = await engine.all(`PRAGMA table_info(${table})`);
      const account = columns.find((column) => column["name"] === "account_id");
      expect(account?.["notnull"], table).toBe(1);
      expect(account?.["pk"], table).toBe(1);
      const references = await engine.all(`PRAGMA foreign_key_list(${table})`);
      for (const reference of references.filter(
        (row) => row["table"] !== "accounts",
      ))
        expect(
          references.some(
            (row) =>
              row["id"] === reference["id"] && row["from"] === "account_id",
          ),
          `${table} → ${String(reference["table"])}`,
        ).toBe(true);
    }
  });
});

it("isolates accounts on libSQL (Turso) too", async () => {
  const folder = mkdtempSync(join(tmpdir(), "finance-libsql-"));
  const database = await openDatabase({
    driver: "turso",
    url: `file:${join(folder, "turso.db")}`,
    authToken: "",
  });
  try {
    const alice = await database.directory.findOrCreateUser({
      sub: "alice",
      email: "alice@example.com",
    });
    const bob = await database.directory.findOrCreateUser({ sub: "bob" });
    const alicePersonal = await database.directory.membership(
      alice.id,
      await database.directory.personalAccountId(alice.id),
    );
    const store = database.account(alicePersonal);
    expect(await store.repositories.categories.list()).toHaveLength(22);
    await expect(
      database.directory.membership(bob.id, alicePersonal.accountId),
    ).rejects.toThrow(/ACCOUNT_NOT_FOUND/);
    const householdId = await database.directory.createHousehold(
      alice.id,
      "Casa",
    );
    const shared = await database.directory.membership(alice.id, householdId);
    await database.directory.deleteHousehold(shared);
    expect(await database.directory.accounts(alice.id)).toHaveLength(1);
  } finally {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
