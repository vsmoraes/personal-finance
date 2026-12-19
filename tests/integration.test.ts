import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  create,
  fromJson,
  type JsonObject,
  toJson,
  toJsonString,
} from "@bufbuild/protobuf";
import type { InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../apps/api/src/app.js";
import * as p from "../packages/contracts/src/finance/v1/finance_pb.js";
import { engineOf } from "../packages/database/src/testing.js";
const sqliteOf = (built: Awaited<ReturnType<typeof buildApp>>) => {
  const engine = engineOf(built.database);
  if (!("sqlite" in engine)) throw new Error("SQLite engine expected");
  return engine.sqlite as import("better-sqlite3").Database;
};
let context: Awaited<ReturnType<typeof buildApp>>;
let directory: string;
let sessionCookie = "";
let accountId = "";
const origin = "http://localhost:8080";
const clientId = "test-web-client.apps.googleusercontent.com";
const builtin = (slug: string) => slug;
async function inject(options: string | InjectOptions) {
  const input = typeof options === "string" ? { url: options } : options;
  return context.app.inject({
    ...input,
    headers: {
      origin,
      cookie: sessionCookie,
      "x-account-id": accountId,
      ...input.headers,
    },
  });
}
beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "finance-"));
  context = await buildApp({
    database: join(directory, "test.db"),
    webRoot: join(directory, "missing"),
    origin,
    clientId,
    verifyGoogle: () =>
      Promise.resolve({
        sub: "integration",
        aud: clientId,
        iss: "https://accounts.google.com",
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
  });
  const csrf = await context.app.inject("/api/v1/auth/csrf");
  const csrfBody = JSON.parse(csrf.body) as { csrfToken: string };
  const csrfCookie = String(csrf.headers["set-cookie"]).split(";")[0];
  const login = await context.app.inject({
    method: "POST",
    url: "/api/v1/auth/google",
    headers: {
      origin,
      cookie: csrfCookie,
      "x-csrf-token": csrfBody.csrfToken,
    },
    payload: { credential: "test" },
  });
  expect(login.statusCode, login.body).toBe(200);
  sessionCookie = String(login.headers["set-cookie"]).split(";")[0] ?? "";
  const accounts = await context.app.inject({
    url: "/api/v1/accounts",
    headers: { cookie: sessionCookie },
  });
  accountId = (JSON.parse(accounts.body) as { personalAccountId: string })
    .personalAccountId;
});
afterEach(async () => {
  await context.app.close();
  rmSync(directory, { recursive: true, force: true });
});
const transaction = (overrides: JsonObject = {}): JsonObject => ({
  date: { year: 2026, month: 1, day: 15 },
  type: "TRANSACTION_TYPE_EXPENSE",
  categoryId: builtin("groceries"),
  amount: { minorUnits: "12345", currencyCode: "EUR" },
  includeInBudget: true,
  ...overrides,
});
async function post(
  path: string,
  payload: JsonObject,
  headers: Record<string, string> = {},
) {
  return inject({
    method: "POST",
    url: `/api/v1/${path}`,
    payload,
    headers: { "idempotency-key": randomUUID(), ...headers },
  });
}
async function get(path: string) {
  return inject({ method: "GET", url: `/api/v1/${path}` });
}
async function makeTransaction(overrides: JsonObject = {}) {
  const response = await post("transactions", transaction(overrides));
  expect(response.statusCode, response.body).toBe(201);
  return fromJson(p.TransactionSchema, response.json());
}
async function updateCategory(id: string, overrides: JsonObject) {
  const old = fromJson(
    p.CategorySchema,
    (await get(`categories/${id}`)).json(),
  );
  const response = await inject({
    method: "PATCH",
    headers: { "content-type": "application/json" },
    url: `/api/v1/categories/${id}`,
    payload: { ...(toJson(p.CategorySchema, old) as JsonObject), ...overrides },
  });
  expect(response.statusCode, response.body).toBe(200);
  return fromJson(p.CategorySchema, response.json());
}
describe("HTTP contracts and SQLite persistence", () => {
  it("initializes seeds, migrates once and survives reopen", async () => {
    expect(sqliteOf(context).pragma("journal_mode", { simple: true })).toBe(
      "wal",
    );
    expect(sqliteOf(context).pragma("foreign_keys", { simple: true })).toBe(1);
    expect(
      fromJson(p.FinanceResponseSchema, (await get("categories")).json())
        .categories,
    ).toHaveLength(22);
    const saved = await makeTransaction();
    await context.app.close();
    context = await buildApp({
      database: join(directory, "test.db"),
      clientId,
      origin,
    });
    expect(
      fromJson(
        p.TransactionSchema,
        (await get(`transactions/${saved.id}`)).json(),
      ).amount?.minorUnits,
    ).toBe(12345n);
  });
  it("round-trips safe int64, audits, edits and protects versions", async () => {
    const tx = await makeTransaction({
      amount: { minorUnits: "9007199254740993", currencyCode: "EUR" },
    });
    expect(tx.amount?.minorUnits).toBe(9007199254740993n);
    const payload = JSON.stringify(
      toJson(p.TransactionSchema, { ...tx, note: "changed" }),
    );
    const updated = await inject({
      method: "PATCH",
      headers: { "content-type": "application/json" },
      url: `/api/v1/transactions/${tx.id}`,
      payload,
    });
    expect(updated.statusCode).toBe(200);
    expect(
      (
        await inject({
          method: "PATCH",
          headers: { "content-type": "application/json" },
          url: `/api/v1/transactions/${tx.id}`,
          payload,
        })
      ).statusCode,
    ).toBe(409);
    // A ledger: nothing is deleted, and what happened cannot change.
    expect(
      (
        await inject({
          method: "DELETE",
          url: `/api/v1/transactions/${tx.id}`,
          headers: { "if-match": "2" },
        })
      ).statusCode,
    ).toBe(404);
    const edited = fromJson(p.TransactionSchema, updated.json());
    for (const change of [
      {
        amount: create(p.MoneySchema, { minorUnits: 5n, currencyCode: "EUR" }),
      },
      { counterparty: "someone else" },
      { date: create(p.DateSchema, { year: 2020, month: 1, day: 1 }) },
      { type: p.TransactionType.INCOME },
    ]) {
      const refused = await inject({
        method: "PATCH",
        headers: { "content-type": "application/json" },
        url: `/api/v1/transactions/${tx.id}`,
        payload: JSON.stringify(
          toJson(
            p.TransactionSchema,
            create(p.TransactionSchema, { ...edited, ...change }),
          ),
        ),
      });
      expect(refused.statusCode, Object.keys(change).join()).toBe(400);
      expect(refused.json()).toMatchObject({ code: "TRANSACTION_PERMANENT" });
    }
    expect(
      sqliteOf(context).prepare("SELECT count(*) AS n FROM audit_events").get(),
    ).toMatchObject({ n: 2 });
  });
  it("enforces idempotent creation", async () => {
    const key = randomUUID();
    const first = await post("transactions", transaction(), {
      "idempotency-key": key,
    });
    const second = await post("transactions", transaction(), {
      "idempotency-key": key,
    });
    expect(second.body).toBe(first.body);
    expect(
      (
        await post("transactions", transaction({ note: "different" }), {
          "idempotency-key": key,
        })
      ).statusCode,
    ).toBe(409);
  });
  it.each([
    { amount: { minorUnits: "-1", currencyCode: "EUR" } },
    { amount: { minorUnits: "0", currencyCode: "EUR" } },
    { date: { year: 2026, month: 2, day: 30 } },
    { date: { year: 2026, month: 13, day: 1 } },
    { categoryId: "missing" },
    { categoryId: builtin("salary") },
    { amount: { minorUnits: "1", currencyCode: "ZZZ" } },
    { amount: { minorUnits: "1", currencyCode: "XYZ" } },
    { extra: "not allowed" },
  ])("rejects invalid transaction %s", async (input) => {
    const response = await post("transactions", transaction(input));
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    expect(response.statusCode, response.body).toBeLessThan(500);
    expect(response.body).not.toContain(directory);
  });
  it("protects same origin, sends health and security headers", async () => {
    const response = await inject("/healthz");
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-security-policy"]).toContain(
      "default-src 'self'",
    );
    expect(response.headers["x-request-id"]).toBeTruthy();
    expect((await inject("/readyz")).statusCode).toBe(200);
    expect(
      (
        await post("transactions", transaction(), {
          origin: "https://untrusted.example",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await post("transactions", transaction(), { origin: "invalid" }))
        .statusCode,
    ).toBe(403);
  });
  it("stores native currencies without a rate and changes the default without rewriting history", async () => {
    const saved = await makeTransaction({
      amount: { minorUnits: "10000", currencyCode: "USD" },
    });
    expect(saved.amount?.minorUnits).toBe(10000n);
    expect(saved.baseAmount).toBeUndefined();
    expect(saved.exchangeRate).toBe("");
    expect((await get("exchange-rates")).statusCode).toBe(404);
    expect(
      fromJson(
        p.ReportResponseSchema,
        (await get("reports/monthly?year=2026&currencyCode=EUR")).json(),
      ).totals?.expenses,
    ).toBe(0n);
    expect(
      fromJson(
        p.ReportResponseSchema,
        (await get("reports/monthly?year=2026&currencyCode=USD")).json(),
      ).totals?.expenses,
    ).toBe(10000n);
    const settings = fromJson(p.SettingsSchema, (await get("settings")).json());
    const response = await inject({
      method: "PATCH",
      url: "/api/v1/settings",
      headers: { "content-type": "application/json" },
      payload: toJsonString(p.SettingsSchema, {
        ...settings,
        language: "en",
        defaultCurrency: "USD",
      }),
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(
      fromJson(
        p.ReportResponseSchema,
        (await get("reports/monthly?year=2026")).json(),
      ).totals?.expenses,
    ).toBe(10000n);
    expect(
      fromJson(
        p.TransactionSchema,
        (await get(`transactions/${saved.id}`)).json(),
      ).amount,
    ).toEqual(saved.amount);
  });
  it("creates, archives and restores categories without losing historical entries", async () => {
    const response = await post("categories", {
      name: "Custom category",
      type: 2,
      color: "#123456",
      icon: "●",
      budgetable: true,
    });
    expect(response.statusCode).toBe(201);
    const c = fromJson(p.CategorySchema, response.json());
    const tx = await makeTransaction({ categoryId: c.id });
    expect(
      (
        await inject({
          method: "DELETE",
          url: `/api/v1/categories/${c.id}`,
          headers: { "if-match": "1" },
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (await post("transactions", transaction({ categoryId: c.id })))
        .statusCode,
    ).toBe(400);
    expect((await get(`transactions/${tx.id}`)).statusCode).toBe(200);
    await updateCategory(c.id, { archived: false });
    await makeTransaction({ categoryId: c.id });
  });
  it("filters, sorts and pages transactions", async () => {
    await makeTransaction({ counterparty: "Example A", note: "reference" });
    await makeTransaction({
      counterparty: "Example B",
      date: { year: 2026, month: 2, day: 1 },
      amount: { minorUnits: "500", currencyCode: "EUR" },
    });
    for (const filter of [
      "search=reference",
      "startDate=2026-01-01&endDate=2026-01-31",
      "minMinorUnits=1000",
      "maxMinorUnits=1000",
      "counterparty=Example%20A",
    ])
      expect(
        fromJson(
          p.FinanceResponseSchema,
          (await get(`transactions?${filter}`)).json(),
        ).transactions,
      ).toHaveLength(1);
    for (const sort of ["date", "amount", "counterparty", "createdAt"])
      expect(
        fromJson(
          p.FinanceResponseSchema,
          (
            await get(
              `transactions?sort=${sort}&descending=true&pageSize=1&page=2`,
            )
          ).json(),
        ).pagination?.total,
      ).toBe(2);
    expect((await get("transactions?sort=invalid")).statusCode).toBe(400);
    expect((await get("transactions?pageSize=101")).statusCode).toBe(400);
  });
  it("totals every matching transaction per currency, not only the page", async () => {
    await makeTransaction({
      amount: { minorUnits: "1000", currencyCode: "EUR" },
    });
    await makeTransaction({
      amount: { minorUnits: "2500", currencyCode: "EUR" },
    });
    await makeTransaction({
      type: "TRANSACTION_TYPE_INCOME",
      categoryId: builtin("salary"),
      amount: { minorUnits: "10000", currencyCode: "EUR" },
    });
    await makeTransaction({
      amount: { minorUnits: "700", currencyCode: "USD" },
    });
    const page = fromJson(
      p.FinanceResponseSchema,
      (await get("transactions?pageSize=1&page=1")).json(),
    );
    expect(page.transactions).toHaveLength(1);
    expect(
      page.totals.map((total) => [
        total.currencyCode,
        total.income,
        total.expenses,
        total.netSavings,
        total.count,
      ]),
    ).toEqual([
      ["EUR", 10000n, 3500n, 6500n, 3],
      ["USD", 0n, 700n, -700n, 1],
    ]);
    const filtered = fromJson(
      p.FinanceResponseSchema,
      (await get("transactions?type=TRANSACTION_TYPE_INCOME")).json(),
    );
    expect(filtered.totals).toHaveLength(1);
    expect(filtered.totals[0]?.expenses).toBe(0n);
  });
  it("rejects a second budget for the same category, currency and start month", async () => {
    const budget = {
      categoryId: builtin("groceries"),
      startMonth: "2026-01",
      amount: { minorUnits: "1000", currencyCode: "EUR" },
    };
    expect((await post("budgets", budget)).statusCode).toBe(201);
    const duplicate = await post("budgets", budget);
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: "BUDGET_EXISTS" });
    expect(
      (await post("budgets", { ...budget, startMonth: "2026-02" })).statusCode,
    ).toBe(201);
    expect(
      (
        await post("budgets", {
          ...budget,
          amount: { minorUnits: "1000", currencyCode: "USD" },
        })
      ).statusCode,
    ).toBe(201);
  });
  it("exposes monthly detail separately and includes exactly twelve rows", async () => {
    await updateCategory(builtin("groceries"), {
      defaultBudget: { minorUnits: "0", currencyCode: "EUR" },
    });
    await makeTransaction();
    await makeTransaction({
      categoryId: builtin("salary"),
      type: 1,
      amount: { minorUnits: "20000", currencyCode: "EUR" },
    });
    const report = fromJson(
      p.ReportResponseSchema,
      (await get("reports/monthly?year=2026")).json(),
    );
    expect(report.rows).toHaveLength(12);
    expect(report.totals?.netSavings).toBe(7655n);
    expect(report.totals?.variance).toBe(-12345n);
    const category = fromJson(
      p.ReportResponseSchema,
      (await get("reports/categories?year=2026&month=1")).json(),
    );
    expect(category.rows.some((r) => r.key === "total")).toBe(false);
    expect(category.totals?.income).toBe(20000n);
    expect((await get("reports/dashboard?year=2026")).statusCode).toBe(200);
  });
  it("reports each day of a month with spending that counts toward budgets", async () => {
    await post("budgets", {
      categoryId: builtin("groceries"),
      startMonth: "2026-01",
      amount: { minorUnits: "50000", currencyCode: "EUR" },
    });
    await makeTransaction({ date: { year: 2026, month: 1, day: 3 } });
    await makeTransaction({
      date: { year: 2026, month: 1, day: 3 },
      includeInBudget: false,
      amount: { minorUnits: "1000", currencyCode: "EUR" },
    });
    // No budget for this category, so it is spending but not budgeted spending.
    await makeTransaction({
      date: { year: 2026, month: 1, day: 20 },
      categoryId: builtin("travel"),
      amount: { minorUnits: "7000", currencyCode: "EUR" },
    });
    const daily = fromJson(
      p.ReportResponseSchema,
      (await get("reports/daily?year=2026&month=1")).json(),
    );
    expect(daily.rows).toHaveLength(31);
    expect(daily.rows[2]).toMatchObject({
      key: "2026-01-03",
      expenses: 13345n,
      budgetedExpenses: 12345n,
    });
    expect(daily.rows[19]?.budgetedExpenses).toBe(0n);
    expect(daily.totals?.budgetedExpenses).toBe(12345n);
    expect((await get("reports/daily?year=2026")).statusCode).toBe(400);
    const categories = fromJson(
      p.ReportResponseSchema,
      (await get("reports/categories?year=2026&month=1")).json(),
    );
    expect(
      categories.rows.find((row) => row.key === "groceries")?.budgetedExpenses,
    ).toBe(12345n);
  });

  it("moves budget for one month in a single step and keeps other months", async () => {
    for (const [category, amount] of [
      ["groceries", "50000"],
      ["dining", "20000"],
    ] as const)
      expect(
        (
          await post("budgets", {
            categoryId: builtin(category),
            startMonth: "2026-03",
            amount: { minorUnits: amount, currencyCode: "EUR" },
          })
        ).statusCode,
      ).toBe(201);
    const moved = await post("budgets/move", {
      month: "2026-03",
      fromCategoryId: builtin("groceries"),
      toCategoryId: builtin("dining"),
      amount: { minorUnits: "8000", currencyCode: "EUR" },
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const budgets = fromJson(
      p.FinanceResponseSchema,
      (await get("budgets")).json(),
    )
      .budgets.map((b) => [
        b.categoryId,
        b.startMonth,
        b.endMonth,
        b.amount?.minorUnits,
      ])
      .sort((a, b) => String(a).localeCompare(String(b)));
    expect(budgets).toEqual([
      ["dining", "2026-03", "2026-03", 28000n],
      ["dining", "2026-04", "", 20000n],
      ["groceries", "2026-03", "2026-03", 42000n],
      ["groceries", "2026-04", "", 50000n],
    ]);
    // A second move this month updates the month-only budgets in place.
    expect(
      (
        await post("budgets/move", {
          month: "2026-03",
          fromCategoryId: builtin("dining"),
          toCategoryId: builtin("groceries"),
          amount: { minorUnits: "3000", currencyCode: "EUR" },
        })
      ).statusCode,
    ).toBe(200);
    const march = fromJson(
      p.ReportResponseSchema,
      (await get("reports/categories?year=2026&month=3")).json(),
    );
    expect(march.rows.find((r) => r.key === "groceries")?.budget).toBe(45000n);
    expect(march.rows.find((r) => r.key === "dining")?.budget).toBe(25000n);
    const tooMuch = await post("budgets/move", {
      month: "2026-03",
      fromCategoryId: builtin("dining"),
      toCategoryId: builtin("groceries"),
      amount: { minorUnits: "999999", currencyCode: "EUR" },
    });
    expect(tooMuch.statusCode).toBe(400);
    expect(tooMuch.json()).toMatchObject({ code: "BUDGET_TOO_SMALL" });
    expect((await get("budgets")).json()).toMatchObject({
      budgets: expect.arrayContaining([
        expect.objectContaining({
          categoryId: "dining",
          startMonth: "2026-03",
          amount: { minorUnits: "25000", currencyCode: "EUR" },
        }),
      ]) as unknown,
    });
  });

  it("reverses transactions with negative entries, never deleting them", async () => {
    const rows = [
      await makeTransaction(),
      await makeTransaction(),
      await makeTransaction(),
    ];
    const stale = await post("transactions/reverse", {
      transactions: [
        { id: rows[0]?.id ?? "", version: rows[0]?.version ?? 0 },
        { id: rows[1]?.id ?? "", version: 99 },
      ],
    });
    expect(stale.statusCode).toBe(409);
    const done = await post("transactions/reverse", {
      transactions: rows.slice(0, 2).map((row) => ({
        id: row.id,
        version: row.version,
      })),
      note: "Entered twice",
    });
    expect(done.statusCode, done.body).toBe(201);
    const reversals = fromJson(
      p.FinanceResponseSchema,
      done.json(),
    ).transactions;
    expect(
      reversals.map((r) => [
        r.reversesTransactionId,
        r.amount?.minorUnits,
        r.note,
      ]),
    ).toEqual([
      [rows[0]?.id, -12345n, "Entered twice"],
      [rows[1]?.id, -12345n, "Entered twice"],
    ]);
    const all = fromJson(
      p.FinanceResponseSchema,
      (await get("transactions")).json(),
    );
    expect(all.transactions).toHaveLength(5);
    expect(
      all.transactions.find((t) => t.id === rows[0]?.id)
        ?.reversedByTransactionId,
    ).toBe(reversals[0]?.id);
    // The pair adds up to nothing: only the third transaction still counts.
    expect(all.totals[0]?.expenses).toBe(12345n);
    const again = await post("transactions/reverse", {
      transactions: [
        { id: rows[0]?.id ?? "", version: (rows[0]?.version ?? 0) + 1 },
      ],
    });
    expect(again.json()).toMatchObject({ code: "ALREADY_REVERSED" });
    const ofReversal = await post("transactions/reverse", {
      transactions: [{ id: reversals[0]?.id ?? "", version: 1 }],
    });
    expect(ofReversal.json()).toMatchObject({ code: "IS_REVERSAL" });
    // Changing the category of one side moves its partner too.
    const original = all.transactions.find((t) => t.id === rows[0]?.id);
    if (!original) throw new Error("The original transaction is missing.");
    const moved = await inject({
      method: "PATCH",
      headers: { "content-type": "application/json" },
      url: `/api/v1/transactions/${rows[0]?.id}`,
      payload: JSON.stringify(
        toJson(
          p.TransactionSchema,
          create(p.TransactionSchema, {
            ...original,
            categoryId: builtin("dining"),
          }),
        ),
      ),
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const partner = fromJson(
      p.TransactionSchema,
      (await get(`transactions/${reversals[0]?.id}`)).json(),
    );
    expect(partner.categoryId).toBe(builtin("dining"));
    // People and tools can never enter a negative amount themselves.
    const negative = await post(
      "transactions",
      { ...transaction(), amount: { minorUnits: "-500", currencyCode: "EUR" } },
      { "idempotency-key": randomUUID() },
    );
    expect(negative.json()).toMatchObject({ code: "INVALID_AMOUNT" });
    const forged = await post(
      "transactions",
      { ...transaction(), reversesTransactionId: rows[2]?.id ?? "" },
      { "idempotency-key": randomUUID() },
    );
    expect(
      fromJson(p.TransactionSchema, forged.json()).reversesTransactionId,
    ).toBe("");
  });

  it("forecasts with a what-if, the year without it, and every what-if's effect", async () => {
    const plan = (name: string, minor: string) =>
      post("scenarios", {
        name,
        overrides: [
          {
            month: "2030-06",
            categoryId: builtin("travel"),
            amount: { minorUnits: minor, currencyCode: "EUR" },
            additional: true,
          },
        ],
      });
    const trip = fromJson(
      p.ScenarioSchema,
      (await plan("Trip", "90000")).json(),
    );
    await plan("Weekend", "10000");
    const forecast = fromJson(
      p.ReportResponseSchema,
      (await get(`reports/forecast?year=2030&scenarioId=${trip.id}`)).json(),
    );
    expect(forecast.baseline).toHaveLength(12);
    const without = forecast.baseline.reduce(
      (sum, r) => sum + r.netSavings,
      0n,
    );
    expect(forecast.totals?.netSavings).toBe(without - 90000n);
    expect(
      forecast.scenarioImpacts
        .map((impact) => impact.difference)
        .sort((a, b) => (a < b ? -1 : 1)),
    ).toEqual([-90000n, -10000n]);
    const plain = fromJson(
      p.ReportResponseSchema,
      (await get("reports/forecast?year=2030")).json(),
    );
    expect(plain.baseline).toHaveLength(0);
    expect(plain.scenarioImpacts).toHaveLength(2);
  });

  it("copies budgets for months and years and stores commitments and scenarios", async () => {
    const b = await post("budgets", {
      categoryId: builtin("groceries"),
      startMonth: "2026-01",
      endMonth: "2026-01",
      amount: { minorUnits: "1000", currencyCode: "EUR" },
    });
    expect(b.statusCode, b.body).toBe(201);
    expect(
      (
        await post("budgets/copy", {
          sourceMonth: "2026-01",
          targetMonths: ["2026-02"],
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await post("budgets/copy", { sourceYear: 2026, targetYear: 2027 }))
        .statusCode,
    ).toBe(200);
    const c = await post("recurring-commitments", {
      categoryId: builtin("salary"),
      description: "Recurring income",
      amount: { minorUnits: "2000", currencyCode: "EUR" },
      startMonth: "2026-01",
      intervalMonths: 1,
    });
    expect(c.statusCode, c.body).toBe(201);
    const scenario = await post("scenarios", {
      name: "Alternative",
      overrides: [
        {
          month: "2026-03",
          categoryId: builtin("groceries"),
          amount: { minorUnits: "500", currencyCode: "EUR" },
        },
      ],
    });
    expect(scenario.statusCode, scenario.body).toBe(201);
    const id = fromJson(p.ScenarioSchema, scenario.json()).id;
    const report = fromJson(
      p.ReportResponseSchema,
      (
        await get(
          `reports/forecast?year=2026&asOfDate=2026-02-01&scenarioId=${id}`,
        )
      ).json(),
    );
    expect(report.rows[2]?.income).toBe(2000n);
    expect(report.rows[2]?.expenses).toBe(500n);
  });
  it("previews and reapplies rules while protecting manual categories", async () => {
    const tx = await makeTransaction({ counterparty: "Example match" });
    const rule = await post("categorization-rules", {
      name: "Generic text rule",
      priority: 1,
      enabled: true,
      counterpartyContains: "match",
      categoryId: builtin("dining"),
    });
    expect(rule.statusCode, rule.body).toBe(201);
    expect(
      fromJson(
        p.RulePreviewResponseSchema,
        (
          await post("categorization-rules/preview", {
            transactionIds: [tx.id],
          })
        ).json(),
      ).matches,
    ).toHaveLength(0);
    const preview = await post("categorization-rules/preview", {
      transactionIds: [tx.id],
      overwriteManual: true,
    });
    expect(
      fromJson(p.RulePreviewResponseSchema, preview.json()).matches,
    ).toHaveLength(1);
    await post("categorization-rules/preview", {
      transactionIds: [tx.id],
      overwriteManual: true,
      apply: true,
    });
    expect(
      fromJson(p.TransactionSchema, (await get(`transactions/${tx.id}`)).json())
        .categoryId,
    ).toBe(builtin("dining"));
    await post("transactions/bulk", {
      transactionIds: [tx.id],
      categoryId: builtin("groceries"),
    });
    expect(
      fromJson(p.TransactionSchema, (await get(`transactions/${tx.id}`)).json())
        .categorizationSource,
    ).toBe(p.CategorizationSource.MANUAL);
  });
  it("exports CSV safely and JSON with standard protobuf strings", async () => {
    await makeTransaction({ counterparty: "=formula", note: 'quoted "text"' });
    const csv = await get("export?format=csv");
    expect(csv.body).toContain("'=formula");
    expect(csv.body).toContain('quoted ""text""');
    const json = await get("export?format=json");
    expect(json.body).toContain('"minorUnits":"12345"');
  });
  it.each(["en", "es", "pt-BR"])(
    "keeps language %s, theme and date format as personal preferences",
    async (language) => {
      const saved = await inject({
        method: "PATCH",
        headers: { "content-type": "application/json" },
        url: "/api/v1/preferences",
        payload: JSON.stringify({
          language,
          theme: "dark",
          dateFormat: "dd/MM/yyyy",
        }),
      });
      expect(saved.statusCode, saved.body).toBe(200);
      expect((await get("preferences")).json()).toEqual({
        language,
        theme: "dark",
        dateFormat: "dd/MM/yyyy",
      });
      expect(
        fromJson(p.SettingsSchema, (await get("settings")).json()).language,
      ).toBe(language);
      // Saving the account's settings never changes the person's language.
      const settings = fromJson(
        p.SettingsSchema,
        (await get("settings")).json(),
      );
      const other = language === "es" ? "en" : "es";
      const account = await inject({
        method: "PATCH",
        headers: { "content-type": "application/json" },
        url: "/api/v1/settings",
        payload: JSON.stringify(
          toJson(p.SettingsSchema, {
            ...settings,
            language: other,
            locale: "pt-br",
          }),
        ),
      });
      expect(account.statusCode, account.body).toBe(200);
      expect(account.json()).toMatchObject({ language, locale: "pt-BR" });
      expect((await get("preferences")).json()).toMatchObject({ language });
      for (const bad of [
        { theme: "purple" },
        { dateFormat: "yy" },
        { language: "fr" },
      ])
        expect(
          (
            await inject({
              method: "PATCH",
              headers: { "content-type": "application/json" },
              url: "/api/v1/preferences",
              payload: JSON.stringify(bad),
            })
          ).statusCode,
        ).toBe(400);
    },
  );
});
describe("atomic CSV import", () => {
  const csv = (content: string, extra: JsonObject = {}): JsonObject => ({
    filename: "generic.csv",
    source: "generic",
    contentBase64: Buffer.from(content).toString("base64"),
    columns: { date: "date", amount: "amount", counterparty: "description" },
    dateFormat: "yyyy-MM-dd",
    decimalSeparator: ".",
    defaultCurrency: "EUR",
    ...extra,
  });
  it("detects delimiter and headers before mapping", async () => {
    const response = await post(
      "imports",
      csv("date;amount;description\n2026-01-01;-1;Generic", { columns: {} }),
    );
    expect(response.statusCode, response.body).toBe(201);
    const preview = fromJson(p.ImportResponseSchema, response.json());
    expect(preview.delimiter).toBe(";");
    expect(preview.headers).toEqual(["date", "amount", "description"]);
    expect(preview.rows).toHaveLength(0);
  });
  it("imports once, detects repeats and reports duplicates", async () => {
    const request = csv(
      "date,amount,description\n2026-01-01,-12.34,Generic\n2026-01-01,-12.34,Generic",
    );
    const preview = fromJson(
      p.ImportResponseSchema,
      (await post("imports", request)).json(),
    );
    expect(preview.duplicates).toBe(1);
    const first = await post(`imports/${preview.id}/confirm`, {});
    expect(first.statusCode, first.body).toBe(200);
    expect(fromJson(p.ImportResponseSchema, first.json()).imported).toBe(1);
    expect((await post(`imports/${preview.id}/confirm`, {})).body).toBe(
      first.body,
    );
    const second = fromJson(
      p.ImportResponseSchema,
      (await post("imports", request)).json(),
    );
    expect(second.duplicates).toBe(2);
    expect((await get(`imports/${preview.id}`)).statusCode).toBe(200);
  });
  it("rejects all rows atomically if one row is invalid", async () => {
    const preview = fromJson(
      p.ImportResponseSchema,
      (
        await post(
          "imports",
          csv(
            "date,amount,description\n2026-01-01,-12.34,Generic\ninvalid,-4,Bad",
          ),
        )
      ).json(),
    );
    expect(preview.rows[1]?.errors).toContain("INVALID_DATE");
    expect((await post(`imports/${preview.id}/confirm`, {})).statusCode).toBe(
      422,
    );
    expect(
      fromJson(p.FinanceResponseSchema, (await get("transactions")).json())
        .transactions,
    ).toHaveLength(0);
    expect((await get(`imports/${preview.id}/errors`)).body).toContain(
      "INVALID_DATE",
    );
  });
  it("rolls back confirmation when a category was archived after preview", async () => {
    const preview = fromJson(
      p.ImportResponseSchema,
      (
        await post(
          "imports",
          csv(
            "date,amount,description\n2026-01-01,12.34,Generic\n2026-01-02,-4,Generic",
          ),
        )
      ).json(),
    );
    await updateCategory(builtin("other-expenses"), { archived: true });
    expect((await post(`imports/${preview.id}/confirm`, {})).statusCode).toBe(
      400,
    );
    expect(
      fromJson(p.FinanceResponseSchema, (await get("transactions")).json())
        .transactions,
    ).toHaveLength(0);
  });
  it("normalizes European decimal and date formats", async () => {
    const response = await post(
      "imports",
      csv("date;amount;description\n31/01/2026;-1.234,56;Generic", {
        dateFormat: "dd/MM/yyyy",
        decimalSeparator: ",",
      }),
    );
    const preview = fromJson(p.ImportResponseSchema, response.json());
    expect(preview.rows[0]?.transaction?.amount?.minorUnits).toBe(123456n);
    expect(preview.rows[0]?.transaction?.date?.month).toBe(1);
  });
});

it("returns a retryable error when SQLite is locked by another writer", async () => {
  const { default: Database } = await import("better-sqlite3");
  const writer = new Database(join(directory, "test.db"));
  sqliteOf(context).pragma("busy_timeout = 1");
  writer.exec("BEGIN IMMEDIATE");
  try {
    const response = await post("transactions", transaction());
    expect(response.statusCode, response.body).toBe(503);
    expect(response.body).toContain("DATABASE_BUSY");
  } finally {
    writer.exec("ROLLBACK");
    writer.close();
  }
});
it("rejects malformed CSV without exposing parser internals", async () => {
  const response = await post("imports", {
    source: "generic",
    contentBase64: Buffer.from('date,amount\n"unterminated,1').toString(
      "base64",
    ),
  });
  expect(response.statusCode).toBe(400);
  expect(response.body).toContain("INVALID_FILE");
});
it("keeps native money when editing notes and ignores legacy conversion input", async () => {
  const saved = await makeTransaction({
    amount: { minorUnits: "1000", currencyCode: "USD" },
    exchangeRate: "0.9",
  });
  const response = await inject({
    method: "PATCH",
    url: `/api/v1/transactions/${saved.id}`,
    headers: { "content-type": "application/json" },
    payload: toJsonString(p.TransactionSchema, {
      ...saved,
      note: "Updated note",
      exchangeRate: "0.5",
    }),
  });
  expect(response.statusCode, response.body).toBe(200);
  const updated = fromJson(p.TransactionSchema, response.json());
  expect(updated.amount).toEqual(saved.amount);
  expect(updated.baseAmount).toBeUndefined();
  expect(updated.exchangeRate).toBe("");
});

it("keeps budgets, forecasts, scenarios and budget copies isolated by currency", async () => {
  await makeTransaction({
    amount: { minorUnits: "1000", currencyCode: "EUR" },
  });
  await makeTransaction({ amount: { minorUnits: "700", currencyCode: "USD" } });
  for (const [currencyCode, minorUnits] of [
    ["EUR", "2000"],
    ["USD", "900"],
  ]) {
    const response = await inject({
      method: "PUT",
      url: "/api/v1/budgets/2026/01",
      payload: {
        categoryId: builtin("groceries"),
        amount: { minorUnits, currencyCode },
      },
    });
    expect(response.statusCode, response.body).toBe(200);
  }
  const commitment = await post("recurring-commitments", {
    categoryId: builtin("groceries"),
    description: "Native USD subscription",
    amount: { minorUnits: "200", currencyCode: "USD" },
    startMonth: "2026-01",
    intervalMonths: 1,
    contributesToBudget: true,
  });
  expect(commitment.statusCode, commitment.body).toBe(201);
  const scenario = await post("scenarios", {
    name: "Native USD override",
    overrides: [
      {
        month: "2026-01",
        categoryId: builtin("groceries"),
        amount: { minorUnits: "1500", currencyCode: "USD" },
      },
    ],
  });
  expect(scenario.statusCode, scenario.body).toBe(201);
  const scenarioId = fromJson(p.ScenarioSchema, scenario.json()).id;
  const eur = fromJson(
    p.ReportResponseSchema,
    (await get("reports/categories?year=2026&month=1&currencyCode=EUR")).json(),
  );
  const usd = fromJson(
    p.ReportResponseSchema,
    (await get("reports/categories?year=2026&month=1&currencyCode=USD")).json(),
  );
  expect(
    eur.rows.find((row) => row.key === builtin("groceries")),
  ).toMatchObject({
    expenses: 1000n,
    budget: 2000n,
    variance: 1000n,
  });
  expect(
    usd.rows.find((row) => row.key === builtin("groceries")),
  ).toMatchObject({
    expenses: 700n,
    budget: 1100n,
    variance: 400n,
  });
  for (const [currency, expected] of [
    ["EUR", 2000n],
    ["USD", 1500n],
  ] as const) {
    const report = fromJson(
      p.ReportResponseSchema,
      (
        await get(
          `reports/forecast?year=2026&currencyCode=${currency}&asOfDate=2026-01-01&scenarioId=${scenarioId}`,
        )
      ).json(),
    );
    expect(report.rows[0]?.expenses).toBe(expected);
  }
  expect(
    (
      await post("budgets/copy", {
        sourceMonth: "2026-01",
        targetMonths: ["2026-02"],
      })
    ).statusCode,
  ).toBe(200);
  const copied = fromJson(
    p.FinanceResponseSchema,
    (await get("budgets")).json(),
  ).budgets.filter((b) => b.startMonth === "2026-02");
  expect(copied).toHaveLength(2);
  expect(copied.map((b) => b.amount?.currencyCode).sort()).toEqual([
    "EUR",
    "USD",
  ]);
  expect((await get("reports/monthly?currencyCode=XYZ")).statusCode).toBe(400);
});

it("imports and exports records in the profile currency without conversion fields or rates", async () => {
  const preview = await post("imports", {
    source: "native-currencies",
    filename: "native.csv",
    dateFormat: "yyyy-MM-dd",
    decimalSeparator: ".",
    defaultCurrency: "EUR",
    columns: { date: "date", amount: "amount" },
    contentBase64: Buffer.from(
      "date,amount\n2026-01-01,-12.34\n2026-01-02,-123\n2026-01-03,-1.23",
    ).toString("base64"),
  });
  const imported = fromJson(p.ImportResponseSchema, preview.json());
  expect(imported.rows.every((row) => row.errors.length === 0)).toBe(true);
  expect((await post(`imports/${imported.id}/confirm`, {})).statusCode).toBe(
    200,
  );
  const exported = fromJson(
    p.FinanceResponseSchema,
    (await get("export?format=json")).json(),
  );
  expect(
    exported.transactions.map((t) => [
      t.amount?.currencyCode,
      t.amount?.minorUnits,
    ]),
  ).toEqual(
    expect.arrayContaining([
      ["EUR", 1234n],
      ["EUR", 12300n],
      ["EUR", 123n],
    ]),
  );
  const csv = (await get("export?format=csv")).body;
  expect(csv).toContain('"1.23","EUR"');
  expect(csv).not.toMatch(/baseAmount|baseCurrency|exchangeRate/);
  const json = (await get("export?format=json")).body;
  expect(json).not.toMatch(/baseAmount|baseCurrency|exchangeRate/);
});
