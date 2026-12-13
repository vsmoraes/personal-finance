import { randomUUID } from "node:crypto";

import { create } from "@bufbuild/protobuf";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";

import type { FinanceUseCases } from "../../../packages/application/src/finance-use-cases.js";
import * as p from "../../../packages/contracts/src/finance/v1/finance_pb.js";
import { dateString, parseDate } from "../../../packages/domain/src/finance.js";
import {
  DomainError,
  formatMoney,
  money,
  parseAmount,
} from "../../../packages/domain/src/money.js";
import {
  amountInput,
  booleanInput,
  currencyInput,
  dayInput,
  filterAmountInput,
  idempotencyInput,
  InputProblem,
  textInput,
  wholeInput,
} from "./mcp-input.js";
import { scopes, type TokenIdentity } from "./oauth.js";

/**
 * Model Context Protocol endpoint for assistants such as Claude and ChatGPT.
 *
 * Every request carries an OAuth access token; the tools run through the same
 * application layer, validation, idempotency and per-user attribution as the
 * web UI. The server is stateless: each POST builds a fresh MCP server bound
 * to the caller, so it runs on any instance behind a load balancer.
 */
export function registerMcp(
  app: FastifyInstance,
  options: {
    verify(header: string | undefined): Promise<TokenIdentity | undefined>;
    resourceMetadataUrl: string;
    finance(userId: string): FinanceUseCases;
  },
) {
  const challenge = (error?: string) =>
    `Bearer resource_metadata="${options.resourceMetadataUrl}"${
      error ? `, error="${error}"` : ""
    }`;
  app.post("/mcp", async (request, reply) => {
    let identity: TokenIdentity | undefined;
    try {
      identity = await options.verify(request.headers.authorization);
    } catch (error) {
      // A database outage must still answer in JSON-RPC, so the assistant
      // reports a temporary problem rather than a broken connector.
      request.log.error({ err: error }, "MCP token check failed");
      return reply
        .code(503)
        .header("retry-after", "5")
        .send({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message:
              "Personal Finance is temporarily unavailable. Try again in a moment.",
          },
          id: null,
        });
    }
    if (!identity)
      return reply
        .code(401)
        .header("www-authenticate", challenge("invalid_token"))
        .send({ error: "invalid_token" });
    const server = financeServer(
      options.finance(identity.user.id),
      identity.scopes,
      request.log,
    );
    // No session ID generator: stateless mode, one request per transport.
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
    });
    reply.hijack();
    reply.raw.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request.raw, reply.raw, request.body);
  });
  // Stateless server: no standalone SSE stream and no sessions to delete.
  for (const method of ["GET", "DELETE"] as const)
    app.route({
      method,
      url: "/mcp",
      handler: async (_request, reply) =>
        reply
          .code(405)
          .header("allow", "POST")
          .send({
            jsonrpc: "2.0",
            error: { code: -32000, message: "Method not allowed." },
            id: null,
          }),
    });
}

const typeName = (type: p.TransactionType) =>
  type === p.TransactionType.INCOME ? "income" : "expense";
/** Built-in categories have a slug and no stored name; "phone-internet" → "Phone internet". */
const categoryLabel = (category: p.Category | undefined) =>
  category
    ? category.name ||
      category.slug
        .replace(/-/g, " ")
        .replace(/^./, (letter) => letter.toUpperCase())
    : "Unknown";
const normalize = (value: string) =>
  value
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");

/** "income" or "expense" from loose text; undefined when blank. */
function typeInput(value: string | undefined) {
  const raw = (value ?? "").trim().toLowerCase();
  if (!raw) return undefined;
  if (["income", "incoming", "earning", "earnings", "credit"].includes(raw))
    return "income";
  if (
    ["expense", "expenses", "spending", "spend", "debit", "outgoing"].includes(
      raw,
    )
  )
    return "expense";
  throw new InputProblem(
    `The type must be "income" or "expense", not "${value}".`,
  );
}

