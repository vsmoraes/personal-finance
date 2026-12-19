import { clone, create } from "@bufbuild/protobuf";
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
import { categoryLabel, result, type Toolkit } from "./toolkit.js";

/** What-if plans (scenarios), the forecast and the year report. */
export function registerPlanTools(server: McpServer, kit: Toolkit) {
  const {
    finance,
    reads,
    writes,
    context,
    requireCategory,
    requireRecord,
    looseNumber,
  } = kit;
  const describe = (
    plan: p.Scenario,
    categories: p.Category[],
    show: (minor: bigint) => string,
  ) => ({
    id: plan.id,
    name: plan.name,
    changes: plan.overrides
      .slice()
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((o) => ({
        month: o.month,
        category: categoryLabel(categories.find((c) => c.id === o.categoryId)),
        amount: show(o.amount?.minorUnits ?? 0n),
        kind: o.additional ? "extra" : "replaces the budget",
      })),
  });
  const planByName = async (wanted: string | undefined) => {
    const key = (wanted ?? "").trim();
    if (!key) return undefined;
    const plans = await finance.list("scenarios");
    const plan =
      plans.find((s) => s.id === key) ??
      plans.find((s) => s.name.toLowerCase() === key.toLowerCase());
    if (!plan)
      throw new InputProblem(
        `No what-if plan called "${key}". Call list_plans to see them.`,
      );
    return plan;
  };

  server.registerTool(
    "list_plans",
    {
      title: "List what-if plans",
      description:
        "Lists the user's what-if plans: changes to future months, such as a holiday or a raise, that the forecast can include.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () =>
      reads(async () => {
        const { categories, show } = await context();
        const plans = (await finance.list("scenarios")).map((plan) =>
          describe(plan, categories, show),
        );
        return result(
          plans.length
            ? plans
                .map(
                  (plan) =>
                    `${plan.name} (id ${plan.id}): ${plan.changes.length ? plan.changes.map((c) => `${c.month} ${c.category} ${c.amount} ${c.kind}`).join("; ") : "no changes yet"}`,
                )
                .join("\n")
            : "No what-if plans.",
          { plans },
        );
      }),
  );

  server.registerTool(
    "save_plan",
    {
      title: "Create or update a what-if plan",
      description:
        "Creates a what-if plan, or updates one when `plan` names it. `changes` replaces the plan's whole list of changes, so include the ones to keep. Each change sets a category's amount for a month: extra true adds to the usual budget, false replaces it. Confirm with the user first.",
      inputSchema: {
        plan: z
          .string()
          .optional()
          .describe("Existing plan ID or name to update. Omit to create."),
        name: z.string().optional().describe("Plan name. Required to create."),
        changes: z
          .array(
            z.object({
              month: z.string().optional().describe("YYYY-MM."),
              category: z.string().optional().describe("Category ID or name."),
              amount: looseNumber.describe("Amount in the user's currency."),
              extra: z
                .union([z.boolean(), z.string()])
                .optional()
                .describe(
                  "true adds to the budget; false (default) replaces it.",
                ),
            }),
          )
          .optional(),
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
        const existing = await planByName(input.plan);
        const name = textInput(input.name, "name", 100);
        if (!existing && !name)
          throw new InputProblem("Give the plan a name, such as Summer trip.");
        if (input.changes && input.changes.length > 500)
          throw new InputProblem("A plan can have at most 500 changes.");
        const plan = existing
          ? clone(p.ScenarioSchema, existing)
          : create(p.ScenarioSchema);
        if (name) plan.name = name;
        if (input.changes)
          plan.overrides = input.changes.map((change, index) => {
            const label = `change ${index + 1}`;
            const month = monthInput(change.month, today, `${label} month`);
            if (!month)
              throw new InputProblem(
                `Give the month for ${label}, as YYYY-MM.`,
              );
            return create(p.ScenarioOverrideSchema, {
              month,
              categoryId: requireCategory(categories, change.category).id,
              amount: money(
                parseAmount(
                  amountInput(change.amount, currency, `${label} amount`),
                  currency,
                ),
                currency,
              ),
              additional: booleanInput(change.extra) ?? false,
            });
          });
        const saved = await finance.save("scenarios", plan, existing?.id);
        const item = describe(saved, categories, show);
        return result(
          `${existing ? "Updated" : "Created"} plan ${item.name} with ${item.changes.length} change${item.changes.length === 1 ? "" : "s"} (id ${item.id}). Call get_forecast with this plan to see its effect.`,
          { plan: item },
        );
      }),
  );

  server.registerTool(
    "delete_plan",
    {
      title: "Delete a what-if plan",
      description:
        "Deletes a what-if plan by ID or name. Confirm with the user first.",
      inputSchema: {
        plan: z.string().optional().describe("Plan ID or name."),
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
        const plan =
          (await planByName(input.plan)) ??
          (await requireRecord("scenarios", input.plan, "list_plans"));
        await finance.remove("scenarios", plan.id, plan.version);
        return result(`Deleted plan ${plan.name}.`, { deleted: plan.id });
      }, "Nothing was deleted."),
  );

  const yearRows = (
    response: p.ReportResponse,
    show: (minor: bigint) => string,
  ) =>
    response.rows.map((row) => ({
      month: row.key,
      income: show(row.income),
      expenses: show(row.expenses),
      net: show(row.netSavings),
      kind: row.actual ? "actual" : "forecast",
    }));

  server.registerTool(
    "get_forecast",
    {
      title: "Get forecast",
      description:
        "Month-by-month income, expenses and net savings for a year: actual figures for past months and a forecast for the rest, from budgets, recurring commitments and optionally a what-if plan. Also says how every what-if plan would change the year's savings, and with a plan, the savings without it.",
      inputSchema: {
        year: looseNumber.describe("Calendar year. Defaults to this year."),
        plan: z
          .string()
          .optional()
          .describe("What-if plan ID or name to include."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      reads(async () => {
        const { currency, today, show } = await context();
        const year =
          wholeInput(input.year, "year", 1900, 9999) ??
          Number(today.slice(0, 4));
        const plan = await planByName(input.plan);
        const response = await finance.report(
          "forecast",
          create(p.ReportRequestSchema, {
            year,
            currencyCode: currency,
            scenarioId: plan?.id ?? "",
          }),
        );
        const months = yearRows(response, show);
        const totals = response.totals;
        const plans = await finance.list("scenarios");
        const signed = (minor: bigint) =>
          `${minor < 0n ? "−" : "+"}${show(minor < 0n ? -minor : minor)}`;
        const impacts = response.scenarioImpacts.map((impact) => ({
          plan: plans.find((item) => item.id === impact.scenarioId)?.name ?? "",
          netSavings: show(impact.netSavings),
          change: signed(impact.difference),
        }));
        const without = response.baseline.length
          ? response.baseline.reduce((sum, row) => sum + row.netSavings, 0n)
          : undefined;
        return result(
          [
            `${year}${plan ? ` with plan ${plan.name}` : ""}: income ${show(totals?.income ?? 0n)}, expenses ${show(totals?.expenses ?? 0n)}, net savings ${show(totals?.netSavings ?? 0n)} (past months actual, the rest forecast).`,
            ...(without !== undefined
              ? [`Without the plan: net savings ${show(without)}.`]
              : []),
            ...(impacts.length
              ? [
                  `What-if plans: ${impacts.map((i) => `${i.plan} ${i.change} (savings ${i.netSavings})`).join("; ")}.`,
                ]
              : []),
            ...months.map(
              (m) =>
                `${m.month} (${m.kind}): income ${m.income}, expenses ${m.expenses}, net ${m.net}`,
            ),
          ].join("\n"),
          {
            year,
            plan: plan?.name ?? null,
            months,
            withoutPlan: without === undefined ? null : show(without),
            plans: impacts,
          },
        );
      }),
  );

  server.registerTool(
    "get_year_report",
    {
      title: "Get year report",
      description:
        "Actual income, expenses and net savings for each month of a year, as on the Year report page.",
      inputSchema: {
        year: looseNumber.describe("Calendar year. Defaults to this year."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) =>
      reads(async () => {
        const { currency, today, show } = await context();
        const year =
          wholeInput(input.year, "year", 1900, 9999) ??
          Number(today.slice(0, 4));
        const response = await finance.report(
          "monthly",
          create(p.ReportRequestSchema, { year, currencyCode: currency }),
        );
        const months = yearRows(response, show).map(
          ({ kind: _kind, ...month }) => month,
        );
        const totals = response.totals;
        return result(
          [
            `${year}: income ${show(totals?.income ?? 0n)}, expenses ${show(totals?.expenses ?? 0n)}, net savings ${show(totals?.netSavings ?? 0n)}.`,
            ...months.map(
              (m) =>
                `${m.month}: income ${m.income}, expenses ${m.expenses}, net ${m.net}`,
            ),
          ].join("\n"),
          { year, months },
        );
      }),
  );
}
