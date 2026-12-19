import { create } from "@bufbuild/protobuf";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.js";
import {
  categoryPalette,
  categorySymbols,
  paletteColor,
  paletteHex,
} from "../../../../packages/domain/src/appearance.js";
import { money, parseAmount } from "../../../../packages/domain/src/money.js";
import {
  amountInput,
  booleanInput,
  InputProblem,
  textInput,
} from "../mcp-input.js";
import {
  categoryLabel,
  failure,
  result,
  type Toolkit,
  typeInput,
  typeName,
} from "./toolkit.js";

/** Category tools: create, rename, budget defaults, archive. */
export function registerCategoryTools(server: McpServer, kit: Toolkit) {
  const { finance, writes, context, requireCategory, findCategory } = kit;

  server.registerTool(
    "save_category",
    {
      title: "Create or update a category",
      description:
        "Creates a category, or changes one when `category` names an existing one. Can rename it, turn budgets on or off, set the default monthly budget, change its colour, or archive and restore it. Confirm with the user first.",
      inputSchema: {
        category: z
          .string()
          .optional()
          .describe("Existing category ID or name to update. Omit to create."),
        name: z.string().optional().describe("New name. Required to create."),
        type: z
          .string()
          .optional()
          .describe(
            "income or expense. Required to create; cannot change once the category has transactions.",
          ),
        budgeted: z
          .union([z.boolean(), z.string()])
          .optional()
          .describe("Whether the category appears on the Budgets page."),
        default_monthly_budget: z
          .union([z.number(), z.string()])
          .optional()
          .describe(
            'Budget that applies every month unless a month has its own. "none" removes it.',
          ),
        color: z
          .string()
          .optional()
          .describe(
            `One of the app's category colours: ${categoryPalette.map((c) => c.name).join(", ")}.`,
          ),
        symbol: z
          .string()
          .optional()
          .describe(
            `Symbol shown on the category's tile: ${categorySymbols.join(", ")}.`,
          ),
        archived: z
          .union([z.boolean(), z.string()])
          .optional()
          .describe(
            "true hides the category from new entries; false restores it.",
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
        const { categories, currency, show } = await context();
        const existing = input.category?.trim()
          ? requireCategory(categories, input.category)
          : undefined;
        const name = textInput(input.name, "name", 100);
        if (!existing) {
          if (!name)
            return failure("Give the new category a name. Nothing was saved.");
          const clash = findCategory(categories, name);
          if (clash)
            return failure(
              `A category called ${categoryLabel(clash)} already exists${clash.archived ? " (archived; restore it with archived false)" : ""}. Nothing was saved.`,
            );
        }
        const type = typeInput(input.type);
        if (!existing && !type)
          return failure(
            'Say whether the new category is for "income" or "expense". Nothing was saved.',
          );
        const colorText = (input.color ?? "").trim();
        const named = colorText ? paletteColor(colorText) : undefined;
        if (colorText && !named)
          throw new InputProblem(
            `Pick one of the category colours: ${categoryPalette.map((c) => c.name).join(", ")}. "${colorText}" is not one of them.`,
          );
        const color = named ? paletteHex(named) : "";
        const symbol = (input.symbol ?? "").trim();
        if (symbol && !(categorySymbols as readonly string[]).includes(symbol))
          throw new InputProblem(
            `Pick one of the symbols: ${categorySymbols.join(", ")}. "${symbol}" is not one of them.`,
          );
        const budgetText = String(input.default_monthly_budget ?? "").trim();
        const clearBudget = ["none", "no", "0", "remove", ""].includes(
          budgetText.toLowerCase(),
        );
        const category = create(p.CategorySchema, {
          ...(existing ?? {
            // A new category takes the next colour in the palette, so
            // categories added one after another stay easy to tell apart.
            color: paletteHex(
              categoryPalette[categories.length % categoryPalette.length]
                ?.name ?? "gray",
            ),
            icon: "tag",
            budgetable: true,
            archived: false,
            position: categories.length,
          }),
          ...(name ? { name } : {}),
          ...(type
            ? {
                type:
                  type === "income"
                    ? p.TransactionType.INCOME
                    : p.TransactionType.EXPENSE,
              }
            : {}),
          ...(color ? { color } : {}),
          ...(symbol ? { icon: symbol } : {}),
        });
        const budgeted = booleanInput(input.budgeted);
        if (budgeted !== undefined) category.budgetable = budgeted;
        const archived = booleanInput(input.archived);
        if (archived !== undefined) category.archived = archived;
        if (input.default_monthly_budget !== undefined) {
          if (clearBudget) delete category.defaultBudget;
          else
            category.defaultBudget = money(
              parseAmount(
                amountInput(input.default_monthly_budget, currency, "budget"),
                currency,
              ),
              currency,
            );
        }
        const saved = await finance.save("categories", category, existing?.id);
        const budget = saved.defaultBudget
          ? `, default budget ${show(saved.defaultBudget.minorUnits)} a month`
          : "";
        return result(
          `${existing ? "Updated" : "Created"} ${typeName(saved.type)} category ${categoryLabel(saved)}${saved.archived ? " (archived)" : ""}${saved.budgetable ? "" : ", not budgeted"}${budget} (id ${saved.id}).`,
          {
            category: {
              id: saved.id,
              name: categoryLabel(saved),
              type: typeName(saved.type),
              budgeted: saved.budgetable,
              archived: saved.archived,
              defaultMonthlyBudget: saved.defaultBudget
                ? show(saved.defaultBudget.minorUnits)
                : null,
            },
          },
        );
      }),
  );

  server.registerTool(
    "delete_category",
    {
      title: "Delete a category",
      description:
        "Removes a category from use. Its past transactions keep it, so it is archived rather than erased and can be restored with save_category. Confirm with the user first.",
      inputSchema: {
        category: z.string().optional().describe("Category ID or name."),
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
        const { categories } = await context();
        const category = requireCategory(categories, input.category);
        if (category.archived)
          return result(`${categoryLabel(category)} is already archived.`, {
            category: { id: category.id, archived: true },
          });
        await finance.remove("categories", category.id, category.version);
        return result(
          `Archived ${categoryLabel(category)}. Its past transactions keep the category; restore it any time with save_category.`,
          { category: { id: category.id, archived: true } },
        );
      }, "Nothing was changed."),
  );
}
