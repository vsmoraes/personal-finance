import { randomUUID } from "node:crypto";

import { clone, create } from "@bufbuild/protobuf";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";

import type { FinanceUseCases } from "../../../packages/application/src/finance-use-cases.js";
import * as p from "../../../packages/contracts/src/finance/v1/finance_pb.js";
import { parseDate } from "../../../packages/domain/src/finance.js";
import { DomainError } from "../../../packages/domain/src/money.js";
import { money, parseAmount } from "../../../packages/domain/src/money.js";
import { registerBudgetTools } from "./mcp/budgets.js";
import { registerCategoryTools } from "./mcp/categories.js";
import { registerImportTools } from "./mcp/imports.js";
import { registerPlanTools } from "./mcp/plans.js";
import { registerRecurringTools } from "./mcp/recurring.js";
import { registerRuleTools } from "./mcp/rules.js";
import {
  categoryLabel,
  failure,
  result,
  toolkit,
  typeInput,
  typeName,
} from "./mcp/toolkit.js";
import {
  amountInput,
  booleanInput,
  currencyInput,
  dayInput,
  filterAmountInput,
  idempotencyInput,
  textInput,
  wholeInput,
} from "./mcp-input.js";
import type { TokenIdentity } from "./oauth.js";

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
    finance(identity: TokenIdentity): Promise<FinanceUseCases>;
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
    let finance: FinanceUseCases;
    try {
      finance = await options.finance(identity);
    } catch (error) {
      if (!(error instanceof DomainError && error.status === 404)) throw error;
      // The person left the household or the account was deleted.
      return reply
        .code(401)
        .header("www-authenticate", challenge("invalid_token"))
        .send({ error: "invalid_token" });
    }
    const server = financeServer(finance, identity.scopes, request.log);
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

