import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { FastifyBaseLogger } from "fastify";
import { z } from "zod";

import type { FinanceUseCases } from "../../../../packages/application/src/finance-use-cases.js";
import type { ResourceMap } from "../../../../packages/application/src/ports.js";
import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.js";
import { dateString } from "../../../../packages/domain/src/finance.js";
import {
  DomainError,
  formatMoney,
} from "../../../../packages/domain/src/money.js";
import { InputProblem, wholeInput } from "../mcp-input.js";
import { scopes } from "../oauth.js";

/*
 * Shared building blocks for the assistant tools: result shapes, error
 * wording, the user's context (currency, today, categories) and lookups.
 * Each tool group lives in its own file and receives a Toolkit.
 */

export const typeName = (type: p.TransactionType) =>
  type === p.TransactionType.INCOME ? "income" : "expense";
/** Built-in categories have a slug and no stored name; "phone-internet" → "Phone internet". */
export const categoryLabel = (category: p.Category | undefined) =>
  category
    ? category.name ||
      category.slug
        .replace(/-/g, " ")
        .replace(/^./, (letter) => letter.toUpperCase())
    : "Unknown";
export const normalize = (value: string) =>
  value
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");

/** "income" or "expense" from loose text; undefined when blank. */
export function typeInput(value: string | undefined) {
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

export function result(
  text: string,
  data: Record<string, unknown>,
): CallToolResult {
  return {
    content: [{ type: "text", text }],
    structuredContent: data,
  };
}
export function failure(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

/** What each application error means for the person, and what to do next. */
export const domainMessages: Record<string, string> = {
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
    "Nothing has that ID. It may already be deleted; list or search again to get current IDs.",
  CONFLICT: "It changed in the meantime. Fetch it again, then retry.",
  NAME_REQUIRED: "A name is required.",
  NOT_BUDGETABLE:
    "That category is not set up for budgets. Turn on budgets for it with save_category first.",
  BUDGET_EXISTS:
    "A budget for that category already starts in that month. Update it instead, or pick another month.",
  BUDGET_TOO_SMALL:
    "That would leave the category's budget below zero for the month. Move a smaller amount.",
  CATEGORY_IN_USE:
    "That category already has transactions, so it cannot switch between income and expense.",
  IMPORT_SOURCE_REQUIRED:
    "Name where the file came from, for example the bank's name.",
  INVALID_MAPPING:
    "The column mapping names a column that is not in the file. Use the headers the preview returned.",
  COLUMN_COUNT_MISMATCH:
    "Some rows have a different number of columns from the header.",
  INVALID_FILE: "The file could not be read as CSV.",
  IMPORT_INVALID:
    "That import cannot be confirmed: it has no rows, or some rows have errors. Fix the file or mapping and preview it again.",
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
export async function run(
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

/** Everything a tool group needs, bound to one caller. */
export function toolkit(
  finance: FinanceUseCases,
  granted: string[],
  log?: FastifyBaseLogger,
) {
  const canWrite = granted.includes(scopes.write);
  const readOnly = () =>
    failure(
      'This connection can only read. To make changes, disconnect Personal Finance in the assistant\'s connector settings, connect again and tick "Make changes" on the approval page.',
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
    ...(transaction.reversesTransactionId
      ? { reverses: transaction.reversesTransactionId }
      : {}),
    ...(transaction.reversedByTransactionId
      ? { reversedBy: transaction.reversedByTransactionId }
      : {}),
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

  /** A category by ID, slug or name; refuses with a sentence when none matches. */
  const requireCategory = (
    categories: p.Category[],
    wanted: string | undefined,
    options: { active?: boolean; type?: "income" | "expense" } = {},
  ) => {
    const name = (wanted ?? "").trim();
    if (!name)
      throw new InputProblem(
        "Say which category. Call list_categories to see the options.",
      );
    const category = findCategory(categories, name);
    if (!category)
      throw new InputProblem(
        `No category called "${name}". Call list_categories to see the options.`,
      );
    if (options.active && category.archived)
      throw new InputProblem(
        `${categoryLabel(category)} is archived. Pick an active category, or restore it with save_category.`,
      );
    if (options.type && typeName(category.type) !== options.type)
      throw new InputProblem(
        `${categoryLabel(category)} is an ${typeName(category.type)} category; this needs an ${options.type} category.`,
      );
    return category;
  };
  /** Looks a record up by ID with a sentence that names the list tool to use. */
  const requireRecord = async <K extends keyof ResourceMap>(
    resource: K,
    id: string | undefined,
    listTool: string,
  ): Promise<ResourceMap[K]> => {
    const key = (id ?? "").trim();
    if (!key)
      throw new InputProblem(`Give the ID. Call ${listTool} to find it.`);
    try {
      return await finance.get(resource, key);
    } catch (error) {
      if (error instanceof DomainError && error.code === "NOT_FOUND")
        throw new InputProblem(
          `Nothing has the ID "${key}". Call ${listTool} to get current IDs.`,
        );
      throw error;
    }
  };
  return {
    finance,
    canWrite,
    requireCategory,
    requireRecord,
    reads,
    writes,
    context,
    findCategory,
    describe,
    looseNumber,
    period,
    periodInput,
  };
}
export type Toolkit = ReturnType<typeof toolkit>;
