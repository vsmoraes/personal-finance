import { create } from "@bufbuild/protobuf";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useState } from "react";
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
import { decimalAmount, money } from "../../../../packages/domain/src/money.ts";
import { useAccounts } from "../shared/accounts.tsx";
import {
  categoryName,
  getMessage,
  request,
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
  typedAmount,
  useMoney,
} from "../shared/money.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import { Button, List, Segmented, Select, Switch } from "../ui/components.tsx";
import { Alert, Sheet } from "../ui/overlays.tsx";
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
 * Adding and editing a transaction. The amount comes first and largest; the
 * category decides whether it is money in or out.
 */
export function TransactionSheet({
  open,
  transaction,
  preset,
  onClose,
}: {
  open: boolean;
  transaction?: Transaction | undefined;
  preset?: { categoryId?: string } | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { accounts, current } = useAccounts();
  const formId = useId();
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [valid, setValid] = useState(Boolean(transaction));
  const refresh = useRefresh("transactions");
  const toast = useToast();
  const remove = async () => {
    if (!transaction) return;
    setBusy(true);
    try {
      await request(`transactions/${transaction.id}`, "DELETE", undefined, {
        "if-match": String(transaction.version),
      });
      refresh();
      toast.show(t("transactionDeleted"));
      setDeleting(false);
      onClose();
    } catch (e) {
      setError(e);
      setDeleting(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Sheet
        id="transaction-sheet"
        open={open}
        onClose={onClose}
        title={t(transaction ? "editTransaction" : "newTransaction")}
        {...(accounts.length > 1
          ? {
              context:
                current.kind === "personal"
                  ? t("personalAccount")
                  : current.name,
            }
          : {})}
        closeId="entry-drawer-close"
        closeLabel={t("cancel")}
        confirm={{
          label: t(transaction ? "save" : "add"),
          id: transaction ? "transaction-form-save" : "transaction-form-create",
          form: formId,
          disabled: !valid,
          loading: busy,
        }}
      >
        {open ? (
          <TransactionForm
            key={transaction?.id ?? "new"}
            formId={formId}
            transaction={transaction}
            preset={preset}
            error={error}
            setError={setError}
            setBusy={setBusy}
            setValid={setValid}
            onSaved={onClose}
          />
        ) : null}
        {transaction ? (
          <Button
            id="transaction-delete-button"
            variant="danger-plain"
            wide
            icon="trash"
            onClick={() => setDeleting(true)}
            style={{ marginTop: 24 }}
          >
            {t("deleteTransaction")}
          </Button>
        ) : null}
      </Sheet>
      <Alert
        open={deleting}
        title={t("deleteTransactionTitle")}
        message={t("deleteTransactionHelp")}
        confirmLabel={t("delete")}
        confirmId="transaction-delete-confirm"
        cancelLabel={t("cancel")}
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(false)}
      />
    </>
  );
}

function TransactionForm({
  formId,
  transaction,
  preset,
  error,
  setError,
  setBusy,
  setValid,
  onSaved,
}: {
  formId: string;
  transaction: Transaction | undefined;
  preset: { categoryId?: string } | undefined;
  error: unknown;
  setError: (error: unknown) => void;
  setBusy: (busy: boolean) => void;
  setValid: (valid: boolean) => void;
  onSaved: () => void;
}) {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const categoryData = useResources("categories").data?.categories;
  const categories = useMemo(() => categoryData ?? [], [categoryData]);
  const refresh = useRefresh("transactions");
  const toast = useToast();
  const [idempotency] = useState(() => crypto.randomUUID());
  const currency = settings?.defaultCurrency ?? "EUR";
  const show = useMoney(currency);
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: settings?.timezone ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const form = useForm<Values>({
    mode: "onChange",
    defaultValues: {
      date: transaction ? dateString(transaction.date) : today,
      categoryId: transaction?.categoryId ?? preset?.categoryId ?? "",
      amount: transaction?.amount
        ? typedAmount(
            decimalAmount(
              transaction.amount.minorUnits,
              transaction.amount.currencyCode,
            ),
            i18n.language,
          )
        : "",
      counterparty: transaction?.counterparty ?? "",
      note: transaction?.note ?? "",
      includeInBudget: transaction?.includeInBudget ?? true,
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
      .filter(
        (c) =>
          c.type === type && (!c.archived || c.id === transaction?.categoryId),
      )
      .sort((a, b) => a.position - b.position);
  // Without a choice yet, the first category of the kind is the default.
  const effective = selected ?? ofKind(kind)[0];
  const chips = [
    ...(effective && effective.type === kind ? [effective] : []),
    ...ofKind(kind).filter((c) => c.id !== effective?.id),
  ].slice(0, 6);
  const amountMinor = (() => {
    try {
      return amountText ? parseTyped(amountText, currency) : 0n;
    } catch {
      return -1n;
    }
  })();
  const valid = amountMinor > 0n && Boolean(effective) && Boolean(date);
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
  const counted =
    transaction &&
    transaction.categoryId === effective?.id &&
    dateString(transaction.date).slice(0, 7) === (date || today).slice(0, 7)
      ? (transaction.amount?.minorUnits ?? 0n)
      : 0n;
  const remaining =
    row?.budget && kind === TransactionType.EXPENSE
      ? (row.variance ?? 0n) - (amountMinor > 0n ? amountMinor : 0n) + counted
      : undefined;
  const switchKind = (next: TransactionType) => {
    setKindChoice(next);
    if (selected && selected.type !== next) {
      const first = ofKind(next)[0];
      if (first) form.setValue("categoryId", first.id, { shouldDirty: true });
    }
  };
  const submit = form.handleSubmit(async (values) => {
    setError(undefined);
    setBusy(true);
    try {
      const category = effective;
      const input = create(TransactionSchema, {
        ...create(TransactionSchema, transaction),
        date: parseDate(values.date),
        type: category?.type ?? TransactionType.EXPENSE,
        categoryId: category?.id ?? values.categoryId,
        amount: money(parseTyped(values.amount, currency), currency),
        counterparty: values.counterparty.trim(),
        note: values.note.trim(),
        includeInBudget: values.includeInBudget,
      });
      await saveMessage(
        transaction ? `transactions/${transaction.id}` : "transactions",
        TransactionSchema,
        input,
        transaction ? "PATCH" : "POST",
        { "idempotency-key": idempotency },
      );
      refresh();
      toast.show(t(transaction ? "transactionSaved" : "transactionAdded"));
      onSaved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  });
  const symbol = currencySymbol(currency, i18n.language);
  return (
    <form
      id={formId}
      aria-label={t(transaction ? "editTransaction" : "newTransaction")}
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
                {...(transaction ? {} : { "data-autofocus": true })}
                placeholder="0"
                aria-invalid={amountMinor < 0n}
                style={{
                  width: `${Math.max(1, (field.value || "0").length) * 0.6 + 0.3}em`,
                }}
              />
            </label>
            {amountMinor < 0n ? (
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
      <div className="chip-row" role="group" aria-label={t("category")}>
        {chips.map((c) => {
          const on = c.id === effective?.id;
          return (
            <button
              type="button"
              key={c.id}
              id={`transaction-category-chip-${c.slug || c.id}`}
              className="chip"
              aria-pressed={on}
              onClick={() =>
                form.setValue("categoryId", c.id, { shouldDirty: true })
              }
            >
              <CategoryTile category={c} size={24} />
              {categoryName(c, t)}
            </button>
          );
        })}
      </div>
      <List>
        <FieldRow label={t("category")}>
          <Select
            id="categoryId"
            label={t("category")}
            value={effective?.id ?? ""}
            onChange={(value) =>
              form.setValue("categoryId", value, { shouldDirty: true })
            }
            options={[TransactionType.EXPENSE, TransactionType.INCOME].map(
              (type) => ({
                label: t(
                  type === TransactionType.INCOME ? "income" : "expenses",
                ),
                options: ofKind(type).map((c) => ({
                  value: c.id,
                  label: categoryName(c, t),
                  leading: <CategoryTile category={c} size={24} />,
                })),
              }),
            )}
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
