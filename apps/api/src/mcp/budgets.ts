import { create } from "@bufbuild/protobuf";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.js";
import { money, parseAmount } from "../../../../packages/domain/src/money.js";
import { amountInput, InputProblem, monthInput } from "../mcp-input.js";
import { categoryLabel, failure, result, type Toolkit } from "./toolkit.js";

const monthName = (month: string) =>
  new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-15T12:00:00Z`));
const span = (budget: p.Budget) =>
  !budget.endMonth
    ? `from ${monthName(budget.startMonth)} on`
    : budget.endMonth === budget.startMonth
      ? `for ${monthName(budget.startMonth)} only`
      : `from ${monthName(budget.startMonth)} to ${monthName(budget.endMonth)}`;

/** Budget tools: list, set for a month or a range, delete, copy. */
export function registerBudgetTools(server: McpServer, kit: Toolkit) {
  const { finance, reads, writes, context, requireCategory, requireRecord } =
    kit;

  server.registerTool(
    "list_budgets",
    {
      title: "List budgets",
      description:
        "Lists every budget the user has set: each category's default monthly budget, and budgets for a single month or a range of months, with the IDs to update or delete them. For spending against budgets, use get_budget_status.",
      inputSchema: {
        category: z
          .string()
          .optional()
          .describe("Only budgets for this category ID or name."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      reads(async () => {
        const { categories, currency, show } = await context();
        const only = input.category?.trim()
          ? requireCategory(categories, input.category)
          : undefined;
        const name = (id: string) =>
          categoryLabel(categories.find((c) => c.id === id));
        const defaults = categories
          .filter(
            (c) =>
              !c.archived &&
              c.budgetable &&
              c.defaultBudget?.currencyCode === currency &&
              (!only || c.id === only.id),
          )
          .map((c) => ({
            category: categoryLabel(c),
            amount: show(c.defaultBudget?.minorUnits ?? 0n),
          }));
        const budgets = (await finance.list("budgets"))
          .filter(
            (b) =>
              b.amount?.currencyCode === currency &&
              (!only || b.categoryId === only.id),
          )
          .sort(
            (a, b) =>
              name(a.categoryId).localeCompare(name(b.categoryId)) ||
              a.startMonth.localeCompare(b.startMonth),
          )
          .map((b) => ({
            id: b.id,
            category: name(b.categoryId),
            amount: show(b.amount?.minorUnits ?? 0n),
            startMonth: b.startMonth,
            endMonth: b.endMonth || null,
            period: span(b),
          }));
        const lines = [
          defaults.length
            ? `Default monthly budgets: ${defaults.map((d) => `${d.category} ${d.amount}`).join(", ")}.`
            : "No default monthly budgets.",
          ...(budgets.length
            ? budgets.map(
                (b) => `${b.category}: ${b.amount} ${b.period} (id ${b.id})`,
              )
            : ["No month-specific budgets."]),
        ];
        return result(lines.join("\n"), { defaults, budgets });
      }),
  );

  server.registerTool(
    "set_budget",
    {
      title: "Set a budget",
      description:
        "Sets how much the user wants to spend in a category. With only start_month, the budget applies from that month on; set end_month to the same month for just that month, or to a later month for a range. To change the default for every month, use save_category with default_monthly_budget. Setting the same category and start month again replaces the amount. Confirm with the user first.",
      inputSchema: {
        category: z.string().optional().describe("Category ID or name."),
        amount: z
          .union([z.number(), z.string()])
          .optional()
          .describe("Amount per month, in the user's currency."),
        start_month: z
          .string()
          .optional()
          .describe("YYYY-MM. Defaults to the current month."),
        end_month: z
          .string()
          .optional()
          .describe(
            "YYYY-MM, last month it applies. Omit for no end; same as start_month for one month only.",
          ),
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
        const { categories, currency, today, show } = await context();
        const category = requireCategory(categories, input.category, {
          active: true,
        });
        if (!category.budgetable)
          return failure(
            `${categoryLabel(category)} is not set up for budgets. Turn budgets on for it with save_category (budgeted true) first. Nothing was saved.`,
          );
        const amount = parseAmount(
          amountInput(input.amount, currency, "budget"),
          currency,
        );
        const startMonth =
          monthInput(input.start_month, today, "start month") ??
          today.slice(0, 7);
        const endMonth = monthInput(input.end_month, today, "end month") ?? "";
        if (endMonth && endMonth < startMonth)
          throw new InputProblem(
            `The end month ${endMonth} is before the start month ${startMonth}.`,
          );
        const existing = (await finance.list("budgets")).find(
          (b) =>
            b.categoryId === category.id &&
            b.startMonth === startMonth &&
            b.amount?.currencyCode === currency,
        );
        const saved = await finance.save(
          "budgets",
          create(p.BudgetSchema, {
            categoryId: category.id,
            startMonth,
            endMonth,
            amount: money(amount, currency),
            version: existing?.version ?? 0,
          }),
          existing?.id,
        );
        return result(
          `${existing ? "Changed" : "Set"} the ${categoryLabel(category)} budget to ${show(amount)} a month ${span(saved)} (id ${saved.id}).`,
          {
            budget: {
              id: saved.id,
              category: categoryLabel(category),
              amount: show(amount),
              startMonth: saved.startMonth,
              endMonth: saved.endMonth || null,
            },
          },
        );
      }),
  );

  server.registerTool(
    "delete_budget",
    {
      title: "Delete a budget",
      description:
        "Deletes one month-specific or range budget by ID from list_budgets. The category's default monthly budget then applies again; to remove that, use save_category with default_monthly_budget none. Confirm with the user first.",
      inputSchema: {
        id: z.string().optional().describe("Budget ID from list_budgets."),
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
        const { categories, show } = await context();
        const budget = await requireRecord("budgets", input.id, "list_budgets");
        await finance.remove("budgets", budget.id, budget.version);
        return result(
          `Deleted the ${categoryLabel(categories.find((c) => c.id === budget.categoryId))} budget of ${show(budget.amount?.minorUnits ?? 0n)} ${span(budget)}.`,
          { deleted: budget.id },
        );
      }, "Nothing was deleted."),
  );

  server.registerTool(
    "copy_budgets",
    {
      title: "Copy budgets",
      description:
        'Copies the budgets in effect in one month to other months, like the app\'s "Copy to next month". Give from_month and to_months, or from_year and to_year to copy a whole year month by month. Confirm with the user first.',
      inputSchema: {
        from_month: z.string().optional().describe("YYYY-MM to copy from."),
        to_months: z
          .union([z.array(z.string()), z.string()])
          .optional()
          .describe("One or more YYYY-MM months to copy to."),
        from_year: z.union([z.number(), z.string()]).optional(),
        to_year: z.union([z.number(), z.string()]).optional(),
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
        const { today } = await context();
        const year = (value: number | string | undefined, field: string) => {
          if (value === undefined || value === "") return undefined;
          const number = Number(value);
          if (!Number.isInteger(number) || number < 1900 || number > 9999)
            throw new InputProblem(`The ${field} must be a year such as 2027.`);
          return number;
        };
        const fromYear = year(input.from_year, "from_year");
        const toYear = year(input.to_year, "to_year");
        if (fromYear !== undefined || toYear !== undefined) {
          if (fromYear === undefined || toYear === undefined)
            throw new InputProblem("Give both from_year and to_year.");
          await finance.copyBudgets(
            create(p.BudgetCopyRequestSchema, {
              sourceYear: fromYear,
              targetYear: toYear,
            }),
          );
          return result(
            `Copied each month's budgets from ${fromYear} to the same month in ${toYear}.`,
            { fromYear, toYear },
          );
        }
        const from =
          monthInput(input.from_month, today, "month to copy from") ??
          today.slice(0, 7);
        const targets = (
          Array.isArray(input.to_months)
            ? input.to_months
            : String(input.to_months ?? "")
                .split(",")
                .filter((month) => month.trim())
        ).map((month) => monthInput(month, today, "month to copy to") ?? "");
        if (!targets.length)
          throw new InputProblem(
            "Say which months to copy to, for example next month.",
          );
        if (targets.length > 120)
          throw new InputProblem("Copy to at most 120 months at a time.");
        if (targets.includes(from))
          throw new InputProblem("A month cannot be copied onto itself.");
        await finance.copyBudgets(
          create(p.BudgetCopyRequestSchema, {
            sourceMonth: from,
            targetMonths: targets,
          }),
        );
        return result(
          `Copied the budgets from ${monthName(from)} to ${targets.map(monthName).join(", ")}.`,
          { from, to: targets },
        );
      }),
  );

  server.registerTool(
    "move_budget",
    {
      title: "Move budget between categories",
      description:
        "Moves part of one category's budget to another for a single month, for example to cover overspending in Dining from what is left in Transport. Only that month changes; the months around it keep their budgets. Both changes happen together or not at all. Confirm with the user first.",
      inputSchema: {
        from_category: z
          .string()
          .optional()
          .describe("Category ID or name to take budget from."),
        to_category: z
          .string()
          .optional()
          .describe("Category ID or name to give budget to."),
        amount: z
          .union([z.number(), z.string()])
          .optional()
          .describe("Amount to move, in the user's currency."),
        month: z
          .string()
          .optional()
          .describe("YYYY-MM. Defaults to the current month."),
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
        const { categories, currency, today, show } = await context();
        const from = requireCategory(categories, input.from_category, {
          active: true,
        });
        const to = requireCategory(categories, input.to_category, {
          active: true,
        });
        if (from.id === to.id)
          throw new InputProblem(
            "Pick two different categories. Nothing was changed.",
          );
        const amount = parseAmount(
          amountInput(input.amount, currency, "amount to move"),
          currency,
        );
        const month =
          monthInput(input.month, today, "month") ?? today.slice(0, 7);
        const saved = await finance.moveBudget(
          create(p.BudgetMoveRequestSchema, {
            month,
            fromCategoryId: from.id,
            toCategoryId: to.id,
            amount: money(amount, currency),
          }),
        );
        const [fromBudget, toBudget] = saved;
        return result(
          `Moved ${show(amount)} from ${categoryLabel(from)} to ${categoryLabel(to)} for ${monthName(month)}. ${categoryLabel(from)} is now ${show(fromBudget?.amount?.minorUnits ?? 0n)} and ${categoryLabel(to)} ${show(toBudget?.amount?.minorUnits ?? 0n)} that month, before repeating costs.`,
          {
            month,
            moved: show(amount),
            budgets: saved.map((b) => ({
              id: b.id,
              category: categoryLabel(
                categories.find((c) => c.id === b.categoryId),
              ),
              amount: show(b.amount?.minorUnits ?? 0n),
            })),
          },
        );
      }, "Nothing was changed."),
  );
}