function result(text: string, data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent: data,
  };
}
function failure(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

/** What each application error means for the person, and what to do next. */
const domainMessages: Record<string, string> = {
  INVALID_AMOUNT:
    "The amount is not valid for this currency. Use a number above zero with no more decimal places than the currency allows.",
  INVALID_CURRENCY:
    "That is not a currency this app knows. Use a three-letter ISO code such as EUR, USD or GBP.",
  CURRENCY_REQUIRED: "Say which currency the amount is in.",
  INVALID_DATE: "The date is not valid. Use YYYY-MM-DD.",
  INVALID_TYPE: "The type must be income or expense.",
  INVALID_INPUT: "Some of the details are not valid. Check them and try again.",
  CATEGORY_ARCHIVED:
    "That category is archived. Call list_categories and pick an active one.",
  CATEGORY_NOT_FOUND:
    "That category no longer exists. Call list_categories to see the options.",
  CATEGORY_TYPE_MISMATCH:
    "That category is for the other type (income or expense). Call list_categories and pick one that matches.",
  NOT_FOUND:
    "No transaction has that ID. It may already be deleted; use search_transactions to find it.",
  CONFLICT:
    "The transaction changed in the meantime. Search for it again, then retry.",
  IDEMPOTENCY_CONFLICT:
    "That idempotency key was already used for a different transaction. Leave idempotency_key out, or use a new one.",
  DATABASE_BUSY: "Personal Finance is busy right now. Try again in a moment.",
  SETTINGS_MISSING:
    "Personal Finance is not set up yet. Open the app once in a browser, then try again.",
};

/**
 * Runs a tool and turns every failure into a tool result the assistant can
 * explain, so no error ever reaches the assistant as a protocol failure.
 */
async function run(
  action: () => Promise<CallToolResult>,
  options: {
    log?: FastifyBaseLogger | undefined;
    /** Said after a failed write, for example "Nothing was saved." */
    unchanged?: string;
  } = {},
): Promise<CallToolResult> {
  const unsaved = options.unchanged ? ` ${options.unchanged}` : "";
  try {
    return await action();
  } catch (error) {
    if (error instanceof InputProblem) return failure(error.message + unsaved);
    if (error instanceof DomainError) {
      const message =
        domainMessages[error.code] ??
        "Personal Finance could not do that with these details. Check them and try again.";
      if (error.status >= 500)
        options.log?.error({ code: error.code }, "MCP tool failed");
      return failure(message + unsaved);
    }
    options.log?.error({ err: error }, "MCP tool failed");
    return failure(
      options.unchanged
        ? "Something went wrong inside Personal Finance. Before trying again, use search_transactions to check whether the change went through."
        : "Something went wrong inside Personal Finance. Try again in a moment.",
    );
  }
}

export function financeServer(
  finance: FinanceUseCases,
  granted: string[],
  log?: FastifyBaseLogger,
): McpServer {
  const server = new McpServer(
    { name: "personal-finance", version: "1.0.0" },
    {
      instructions:
        "Personal Finance keeps the user's income, expenses, categories and monthly budgets. Every amount is in the user's own currency (shown in each tool result); the app does not record or convert other currencies, so if the user names another currency, ask them for the amount in theirs. Call list_categories before add_transaction when unsure which category fits. Before add_transaction or delete_transaction, repeat the amount, category, merchant and date back to the user and wait for them to confirm. When a tool returns an error, the message says what was wrong and whether anything changed: fix the input and try again if the fix is clear, otherwise tell the user in plain words and ask. Never repeat a failed add_transaction without checking search_transactions first unless the message says nothing was saved.",
    },
  );
  const canWrite = granted.includes(scopes.write);
  const readOnly = () =>
    failure(
      'This connection can only read. To add or delete transactions, disconnect Personal Finance in the assistant\'s connector settings, connect again and tick "Add and delete transactions" on the approval page.',
    );
  const reads = (action: () => Promise<CallToolResult>) => run(action, { log });
  const writes = (
    action: () => Promise<CallToolResult>,
    unchanged = "Nothing was saved.",
  ) =>
    canWrite ? run(action, { log, unchanged }) : Promise.resolve(readOnly());
  const context = async () => {
    const [settings, categories] = await Promise.all([
      finance.settings(),
      finance.list("categories"),
    ]);
    const currency = settings.defaultCurrency || "EUR";
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: settings.timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const show = (minor: bigint, code = currency) =>
      formatMoney(minor, code, "en");
    return { settings, categories, currency, today, show };
  };
  const findCategory = (categories: p.Category[], wanted: string) => {
    const key = normalize(wanted);
    return categories.find(
      (category) =>
        category.id === wanted ||
        normalize(category.slug) === key ||
        normalize(categoryLabel(category)) === key,
    );
  };
  const describe = (
    transaction: p.Transaction,
    categories: p.Category[],
    show: (minor: bigint, code?: string) => string,
  ) => ({
    id: transaction.id,
    date: dateString(transaction.date),
    type: typeName(transaction.type),
    amount: show(
      transaction.amount?.minorUnits ?? 0n,
      transaction.amount?.currencyCode,
    ),
    category: categoryLabel(
      categories.find((category) => category.id === transaction.categoryId),
    ),
    merchant: transaction.counterparty,
    note: transaction.note,
  });
  // Loose schemas: values are checked in the tool, so a slip comes back as a
  // sentence instead of a protocol validation error.
  const looseNumber = z.union([z.number(), z.string()]).optional();
  const period = {
    year: looseNumber.describe("Calendar year. Defaults to the current year."),
    month: looseNumber.describe("Month 1–12. Omit for the whole year."),
  };
  const periodInput = (
    input: {
      year?: number | string | undefined;
      month?: number | string | undefined;
    },
    today: string,
  ) => ({
    year:
      wholeInput(input.year, "year", 1900, 9999) ?? Number(today.slice(0, 4)),
    // Month 0 is how some callers say "the whole year".
    month: wholeInput(input.month, "month", 0, 12),
  });

  server.registerTool(
    "list_categories",
    {
      title: "List categories",
      description:
        "Lists the income and expense categories, with the ID to pass to other tools.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      reads(async () => {
        const { categories } = await context();
        const active = categories
          .filter((category) => !category.archived)
          .sort((a, b) => a.type - b.type || a.position - b.position)
          .map((category) => ({
            id: category.id,
            name: categoryLabel(category),
            type: typeName(category.type),
            budgeted: category.budgetable,
          }));
        return result(
          active.map((c) => `${c.name} (${c.type}) — id ${c.id}`).join("\n"),
          { categories: active },
        );
      }),
  );

  server.registerTool(
    "search_transactions",
    {
      title: "Search transactions",
      description:
        "Finds transactions by text, date range, category, type or amount, newest first, with totals for everything that matches.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe("Text to look for in the merchant or note."),
        start_date: z
          .string()
          .optional()
          .describe("First day to include, YYYY-MM-DD."),
        end_date: z
          .string()
          .optional()
          .describe("Last day to include, YYYY-MM-DD."),
        category: z.string().optional().describe("Category ID or name."),
        type: z.string().optional().describe("income or expense."),
        min_amount: looseNumber.describe("Smallest amount, in major units."),
        max_amount: looseNumber.describe("Largest amount, in major units."),
        limit: looseNumber.describe("How many to return, 1–50. Default 20."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      reads(async () => {
        const { categories, currency, today, show } = await context();
        const category = input.category?.trim()
          ? findCategory(categories, input.category)
          : undefined;
        if (input.category?.trim() && !category)
          return failure(
            `No category called "${input.category}". Call list_categories to see the options.`,
          );
        const type = typeInput(input.type);
        const startDate = dayInput(input.start_date, today, "start date") ?? "";
        const endDate = dayInput(input.end_date, today, "end date") ?? "";
        if (startDate && endDate && startDate > endDate)
          return failure(
            `The start date ${startDate} is after the end date ${endDate}. Swap them.`,
          );
        const filtered =
          input.min_amount !== undefined || input.max_amount !== undefined;
        const minor = (value: number | string | undefined, field: string) => {
          const decimal = filterAmountInput(value, currency, field);
          return decimal === undefined
            ? undefined
            : parseAmount(decimal, currency);
        };
        const min = minor(input.min_amount, "minimum amount");
        const max = minor(input.max_amount, "maximum amount");
        if (min !== undefined && max !== undefined && min > max)
          return failure(
            "The minimum amount is larger than the maximum amount. Swap them.",
          );
        const limit = Math.min(
          50,
          Math.max(1, wholeInput(input.limit, "limit", 1, 1000) ?? 20),
        );
        const response = await finance.transactions(
          create(p.ListRequestSchema, {
            search: textInput(input.query, "search text", 200),
            startDate,
            endDate,
            categoryId: category?.id ?? "",
            // Amount bounds are in the user's currency; the API needs to know it.
            currencyCode: filtered ? currency : "",
            type:
              type === "income"
                ? p.TransactionType.INCOME
                : type === "expense"
                  ? p.TransactionType.EXPENSE
                  : p.TransactionType.UNSPECIFIED,
            ...(min !== undefined ? { minMinorUnits: min } : {}),
            ...(max !== undefined ? { maxMinorUnits: max } : {}),
            sort: "date",
            descending: true,
            page: 1,
            pageSize: limit,
          }),
        );
        const rows = response.transactions.map((transaction) =>
          describe(transaction, categories, show),
        );
        const totals = response.totals.map((total) => ({
          currency: total.currencyCode,
          income: show(total.income, total.currencyCode),
          expenses: show(total.expenses, total.currencyCode),
          net: show(total.netSavings, total.currencyCode),
          count: total.count,
        }));
        const matched = response.pagination?.total ?? rows.length;
        return result(
          [
            `${matched} matching transaction${matched === 1 ? "" : "s"}${matched > rows.length ? `, showing the newest ${rows.length}` : ""}.`,
            ...totals.map(
              (t) =>
                `Totals (${t.currency}): income ${t.income}, expenses ${t.expenses}, net ${t.net}.`,
            ),
            ...rows.map(
              (r) =>
                `${r.date} · ${r.type === "income" ? "+" : "−"}${r.amount} · ${r.merchant || r.category} · ${r.category}${r.note ? ` · ${r.note}` : ""} (id ${r.id})`,
            ),
          ].join("\n"),
          { matched, totals, transactions: rows },
        );
      }),
  );

  server.registerTool(
    "get_summary",
    {
      title: "Get summary",
      description:
        "Income, expenses, net savings and savings rate for a month or year, with the largest spending categories.",
      inputSchema: period,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      reads(async () => {
        const { categories, currency, today, show } = await context();
        const { year, month: chosen } = periodInput(input, today);
        const month = chosen ?? 0;
        const request = create(p.ReportRequestSchema, {
          year,
          month,
          currencyCode: currency,
        });
        const [dashboard, byCategory] = await Promise.all([
          finance.report("dashboard", request),
          finance.report("categories", request),
        ]);
        const totals = dashboard.totals;
        const label = month
          ? new Intl.DateTimeFormat("en", {
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            }).format(new Date(Date.UTC(year, month - 1, 15)))
          : String(year);
        const rate = totals?.savingsRate
          ? `${(Number(totals.savingsRate) / 100).toFixed(1)}%`
          : "n/a";
        const top = byCategory.rows
          .filter((row) => row.expenses > 0n)
          .sort((a, b) => (a.expenses > b.expenses ? -1 : 1))
          .slice(0, 5)
          .map((row) => ({
            category: categoryLabel(
              categories.find((category) => category.id === row.key),
            ),
            spent: show(row.expenses),
          }));
        const data = {
          period: label,
          currency,
          income: show(totals?.income ?? 0n),
          expenses: show(totals?.expenses ?? 0n),
          netSavings: show(totals?.netSavings ?? 0n),
          savingsRate: rate,
          topCategories: top,
        };
        return result(
          [
            `${label}: income ${data.income}, expenses ${data.expenses}, net savings ${data.netSavings} (savings rate ${rate}).`,
            top.length
              ? `Largest spending: ${top.map((t) => `${t.category} ${t.spent}`).join(", ")}.`
              : "No spending recorded.",
          ].join("\n"),
          data,
        );
      }),
  );

  server.registerTool(
    "get_budget_status",
    {
      title: "Get budget status",
      description:
        "How spending compares with each category's budget for a month (or a whole year), including what is left or over.",
      inputSchema: period,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      reads(async () => {
        const { categories, currency, today, show } = await context();
        const { year, month: chosen } = periodInput(input, today);
        const month =
          chosen ??
          (input.year !== undefined && input.year !== ""
            ? 0
            : Number(today.slice(5, 7)));
        const report = await finance.report(
          "categories",
          create(p.ReportRequestSchema, {
            year,
            month,
            currencyCode: currency,
          }),
        );
        const budgets = report.rows
          .filter((row) => (row.budget ?? 0n) > 0n)
          .map((row) => {
            const left = row.variance ?? 0n;
            return {
              category: categoryLabel(
                categories.find((category) => category.id === row.key),
              ),
              spent: show(row.expenses),
              budget: show(row.budget ?? 0n),
              status:
                left < 0n
                  ? `${show(-left)} over`
                  : left === 0n
                    ? "on budget"
                    : `${show(left)} left`,
              over: left < 0n,
            };
          })
          .sort((a, b) => Number(b.over) - Number(a.over));
        const totals = report.totals;
        const overall =
          totals?.variance === undefined
            ? "No budgets are set for this period."
            : totals.variance < 0n
              ? `Overall ${show(-totals.variance)} over budget.`
              : `Overall ${show(totals.variance)} left.`;
        return result(
          [
            overall,
            ...budgets.map(
              (b) => `${b.category}: ${b.spent} of ${b.budget} — ${b.status}`,
            ),
          ].join("\n"),
          { year, month, budgets, overall },
        );
      }),
  );

  {
    server.registerTool(
      "add_transaction",
      {
        title: "Add transaction",
        description:
          "Records an expense or income. The category decides whether it is income or an expense. Confirm the details with the user before calling.",
        inputSchema: {
          amount: z
            .union([z.number(), z.string()])
            .optional()
            .describe("Amount in major units, for example 12.5 for €12.50."),
          category: z
            .string()
            .optional()
            .describe(
              "Category ID or name. Defaults to Other expenses, or Other income when type is income.",
            ),
          type: z
            .string()
            .optional()
            .describe(
              "expense or income. Picks the default category, and must match the category if both are given.",
            ),
          merchant: z
            .string()
            .optional()
            .describe("Who was paid, or who paid."),
          date: z
            .string()
            .optional()
            .describe("YYYY-MM-DD. Defaults to today in the user's timezone."),
          note: z.string().optional(),
          currency: z
            .string()
            .optional()
            .describe(
              "The currency the user said, if any. Only the user's own currency is accepted; passing it lets a different one be caught instead of recorded as the wrong amount.",
            ),
          include_in_budget: z.union([z.boolean(), z.string()]).optional(),
          idempotency_key: z
            .string()
            .optional()
            .describe(
              "Optional key that makes retries safe: the same key never creates a second transaction.",
            ),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      (input) =>
        writes(async () => {
          const {
            categories,
            currency: fallback,
            today,
            show,
          } = await context();
          const type = typeInput(input.type);
          const wanted =
            input.category?.trim() ||
            (type === "income" ? "other-income" : "other-expenses");
          const category = findCategory(categories, wanted);
          if (!category)
            return failure(
              `No category called "${wanted}". Call list_categories to see the options. Nothing was saved.`,
            );
          if (category.archived)
            return failure(
              `${categoryLabel(category)} is archived. Call list_categories and pick an active category. Nothing was saved.`,
            );
          if (type && typeName(category.type) !== type)
            return failure(
              `${categoryLabel(category)} is an ${typeName(category.type)} category, but this was described as ${type === "income" ? "income" : "an expense"}. Pick a matching category, or leave type out. Nothing was saved.`,
            );
          // Transactions are always in the currency from Settings. A different
          // one is refused, never stored or silently relabelled.
          const currency = fallback;
          const named = currencyInput(input.currency, fallback);
          if (named !== currency)
            return failure(
              `This app records everything in ${currency}, and does not convert currencies. Ask the user for the amount in ${currency}. Nothing was saved.`,
            );
          const amount = amountInput(input.amount, currency);
          const merchant = textInput(input.merchant, "merchant", 250);
          const note = textInput(input.note, "note", 4000);
          const saved = await finance.createTransaction(
            create(p.TransactionSchema, {
              date: parseDate(dayInput(input.date, today) ?? today),
              type: category.type,
              categoryId: category.id,
              amount: money(parseAmount(amount, currency), currency),
              counterparty: merchant,
              note,
              includeInBudget: booleanInput(input.include_in_budget) ?? true,
            }),
            idempotencyInput(input.idempotency_key) ?? randomUUID(),
          );
          const added = describe(saved, categories, show);
          return result(
            `Added ${added.type} of ${added.amount}${added.merchant ? ` at ${added.merchant}` : ""} in ${added.category} on ${added.date} (id ${added.id}).`,
            { transaction: added },
          );
        }),
    );

    server.registerTool(
      "delete_transaction",
      {
        title: "Delete transaction",
        description:
          "Deletes one transaction by ID, for example to undo a mistaken entry. Confirm with the user first.",
        inputSchema: {
          id: z
            .string()
            .optional()
            .describe("The transaction ID, from search_transactions."),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      (input) =>
        writes(async () => {
          const id = (input.id ?? "").trim();
          if (!id || id.length > 200)
            return failure(
              "Give the ID of the transaction to delete. Use search_transactions to find it. Nothing was deleted.",
            );
          const { categories, show } = await context();
          const transaction = await finance.get("transactions", id);
          await finance.remove("transactions", id, transaction.version);
          const removed = describe(transaction, categories, show);
          return result(
            `Deleted ${removed.type} of ${removed.amount}${removed.merchant ? ` at ${removed.merchant}` : ""} on ${removed.date}.`,
            { transaction: removed },
          );
        }, "Nothing was deleted."),
    );
  }
  return server;
}