export function financeServer(
  finance: FinanceUseCases,
  granted: string[],
  log?: FastifyBaseLogger,
): McpServer {
  const server = new McpServer(
    { name: "personal-finance", version: "1.0.0" },
    {
      instructions:
        "Personal Finance keeps the user's transactions, categories, budgets, recurring commitments, categorization rules and what-if plans, and reports on them. Everything except Settings can be read and changed with these tools. Every amount is in the user's own currency (shown in each tool result); the app does not record or convert other currencies, so if the user names another currency, ask them for the amount in theirs. Look things up before changing them: list_categories, search_transactions, list_budgets, list_recurring_commitments, list_rules and list_plans return the IDs the other tools need. Before any tool that adds, changes or deletes something, repeat what will change back to the user and wait for them to confirm. When a tool returns an error, the message says what was wrong and whether anything changed: fix the input and try again if the fix is clear, otherwise tell the user in plain words and ask. Never repeat a failed add_transaction without checking search_transactions first unless the message says nothing was saved.",
    },
  );
  const kit = toolkit(finance, granted, log);
  const {
    reads,
    writes,
    context,
    findCategory,
    describe,
    looseNumber,
    period,
    periodInput,
  } = kit;

  server.registerTool(
    "list_categories",
    {
      title: "List categories",
      description:
        "Lists the income and expense categories, with each one's default monthly budget and the ID to pass to other tools.",
      inputSchema: {
        include_archived: z
          .union([z.boolean(), z.string()])
          .optional()
          .describe("Also list archived categories."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      reads(async () => {
        const { categories, currency, show } = await context();
        const active = categories
          .filter(
            (category) =>
              !category.archived ||
              booleanInput(input.include_archived) === true,
          )
          .sort((a, b) => a.type - b.type || a.position - b.position)
          .map((category) => ({
            id: category.id,
            name: categoryLabel(category),
            type: typeName(category.type),
            budgeted: category.budgetable,
            archived: category.archived,
            defaultMonthlyBudget:
              category.defaultBudget?.currencyCode === currency
                ? show(category.defaultBudget.minorUnits)
                : null,
          }));
        return result(
          active
            .map(
              (c) =>
                `${c.name} (${c.type}${c.archived ? ", archived" : ""}${c.defaultMonthlyBudget ? `, ${c.defaultMonthlyBudget} a month` : ""}) — id ${c.id}`,
            )
            .join("\n"),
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
        "How spending compares with each category's budget for a month (or a whole year), including what is left or over. For the current month it also says whether spending is ahead of or behind an even pace, and how much is left per day.",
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
        let pace: {
          day: number;
          daysLeft: number;
          spentSoFar: string;
          evenPace: string;
          perDayLeft: string;
          ahead: boolean;
        } | null = null;
        const thisMonth = today.slice(0, 7);
        if (
          month &&
          `${year}-${String(month).padStart(2, "0")}` === thisMonth &&
          (totals?.budget ?? 0n) > 0n
        ) {
          const daily = await finance.report(
            "daily",
            create(p.ReportRequestSchema, {
              year,
              month,
              currencyCode: currency,
            }),
          );
          const day = Number(today.slice(8, 10));
          const days = daily.rows.length;
          const budget = totals?.budget ?? 0n;
          const spent = daily.rows
            .slice(0, day)
            .reduce((sum, row) => sum + row.budgetedExpenses, 0n);
          const even = (budget * BigInt(day)) / BigInt(days);
          const daysLeft = days - day + 1;
          const left = budget - spent;
          pace = {
            day,
            daysLeft,
            spentSoFar: show(spent),
            evenPace: show(even),
            perDayLeft: show(left > 0n ? left / BigInt(daysLeft) : 0n),
            ahead: spent > even,
          };
        }
        return result(
          [
            overall,
            ...(pace
              ? [
                  `By day ${pace.day}, ${pace.spentSoFar} spent against an even pace of ${pace.evenPace} (${pace.ahead ? "ahead of" : "within"} pace). About ${pace.perDayLeft} a day left for the next ${pace.daysLeft} days.`,
                ]
              : []),
            ...budgets.map(
              (b) => `${b.category}: ${b.spent} of ${b.budget} — ${b.status}`,
            ),
          ].join("\n"),
          { year, month, budgets, overall, pace },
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
      "reverse_transaction",
      {
        title: "Reverse transactions",
        description:
          "Cancels one transaction by ID, or several with ids, for example a mistaken entry or a duplicated import. Transactions are a ledger and are never deleted: each gets a new entry for the negative amount on the same date and in the same category, so the two add up to nothing. Several are reversed together or not at all. A transaction can be reversed once. Confirm with the user first.",
        inputSchema: {
          id: z
            .string()
            .optional()
            .describe("The transaction ID, from search_transactions."),
          ids: z
            .array(z.string())
            .optional()
            .describe(
              "Several transaction IDs to reverse together, up to 500.",
            ),
          note: z
            .string()
            .optional()
            .describe("Why, saved on the reversing entries."),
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
          const many = [
            ...new Set(
              [...(input.ids ?? []), input.id ?? ""]
                .map((v) => v.trim())
                .filter(Boolean),
            ),
          ];
          if (!many.length)
            return failure(
              "Give the ID of the transaction to reverse. Use search_transactions to find it. Nothing was changed.",
            );
          if (many.length > 500)
            return failure(
              "Reverse at most 500 transactions at a time. Nothing was changed.",
            );
          const { categories, show } = await context();
          const found = [];
          for (const one of many) {
            const record = await kit.requireRecord(
              "transactions",
              one,
              "search_transactions",
            );
            if (record.reversesTransactionId)
              return failure(
                `${one} is itself a reversal, so it cannot be reversed. Nothing was changed.`,
              );
            if (record.reversedByTransactionId)
              return failure(
                `${one} was already reversed by ${record.reversedByTransactionId}. Nothing was changed.`,
              );
            found.push(record);
          }
          const reversals = await finance.reverseTransactions(
            create(p.ReverseTransactionsRequestSchema, {
              transactions: found.map((t) => ({
                id: t.id,
                version: t.version,
              })),
              note: textInput(input.note ?? "", "note", 4000),
            }),
          );
          const added = reversals.map((t) => describe(t, categories, show));
          const count = added.length;
          return result(
            count === 1
              ? `Reversed ${describe(found[0] ?? reversals[0]!, categories, show).amount} on ${added[0]?.date}: added ${added[0]?.amount} (id ${added[0]?.id}), so the two cancel out.`
              : `Reversed ${count} transactions; each now has a matching negative entry.`,
            { reversals: added },
          );
        }, "Nothing was changed."),
    );
  }
  server.registerTool(
    "update_transaction",
    {
      title: "Update a transaction",
      description:
        "Changes how a transaction found with search_transactions is classified: its category, its note, or whether it counts toward the budget. Transactions are a ledger, so the amount, merchant and date are permanent; to correct one of those, reverse the transaction with reverse_transaction and add a corrected one. Only the fields given change. Confirm the change with the user first.",
      inputSchema: {
        id: z
          .string()
          .optional()
          .describe("The transaction ID, from search_transactions."),
        category: z.string().optional().describe("New category ID or name."),
        note: z.string().optional(),
        include_in_budget: z.union([z.boolean(), z.string()]).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (input) =>
      writes(async () => {
        const { categories, show } = await context();
        const old = await kit.requireRecord(
          "transactions",
          input.id,
          "search_transactions",
        );
        const next = clone(p.TransactionSchema, old);
        if (input.category?.trim()) {
          const category = kit.requireCategory(categories, input.category, {
            active: true,
          });
          if (category.type !== old.type)
            return failure(
              `${category.name} is for ${category.type === p.TransactionType.INCOME ? "income" : "expenses"}, and this transaction is ${old.type === p.TransactionType.INCOME ? "income" : "an expense"}. Pick a category of the same kind. Nothing was changed.`,
            );
          next.categoryId = category.id;
        }
        if (input.note !== undefined)
          next.note = textInput(input.note, "note", 4000);
        const budget = booleanInput(input.include_in_budget);
        if (budget !== undefined) next.includeInBudget = budget;
        const saved = await finance.updateTransaction(old.id, next);
        const before = describe(old, categories, show);
        const after = describe(saved, categories, show);
        const changed = (["category", "note"] as const)
          .filter((key) => before[key] !== after[key])
          .map(
            (key) =>
              `${key} ${before[key] || "(empty)"} → ${after[key] || "(empty)"}`,
          );
        return result(
          changed.length
            ? `Updated the transaction: ${changed.join("; ")}.`
            : "Nothing changed: the transaction already had those details.",
          { transaction: after, before },
        );
      }),
  );

  server.registerTool(
    "recategorize_transactions",
    {
      title: "Move transactions to another category",
      description:
        "Moves one or more transactions, by ID from search_transactions, to a category, as the bulk action in the app does. Confirm with the user first.",
      inputSchema: {
        ids: z
          .array(z.string())
          .optional()
          .describe("Transaction IDs, up to 1000."),
        category: z.string().optional().describe("Category ID or name."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (input) =>
      writes(async () => {
        const { categories } = await context();
        const ids = [
          ...new Set((input.ids ?? []).map((id) => id.trim()).filter(Boolean)),
        ];
        if (!ids.length)
          return failure(
            "Give the IDs of the transactions to move. Use search_transactions to find them. Nothing was changed.",
          );
        if (ids.length > 1000)
          return failure(
            "Move at most 1000 transactions at a time. Nothing was changed.",
          );
        const category = kit.requireCategory(categories, input.category, {
          active: true,
        });
        for (const id of ids)
          await kit.requireRecord("transactions", id, "search_transactions");
        await finance.recategorize(
          create(p.BulkRequestSchema, {
            transactionIds: ids,
            categoryId: category.id,
          }),
        );
        return result(
          `Moved ${ids.length} transaction${ids.length === 1 ? "" : "s"} to ${categoryLabel(category)}.`,
          { moved: ids.length, category: categoryLabel(category) },
        );
      }, "Nothing was changed."),
  );

  registerCategoryTools(server, kit);
  registerBudgetTools(server, kit);
  registerRecurringTools(server, kit);
  registerRuleTools(server, kit);
  registerPlanTools(server, kit);
  registerImportTools(server, kit);
  return server;
}
