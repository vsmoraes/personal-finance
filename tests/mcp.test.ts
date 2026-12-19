import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../apps/api/src/app.js";

const origin = "http://localhost:8080";
const clientId = "test-web-client.apps.googleusercontent.com";
const redirectUri = "https://assistant.example/oauth/callback";
let context: Awaited<ReturnType<typeof buildApp>>;
let directory: string;
let sessionCookie = "";
let accountId = "";

/** Web API calls work in the signed-in person's personal account. */
async function inject(options: InjectOptions) {
  const url = typeof options.url === "string" ? options.url : "";
  return context.app.inject(
    url.startsWith("/api/v1/") && accountId
      ? {
          ...options,
          headers: { "x-account-id": accountId, ...options.headers },
        }
      : options,
  );
}
const form = (values: Record<string, string>) =>
  new URLSearchParams(values).toString();
const formHeaders = { "content-type": "application/x-www-form-urlencoded" };

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "finance-mcp-"));
  context = await buildApp({
    database: join(directory, "test.db"),
    webRoot: join(directory, "missing"),
    origin,
    clientId,
    verifyGoogle: () =>
      Promise.resolve({
        sub: "mcp-user",
        aud: clientId,
        iss: "https://accounts.google.com",
        exp: Math.floor(Date.now() / 1000) + 3600,
        name: "Voice Tester",
      }),
  });
  const csrf = await inject({ url: "/api/v1/auth/csrf" });
  const login = await inject({
    method: "POST",
    url: "/api/v1/auth/google",
    headers: {
      origin,
      cookie: String(csrf.headers["set-cookie"]).split(";")[0] ?? "",
      "x-csrf-token": (JSON.parse(csrf.body) as { csrfToken: string })
        .csrfToken,
    },
    payload: { credential: "test" },
  });
  sessionCookie = String(login.headers["set-cookie"]).split(";")[0] ?? "";
  const accounts = await inject({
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

/** Registers a client and walks the browser consent flow; returns tokens. */
async function connect(options: {
  allowWrite: boolean;
  confidential?: boolean;
  /** The account to choose on the consent screen; personal by default. */
  account?: string;
  /** Sends `account` even though the screen does not offer it. */
  forge?: boolean;
}) {
  const registered = await inject({
    method: "POST",
    url: "/oauth/register",
    payload: {
      client_name: "Test Assistant",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: options.confidential
        ? "client_secret_post"
        : "none",
    },
  });
  expect(registered.statusCode, registered.body).toBe(201);
  const client = JSON.parse(registered.body) as {
    client_id: string;
    client_secret?: string;
  };
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: redirectUri,
    state: "xyz",
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: "finance:read finance:write",
    resource: `${origin}/mcp`,
  });
  const signedOut = await inject({ url: `/oauth/authorize?${query}` });
  expect(signedOut.statusCode).toBe(302);
  expect(signedOut.headers.location).toBe(
    `/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`,
  );
  const consent = await inject({
    url: `/oauth/authorize?${query}`,
    headers: { cookie: sessionCookie },
  });
  expect(consent.statusCode, consent.body).toBe(200);
  expect(consent.body).toContain("Test Assistant");
  expect(consent.body).toContain("Make changes");
  expect(String(consent.headers["content-security-policy"])).toContain(
    "form-action 'self' https://assistant.example",
  );
  const nonce = /name="consent" value="([^"]+)"/.exec(consent.body)?.[1] ?? "";
  expect(consent.body).toContain("Which account can it use?");
  const account =
    options.account ??
    /name="account_id" value="([^"]+)" checked/.exec(consent.body)?.[1] ??
    "";
  if (!options.forge) expect(consent.body).toContain(`value="${account}"`);
  const consentCookie =
    String(consent.headers["set-cookie"]).split(";")[0] ?? "";
  const approved = await inject({
    method: "POST",
    url: "/oauth/authorize",
    headers: {
      ...formHeaders,
      origin,
      cookie: `${sessionCookie}; ${consentCookie}`,
    },
    payload: form({
      ...Object.fromEntries(query.entries()),
      consent: nonce,
      account_id: account,
      decision: "approve",
      ...(options.allowWrite ? { allow_write: "1" } : {}),
    }),
  });
  if (options.forge) {
    expect(approved.statusCode).toBe(400);
    expect(approved.body).toContain("Choose one of your accounts");
    throw new Error("CONSENT_REFUSED");
  }
  expect(approved.statusCode, approved.body).toBe(303);
  const location = new URL(String(approved.headers.location));
  expect(location.origin + location.pathname).toBe(redirectUri);
  expect(location.searchParams.get("state")).toBe("xyz");
  expect(location.searchParams.get("iss")).toBe(origin);
  const code = location.searchParams.get("code") ?? "";
  const exchange = (verifierValue: string) =>
    inject({
      method: "POST",
      url: "/oauth/token",
      headers: formHeaders,
      payload: form({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: verifierValue,
        client_id: client.client_id,
        resource: `${origin}/mcp`,
        ...(client.client_secret
          ? { client_secret: client.client_secret }
          : {}),
      }),
    });
  const tokens = await exchange(verifier);
  expect(tokens.statusCode, tokens.body).toBe(200);
  expect(tokens.headers["cache-control"]).toBe("no-store");
  // A code works once.
  expect((await exchange(verifier)).statusCode).toBe(400);
  return {
    client,
    ...(JSON.parse(tokens.body) as {
      access_token: string;
      refresh_token: string;
      scope: string;
    }),
  };
}

