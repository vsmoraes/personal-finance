import { create } from "@bufbuild/protobuf";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.js";
import { parseAmount } from "../../../../packages/domain/src/money.js";
import {
  booleanInput,
  filterAmountInput,
  InputProblem,
  textInput,
  wholeInput,
} from "../mcp-input.js";
import { categoryLabel, result, type Toolkit } from "./toolkit.js";

/** Categorization rules: create, edit, delete, preview and apply. */
export function registerRuleTools(server: McpServer, kit: Toolkit) {
  const {
    finance,
    reads,
    writes,
    context,
    requireCategory,
    requireRecord,
    describe: describeTransaction,
  } = kit;
  const describe = (
    rule: p.CategorizationRule,
    categories: p.Category[],
    show: (minor: bigint) => string,
  ) => {
    const conditions = [
      rule.counterpartyContains &&
        `merchant contains "${rule.counterpartyContains}"`,
      rule.noteContains && `note contains "${rule.noteContains}"`,
      rule.importSourceContains &&
        `import source contains "${rule.importSourceContains}"`,
      rule.minMinorUnits !== undefined &&
        `amount at least ${show(rule.minMinorUnits)}`,
      rule.maxMinorUnits !== undefined &&
        `amount at most ${show(rule.maxMinorUnits)}`,
    ].filter(Boolean) as string[];
    return {
      id: rule.id,
      name: rule.name,
      category: categoryLabel(categories.find((c) => c.id === rule.categoryId)),
      priority: rule.priority,
      enabled: rule.enabled,
      conditions: conditions.length ? conditions : ["every transaction"],
      includeInBudget:
        rule.includeInBudget === undefined
          ? "unchanged"
          : rule.includeInBudget
            ? "include"
            : "exclude",
      continueMatching: rule.continueMatching,
    };
  };

  server.registerTool(
    "list_rules",
    {
      title: "List categorization rules",
      description:
        "Lists the rules that file transactions into categories automatically, in the order they run, with their IDs.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      reads(async () => {
        const { categories, show } = await context();
        const rules = (await finance.list("rules"))
          .sort(
            (a, b) => a.priority - b.priority || a.name.localeCompare(b.name),
          )
          .map((rule) => describe(rule, categories, show));
        return result(
          rules.length
            ? rules
                .map(
                  (r) =>
                    `${r.name}${r.enabled ? "" : " (off)"}: ${r.conditions.join(" and ")} → ${r.category} (priority ${r.priority}, id ${r.id})`,
                )
                .join("\n")
            : "No categorization rules.",
          { rules },
        );
      }),
  );

  server.registerTool(
    "save_rule",
    {
      title: "Add or update a categorization rule",
      description:
        "Adds a rule that puts matching transactions into a category, for example merchant contains Mercadona → Groceries. Pass id to change an existing rule; only the fields given change. New rules apply to imports and to apply_rules. Confirm with the user first.",
      inputSchema: {
        id: z.string().optional().describe("ID from list_rules, to update."),
        name: z.string().optional().describe("Short name. Required to add."),
        category: z
          .string()
          .optional()
          .describe("Category ID or name it assigns. Required to add."),
        merchant_contains: z.string().optional(),
        note_contains: z.string().optional(),
        import_source_contains: z.string().optional(),
        min_amount: z
          .union([z.number(), z.string()])
          .optional()
          .describe('In the user\'s currency; "none" removes it.'),
        max_amount: z
          .union([z.number(), z.string()])
          .optional()
          .describe('In the user\'s currency; "none" removes it.'),
        priority: z
          .union([z.number(), z.string()])
          .optional()
          .describe("Lower numbers run first. Default 0."),
        enabled: z.union([z.boolean(), z.string()]).optional(),
        include_in_budget: z
          .union([z.boolean(), z.string()])
          .optional()
          .describe(
            'true or false to set whether matches count toward the budget; "unchanged" leaves them as they are.',
          ),
        continue_matching: z
          .union([z.boolean(), z.string()])
          .optional()
          .describe("Let later rules run after this one matches."),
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
        const existing = input.id?.trim()
          ? await requireRecord("rules", input.id, "list_rules")
          : undefined;
        const name = textInput(input.name, "name", 100);
        if (!existing && !name)
          throw new InputProblem("Give the rule a short name.");
        if (!existing && !input.category?.trim())
          throw new InputProblem(
            "Say which category the rule assigns. Call list_categories to see the options.",
          );
        const rule = create(p.CategorizationRuleSchema, {
          ...(existing ?? { enabled: true, priority: 0 }),
        });
        if (name) rule.name = name;
        if (input.category?.trim()) {
          const category = requireCategory(categories, input.category, {
            active: true,
          });
          rule.categoryId = category.id;
          rule.type = category.type;
        }
        const text = (value: string | undefined, field: string) =>
          value === undefined ? undefined : textInput(value, field, 200);
        const merchant = text(input.merchant_contains, "merchant text");
        if (merchant !== undefined) rule.counterpartyContains = merchant;
        const note = text(input.note_contains, "note text");
        if (note !== undefined) rule.noteContains = note;
        const source = text(input.import_source_contains, "import source");
        if (source !== undefined) rule.importSourceContains = source;
        const bound = (
          value: number | string | undefined,
          field: string,
        ): bigint | null | undefined => {
          if (value === undefined) return undefined;
          if (
            ["none", "", "remove"].includes(String(value).trim().toLowerCase())
          )
            return null;
          const decimal = filterAmountInput(value, currency, field);
          return decimal === undefined
            ? undefined
            : parseAmount(decimal, currency);
        };
        const min = bound(input.min_amount, "minimum amount");
        if (min === null) delete rule.minMinorUnits;
        else if (min !== undefined) rule.minMinorUnits = min;
        const max = bound(input.max_amount, "maximum amount");
        if (max === null) delete rule.maxMinorUnits;
        else if (max !== undefined) rule.maxMinorUnits = max;
        if (
          rule.minMinorUnits !== undefined &&
          rule.maxMinorUnits !== undefined &&
          rule.minMinorUnits > rule.maxMinorUnits
        )
          throw new InputProblem(
            "The minimum amount is larger than the maximum amount.",
          );
        // Amount bounds are in the user's currency.
        rule.currencyCode =
          rule.minMinorUnits !== undefined || rule.maxMinorUnits !== undefined
            ? currency
            : "";
        const priority = wholeInput(input.priority, "priority", -1000, 1000);
        if (priority !== undefined) rule.priority = priority;
        const enabled = booleanInput(input.enabled);
        if (enabled !== undefined) rule.enabled = enabled;
        if (input.include_in_budget !== undefined) {
          const keep = ["unchanged", "keep", ""].includes(
            String(input.include_in_budget).trim().toLowerCase(),
          );
          if (keep) delete rule.includeInBudget;
          else {
            const include = booleanInput(input.include_in_budget);
            if (include !== undefined) rule.includeInBudget = include;
          }
        }
        const more = booleanInput(input.continue_matching);
        if (more !== undefined) rule.continueMatching = more;
        const saved = await finance.save("rules", rule, existing?.id);
        const item = describe(saved, categories, show);
        return result(
          `${existing ? "Updated" : "Added"} rule ${item.name}: ${item.conditions.join(" and ")} → ${item.category} (id ${item.id}). Call apply_rules to file existing transactions with it.`,
          { rule: item },
        );
      }),
  );

  server.registerTool(
    "delete_rule",
    {
      title: "Delete a categorization rule",
      description:
        "Deletes a rule by ID. Transactions it already filed keep their category. Confirm with the user first.",
      inputSchema: {
        id: z.string().optional().describe("ID from list_rules."),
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
        const rule = await requireRecord("rules", input.id, "list_rules");
        await finance.remove("rules", rule.id, rule.version);
        return result(`Deleted rule ${rule.name}.`, { deleted: rule.id });
      }, "Nothing was deleted."),
  );

  const matchesSummary = async (matches: p.RuleMatch[], applied: boolean) => {
    const { categories, show } = await context();
    const rules = await finance.list("rules");
    const byTransaction = new Map<string, p.RuleMatch>();
    for (const match of matches) byTransaction.set(match.transactionId, match);
    const rows = await Promise.all(
      [...byTransaction.values()].slice(0, 25).map(async (match) => {
        const transaction = await finance.get(
          "transactions",
          match.transactionId,
        );
        return {
          transaction: describeTransaction(transaction, categories, show),
          newCategory: categoryLabel(
            categories.find((c) => c.id === match.categoryId),
          ),
          rule: rules.find((r) => r.id === match.ruleId)?.name ?? "",
        };
      }),
    );
    const count = byTransaction.size;
    const verb = applied ? "Recategorised" : "Rules would recategorise";
    return result(
      [
        count
          ? `${verb} ${count} transaction${count === 1 ? "" : "s"}${count > rows.length ? `; the first ${rows.length}:` : ":"}`
          : "No transactions match the rules.",
        ...rows.map(
          (r) =>
            `${r.transaction.date} · ${r.transaction.amount} · ${r.transaction.merchant || r.transaction.category} → ${r.newCategory} (rule ${r.rule})`,
        ),
        ...(!applied && count
          ? ["Nothing has changed yet. Call apply_rules to make these changes."]
          : []),
      ].join("\n"),
      { count, applied, changes: rows },
    );
  };
  const rulesInput = {
    transaction_ids: z
      .array(z.string())
      .optional()
      .describe("Only these transactions. Omit for all."),
    overwrite_manual: z
      .union([z.boolean(), z.string()])
      .optional()
      .describe(
        "Also change transactions whose category was chosen by hand. Default false.",
      ),
  };
  const request = (
    input: {
      transaction_ids?: string[] | undefined;
      overwrite_manual?: boolean | string | undefined;
    },
    apply: boolean,
  ) => {
    const ids = (input.transaction_ids ?? [])
      .map((id) => id.trim())
      .filter(Boolean);
    if (ids.length > 1000)
      throw new InputProblem("Pass at most 1000 transaction IDs at a time.");
    return create(p.BulkRequestSchema, {
      transactionIds: ids,
      overwriteManual: booleanInput(input.overwrite_manual) ?? false,
      apply,
    });
  };

  server.registerTool(
    "preview_rules",
    {
      title: "Preview categorization rules",
      description:
        "Shows which existing transactions the enabled rules would move to another category, without changing anything.",
      inputSchema: rulesInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      reads(async () =>
        matchesSummary(
          (await finance.previewRules(request(input, false))).matches,
          false,
        ),
      ),
  );

  server.registerTool(
    "apply_rules",
    {
      title: "Apply categorization rules",
      description:
        "Runs the enabled rules over existing transactions and changes their categories. Use preview_rules first and confirm with the user.",
      inputSchema: rulesInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (input) =>
      writes(async () =>
        matchesSummary(
          (await finance.previewRules(request(input, true))).matches,
          true,
        ),
      ),
  );
}
