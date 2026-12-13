import { fromJson, type JsonValue, toJson } from "@bufbuild/protobuf";
import dayjs from "dayjs";
import { Fragment, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  decimalAmount,
  parseAmount,
} from "../../../../packages/domain/src/money.ts";
import {
  categoryName,
  request,
  useRefresh,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { CategoryBadge } from "../shared/category-icons.tsx";
import {
  App as AntApp,
  Button,
  Checkbox,
  DatePicker,
  Form,
  Input,
  Select,
  Typography,
} from "../shared/design-system.tsx";
import {
  Field,
  FormActions,
  FormField,
  FormFields,
  type Option,
} from "../shared/forms.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
export type Resource =
  | "categories"
  | "budgets"
  | "recurring-commitments"
  | "categorization-rules"
  | "scenarios";
type Values = Record<string, string | boolean>;
type FieldDefinition = {
  key: string;
  type?: string;
  required?: boolean;
  options?: Option[];
  help?: string;
};
export type Entity =
  | p.Category
  | p.Budget
  | p.RecurringCommitment
  | p.CategorizationRule
  | p.Scenario;
function fields(
  resource: Resource,
  categoryOptions: Option[],
  budgetCategoryOptions: Option[],
  t: (key: string) => string,
): FieldDefinition[] {
  const name = { key: "name", required: true };
  const category = {
    key: "categoryId",
    options: categoryOptions,
    required: true,
  };
  const amount = { key: "amount", type: "decimal", required: true };
  const month = { key: "startMonth", type: "month", required: true };
  switch (resource) {
    case "categories":
      return [
        name,
        {
          key: "type",
          options: [
            { value: "1", label: t("income") },
            { value: "2", label: t("expenses") },
          ],
        },
        { key: "color", type: "color" },
        { key: "icon", type: "icon" },
        { key: "budgetable", type: "checkbox", help: t("budgetableHelp") },
        { key: "archived", type: "checkbox" },
      ];
    case "budgets":
      return [
        { ...category, options: budgetCategoryOptions },
        { ...amount, help: t("budgetAmountHelp") },
        month,
        { key: "endMonth", type: "month", help: t("endMonthHelp") },
      ];
    case "recurring-commitments":
      return [
        category,
        { key: "description", required: true },
        amount,
        month,
        { key: "endMonth", type: "month" },
        { key: "intervalMonths", type: "number", required: true },
        { key: "contributesToBudget", type: "checkbox" },
      ];
    case "categorization-rules":
      return [
        name,
        category,
        { key: "priority", type: "number", required: true },
        { key: "enabled", type: "checkbox" },
        { key: "counterpartyContains" },
        { key: "noteContains" },
        { key: "importSourceContains" },
        { key: "minAmount", type: "decimal" },
        { key: "maxAmount", type: "decimal" },
        {
          key: "budgetControl",
          options: [
            { value: "keep", label: t("keepBudgetInclusion") },
            { value: "yes", label: t("includeInBudget") },
            { value: "no", label: t("excludeFromBudget") },
          ],
        },
        { key: "continueMatching", type: "checkbox" },
      ];
    case "scenarios":
      return [name];
  }
}
export function EntityForm({
  resource,
  entity,
  initial: prefill,
  onSaved,
  onCancel,
  onDelete,
}: {
  resource: Resource;
  entity: Entity | undefined;
  initial?: Record<string, string>;
  onSaved: () => void;
  onCancel?: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const { message } = AntApp.useApp();
  const refresh = useRefresh(resource);
  const defaultCurrency = useSettings().data?.defaultCurrency ?? "EUR";
  const categories = useResources("categories").data?.categories ?? [];
  const [error, setError] = useState<unknown>();
  const [overrides, setOverrides] = useState(() =>
    entity?.$typeName === "finance.v1.Scenario"
      ? entity.overrides.map((o) => ({
          month: o.month,
          categoryId: o.categoryId,
          amount: o.amount
            ? decimalAmount(o.amount.minorUnits, o.amount.currencyCode)
            : "",
          additional: o.additional,
          currency: defaultCurrency,
        }))
      : [],
  );
  const initial: Values = {
    name: "",
    type: "2",
    color: "#3959a8",
    icon: "TagOutlined",
    budgetable: true,
    archived: false,
    position: "0",
    categoryId: "",
    amount: "",
    currency: defaultCurrency,
    defaultBudget: "",
    startMonth: new Date().toISOString().slice(0, 7),
    endMonth: "",
    description: "",
    intervalMonths: "1",
    contributesToBudget: true,
    priority: "0",
    enabled: true,
    counterpartyContains: "",
    noteContains: "",
    importSourceContains: "",
    minAmount: "",
    maxAmount: "",
    currencyCode: "",
    budgetControl: "keep",
    continueMatching: false,
    rate: "",
    date: new Date().toISOString().slice(0, 10),
    ...prefill,
  };
  if (entity) {
    for (const [key, value] of Object.entries(entity)) {
      if (typeof value === "string" || typeof value === "boolean")
        initial[key] = value;
      else if (typeof value === "number" || typeof value === "bigint")
        initial[key] = String(value);
    }
    if (entity.$typeName === "finance.v1.Category") {
      initial["name"] = categoryName(entity, t);
      initial["defaultBudget"] = entity.defaultBudget
        ? decimalAmount(
            entity.defaultBudget.minorUnits,
            entity.defaultBudget.currencyCode,
          )
        : "";
    }
    if ("amount" in entity && entity.amount) {
      initial["amount"] = decimalAmount(
        entity.amount.minorUnits,
        entity.amount.currencyCode,
      );
    }
    if (entity.$typeName === "finance.v1.CategorizationRule") {
      // Amount bounds are stored in minor units of the rule's currency.
      const currency = entity.currencyCode || defaultCurrency;
      const bound = (minor: bigint | undefined) =>
        minor === undefined ? "" : decimalAmount(minor, currency);
      initial["minAmount"] = bound(entity.minMinorUnits);
      initial["maxAmount"] = bound(entity.maxMinorUnits);
    }
    if (entity.$typeName === "finance.v1.CategorizationRule")
      initial["budgetControl"] =
        entity.includeInBudget === undefined
          ? "keep"
          : entity.includeInBudget
            ? "yes"
            : "no";
  }
  const form = useForm<Values>({ defaultValues: initial });
  const option = (c: p.Category) => ({
    value: c.id,
    label: categoryName(c, t),
    icon: <CategoryBadge category={c} size={24} />,
  });
  const categoryOptions = categories
    .filter((c) => !c.archived)
    .sort((a, b) => a.type - b.type || a.position - b.position)
    .map(option);
  const budgetCategoryOptions = categories
    .filter(
      (c) =>
        !c.archived && c.budgetable && c.type === p.TransactionType.EXPENSE,
    )
    .sort((a, b) => a.position - b.position)
    .map(option);
  const submit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      const s = (key: string) => String(values[key] ?? "");
      const b = (key: string) => Boolean(values[key]);
      const n = (key: string) => Number(s(key));
      const money = (key: string, currency = s("currency")) => ({
        minorUnits: parseAmount(s(key), currency).toString(),
        currencyCode: currency,
      });
      let payload: JsonValue;
      const common = { id: entity?.id ?? "", version: entity?.version ?? 0 };
      switch (resource) {
        case "categories":
          payload = {
            ...common,
            name: s("name"),
            type: n("type"),
            color: s("color"),
            icon: s("icon"),
            budgetable: b("budgetable"),
            archived: b("archived"),
            position: n("position"),
            ...(s("defaultBudget")
              ? { defaultBudget: money("defaultBudget") }
              : {}),
          };
          break;
        case "budgets":
          payload = {
            ...common,
            categoryId: s("categoryId"),
            amount: money("amount"),
            startMonth: s("startMonth"),
            endMonth: s("endMonth"),
          };
          break;
        case "recurring-commitments":
          payload = {
            ...common,
            categoryId: s("categoryId"),
            description: s("description"),
            amount: money("amount", s("currency")),
            startMonth: s("startMonth"),
            endMonth: s("endMonth"),
            intervalMonths: n("intervalMonths"),
            contributesToBudget: b("contributesToBudget"),
          };
          break;
        case "categorization-rules":
          payload = {
            ...common,
            name: s("name"),
            categoryId: s("categoryId"),
            priority: n("priority"),
            enabled: b("enabled"),
            counterpartyContains: s("counterpartyContains"),
            noteContains: s("noteContains"),
            importSourceContains: s("importSourceContains"),
            // Amount bounds are in the Settings currency, which the server
            // requires whenever a bound is set.
            currencyCode:
              s("minAmount") || s("maxAmount") ? defaultCurrency : "",
            ...(s("minAmount")
              ? {
                  minMinorUnits: parseAmount(
                    s("minAmount"),
                    defaultCurrency,
                  ).toString(),
                }
              : {}),
            ...(s("maxAmount")
              ? {
                  maxMinorUnits: parseAmount(
                    s("maxAmount"),
                    defaultCurrency,
                  ).toString(),
                }
              : {}),
            ...(s("budgetControl") === "keep"
              ? {}
              : { includeInBudget: s("budgetControl") === "yes" }),
            continueMatching: b("continueMatching"),
          };
          break;
        case "scenarios":
          payload = {
            ...common,
            name: s("name"),
            overrides: overrides.map((o) => ({
              month: o.month,
              categoryId: o.categoryId,
              additional: o.additional,
              amount: {
                minorUnits: parseAmount(o.amount, o.currency).toString(),
                currencyCode: defaultCurrency,
              },
            })),
          };
          break;
      }
      // Round-trip through the generated descriptor before crossing the REST boundary.
      const schemas = {
        categories: p.CategorySchema,
        budgets: p.BudgetSchema,
        "recurring-commitments": p.RecurringCommitmentSchema,
        "categorization-rules": p.CategorizationRuleSchema,
        scenarios: p.ScenarioSchema,
      };
      const schema = schemas[resource];
      payload = toJson(schema, fromJson(schema, payload));
      await request(
        entity ? `${resource}/${entity.id}` : resource,
        entity ? "PATCH" : "POST",
        payload,
      );
      refresh();
      void message.success(t("saved"));
      onSaved();
    } catch (e) {
      setError(e);
    }
  });
  return (
    <Form
      className="finance-standard-form"
      layout="vertical"
      onFinish={() => {
        void submit();
      }}
    >
      {error ? <ErrorNotice error={error} /> : null}
      <FormFields>
        {fields(resource, categoryOptions, budgetCategoryOptions, t).map(
          (f) => (
            <Field
              key={f.key}
              control={form.control}
              name={f.key}
              label={f.key}
              {...(f.type ? { type: f.type } : {})}
              {...(f.options ? { options: f.options } : {})}
              {...(f.help ? { help: f.help } : {})}
              required={Boolean(f.required)}
            />
          ),
        )}
        {resource === "categories" && (
          <Typography.Paragraph className="finance-form-help">
            {t("categoryBudgetHint")}{" "}
            <Link to="/budgets" className="finance-text-link">
              {t("budgets")}
            </Link>
          </Typography.Paragraph>
        )}
        {resource === "scenarios" && (
          <>
            <Typography.Paragraph className="finance-form-help">
              {t("scenarioHelp")}
            </Typography.Paragraph>
            {overrides.map((o, index) => (
              <Fragment key={index}>
                <h3 className="finance-form-repeat-heading">
                  {t("scenarioOverrides")} {index + 1}
                </h3>
                <FormField label="month">
                  <DatePicker
                    id={`override-month-${index}`}
                    picker="month"
                    format="YYYY-MM"
                    value={o.month ? dayjs(o.month) : null}
                    onChange={(value) =>
                      setOverrides((old) =>
                        old.map((v, i) =>
                          i === index
                            ? { ...v, month: value?.format("YYYY-MM") ?? "" }
                            : v,
                        ),
                      )
                    }
                  />
                </FormField>
                <FormField label="category">
                  <Select
                    id={`override-category-${index}`}
                    value={o.categoryId || null}
                    placeholder={t("selectCategory")}
                    options={categoryOptions}
                    onChange={(value: string) =>
                      setOverrides((old) =>
                        old.map((v, i) =>
                          i === index ? { ...v, categoryId: value } : v,
                        ),
                      )
                    }
                  />
                </FormField>
                <FormField label="amount">
                  <Input
                    id={`override-amount-${index}`}
                    inputMode="decimal"
                    value={o.amount}
                    onChange={(e) =>
                      setOverrides((old) =>
                        old.map((v, i) =>
                          i === index ? { ...v, amount: e.target.value } : v,
                        ),
                      )
                    }
                  />
                </FormField>
                <FormField>
                  <Checkbox
                    checked={o.additional}
                    onChange={(e) =>
                      setOverrides((old) =>
                        old.map((v, i) =>
                          i === index
                            ? { ...v, additional: e.target.checked }
                            : v,
                        ),
                      )
                    }
                  >
                    {t("additional")}
                  </Checkbox>
                </FormField>
                <Button
                  htmlType="button"
                  danger
                  onClick={() =>
                    setOverrides((old) => old.filter((_, i) => i !== index))
                  }
                >
                  {t("remove")}
                </Button>
              </Fragment>
            ))}
            <Button
              htmlType="button"
              onClick={() =>
                setOverrides((old) => [
                  ...old,
                  {
                    month: "",
                    categoryId: "",
                    amount: "",
                    additional: false,
                    currency: defaultCurrency,
                  },
                ])
              }
            >
              {t("addOverride")}
            </Button>
          </>
        )}
      </FormFields>
      <FormActions
        submitId={`${resource}-form-save`}
        submitLabel={t(entity ? "save" : `createEntity.${resource}`)}
        submitting={form.formState.isSubmitting}
        onCancel={onCancel}
        onDelete={onDelete}
        {...(resource === "categories" ? { deleteLabel: t("archive") } : {})}
      />
    </Form>
  );
}
