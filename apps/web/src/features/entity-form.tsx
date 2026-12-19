import { create, fromJson, type JsonValue, toJson } from "@bufbuild/protobuf";
import { useEffect, useId, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { decimalAmount } from "../../../../packages/domain/src/money.ts";
import {
  categoryName,
  request,
  useRefresh,
  useResources,
  useSettings,
} from "../shared/api.ts";
import {
  categoryAppearance,
  CategoryTile,
  paletteHex,
} from "../shared/category-icons.tsx";
import {
  ColorField,
  Field,
  FieldRow,
  MonthField,
  type Option,
  type OptionGroup,
  SymbolField,
} from "../shared/forms.tsx";
import { parseTyped, typedAmount, useNumberLocale } from "../shared/money.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import { Button, List, Section, Select, Switch } from "../ui/components.tsx";
import { Alert, Sheet, useToast } from "../ui/overlays.tsx";

export type Resource =
  | "categories"
  | "budgets"
  | "recurring-commitments"
  | "categorization-rules"
  | "scenarios";

export type Entity =
  | p.Category
  | p.Budget
  | p.RecurringCommitment
  | p.CategorizationRule
  | p.Scenario;

type Values = Record<string, string | boolean>;
type Override = {
  month: string;
  categoryId: string;
  amount: string;
  additional: boolean;
};

const schemas = {
  categories: p.CategorySchema,
  budgets: p.BudgetSchema,
  "recurring-commitments": p.RecurringCommitmentSchema,
  "categorization-rules": p.CategorizationRuleSchema,
  scenarios: p.ScenarioSchema,
};

/**
 * Adding and editing categories, budgets, repeating costs, rules and
 * what-ifs, all in the same kind of sheet.
 */
export function EntitySheet({
  resource,
  entity,
  initial,
  open,
  onClose,
  onSaved,
}: {
  resource: Resource;
  entity?: Entity | undefined;
  initial?: Record<string, string> | undefined;
  open: boolean;
  onClose: () => void;
  onSaved?: (saved: JsonValue) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [valid, setValid] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<unknown>();
  const refresh = useRefresh(resource);
  const toast = useToast();
  const archive = resource === "categories";
  const remove = async () => {
    if (!entity) return;
    setBusy(true);
    try {
      await request(`${resource}/${entity.id}`, "DELETE", undefined, {
        "if-match": String(entity.version),
      });
      refresh();
      toast.show(t(archive ? "archivedDone" : "deletedDone"));
      setDeleting(false);
      onClose();
    } catch (e) {
      setError(e);
      setDeleting(false);
    } finally {
      setBusy(false);
    }
  };
  const archived =
    entity?.$typeName === "finance.v1.Category" && entity.archived;
  return (
    <>
      <Sheet
        id={`${resource}-sheet`}
        open={open}
        onClose={onClose}
        title={t(`${entity ? "editEntity" : "newEntity"}.${resource}`)}
        closeId="entry-drawer-close"
        closeLabel={t("cancel")}
        confirm={{
          label: t(entity ? "save" : "add"),
          id: `${resource}-form-save`,
          form: formId,
          disabled: !valid,
          loading: busy,
        }}
      >
        {open ? (
          <EntityForm
            key={entity?.id ?? "new"}
            formId={formId}
            resource={resource}
            entity={entity}
            initial={initial}
            error={error}
            setError={setError}
            setBusy={setBusy}
            setValid={setValid}
            onSaved={(saved) => {
              onSaved?.(saved);
              onClose();
            }}
          />
        ) : null}
        {entity && !archived ? (
          <Button
            id="entry-delete-button"
            variant="danger-plain"
            wide
            icon={archive ? "tray" : "trash"}
            onClick={() => setDeleting(true)}
            style={{ marginTop: 24 }}
          >
            {t(archive ? "archiveCategory" : `deleteEntity.${resource}`)}
          </Button>
        ) : null}
      </Sheet>
      <Alert
        open={deleting}
        title={
          t(archive ? "archiveCategoryTitle" : `deleteEntity.${resource}`) + "?"
        }
        message={t(archive ? "archiveCategoryHelp" : "deleteHelp")}
        confirmLabel={t(archive ? "archive" : "delete")}
        confirmId={`${resource}-delete-confirm`}
        cancelLabel={t("cancel")}
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(false)}
      />
    </>
  );
}

function EntityForm({
  formId,
  resource,
  entity,
  initial: prefill,
  error,
  setError,
  setBusy,
  setValid,
  onSaved,
}: {
  formId: string;
  resource: Resource;
  entity: Entity | undefined;
  initial: Record<string, string> | undefined;
  error: unknown;
  setError: (error: unknown) => void;
  setBusy: (busy: boolean) => void;
  setValid: (valid: boolean) => void;
  onSaved: (saved: JsonValue) => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefresh(resource);
  const toast = useToast();
  const currency = useSettings().data?.defaultCurrency ?? "EUR";
  const categories = useResources("categories").data?.categories ?? [];
  const numberLocale = useNumberLocale();
  const typed = (minor: bigint, code = currency) =>
    typedAmount(decimalAmount(minor, code), numberLocale);
  const [overrides, setOverrides] = useState<Override[]>(() =>
    entity?.$typeName === "finance.v1.Scenario"
      ? entity.overrides.map((o) => ({
          month: o.month,
          categoryId: o.categoryId,
          amount: o.amount
            ? typed(o.amount.minorUnits, o.amount.currencyCode)
            : "",
          additional: o.additional,
        }))
      : [],
  );
  const thisMonth = new Date().toISOString().slice(0, 7);
  const initial: Values = {
    name: "",
    type: "2",
    color: paletteHex("blue"),
    icon: "tag",
    budgetable: true,
    archived: false,
    position: "0",
    categoryId: "",
    amount: "",
    startMonth: thisMonth,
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
    budgetControl: "keep",
    continueMatching: false,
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
      const look = categoryAppearance(entity);
      initial["name"] = categoryName(entity, t);
      initial["icon"] = look.icon;
      initial["color"] = paletteHex(look.color);
    }
    if ("amount" in entity && entity.amount)
      initial["amount"] = typed(
        entity.amount.minorUnits,
        entity.amount.currencyCode,
      );
    if (entity.$typeName === "finance.v1.CategorizationRule") {
      const code = entity.currencyCode || currency;
      initial["minAmount"] =
        entity.minMinorUnits === undefined
          ? ""
          : typed(entity.minMinorUnits, code);
      initial["maxAmount"] =
        entity.maxMinorUnits === undefined
          ? ""
          : typed(entity.maxMinorUnits, code);
      initial["budgetControl"] =
        entity.includeInBudget === undefined
          ? "keep"
          : entity.includeInBudget
            ? "yes"
            : "no";
    }
  }
  const form = useForm<Values>({ defaultValues: initial, mode: "onChange" });
  const values = useWatch({ control: form.control });
  const s = (key: string) => String(values[key] ?? "");
  const amountOk = (key: string, required: boolean) => {
    if (!s(key)) return !required;
    try {
      return parseTyped(s(key), currency) > 0n || !required;
    } catch {
      return false;
    }
  };
  const valid = (() => {
    switch (resource) {
      case "categories":
        return Boolean(s("name").trim());
      case "budgets":
        return (
          Boolean(s("categoryId")) &&
          amountOk("amount", true) &&
          Boolean(s("startMonth"))
        );
      case "recurring-commitments":
        return (
          Boolean(s("categoryId")) &&
          Boolean(s("description").trim()) &&
          amountOk("amount", true) &&
          Boolean(s("startMonth"))
        );
      case "categorization-rules":
        return (
          Boolean(s("name").trim()) &&
          Boolean(s("categoryId")) &&
          amountOk("minAmount", false) &&
          amountOk("maxAmount", false)
        );
      case "scenarios":
        return (
          Boolean(s("name").trim()) &&
          overrides.every((o) => {
            try {
              return (
                o.month && o.categoryId && parseTyped(o.amount, currency) >= 0n
              );
            } catch {
              return false;
            }
          })
        );
    }
  })();
  useEffect(() => setValid(valid), [valid, setValid]);
  const tileFor = (c: p.Category) => <CategoryTile category={c} size={24} />;
  const option = (c: p.Category): Option => ({
    value: c.id,
    label: categoryName(c, t),
    leading: tileFor(c),
  });
  const grouped = (filter: (c: p.Category) => boolean): OptionGroup[] =>
    [p.TransactionType.EXPENSE, p.TransactionType.INCOME]
      .map((type) => ({
        label: t(type === p.TransactionType.INCOME ? "income" : "expenses"),
        options: categories
          .filter((c) => c.type === type && !c.archived && filter(c))
          .sort((a, b) => a.position - b.position)
          .map(option),
      }))
      .filter((group) => group.options.length > 0);
  const budgetable = grouped(
    (c) => c.budgetable && c.type === p.TransactionType.EXPENSE,
  );
  const any = grouped(() => true);
  const submit = form.handleSubmit(async (v) => {
    setError(undefined);
    setBusy(true);
    try {
      const str = (key: string) => String(v[key] ?? "").trim();
      const b = (key: string) => Boolean(v[key]);
      const n = (key: string) => Number(str(key));
      const money = (key: string) => ({
        minorUnits: parseTyped(str(key), currency).toString(),
        currencyCode: currency,
      });
      const common = { id: entity?.id ?? "", version: entity?.version ?? 0 };
      let payload: JsonValue;
      switch (resource) {
        case "categories": {
          const keep =
            entity?.$typeName === "finance.v1.Category" ? entity : undefined;
          payload = {
            ...common,
            // A built-in category keeps its translated name unless it changed.
            name:
              keep?.builtin && str("name") === categoryName(keep, t)
                ? keep.name
                : str("name"),
            type: n("type"),
            color: str("color"),
            icon: str("icon"),
            budgetable: b("budgetable"),
            archived: b("archived"),
            position: n("position"),
            ...(keep?.defaultBudget
              ? {
                  defaultBudget: {
                    minorUnits: keep.defaultBudget.minorUnits.toString(),
                    currencyCode: keep.defaultBudget.currencyCode,
                  },
                }
              : {}),
          };
          break;
        }
        case "budgets":
          payload = {
            ...common,
            categoryId: str("categoryId"),
            amount: money("amount"),
            startMonth: str("startMonth"),
            endMonth: str("endMonth"),
          };
          break;
        case "recurring-commitments":
          payload = {
            ...common,
            categoryId: str("categoryId"),
            description: str("description"),
            amount: money("amount"),
            startMonth: str("startMonth"),
            endMonth: str("endMonth"),
            intervalMonths: n("intervalMonths") || 1,
            contributesToBudget: b("contributesToBudget"),
          };
          break;
        case "categorization-rules":
          payload = {
            ...common,
            name: str("name"),
            categoryId: str("categoryId"),
            priority: n("priority"),
            enabled: b("enabled"),
            counterpartyContains: str("counterpartyContains"),
            noteContains: str("noteContains"),
            importSourceContains: str("importSourceContains"),
            // Amount bounds are in the Settings currency, which the server
            // requires whenever a bound is set.
            currencyCode: str("minAmount") || str("maxAmount") ? currency : "",
            ...(str("minAmount")
              ? {
                  minMinorUnits: parseTyped(
                    str("minAmount"),
                    currency,
                  ).toString(),
                }
              : {}),
            ...(str("maxAmount")
              ? {
                  maxMinorUnits: parseTyped(
                    str("maxAmount"),
                    currency,
                  ).toString(),
                }
              : {}),
            ...(str("budgetControl") === "keep"
              ? {}
              : { includeInBudget: str("budgetControl") === "yes" }),
            continueMatching: b("continueMatching"),
          };
          break;
        case "scenarios":
          payload = {
            ...common,
            name: str("name"),
            overrides: overrides.map((o) => ({
              month: o.month,
              categoryId: o.categoryId,
              additional: o.additional,
              amount: {
                minorUnits: parseTyped(o.amount, currency).toString(),
                currencyCode: currency,
              },
            })),
          };
          break;
      }
      // Round-trip through the generated descriptor before crossing the REST boundary.
      const schema = schemas[resource];
      payload = toJson(schema, fromJson(schema, payload));
      const saved = await request(
        entity ? `${resource}/${entity.id}` : resource,
        entity ? "PATCH" : "POST",
        payload,
      );
      refresh();
      toast.show(t(entity ? "savedDone" : "addedDone"));
      onSaved(saved);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  });
  const c = form.control;
  const look = {
    category: create(p.CategorySchema, {
      name: s("name"),
      type: Number(s("type")),
      color: s("color"),
      icon: s("icon"),
    }),
  };
  const body = (() => {
    switch (resource) {
      case "categories":
        return (
          <>
            <div style={{ display: "grid", justifyItems: "center" }}>
              <CategoryTile category={look.category} size={60} />
            </div>
            <List>
              <Field control={c} name="name" label="name" required />
              <Field
                control={c}
                name="type"
                label="type"
                options={[
                  { value: "2", label: t("expense") },
                  { value: "1", label: t("income") },
                ]}
              />
            </List>
            <Section title={t("color")} headline>
              <div className="card">
                <Controller
                  control={c}
                  name="color"
                  render={({ field }) => (
                    <ColorField
                      label={t("color")}
                      value={String(field.value)}
                      onChange={field.onChange}
                    />
                  )}
                />
              </div>
            </Section>
            <Section title={t("symbol")} headline>
              <div className="card">
                <Controller
                  control={c}
                  name="icon"
                  render={({ field }) => (
                    <SymbolField
                      label={t("symbol")}
                      value={String(field.value)}
                      color={categoryAppearance(look.category).color}
                      onChange={field.onChange}
                    />
                  )}
                />
              </div>
            </Section>
            <Section footer={t("budgetableHelp")}>
              <List>
                {s("type") === "2" ? (
                  <Field
                    control={c}
                    name="budgetable"
                    label="budgetable"
                    type="checkbox"
                  />
                ) : null}
                {archivedOnly(entity) ? (
                  <Field
                    control={c}
                    name="archived"
                    label="archived"
                    type="checkbox"
                  />
                ) : null}
              </List>
            </Section>
          </>
        );
      case "budgets":
        return (
          <Section footer={t("endMonthHelp")}>
            <List>
              <Field
                control={c}
                name="categoryId"
                label="category"
                options={budgetable}
                required
              />
              <Field
                control={c}
                name="amount"
                label="monthlyAmount"
                type="decimal"
                required
              />
              <Field
                control={c}
                name="startMonth"
                label="startMonth"
                type="month"
                required
              />
              <Field
                control={c}
                name="endMonth"
                label="endMonth"
                type="month"
              />
            </List>
          </Section>
        );
      case "recurring-commitments":
        return (
          <>
            <List>
              <Field
                control={c}
                name="description"
                label="description"
                required
              />
              <Field
                control={c}
                name="categoryId"
                label="category"
                options={any}
                required
              />
              <Field
                control={c}
                name="amount"
                label="amount"
                type="decimal"
                required
              />
            </List>
            <List>
              <Field
                control={c}
                name="intervalMonths"
                label="intervalMonths"
                type="number"
                required
              />
              <Field
                control={c}
                name="startMonth"
                label="startMonth"
                type="month"
                required
              />
              <Field
                control={c}
                name="endMonth"
                label="endMonth"
                type="month"
              />
            </List>
            <Section footer={t("contributesToBudgetHelp")}>
              <List>
                <Field
                  control={c}
                  name="contributesToBudget"
                  label="contributesToBudget"
                  type="checkbox"
                />
              </List>
            </Section>
          </>
        );
      case "categorization-rules":
        return (
          <>
            <List>
              <Field control={c} name="name" label="name" required />
              <Field
                control={c}
                name="categoryId"
                label="moveTo"
                options={any}
                required
              />
              <Field
                control={c}
                name="enabled"
                label="enabled"
                type="checkbox"
              />
            </List>
            <Section
              title={t("whenMatches")}
              headline
              footer={t("ruleMatchHelp")}
            >
              <List>
                <Field
                  control={c}
                  name="counterpartyContains"
                  label="counterpartyContains"
                />
                <Field control={c} name="noteContains" label="noteContains" />
                <Field
                  control={c}
                  name="importSourceContains"
                  label="importSourceContains"
                />
                <Field
                  control={c}
                  name="minAmount"
                  label="minAmount"
                  type="decimal"
                />
                <Field
                  control={c}
                  name="maxAmount"
                  label="maxAmount"
                  type="decimal"
                />
              </List>
            </Section>
            <List>
              <Field
                control={c}
                name="budgetControl"
                label="budgetControl"
                options={[
                  { value: "keep", label: t("keepBudgetInclusion") },
                  { value: "yes", label: t("includeInBudget") },
                  { value: "no", label: t("excludeFromBudget") },
                ]}
              />
              <Field
                control={c}
                name="priority"
                label="priority"
                type="number"
              />
              <Field
                control={c}
                name="continueMatching"
                label="continueMatching"
                type="checkbox"
              />
            </List>
          </>
        );
      case "scenarios":
        return (
          <>
            <Section footer={t("scenarioHelp")}>
              <List>
                <Field control={c} name="name" label="name" required />
              </List>
            </Section>
            {overrides.map((o, index) => {
              const set = (next: Partial<Override>) =>
                setOverrides((old) =>
                  old.map((v, i) => (i === index ? { ...v, ...next } : v)),
                );
              return (
                <Section
                  key={index}
                  headline
                  title={t("changeNumber", { number: index + 1 })}
                  trailing={
                    <Button
                      variant="danger-plain"
                      size="small"
                      id={`override-remove-${index}`}
                      onClick={() =>
                        setOverrides((old) => old.filter((_, i) => i !== index))
                      }
                    >
                      {t("remove")}
                    </Button>
                  }
                >
                  <List>
                    <FieldRow label={t("month")}>
                      <MonthField
                        id={`override-month-${index}`}
                        label={t("month")}
                        value={o.month}
                        onChange={(month) => set({ month })}
                      />
                    </FieldRow>
                    <FieldRow label={t("category")}>
                      <Select
                        id={`override-category-${index}`}
                        label={t("category")}
                        value={o.categoryId}
                        placeholder={t("selectCategory")}
                        options={any}
                        onChange={(categoryId) => set({ categoryId })}
                      />
                    </FieldRow>
                    <FieldRow
                      label={t("amount")}
                      htmlFor={`override-amount-${index}`}
                    >
                      <input
                        id={`override-amount-${index}`}
                        className="row-input"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={o.amount}
                        onChange={(event) =>
                          set({ amount: event.target.value })
                        }
                      />
                    </FieldRow>
                    <FieldRow
                      label={t("additional")}
                      help={t("additionalHelp")}
                    >
                      <Switch
                        id={`override-additional-${index}`}
                        label={t("additional")}
                        checked={o.additional}
                        onChange={(additional) => set({ additional })}
                      />
                    </FieldRow>
                  </List>
                </Section>
              );
            })}
            <Button
              id="override-add"
              variant="tinted"
              wide
              icon="plus"
              onClick={() =>
                setOverrides((old) => [
                  ...old,
                  {
                    month: old.at(-1)?.month ?? thisMonth,
                    categoryId: "",
                    amount: "",
                    additional: true,
                  },
                ])
              }
            >
              {t("addOverride")}
            </Button>
          </>
        );
    }
  })();
  return (
    <form
      id={formId}
      className="page-stack"
      style={{ gap: 24 }}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {error ? <ErrorNotice error={error} /> : null}
      {body}
    </form>
  );
}

/** The archive switch only shows to bring an archived category back. */
function archivedOnly(entity: Entity | undefined) {
  return entity?.$typeName === "finance.v1.Category" && entity.archived;
}
