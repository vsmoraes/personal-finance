import { create } from "@bufbuild/protobuf";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import {
  ReportResponseSchema,
  type Transaction,
  TransactionSchema,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  dateString,
  parseDate,
} from "../../../../packages/domain/src/finance.ts";
import {
  decimalAmount,
  money,
  parseAmount,
} from "../../../../packages/domain/src/money.ts";
import {
  categoryName,
  getMessage,
  saveMessage,
  useRefresh,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { CategoryBadge } from "../shared/category-icons.tsx";
import { App as AntApp, Form, Segmented } from "../shared/design-system.tsx";
import { Field, FormActions, FormFields } from "../shared/forms.tsx";
import { useMoney } from "../shared/money.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
type Values = {
  date: string;
  categoryId: string;
  amount: string;
  counterparty: string;
  note: string;
  includeInBudget: boolean;
};
export function TransactionForm({
  transaction,
  onSaved,
  onCancel,
  onDelete,
}: {
  transaction?: Transaction;
  onSaved?: () => void;
  onCancel?: () => void;
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const { message } = AntApp.useApp();
  const settings = useSettings().data;
  const categoryData = useResources("categories").data?.categories;
  const categories = useMemo(() => categoryData ?? [], [categoryData]);
  const refresh = useRefresh("transactions");
  const [error, setError] = useState<unknown>();
  const [idempotency, setIdempotency] = useState(() => crypto.randomUUID());
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: settings?.timezone ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const form = useForm<Values>({
    defaultValues: {
      date: transaction ? dateString(transaction.date) : today,
      categoryId: transaction?.categoryId ?? "groceries",
      amount: transaction?.amount
        ? decimalAmount(
            transaction.amount.minorUnits,
            transaction.amount.currencyCode,
          )
        : "",
      counterparty: transaction?.counterparty ?? "",
      note: transaction?.note ?? "",
      includeInBudget: transaction?.includeInBudget ?? true,
    },
  });
  const currency = settings?.defaultCurrency ?? "EUR";
  const show = useMoney(currency);
  const [categoryId, amountText, date] = useWatch({
    control: form.control,
    name: ["categoryId", "amount", "date"],
  });
  const selected = categories.find(
    (c) => c.id === categoryId || c.slug === categoryId,
  );
  // The category decides the kind; the switch only matters before one is set.
  const [kindChoice, setKindChoice] = useState(TransactionType.EXPENSE);
  const kind = selected?.type ?? kindChoice;
  const ofKind = categories
    .filter(
      (c) =>
        c.type === kind && (!c.archived || c.id === transaction?.categoryId),
    )
    .sort((a, b) => a.position - b.position);
  // Quick picks: the chosen category first, then the first few of this kind.
  const chips = [
    ...(selected && selected.type === kind ? [selected] : []),
    ...ofKind.filter((c) => c.id !== selected?.id),
  ].slice(0, 6);
  const switchKind = (next: TransactionType) => {
    setKindChoice(next);
    if (selected?.type !== next) {
      const first = categories
        .filter((c) => c.type === next && !c.archived)
        .sort((a, b) => a.position - b.position)[0];
      if (first) form.setValue("categoryId", first.id, { shouldDirty: true });
    }
  };
  // What this entry leaves in its category's budget for that month.
  const [year, month] = (date || today).split("-").map(Number);
  const report = useQuery({
    queryKey: ["report", "categories", year, month, "", currency],
    queryFn: () =>
      getMessage(
        `reports/categories?year=${year}&month=${month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
    enabled: Boolean(selected?.budgetable && year && month),
  });
  const amountMinor = (() => {
    try {
      return amountText ? parseAmount(amountText, currency) : 0n;
    } catch {
      return 0n;
    }
  })();
  const row = report.data?.rows.find((r) => r.key === selected?.id);
  const counted =
    transaction &&
    transaction.categoryId === selected?.id &&
    dateString(transaction.date).slice(0, 7) === (date || today).slice(0, 7)
      ? (transaction.amount?.minorUnits ?? 0n)
      : 0n;
  const remaining =
    row?.budget && kind === TransactionType.EXPENSE
      ? row.budget - row.expenses - (amountMinor - counted)
      : undefined;
  const submit = form.handleSubmit(async (values) => {
    setError(undefined);
    try {
      const category = categories.find(
        (item) =>
          item.id === values.categoryId || item.slug === values.categoryId,
      );
      const input = create(TransactionSchema, {
        ...create(TransactionSchema, transaction),
        date: parseDate(values.date),
        // The category decides whether this is income or an expense.
        type: category?.type ?? TransactionType.EXPENSE,
        categoryId: category?.id ?? values.categoryId,
        amount: money(
          parseAmount(values.amount, settings?.defaultCurrency ?? "EUR"),
          settings?.defaultCurrency ?? "EUR",
        ),
        counterparty: values.counterparty,
        note: values.note,
        includeInBudget: values.includeInBudget,
      });
      await saveMessage(
        transaction ? `transactions/${transaction.id}` : "transactions",
        TransactionSchema,
        input,
        transaction ? "PATCH" : "POST",
        { "idempotency-key": idempotency },
      );
      setIdempotency(crypto.randomUUID());
      refresh();
      void message.success(t("saved"));
      if (!transaction) {
        form.reset({ ...values, amount: "", counterparty: "", note: "" });
      }
      onSaved?.();
    } catch (e) {
      setError(e);
    }
  });
  return (
    <Form
      className="finance-transaction-form finance-standard-form"
      layout="vertical"
      onFinish={() => {
        void submit();
      }}
      aria-label={t(transaction ? "editTransaction" : "quickAdd")}
    >
      {error ? <ErrorNotice error={error} /> : null}
      <div className="finance-entry-hero">
        <Segmented
          id="transaction-kind"
          className="finance-kind-switch"
          value={kind}
          onChange={(value) => switchKind(value)}
          options={[
            { value: TransactionType.EXPENSE, label: t("expense") },
            { value: TransactionType.INCOME, label: t("income") },
          ]}
        />
        <Controller
          name="amount"
          control={form.control}
          rules={{ required: t("required") }}
          render={({ field, fieldState }) => (
            <div
              className={`finance-amount-hero ${fieldState.error ? "has-error" : ""}`}
            >
              <label htmlFor="amount">{t("amount")}</label>
              <div className="finance-amount-hero-input">
                <span aria-hidden>{currencySymbol(currency)}</span>
                <input
                  {...field}
                  id="amount"
                  className="finance-amount-input"
                  inputMode="decimal"
                  enterKeyHint="done"
                  autoComplete="off"
                  placeholder="0"
                  aria-invalid={Boolean(fieldState.error)}
                  style={{
                    width: `${Math.max(1, (field.value || "0").length) * 0.62 + 0.2}em`,
                  }}
                />
              </div>
              {fieldState.error ? (
                <span className="finance-amount-hero-error" role="alert">
                  {fieldState.error.message}
                </span>
              ) : null}
            </div>
          )}
        />
      </div>
      <div
        className="finance-chip-picker"
        role="group"
        aria-label={t("category")}
      >
        {chips.map((c) => (
          <button
            type="button"
            key={c.id}
            id={`transaction-category-chip-${c.slug || c.id}`}
            className={`finance-chip ${c.id === selected?.id ? "is-selected" : ""}`}
            aria-pressed={c.id === selected?.id}
            onClick={() =>
              form.setValue("categoryId", c.id, { shouldDirty: true })
            }
          >
            <CategoryBadge category={c} size={26} />
            {categoryName(c, t)}
          </button>
        ))}
      </div>
      <FormFields>
        <Field
          control={form.control}
          name="categoryId"
          label="category"
          options={[TransactionType.EXPENSE, TransactionType.INCOME].map(
            (type) => ({
              label: t(type === TransactionType.INCOME ? "income" : "expenses"),
              options: categories
                .filter(
                  (c) =>
                    c.type === type &&
                    (!c.archived || c.id === transaction?.categoryId),
                )
                .sort((a, b) => a.position - b.position)
                .map((c) => ({
                  value: c.id,
                  label: categoryName(c, t),
                  icon: <CategoryBadge category={c} size={24} />,
                })),
            }),
          )}
          required
        />
        <Field
          control={form.control}
          name="counterparty"
          label="counterparty"
        />
        <Field
          control={form.control}
          name="date"
          label="date"
          type="date"
          dateFormat={settings?.dateFormat}
          required
        />
        <Field control={form.control} name="note" label="note" />
        <Field
          control={form.control}
          name="includeInBudget"
          label="countInBudget"
          type="checkbox"
        />
      </FormFields>
      {remaining !== undefined && selected ? (
        <p
          id="transaction-budget-hint"
          className={`finance-entry-hint ${remaining < 0n ? "is-over" : ""}`}
        >
          {remaining < 0n
            ? t("budgetOverAfter", {
                category: categoryName(selected, t),
                amount: show(-remaining),
              })
            : t("budgetLeftAfter", {
                category: categoryName(selected, t),
                amount: show(remaining),
              })}
        </p>
      ) : null}
      <FormActions
        submitId={
          transaction ? "transaction-form-save" : "transaction-form-create"
        }
        submitLabel={t(transaction ? "save" : "addTransaction")}
        submitting={form.formState.isSubmitting}
        onCancel={onCancel}
        onDelete={onDelete}
        deleteId="transaction-delete-button"
      />
    </Form>
  );
}

function currencySymbol(currency: string) {
  return (
    new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find((part) => part.type === "currency")?.value ?? currency
  );
}
