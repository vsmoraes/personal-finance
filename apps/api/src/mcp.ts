import { randomUUID } from "node:crypto";

import { create } from "@bufbuild/protobuf";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { FastifyInstance } from "fastify";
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
    const identity = await options.verify(request.headers.authorization);
    if (!identity)
      return reply
        .code(401)
        .header("www-authenticate", challenge("invalid_token"))
        .send({ error: "invalid_token" });
    const server = financeServer(
      options.finance(identity.user.id),
      identity.scopes,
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

function result(text: string, data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent: data,
  };
}
function failure(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

/** Runs a tool, turning domain errors into messages the assistant can act on. */
async function run(
  action: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof DomainError)
      return failure(
        {
          INVALID_AMOUNT:
            "The amount is not valid for this currency. Use a positive number with at most the currency's decimal places.",
          INVALID_DATE: "The date is not valid. Use YYYY-MM-DD.",
          CATEGORY_ARCHIVED: "That category is archived. Pick another one.",
          CATEGORY_TYPE_MISMATCH:
            "That category does not match the transaction type.",
          NOT_FOUND: "No record with that ID exists.",
          CONFLICT: "The record changed in the meantime. Fetch it again.",
        }[error.code] ?? `The request was rejected (${error.code}).`,
      );
    throw error;
  }
}

export function financeServer(
  finance: FinanceUseCases,
  granted: string[],
): McpServer {
  const server = new McpServer(
    { name: "personal-finance", version: "1.0.0" },
    {
      instructions:
        "Personal Finance keeps the user's income, expenses, categories and monthly budgets. Amounts are in the user's default currency unless stated. Call list_categories before add_transaction when unsure which category fits. Before add_transaction or delete_transaction, repeat the amount, category, merchant and date back to the user and wait for them to confirm.",
    },
  );
  const canWrite = granted.includes(scopes.write);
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
  const period = {
    year: z
      .number()
      .int()
      .min(1900)
      .max(9999)
      .optional()
      .describe("Calendar year. Defaults to the current year."),
    month: z
      .number()
      .int()
      .min(1)
      .max(12)
      .optional()
      .describe("Month 1–12. Omit for the whole year."),
  };

  server.registerTool(
    "list_categories",
    {
      title: "List categories",
      description:
        "Lists the income and expense categories, with the ID to pass to other tools.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      run(async () => {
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
          .max(200)
          .optional()
          .describe("Text to look for in the merchant or note."),
        start_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("First day to include, YYYY-MM-DD."),
        end_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Last day to include, YYYY-MM-DD."),
        category: z
          .string()
          .max(120)
          .optional()
          .describe("Category ID or name."),
        type: z.enum(["income", "expense"]).optional(),
        min_amount: z.number().nonnegative().optional(),
        max_amount: z.number().nonnegative().optional(),
        limit: z.number().int().min(1).max(50).optional().default(20),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      run(async () => {
        const { categories, currency, show } = await context();
        const category = input.category
          ? findCategory(categories, input.category)
          : undefined;
        if (input.category && !category)
          return failure(
            `No category called "${input.category}". Call list_categories to see the options.`,
          );
        const minor = (value: number | undefined) =>
          value === undefined
            ? undefined
            : parseAmount(String(value), currency);
        const min = minor(input.min_amount);
        const max = minor(input.max_amount);
        const response = await finance.transactions(
          create(p.ListRequestSchema, {
            search: input.query ?? "",
            startDate: input.start_date ?? "",
            endDate: input.end_date ?? "",
            categoryId: category?.id ?? "",
            type:
              input.type === "income"
                ? p.TransactionType.INCOME
                : input.type === "expense"
                  ? p.TransactionType.EXPENSE
                  : p.TransactionType.UNSPECIFIED,
            ...(min !== undefined ? { minMinorUnits: min } : {}),
            ...(max !== undefined ? { maxMinorUnits: max } : {}),
            sort: "date",
            descending: true,
            page: 1,
            pageSize: input.limit,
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
      run(async () => {
        const { categories, currency, today, show } = await context();
        const year = input.year ?? Number(today.slice(0, 4));
        const month = input.month ?? 0;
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
      run(async () => {
        const { categories, currency, today, show } = await context();
        const year = input.year ?? Number(today.slice(0, 4));
        const month =
          input.month ?? (input.year ? 0 : Number(today.slice(5, 7)));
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

  if (canWrite) {
    server.registerTool(
      "add_transaction",
      {
        title: "Add transaction",
        description:
          "Records an expense or income. The category decides whether it is income or an expense. Confirm the details with the user before calling.",
        inputSchema: {
          amount: z
            .number()
            .positive()
            .describe("Amount in major units, for example 12.5 for €12.50."),
          category: z
            .string()
            .max(120)
            .optional()
            .describe(
              "Category ID or name. Defaults to Other expenses, or Other income when type is income.",
            ),
          type: z
            .enum(["expense", "income"])
            .optional()
            .describe("Used only to pick the default category."),
          merchant: z
            .string()
            .max(250)
            .optional()
            .describe("Who was paid, or who paid."),
          date: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional()
            .describe("YYYY-MM-DD. Defaults to today in the user's timezone."),
          note: z.string().max(4000).optional(),
          currency: z
            .string()
            .regex(/^[A-Z]{3}$/)
            .optional()
            .describe("ISO currency code. Defaults to the user's currency."),
          include_in_budget: z.boolean().optional().default(true),
          idempotency_key: z
            .string()
            .min(8)
            .max(200)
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
        run(async () => {
          const {
            categories,
            currency: fallback,
            today,
            show,
          } = await context();
          const wanted =
            input.category ??
            (input.type === "income" ? "other-income" : "other-expenses");
          const category = findCategory(
            categories.filter((c) => !c.archived),
            wanted,
          );
          if (!category)
            return failure(
              `No category called "${wanted}". Call list_categories to see the options.`,
            );
          const currency = input.currency ?? fallback;
          const saved = await finance.createTransaction(
            create(p.TransactionSchema, {
              date: parseDate(input.date ?? today),
              type: category.type,
              categoryId: category.id,
              amount: money(
                parseAmount(String(input.amount), currency),
                currency,
              ),
              counterparty: input.merchant ?? "",
              note: input.note ?? "",
              includeInBudget: input.include_in_budget,
            }),
            input.idempotency_key ?? randomUUID(),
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
        inputSchema: { id: z.string().min(1).max(200) },
        annotations: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      (input) =>
        run(async () => {
          const { categories, show } = await context();
          const transaction = await finance.get("transactions", input.id);
          await finance.remove("transactions", input.id, transaction.version);
          const removed = describe(transaction, categories, show);
          return result(
            `Deleted ${removed.type} of ${removed.amount}${removed.merchant ? ` at ${removed.merchant}` : ""} on ${removed.date}.`,
            { transaction: removed },
          );
        }),
    );
  }
  return server;
}
