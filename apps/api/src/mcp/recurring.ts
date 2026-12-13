import { create } from "@bufbuild/protobuf";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.js";
import { money, parseAmount } from "../../../../packages/domain/src/money.js";
import {
  amountInput,
  booleanInput,
  InputProblem,
  monthInput,
  textInput,
  wholeInput,
} from "../mcp-input.js";
import { categoryLabel, result, type Toolkit, typeName } from "./toolkit.js";

const every = (months: number) =>
  months === 1
    ? "every month"
    : months === 12
      ? "every year"
      : `every ${months} months`;

/** Recurring commitments: rent, subscriptions, salary and other regular amounts. */
export function registerRecurringTools(server: McpServer, kit: Toolkit) {
  const { finance, reads, writes, context, requireCategory, requireRecord } =
    kit;
  const describe = (
    commitment: p.RecurringCommitment,
    categories: p.Category[],
    show: (minor: bigint) => string,
  ) => {
    const category = categories.find((c) => c.id === commitment.categoryId);
    return {
      id: commitment.id,
      description: commitment.description,
      category: categoryLabel(category),
      type: category ? typeName(category.type) : "expense",
      amount: show(commitment.amount?.minorUnits ?? 0n),
      frequency: every(commitment.intervalMonths),
      startMonth: commitment.startMonth,
      endMonth: commitment.endMonth || null,
      countsTowardBudget: commitment.contributesToBudget,
    };
  };

  server.registerTool(
    "list_recurring_commitments",
    {
      title: "List recurring commitments",
      description:
        "Lists regular amounts such as rent, subscriptions or salary that the forecast expects, with their IDs.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      reads(async () => {
        const { categories, currency, show } = await context();
        const items = (await finance.list("commitments"))
          .filter((c) => c.amount?.currencyCode === currency)
          .sort((a, b) => a.description.localeCompare(b.description))
          .map((c) => describe(c, categories, show));
        return result(
          items.length
            ? items
                .map(
                  (c) =>
                    `${c.description}: ${c.amount} ${c.frequency} in ${c.category}, from ${c.startMonth}${c.endMonth ? ` to ${c.endMonth}` : ""}${c.countsTowardBudget ? "" : ", on top of the budget"} (id ${c.id})`,
                )
                .join("\n")
            : "No recurring commitments.",
          { commitments: items },
        );
      }),
  );

  server.registerTool(
    "save_recurring_commitment",
    {
      title: "Add or update a recurring commitment",
      description:
        "Adds a regular income or expense, such as rent or a subscription, so forecasts include it. Pass id to change an existing one; only the fields given change. Confirm with the user first.",
      inputSchema: {
        id: z
          .string()
          .optional()
          .describe("ID from list_recurring_commitments, to update."),
        description: z
          .string()
          .optional()
          .describe("What it is, such as Rent. Required to add."),
        category: z
          .string()
          .optional()
          .describe("Category ID or name. Required to add."),
        amount: z
          .union([z.number(), z.string()])
          .optional()
          .describe(
            "Amount each time, in the user's currency. Required to add.",
          ),
        start_month: z
          .string()
          .optional()
          .describe("YYYY-MM of the first payment. Defaults to this month."),
        end_month: z
          .string()
          .optional()
          .describe('YYYY-MM of the last payment, or "none" for no end.'),
        every_months: z
          .union([z.number(), z.string()])
          .optional()
          .describe(
            "Months between payments: 1 monthly, 3 quarterly, 12 yearly.",
          ),
        counts_toward_budget: z
          .union([z.boolean(), z.string()])
          .optional()
          .describe(
            "true (default) if it is part of the category's budget; false to forecast it on top.",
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
        const { categories, currency, today, show } = await context();
        const existing = input.id?.trim()
          ? await requireRecord(
              "commitments",
              input.id,
              "list_recurring_commitments",
            )
          : undefined;
        const description = textInput(input.description, "description", 250);
        if (!existing && !description)
          throw new InputProblem("Describe it, for example Rent or Netflix.");
        if (!existing && !input.category?.trim())
          throw new InputProblem(
            "Say which category it belongs to. Call list_categories to see the options.",
          );
        if (!existing && (input.amount === undefined || input.amount === ""))
          throw new InputProblem("Give the amount each time, for example 900.");
        const commitment = create(p.RecurringCommitmentSchema, {
          ...(existing ?? {
            startMonth: today.slice(0, 7),
            intervalMonths: 1,
            contributesToBudget: true,
          }),
        });
        if (description) commitment.description = description;
        if (input.category?.trim())
          commitment.categoryId = requireCategory(categories, input.category, {
            active: true,
          }).id;
        if (input.amount !== undefined && input.amount !== "")
          commitment.amount = money(
            parseAmount(amountInput(input.amount, currency), currency),
            currency,
          );
        const start = monthInput(input.start_month, today, "start month");
        if (start) commitment.startMonth = start;
        const endText = (input.end_month ?? "").trim().toLowerCase();
        if (["none", "no end", "never"].includes(endText))
          commitment.endMonth = "";
        else {
          const end = monthInput(input.end_month, today, "end month");
          if (end) commitment.endMonth = end;
        }
        if (commitment.endMonth && commitment.endMonth < commitment.startMonth)
          throw new InputProblem(
            `The end month ${commitment.endMonth} is before the start month ${commitment.startMonth}.`,
          );
        const interval = wholeInput(
          input.every_months,
          "number of months between payments",
          1,
          120,
        );
        if (interval) commitment.intervalMonths = interval;
        const counts = booleanInput(input.counts_toward_budget);
        if (counts !== undefined) commitment.contributesToBudget = counts;
        const saved = await finance.save(
          "commitments",
          commitment,
          existing?.id,
        );
        const item = describe(saved, categories, show);
        return result(
          `${existing ? "Updated" : "Added"} ${item.description}: ${item.amount} ${item.frequency} in ${item.category}, from ${item.startMonth}${item.endMonth ? ` to ${item.endMonth}` : ""} (id ${item.id}).`,
          { commitment: item },
        );
      }),
  );

  server.registerTool(
    "delete_recurring_commitment",
    {
      title: "Delete a recurring commitment",
      description:
        "Deletes a recurring commitment by ID. Past transactions are not affected. Confirm with the user first.",
      inputSchema: {
        id: z
          .string()
          .optional()
          .describe("ID from list_recurring_commitments."),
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
        const commitment = await requireRecord(
          "commitments",
          input.id,
          "list_recurring_commitments",
        );
        await finance.remove("commitments", commitment.id, commitment.version);
        return result(`Deleted ${commitment.description}.`, {
          deleted: commitment.id,
        });
      }, "Nothing was deleted."),
  );
}