let rpcId = 0;
async function rpc(token: string, method: string, params: unknown = {}) {
  const response = await inject({
    method: "POST",
    url: "/mcp",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    payload: { jsonrpc: "2.0", id: ++rpcId, method, params },
  });
  return {
    status: response.statusCode,
    body: JSON.parse(response.body || "null") as Record<string, unknown> & {
      result?: Record<string, unknown>;
      error?: unknown;
    },
  };
}
async function call(
  token: string,
  name: string,
  args: Record<string, unknown> = {},
) {
  const response = await rpc(token, "tools/call", { name, arguments: args });
  expect(response.status).toBe(200);
  return response.body.result as {
    content: { type: string; text: string }[];
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
}

describe("assistant connectors", () => {
  it("publishes discovery metadata and challenges unauthenticated MCP calls", async () => {
    const resource = JSON.parse(
      (await inject({ url: "/.well-known/oauth-protected-resource/mcp" })).body,
    ) as Record<string, unknown>;
    expect(resource).toMatchObject({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
    });
    const server = JSON.parse(
      (await inject({ url: "/.well-known/oauth-authorization-server" })).body,
    ) as Record<string, unknown>;
    expect(server).toMatchObject({
      issuer: origin,
      code_challenge_methods_supported: ["S256"],
      registration_endpoint: `${origin}/oauth/register`,
    });
    const unauthenticated = await inject({
      method: "POST",
      url: "/mcp",
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.headers["www-authenticate"]).toContain(
      `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    );
    expect((await inject({ url: "/mcp" })).statusCode).toBe(405);
  });

  it("rejects unsafe registrations and authorization requests", async () => {
    const bad = await inject({
      method: "POST",
      url: "/oauth/register",
      payload: { client_name: "x", redirect_uris: ["http://evil.example/cb"] },
    });
    expect(bad.statusCode).toBe(400);
    const registered = JSON.parse(
      (
        await inject({
          method: "POST",
          url: "/oauth/register",
          payload: {
            client_name: "x",
            redirect_uris: [redirectUri],
            token_endpoint_auth_method: "none",
          },
        })
      ).body,
    ) as { client_id: string };
    const withoutPkce = await inject({
      url: `/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: registered.client_id, redirect_uri: redirectUri, state: "s" })}`,
      headers: { cookie: sessionCookie },
    });
    expect(withoutPkce.statusCode).toBe(302);
    expect(String(withoutPkce.headers.location)).toContain(
      "error=invalid_request",
    );
    const wrongRedirect = await inject({
      url: `/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: registered.client_id, redirect_uri: "https://elsewhere.example/cb" })}`,
      headers: { cookie: sessionCookie },
    });
    expect(wrongRedirect.statusCode).toBe(400);
    const forged = await inject({
      method: "POST",
      url: "/oauth/authorize",
      headers: { ...formHeaders, origin, cookie: sessionCookie },
      payload: form({ client_id: registered.client_id, decision: "approve" }),
    });
    expect(forged.statusCode).toBe(400);
    expect(forged.body).toContain("expired");
  });

  it("adds, finds, summarises and deletes transactions through MCP tools", async () => {
    const { access_token: token, scope } = await connect({ allowWrite: true });
    expect(scope).toBe("finance:read finance:write");
    const initialized = await rpc(token, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(initialized.status).toBe(200);
    const tools = (
      (await rpc(token, "tools/list")).body.result as {
        tools: { name: string }[];
      }
    ).tools.map((tool) => tool.name);
    expect(tools.sort()).toEqual([
      "add_transaction",
      "apply_rules",
      "confirm_import",
      "copy_budgets",
      "delete_budget",
      "delete_category",
      "delete_plan",
      "delete_recurring_commitment",
      "delete_rule",
      "get_budget_status",
      "get_forecast",
      "get_summary",
      "get_year_report",
      "list_budgets",
      "list_categories",
      "list_plans",
      "list_recurring_commitments",
      "list_rules",
      "move_budget",
      "preview_import",
      "preview_rules",
      "recategorize_transactions",
      "reverse_transaction",
      "save_category",
      "save_plan",
      "save_recurring_commitment",
      "save_rule",
      "search_transactions",
      "set_budget",
      "update_transaction",
    ]);
    const categories = await call(token, "list_categories");
    expect(categories.content[0]?.text).toMatch(/Groceries \(expense/);
    const added = await call(token, "add_transaction", {
      amount: 12,
      category: "groceries",
      merchant: "Mercadona",
      date: "2026-03-14",
    });
    expect(added.isError).toBeFalsy();
    expect(added.content[0]?.text).toContain(
      "Added expense of €12.00 at Mercadona in Groceries on 2026-03-14",
    );
    const id = (added.structuredContent?.["transaction"] as { id: string }).id;
    const salary = await call(token, "add_transaction", {
      amount: 3200,
      category: "Salary",
      date: "2026-03-01",
      idempotency_key: "salary-march-2026",
    });
    expect(salary.content[0]?.text).toContain("Added income of €3,200.00");
    // A retry with the same key does not create a second transaction.
    await call(token, "add_transaction", {
      amount: 3200,
      category: "Salary",
      date: "2026-03-01",
      idempotency_key: "salary-march-2026",
    });
    const found = await call(token, "search_transactions", {
      start_date: "2026-03-01",
      end_date: "2026-03-31",
    });
    expect(found.content[0]?.text).toContain("2 matching transactions");
    expect(found.content[1]?.text ?? found.content[0]?.text).toContain(
      "income €3,200.00, expenses €12.00",
    );
    const summary = await call(token, "get_summary", {
      year: 2026,
      month: 3,
    });
    expect(summary.content[0]?.text).toContain(
      "March 2026: income €3,200.00, expenses €12.00, net savings €3,188.00",
    );
    expect(summary.content[0]?.text).toContain("Groceries €12.00");
    const budgets = await call(token, "get_budget_status", {
      year: 2026,
      month: 3,
    });
    expect(budgets.content[0]?.text).toContain("No budgets are set");
    const unknown = await call(token, "add_transaction", {
      amount: 5,
      category: "Spaceships",
    });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0]?.text).toContain("list_categories");
    const reversed = await call(token, "reverse_transaction", { id });
    expect(reversed.content[0]?.text).toMatch(
      /Reversed €12\.00 on .*: added -€12\.00/,
    );
    // Transactions created by the assistant are attributed to the person who approved it.
    const listed = await inject({
      url: "/api/v1/transactions",
      headers: { cookie: sessionCookie },
    });
    expect(listed.body).toContain("Voice Tester");
  });

  it("tells read-only connections how to get write access, and writes nothing", async () => {
    const { access_token: token, scope } = await connect({
      allowWrite: false,
    });
    expect(scope).toBe("finance:read");
    for (const [name, args] of [
      ["add_transaction", { amount: 1 }],
      ["reverse_transaction", { id: "anything" }],
    ] as const) {
      const attempt = await call(token, name, args);
      expect(attempt.isError).toBe(true);
      expect(attempt.content[0]?.text).toMatch(/can only read/);
      expect(attempt.content[0]?.text).toMatch(/Make changes/);
    }
    const listed = await inject({
      url: "/api/v1/transactions",
      headers: { cookie: sessionCookie },
    });
    expect(listed.body).not.toContain("Voice Tester");
  });

  it("answers every input slip with a sentence, never a protocol error", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    const refused: [string, Record<string, unknown>, RegExp][] = [
      ["add_transaction", { amount: 12, currency: "XYZ" }, /not a currency/],
      ["add_transaction", { amount: 12, currency: "$" }, /several currencies/],
      ["add_transaction", {}, /amount is required/],
      ["add_transaction", { amount: -5 }, /more than zero/],
      ["add_transaction", { amount: 0 }, /more than zero/],
      ["add_transaction", { amount: 12.555 }, /at most 2 decimal places/],
      [
        "add_transaction",
        { amount: 10, currency: "BRL" },
        /records everything in EUR/,
      ],
      [
        "add_transaction",
        { amount: 10, currency: "reais" },
        /Ask the user for the amount in EUR/,
      ],
      ["add_transaction", { amount: 10, currency: "usd" }, /does not convert/],
      ["add_transaction", { amount: 1e21 }, /too large/],
      ["add_transaction", { amount: 12, date: "13/12/2026" }, /YYYY-MM-DD/],
      [
        "add_transaction",
        { amount: 12, date: "2026-02-30" },
        /real calendar day/,
      ],
      ["add_transaction", { amount: 12, category: "nope" }, /list_categories/],
      [
        "add_transaction",
        { amount: 12, type: "income", category: "Groceries" },
        /expense category/,
      ],
      ["add_transaction", { amount: 12, type: "weird" }, /income" or "expense/],
      ["add_transaction", { amount: 1, merchant: "x".repeat(300) }, /too long/],
      ["reverse_transaction", { id: "missing" }, /Nothing was changed/],
      ["reverse_transaction", {}, /Give the ID/],
      ["add_transaction", { amount: -12 }, /reverse_transaction/],
      ["search_transactions", { start_date: "2026-13-01" }, /calendar day/],
      [
        "search_transactions",
        { start_date: "2026-12-10", end_date: "2026-12-01" },
        /Swap them/,
      ],
      ["search_transactions", { min_amount: 9, max_amount: 1 }, /Swap them/],
      ["get_summary", { month: 13 }, /month must be/],
      ["get_budget_status", { year: 1800 }, /year must be/],
    ];
    for (const [name, args, message] of refused) {
      const response = await call(token, name, args);
      const text = response.content[0]?.text ?? "";
      expect(response.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
      expect(text, `${name} ${JSON.stringify(args)}`).toMatch(message);
      expect(text).not.toMatch(/MCP error|-32602|validation|[A-Z]+_[A-Z]+/);
      if (name === "add_transaction") expect(text).toMatch(/Nothing was saved/);
    }
    const listed = await inject({
      url: "/api/v1/transactions",
      headers: { cookie: sessionCookie },
    });
    expect(listed.body).not.toContain("Voice Tester");
  });

  it("accepts the loose values a voice request produces", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    const accepted: [Record<string, unknown>, RegExp][] = [
      [{ amount: "12,50", currency: "eur" }, /€12\.50/],
      [{ amount: 12, currency: "€" }, /€12\.00/],
      [{ amount: "€8" }, /€8\.00/],
      [{ amount: 9, currency: "EUR" }, /€9\.00/],
      [{ amount: 7, currency: "euros" }, /€7\.00/],
      [{ amount: 3, type: "spending", category: "groceries" }, /Groceries/],
      [{ amount: 4, include_in_budget: "no" }, /Added expense/],
    ];
    for (const [args, message] of accepted) {
      const response = await call(token, "add_transaction", args);
      expect(response.isError, JSON.stringify(args)).toBeFalsy();
      expect(response.content[0]?.text).toMatch(message);
    }
    const yesterday = await call(token, "add_transaction", {
      amount: 2,
      date: "yesterday",
    });
    expect(yesterday.isError).toBeFalsy();
    expect(yesterday.structuredContent?.["transaction"]).toMatchObject({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown,
    });
    const retried = await call(token, "add_transaction", {
      amount: 5,
      idempotency_key: "short",
    });
    const again = await call(token, "add_transaction", {
      amount: 5,
      idempotency_key: "short",
    });
    expect(again.structuredContent).toEqual(retried.structuredContent);
  });

  it("filters searches by amount in the user's currency", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    await call(token, "add_transaction", { amount: 60, merchant: "Big shop" });
    await call(token, "add_transaction", { amount: 5, merchant: "Coffee" });
    const euros = await call(token, "search_transactions", { min_amount: 50 });
    expect(euros.isError).toBeFalsy();
    expect(euros.structuredContent?.["matched"]).toBe(1);
    expect(euros.content[0]?.text).toContain("Big shop");
    const text = await call(token, "search_transactions", { min_amount: "50" });
    expect(text.structuredContent?.["matched"]).toBe(1);
    const capped = await call(token, "search_transactions", { limit: 500 });
    expect(capped.isError).toBeFalsy();
  });

  it("edits transactions and moves them between categories", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    const first = await call(token, "add_transaction", {
      amount: 12,
      category: "groceries",
      merchant: "Mercadona",
      date: "2026-03-14",
    });
    const id = (first.structuredContent?.["transaction"] as { id: string }).id;
    const updated = await call(token, "update_transaction", {
      id,
      category: "Dining",
      note: "Lunch",
    });
    expect(updated.isError, updated.content[0]?.text).toBeFalsy();
    expect(updated.content[0]?.text).toMatch(/category Groceries → Dining/);
    // A ledger: the amount is permanent, so the tool has no way to change it.
    const amount = await call(token, "update_transaction", { id, amount: 15 });
    expect(
      (amount.structuredContent?.["transaction"] as { amount: string }).amount,
    ).toBe("€12.00");
    const kind = await call(token, "update_transaction", {
      id,
      category: "Salary",
    });
    expect(kind.content[0]?.text).toMatch(/same kind/);
    const second = await call(token, "add_transaction", { amount: 3 });
    const otherId = (
      second.structuredContent?.["transaction"] as { id: string }
    ).id;
    const moved = await call(token, "recategorize_transactions", {
      ids: [id, otherId],
      category: "Dining",
    });
    expect(moved.isError, moved.content[0]?.text).toBeFalsy();
    const found = await call(token, "search_transactions", {
      category: "dining",
    });
    expect(found.structuredContent?.["matched"]).toBe(2);
    expect(
      (await call(token, "update_transaction", { id: "missing", note: "x" }))
        .content[0]?.text,
    ).toMatch(/Call search_transactions/);
  });

  it("creates, changes and archives categories", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    const created = await call(token, "save_category", {
      name: "Board games",
      type: "expense",
      default_monthly_budget: 60,
    });
    expect(created.isError, created.content[0]?.text).toBeFalsy();
    expect(created.content[0]?.text).toMatch(
      /Created expense category Board games/,
    );
    expect(
      (
        await call(token, "save_category", {
          name: "board games",
          type: "expense",
        })
      ).content[0]?.text,
    ).toMatch(/already exists/);
    const renamed = await call(token, "save_category", {
      category: "Board games",
      name: "Tabletop",
      default_monthly_budget: "none",
    });
    expect(renamed.content[0]?.text).toMatch(/Updated .*Tabletop/);
    expect(renamed.content[0]?.text).not.toMatch(/default budget/);
    const added = await call(token, "add_transaction", {
      amount: 20,
      category: "tabletop",
    });
    expect(added.isError).toBeFalsy();
    const archived = await call(token, "delete_category", {
      category: "Tabletop",
    });
    expect(archived.content[0]?.text).toMatch(/Archived/);
    expect(
      (
        await call(token, "add_transaction", {
          amount: 1,
          category: "Tabletop",
        })
      ).content[0]?.text,
    ).toMatch(/archived/);
    const listed = await call(token, "list_categories", {
      include_archived: true,
    });
    expect(listed.content[0]?.text).toMatch(/Tabletop \(expense, archived/);
    const restored = await call(token, "save_category", {
      category: "Tabletop",
      archived: false,
    });
    expect(restored.content[0]?.text).not.toMatch(/archived/);
  });

  it("sets, lists, copies and deletes budgets", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    const ongoing = await call(token, "set_budget", {
      category: "Groceries",
      amount: 400,
      start_month: "2026-01",
    });
    expect(ongoing.isError, ongoing.content[0]?.text).toBeFalsy();
    expect(ongoing.content[0]?.text).toMatch(
      /Set the Groceries budget to €400\.00 a month from January 2026 on/,
    );
    const single = await call(token, "set_budget", {
      category: "groceries",
      amount: 550,
      start_month: "2026-12",
      end_month: "2026-12",
    });
    expect(single.content[0]?.text).toMatch(/for December 2026 only/);
    const changed = await call(token, "set_budget", {
      category: "Groceries",
      amount: 420,
      start_month: "2026-01",
    });
    expect(changed.content[0]?.text).toMatch(/Changed .* €420\.00/);
    const status = await call(token, "get_budget_status", {
      year: 2026,
      month: 12,
    });
    expect(status.content[0]?.text).toMatch(/Groceries: .* of €550\.00/);
    await call(token, "copy_budgets", {
      from_month: "2026-12",
      to_months: ["2027-01"],
    });
    const listed = await call(token, "list_budgets", { category: "groceries" });
    const budgets = listed.structuredContent?.["budgets"] as {
      id: string;
      startMonth: string;
      amount: string;
    }[];
    expect(budgets.map((b) => [b.startMonth, b.amount])).toEqual([
      ["2026-01", "€420.00"],
      ["2026-12", "€550.00"],
      ["2027-01", "€550.00"],
    ]);
    const december = budgets.find((b) => b.startMonth === "2026-12");
    const removed = await call(token, "delete_budget", { id: december?.id });
    expect(removed.content[0]?.text).toMatch(/Deleted the Groceries budget/);
    await call(token, "save_category", {
      name: "Gifts received",
      type: "income",
      budgeted: false,
    });
    expect(
      (
        await call(token, "set_budget", {
          category: "Gifts received",
          amount: 1,
        })
      ).content[0]?.text,
    ).toMatch(/not set up for budgets/);
    expect(
      (
        await call(token, "set_budget", {
          category: "Groceries",
          amount: 1,
          start_month: "2026-05",
          end_month: "2026-02",
        })
      ).content[0]?.text,
    ).toMatch(/before the start month/);
  });

  it("moves budget between categories for one month only", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    await call(token, "set_budget", {
      category: "Groceries",
      amount: 500,
      start_month: "2026-01",
    });
    await call(token, "set_budget", {
      category: "Dining",
      amount: 200,
      start_month: "2026-03",
    });
    const moved = await call(token, "move_budget", {
      from_category: "groceries",
      to_category: "Dining",
      amount: 80,
      month: "2026-03",
    });
    expect(moved.isError, moved.content[0]?.text).toBeFalsy();
    expect(moved.content[0]?.text).toMatch(
      /Moved €80\.00 from Groceries to Dining for March 2026\. Groceries is now €420\.00 and Dining €280\.00/,
    );
    const listed = (await call(token, "list_budgets")).structuredContent?.[
      "budgets"
    ] as {
      category: string;
      startMonth: string;
      endMonth: string | null;
      amount: string;
    }[];
    // March changes alone; Dining's ongoing budget now starts in April.
    expect(
      listed.map((b) => [b.category, b.startMonth, b.endMonth, b.amount]),
    ).toEqual([
      ["Dining", "2026-03", "2026-03", "€280.00"],
      ["Dining", "2026-04", null, "€200.00"],
      ["Groceries", "2026-01", null, "€500.00"],
      ["Groceries", "2026-03", "2026-03", "€420.00"],
    ]);
    const tooMuch = await call(token, "move_budget", {
      from_category: "Groceries",
      to_category: "Dining",
      amount: 5000,
      month: "2026-03",
    });
    expect(tooMuch.content[0]?.text).toMatch(/below zero/);
    expect(tooMuch.content[0]?.text).toMatch(/Nothing was changed/);
    const same = await call(token, "move_budget", {
      from_category: "Dining",
      to_category: "dining",
      amount: 1,
    });
    expect(same.content[0]?.text).toMatch(/two different categories/);
  });

  it("reverses several transactions together and never deletes them", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    const ids: string[] = [];
    for (const amount of [10, 20, 30]) {
      const added = await call(token, "add_transaction", {
        amount,
        category: "Groceries",
        date: "2026-02-03",
      });
      ids.push((added.structuredContent?.["transaction"] as { id: string }).id);
    }
    const reversed = await call(token, "reverse_transaction", {
      ids: ids.slice(0, 2),
      note: "Duplicate import",
    });
    expect(reversed.isError, reversed.content[0]?.text).toBeFalsy();
    expect(reversed.content[0]?.text).toBe(
      "Reversed 2 transactions; each now has a matching negative entry.",
    );
    const left = await call(token, "search_transactions", {
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(left.structuredContent?.["matched"]).toBe(5);
    expect(left.content[0]?.text).toMatch(/expenses €30\.00/);
    const again = await call(token, "reverse_transaction", { id: ids[0] });
    expect(again.content[0]?.text).toMatch(/already reversed/);
    const reversal = (
      reversed.structuredContent?.["reversals"] as { id: string }[]
    )[0]?.id;
    expect(
      (await call(token, "reverse_transaction", { id: reversal })).content[0]
        ?.text,
    ).toMatch(/itself a reversal/);
  });

  it("reports the pace of this month's spending and each plan's effect", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    const today = new Date().toISOString().slice(0, 10);
    await call(token, "set_budget", {
      category: "Groceries",
      amount: 300,
      start_month: today.slice(0, 7),
    });
    await call(token, "add_transaction", {
      amount: 90,
      category: "Groceries",
      date: today,
    });
    const status = await call(token, "get_budget_status", {});
    expect(status.isError, status.content[0]?.text).toBeFalsy();
    expect(status.content[0]?.text).toMatch(
      /€90\.00 spent against an even pace/,
    );
    expect(status.structuredContent?.["pace"]).toMatchObject({
      spentSoFar: "€90.00",
    });
    await call(token, "save_plan", {
      name: "Bike",
      changes: [
        {
          month: `${Number(today.slice(0, 4)) + 1}-05`,
          category: "Transportation",
          amount: 700,
          extra: true,
        },
      ],
    });
    const forecast = await call(token, "get_forecast", {
      year: Number(today.slice(0, 4)) + 1,
      plan: "Bike",
    });
    expect(forecast.content[0]?.text).toMatch(/Without the plan: net savings/);
    expect(forecast.content[0]?.text).toMatch(/What-if plans: Bike −€700\.00/);
    expect(forecast.structuredContent?.["plans"]).toEqual([
      expect.objectContaining({ plan: "Bike", change: "−€700.00" }),
    ]);
  });

  it("manages recurring commitments and what-if plans, and forecasts with them", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    const rent = await call(token, "save_recurring_commitment", {
      description: "Rent",
      category: "Housing",
      amount: 900,
      start_month: "2026-01",
    });
    expect(rent.isError, rent.content[0]?.text).toBeFalsy();
    const rentId = (rent.structuredContent?.["commitment"] as { id: string })
      .id;
    const yearly = await call(token, "save_recurring_commitment", {
      id: rentId,
      amount: 950,
      every_months: 12,
    });
    expect(yearly.content[0]?.text).toMatch(/€950\.00 every year/);
    expect(
      (await call(token, "list_recurring_commitments")).content[0]?.text,
    ).toMatch(/Rent: €950\.00 every year/);
    const plan = await call(token, "save_plan", {
      name: "Summer trip",
      changes: [
        { month: "2026-08", category: "Travel", amount: 1200, extra: true },
      ],
    });
    expect(plan.isError, plan.content[0]?.text).toBeFalsy();
    expect((await call(token, "list_plans")).content[0]?.text).toMatch(
      /Summer trip .*2026-08 Travel €1,200\.00 extra/,
    );
    const forecast = await call(token, "get_forecast", {
      year: 2026,
      plan: "summer trip",
    });
    expect(forecast.isError, forecast.content[0]?.text).toBeFalsy();
    expect(forecast.content[0]?.text).toMatch(/with plan Summer trip/);
    expect((forecast.structuredContent?.["months"] as unknown[]).length).toBe(
      12,
    );
    const report = await call(token, "get_year_report", { year: 2026 });
    expect(report.isError).toBeFalsy();
    expect(
      (await call(token, "delete_plan", { plan: "Summer trip" })).content[0]
        ?.text,
    ).toMatch(/Deleted plan Summer trip/);
    expect(
      (await call(token, "delete_recurring_commitment", { id: rentId }))
        .content[0]?.text,
    ).toMatch(/Deleted Rent/);
  });

  it("adds rules, previews and applies them", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    await call(token, "add_transaction", {
      amount: 30,
      merchant: "Mercadona Sol",
      date: "2026-03-02",
    });
    const rule = await call(token, "save_rule", {
      name: "Mercadona",
      category: "Groceries",
      merchant_contains: "Mercadona",
      min_amount: 10,
    });
    expect(rule.isError, rule.content[0]?.text).toBeFalsy();
    expect(rule.content[0]?.text).toMatch(
      /merchant contains "Mercadona" and amount at least €10\.00 → Groceries/,
    );
    expect((await call(token, "list_rules")).content[0]?.text).toMatch(
      /Mercadona: /,
    );
    const preview = await call(token, "preview_rules", {
      overwrite_manual: true,
    });
    expect(preview.content[0]?.text).toMatch(/would recategorise 1/);
    expect(
      (await call(token, "search_transactions", { category: "Groceries" }))
        .structuredContent?.["matched"],
    ).toBe(0);
    const applied = await call(token, "apply_rules", {
      overwrite_manual: true,
    });
    expect(applied.content[0]?.text).toMatch(/Recategorised 1/);
    expect(
      (await call(token, "search_transactions", { category: "Groceries" }))
        .structuredContent?.["matched"],
    ).toBe(1);
    const ruleId = (rule.structuredContent?.["rule"] as { id: string }).id;
    expect(
      (await call(token, "delete_rule", { id: ruleId })).content[0]?.text,
    ).toMatch(/Deleted rule Mercadona/);
  });

  it("imports a CSV after a preview", async () => {
    const { access_token: token } = await connect({ allowWrite: true });
    const csv =
      'Fecha,Importe,Concepto\n14/03/2026,"-12,50",Mercadona\n15/03/2026,"2000,00",Nomina\n';
    const headers = await call(token, "preview_import", {
      csv,
      source: "Test bank",
    });
    expect(headers.content[0]?.text).toMatch(/Fecha, Importe, Concepto/);
    const preview = await call(token, "preview_import", {
      csv,
      source: "Test bank",
      columns: { date: "Fecha", amount: "Importe", merchant: "Concepto" },
      date_format: "dd/MM/yyyy",
      decimal_separator: ",",
    });
    expect(preview.isError, preview.content[0]?.text).toBeFalsy();
    expect(preview.content[0]?.text).toMatch(/2 rows ready/);
    expect(preview.content[0]?.text).toMatch(/−€12\.50 · Mercadona/);
    expect(
      (await call(token, "search_transactions", { query: "Mercadona" }))
        .structuredContent?.["matched"],
    ).toBe(0);
    const confirmed = await call(token, "confirm_import", {
      id: preview.structuredContent?.["id"],
    });
    expect(confirmed.content[0]?.text).toMatch(/Imported 2 transactions/);
    const bad = await call(token, "preview_import", {
      csv,
      source: "Test bank",
      columns: { date: "Fecha", amount: "Importe" },
    });
    expect(bad.content[0]?.text).toMatch(/with errors/);
    expect(bad.content[0]?.text).not.toMatch(/[A-Z]+_[A-Z]+/);
  });

  it("refuses every change on a read-only connection", async () => {
    const { access_token: token } = await connect({ allowWrite: false });
    const writes: [string, Record<string, unknown>][] = [
      ["update_transaction", { id: "x", amount: 1 }],
      ["recategorize_transactions", { ids: ["x"], category: "Groceries" }],
      ["save_category", { name: "New", type: "expense" }],
      ["delete_category", { category: "Groceries" }],
      ["set_budget", { category: "Groceries", amount: 1 }],
      ["delete_budget", { id: "x" }],
      ["copy_budgets", { from_month: "2026-01", to_months: ["2026-02"] }],
      ["save_recurring_commitment", { description: "Rent" }],
      ["delete_recurring_commitment", { id: "x" }],
      ["save_rule", { name: "x" }],
      ["delete_rule", { id: "x" }],
      ["apply_rules", {}],
      ["save_plan", { name: "x" }],
      ["delete_plan", { plan: "x" }],
      ["preview_import", { csv: "a,b\n1,2", source: "x" }],
      ["confirm_import", { id: "x" }],
    ];
    for (const [name, args] of writes) {
      const response = await call(token, name, args);
      expect(response.isError, name).toBe(true);
      expect(response.content[0]?.text, name).toMatch(/can only read/);
    }
    for (const name of [
      "list_budgets",
      "list_recurring_commitments",
      "list_rules",
      "list_plans",
      "preview_rules",
      "get_forecast",
      "get_year_report",
    ]) {
      const response = await call(token, name);
      expect(
        response.isError,
        `${name}: ${response.content[0]?.text}`,
      ).toBeFalsy();
    }
  });

  it("reports an unexpected failure without leaking internals", async () => {
    const { financeServer } = await import("../apps/api/src/mcp.js");
    const { Client } = await import(
      "@modelcontextprotocol/sdk/client/index.js"
    );
    const { InMemoryTransport } = await import(
      "@modelcontextprotocol/sdk/inMemory.js"
    );
    const broken = new Proxy(
      {},
      {
        get: () => () =>
          Promise.reject(new Error("SQLITE_IOERR: disk I/O at /var/data")),
      },
    ) as Parameters<typeof financeServer>[0];
    const server = financeServer(broken, ["finance:read", "finance:write"]);
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
    const read = (await client.callTool({
      name: "get_summary",
      arguments: {},
    })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    expect(read.isError).toBe(true);
    expect(read.content[0]?.text).toMatch(/Try again in a moment/);
    expect(read.content[0]?.text).not.toMatch(/SQLITE|var\/data/);
    const write = (await client.callTool({
      name: "add_transaction",
      arguments: { amount: 1 },
    })) as { isError?: boolean; content: { text: string }[] };
    expect(write.content[0]?.text).toMatch(
      /check whether the change went through/,
    );
    await client.close();
  });

  it("rotates refresh tokens, requires client secrets and revokes from Settings", async () => {
    const connection = await connect({ allowWrite: true, confidential: true });
    const refresh = (
      token: string,
      secret = connection.client.client_secret ?? "",
    ) =>
      inject({
        method: "POST",
        url: "/oauth/token",
        headers: formHeaders,
        payload: form({
          grant_type: "refresh_token",
          refresh_token: token,
          client_id: connection.client.client_id,
          client_secret: secret,
        }),
      });
    expect((await refresh(connection.refresh_token, "wrong")).statusCode).toBe(
      401,
    );
    const rotated = await refresh(connection.refresh_token);
    expect(rotated.statusCode, rotated.body).toBe(200);
    const next = JSON.parse(rotated.body) as {
      access_token: string;
      refresh_token: string;
    };
    expect((await refresh(connection.refresh_token)).statusCode).toBe(400);
    expect((await rpc(next.access_token, "tools/list")).status).toBe(200);
    const connections = JSON.parse(
      (
        await inject({
          url: "/api/v1/connections",
          headers: { cookie: sessionCookie },
        })
      ).body,
    ) as {
      mcpUrl: string;
      connections: { id: string; clientName: string; lastUsedAt: string }[];
    };
    expect(connections.mcpUrl).toBe(`${origin}/mcp`);
    expect(connections.connections).toHaveLength(1);
    expect(connections.connections[0]?.clientName).toBe("Test Assistant");
    expect(connections.connections[0]?.lastUsedAt).toBeTruthy();
    const revoked = await inject({
      method: "DELETE",
      url: `/api/v1/connections/${connections.connections[0]?.id}`,
      headers: { cookie: sessionCookie, origin },
    });
    expect(revoked.statusCode).toBe(204);
    expect((await rpc(next.access_token, "tools/list")).status).toBe(401);
    expect((await refresh(next.refresh_token)).statusCode).toBe(400);
  });

  it("returns the person to the assistant with an error when they cancel", async () => {
    const registered = JSON.parse(
      (
        await inject({
          method: "POST",
          url: "/oauth/register",
          payload: {
            client_name: "Cancelled",
            redirect_uris: [redirectUri],
            token_endpoint_auth_method: "none",
          },
        })
      ).body,
    ) as { client_id: string };
    const query = new URLSearchParams({
      response_type: "code",
      client_id: registered.client_id,
      redirect_uri: redirectUri,
      state: "abc",
      code_challenge: createHash("sha256")
        .update("v".repeat(43))
        .digest("base64url"),
      code_challenge_method: "S256",
    });
    const consent = await inject({
      url: `/oauth/authorize?${query}`,
      headers: { cookie: sessionCookie },
    });
    const nonce =
      /name="consent" value="([^"]+)"/.exec(consent.body)?.[1] ?? "";
    const denied = await inject({
      method: "POST",
      url: "/oauth/authorize",
      headers: {
        ...formHeaders,
        origin,
        cookie: `${sessionCookie}; ${String(consent.headers["set-cookie"]).split(";")[0]}`,
      },
      payload: form({
        ...Object.fromEntries(query.entries()),
        consent: nonce,
        decision: "deny",
      }),
    });
    expect(denied.statusCode).toBe(303);
    expect(String(denied.headers.location)).toContain("error=access_denied");
    expect(String(denied.headers.location)).toContain("state=abc");
  });

  it("reaches only the account it was made for, and stops when access ends", async () => {
    const household = await inject({
      method: "POST",
      url: "/api/v1/households",
      headers: { origin, cookie: sessionCookie },
      payload: { name: "Casa" },
    });
    const householdId = (JSON.parse(household.body) as { id: string }).id;
    const { access_token: token } = await connect({
      allowWrite: true,
      account: householdId,
    });
    const added = await call(token, "add_transaction", {
      amount: 30,
      category: "groceries",
      merchant: "Feira",
      date: "2026-03-14",
    });
    const id = (added.structuredContent?.["transaction"] as { id: string }).id;
    const read = (account: string) =>
      inject({
        url: `/api/v1/transactions/${id}`,
        headers: { cookie: sessionCookie, "x-account-id": account },
      });
    expect((await read(householdId)).statusCode).toBe(200);
    expect((await read(accountId)).statusCode).toBe(404);
    // The connection is listed under the household, not the personal account.
    const listed = async (account: string) =>
      (
        JSON.parse(
          (
            await inject({
              url: "/api/v1/connections",
              headers: { cookie: sessionCookie, "x-account-id": account },
            })
          ).body,
        ) as { connections: unknown[] }
      ).connections;
    expect(await listed(householdId)).toHaveLength(1);
    expect(await listed(accountId)).toHaveLength(0);
    // Deleting the household ends the connection.
    await inject({
      method: "DELETE",
      url: `/api/v1/accounts/${householdId}`,
      headers: { origin, cookie: sessionCookie },
    });
    expect((await rpc(token, "tools/list")).status).toBe(401);
  });

  it("refuses an account the person does not belong to on the consent screen", async () => {
    await expect(
      connect({ allowWrite: false, account: "acct_someone-else", forge: true }),
    ).rejects.toThrow("CONSENT_REFUSED");
  });
});
