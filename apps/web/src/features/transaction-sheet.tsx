import { create } from "@bufbuild/protobuf";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import {
  ReportResponseSchema,
  TransactionSchema,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { parseDate } from "../../../../packages/domain/src/finance.ts";
import { money } from "../../../../packages/domain/src/money.ts";
import { useAccounts } from "../shared/accounts.tsx";
import {
  categoryName,
  getMessage,
  saveMessage,
  useRefresh,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { CategoryTile } from "../shared/category-icons.tsx";
import { FieldRow } from "../shared/forms.tsx";
import {
  currencySymbol,
  parseTyped,
  useMoney,
  useNumberLocale,
} from "../shared/money.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import { List, Segmented, Select, Switch } from "../ui/components.tsx";
import { Sheet } from "../ui/overlays.tsx";
import { useToast } from "../ui/overlays.tsx";

type Values = {
  date: string;
  categoryId: string;
  amount: string;
  counterparty: string;
  note: string;
  includeInBudget: boolean;
};

/**
 * Adding a transaction. The amount comes first and largest; the category
 * decides whether it is money in or out. Saved transactions are a ledger and
 * open in TransactionDetail instead.
 */
export function TransactionSheet({
  open,
  preset,
  onClose,
}: {
  open: boolean;
  preset?: { categoryId?: string } | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { accounts, current } = useAccounts();
  const formId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [valid, setValid] = useState(false);
  return (
    <Sheet
      id="transaction-sheet"
      open={open}
      onClose={onClose}
      title={t("newTransaction")}
      {...(accounts.length > 1
        ? {
            context:
              current.kind === "personal" ? t("personalAccount") : current.name,
          }
        : {})}
      closeId="sheet-close"
      closeLabel={t("cancel")}
      confirm={{
        label: t("add"),
        id: "transaction-form-create",
        form: formId,
        disabled: !valid,
        loading: busy,
      }}
    >
      {open ? (
        <TransactionForm
          formId={formId}
          preset={preset}
          error={error}
          setError={setError}
          setBusy={setBusy}
          setValid={setValid}
          onSaved={onClose}
        />
      ) : null}
    </Sheet>
  );
}

function TransactionForm({
  formId,
  preset,
  error,
  setError,
  setBusy,
  setValid,
  onSaved,
}: {
  formId: string;
  preset: { categoryId?: string } | undefined;
  error: unknown;
  setError: (error: unknown) => void;
  setBusy: (busy: boolean) => void;
  setValid: (valid: boolean) => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const settings = useSettings().data;
  const categoryData = useResources("categories").data?.categories;
  const categories = useMemo(() => categoryData ?? [], [categoryData]);
  const refresh = useRefresh("transactions");
  const toast = useToast();
  const [idempotency] = useState(() => crypto.randomUUID());
  const currency = settings?.defaultCurrency ?? "EUR";
  const show = useMoney(currency);
  const numberLocale = useNumberLocale();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: settings?.timezone ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const form = useForm<Values>({
    mode: "onChange",
    defaultValues: {
      date: today,
      categoryId: preset?.categoryId ?? "",
      amount: "",
      counterparty: "",
      note: "",
      includeInBudget: true,
    },
  });
  const [categoryId, amountText, date] = useWatch({
    control: form.control,
    name: ["categoryId", "amount", "date"],
  });
  const selected = categories.find(
    (c) => c.id === categoryId || c.slug === categoryId,
  );
  const [kindChoice, setKindChoice] = useState(TransactionType.EXPENSE);
  const kind = selected?.type ?? kindChoice;
  const ofKind = (type: TransactionType) =>
    categories
      .filter((c) => c.type === type && !c.archived)
      .sort((a, b) => a.position - b.position);
  // Without a choice yet, the first category of the kind is the default.
  // No category is guessed: the person picks one before the check mark turns green.
  const effective = selected;
  // undefined: not an amount. Amounts are always positive; the category says
  // whether money came in or went out. Only a reversal is ever negative.
  const amountMinor = (() => {
    if (/^\s*[−-]/.test(amountText)) return undefined;
    try {
      return amountText.trim() ? parseTyped(amountText, currency) : 0n;
    } catch {
      return undefined;
    }
  })();
  const invalid = amountMinor === undefined;
  const valid =
    amountMinor !== undefined &&
    amountMinor !== 0n &&
    Boolean(effective) &&
    Boolean(date);
  useEffect(() => setValid(valid), [valid, setValid]);
  const [year, month] = (date || today).split("-").map(Number);
  const report = useQuery({
    queryKey: ["report", "categories", year, month, "", currency],
    queryFn: () =>
      getMessage(
        `reports/categories?year=${year}&month=${month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
    enabled: Boolean(effective?.budgetable && year && month),
  });
  const row = report.data?.rows.find((r) => r.key === effective?.id);
  const remaining =
    row?.budget && kind === TransactionType.EXPENSE
      ? (row.variance ?? 0n) - (amountMinor ?? 0n)
      : undefined;
  const switchKind = (next: TransactionType) => {
    setKindChoice(next);
    if (selected && selected.type !== next)
      form.setValue("categoryId", "", { shouldDirty: true });
  };
  const submit = form.handleSubmit(async (values) => {
    setError(undefined);
    setBusy(true);
    try {
      const category = effective;
      const input = create(TransactionSchema, {
        date: parseDate(values.date),
        type: category?.type ?? TransactionType.EXPENSE,
        categoryId: category?.id ?? values.categoryId,
        amount: money(parseTyped(values.amount, currency), currency),
        counterparty: values.counterparty.trim(),
        note: values.note.trim(),
        includeInBudget: values.includeInBudget,
      });
      await saveMessage("transactions", TransactionSchema, input, "POST", {
        "idempotency-key": idempotency,
      });
      refresh();
      toast.show(t("transactionAdded"));
      onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  });
  const symbol = currencySymbol(currency, numberLocale);
  return (
    <form
      id={formId}
      aria-label={t("newTransaction")}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="page-stack"
      style={{ gap: 20 }}
    >
      {error ? <ErrorNotice error={error} /> : null}
      <Segmented
        id="transaction-kind"
        label={t("type")}
        value={kind}
        onChange={switchKind}
        options={[
          {
            value: TransactionType.EXPENSE,
            label: t("expense"),
            id: "transaction-kind-expense",
          },
          {
            value: TransactionType.INCOME,
            label: t("income"),
            id: "transaction-kind-income",
          },
        ]}
      />
      <Controller
        name="amount"
        control={form.control}
        render={({ field }) => (
          <div className="amount-entry">
            <label htmlFor="amount">
              <span className="visually-hidden">{t("amount")}</span>
              <span className="currency" aria-hidden>
                {kind === TransactionType.INCOME ? `+${symbol}` : symbol}
              </span>
              <input
                {...field}
                id="amount"
                aria-label={t("amount")}
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                // A new entry starts at the amount, so typing can begin at once.
                data-autofocus
                placeholder="0"
                aria-invalid={invalid}
                style={{
                  width: `${Math.max(1, (field.value || "0").length) * 0.6 + 0.3}em`,
                }}
              />
            </label>
            {invalid ? (
              <span className="hint is-alert" role="alert">
                {t("errors.INVALID_AMOUNT")}
              </span>
            ) : remaining !== undefined && effective ? (
              <span
                id="transaction-budget-hint"
                className={`hint ${remaining < 0n ? "is-alert" : ""}`}
              >
                {remaining < 0n
                  ? t("budgetOverAfter", {
                      category: categoryName(effective, t),
                      amount: show(-remaining),
                    })
                  : t("budgetLeftAfter", {
                      category: categoryName(effective, t),
                      amount: show(remaining),
                    })}
              </span>
            ) : (
              <span className="hint" aria-hidden>
                &nbsp;
              </span>
            )}
          </div>
        )}
      />
      <List>
        <FieldRow label={t("category")}>
          <Select
            id="categoryId"
            label={t("category")}
            value={effective?.id ?? ""}
            placeholder={t("selectCategory")}
            onChange={(value) =>
              form.setValue("categoryId", value, { shouldDirty: true })
            }
            // Only categories of the kind chosen above.
            options={ofKind(kind).map((c) => ({
              value: c.id,
              label: categoryName(c, t),
              leading: <CategoryTile category={c} size={24} />,
            }))}
          />
        </FieldRow>
        <FieldRow label={t("counterparty")} htmlFor="counterparty">
          <input
            {...form.register("counterparty")}
            id="counterparty"
            className="row-input"
            placeholder={t("optional")}
            autoComplete="off"
          />
        </FieldRow>
        <FieldRow label={t("date")} htmlFor="date">
          <input
            {...form.register("date", { required: true })}
            id="date"
            type="date"
            className="capsule-input"
          />
        </FieldRow>
        <Controller
          name="includeInBudget"
          control={form.control}
          render={({ field }) => (
            <FieldRow label={t("countInBudget")}>
              <Switch
                id="includeInBudget"
                label={t("countInBudget")}
                checked={field.value}
                onChange={field.onChange}
              />
            </FieldRow>
          )}
        />
        <FieldRow label={t("note")} htmlFor="note">
          <input
            {...form.register("note")}
            id="note"
            className="row-input"
            placeholder={t("optional")}
            autoComplete="off"
          />
        </FieldRow>
      </List>
    </form>
  );
}
