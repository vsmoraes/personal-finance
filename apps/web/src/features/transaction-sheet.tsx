import { create } from "@bufbuild/protobuf";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import {
  TransactionSchema,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { parseDate } from "../../../../packages/domain/src/finance.ts";
import { money } from "../../../../packages/domain/src/money.ts";
import { useAccounts } from "../shared/accounts.tsx";
import {
  categoryName,
  saveMessage,
  useRefresh,
  useResources,
  useSettings,
} from "../shared/api.ts";
import {
  categoryAppearance,
  categoryColor,
  CategoryTile,
} from "../shared/category-icons.tsx";
import { FieldRow } from "../shared/forms.tsx";
import {
  currencySymbol,
  parseTyped,
  useMoney,
  useNumberLocale,
} from "../shared/money.tsx";
import { monthName } from "../shared/period.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import { List, Select, Switch } from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import { Sheet } from "../ui/overlays.tsx";
import { useToast } from "../ui/overlays.tsx";
import { todayIn, useReport } from "./month.ts";

type Values = {
  date: string;
  categoryId: string;
  amount: string;
  counterparty: string;
  note: string;
  includeInBudget: boolean;
};
type Kind = "expense" | "income";

/** What the add sheet starts with: a kind, a category, or a carried draft. */
export type EntryPreset = {
  categoryId?: string;
  kind?: Kind;
  draft?: Draft;
};
/** An entry being moved to another account: kept while the app switches. */
export type Draft = Omit<Values, "categoryId" | "includeInBudget"> & {
  kind: Kind;
  categorySlug: string;
  includeInBudget: boolean;
};

const draftKey = "finance.add-draft";
/** A draft saved just before switching account, taken once. */
export function takeDraft(): Draft | undefined {
  try {
    const text = sessionStorage.getItem(draftKey);
    sessionStorage.removeItem(draftKey);
    return text ? (JSON.parse(text) as Draft) : undefined;
  } catch {
    return undefined;
  }
}
function keepDraft(draft: Draft) {
  try {
    sessionStorage.setItem(draftKey, JSON.stringify(draft));
  } catch {
    // Private browsing: the switch still happens, the entry starts over.
  }
}

/**
 * Adding a transaction. Money out or in first, then the amount, largest. A
 * card shows what the entry does to its budget before it is saved. The
 * account it goes into is named at the top and can be changed there.
 * Saved transactions are a ledger and open in TransactionDetail instead.
 */
export function TransactionSheet({
  open,
  preset,
  onClose,
}: {
  open: boolean;
  preset?: EntryPreset | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const [draft, setDraft] = useState<Draft>();
  return (
    <Sheet
      id="transaction-sheet"
      open={open}
      onClose={onClose}
      title={t("newTransaction")}
      closeId="sheet-close"
      closeLabel={t("cancel")}
      header={<AccountChip draft={draft} />}
    >
      {open ? (
        <TransactionForm
          formId={formId}
          preset={preset}
          onDraft={setDraft}
          onSaved={onClose}
        />
      ) : null}
    </Sheet>
  );
}

/** "Adding to Personal". With more than one account, it switches the entry. */
function AccountChip({ draft }: { draft: Draft | undefined }) {
  const { t } = useTranslation();
  const { accounts, current, switchTo } = useAccounts();
  const name = (kind: string, accountName: string) =>
    kind === "personal" ? t("personalAccount") : accountName;
  const inner = (
    <>
      <span className="account-chip-card" aria-hidden />
      <span className="account-chip-text">
        <span>{t("addingTo")}</span>
        <strong>{name(current.kind, current.name)}</strong>
      </span>
    </>
  );
  if (accounts.length < 2)
    return (
      <span className="account-chip" id="transaction-account">
        {inner}
      </span>
    );
  return (
    <label className="account-chip is-choice" id="transaction-account">
      {inner}
      <Icon name="chevronDown" size={14} weight={2.6} />
      <select
        aria-label={t("account")}
        value={current.id}
        onChange={(event) => {
          if (draft) keepDraft(draft);
          switchTo(event.target.value);
        }}
      >
        {accounts.map((account) => (
          <option key={account.id} value={account.id}>
            {name(account.kind, account.name)}
          </option>
        ))}
      </select>
    </label>
  );
}

function TransactionForm({
  formId,
  preset,
  onDraft,
  onSaved,
}: {
  formId: string;
  preset: EntryPreset | undefined;
  onDraft: (draft: Draft) => void;
  onSaved: () => void;
}) {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const { current } = useAccounts();
  const categoryData = useResources("categories").data?.categories;
  const categories = useMemo(() => categoryData ?? [], [categoryData]);
  const refresh = useRefresh("transactions");
  const toast = useToast();
  const [idempotency] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const currency = settings?.defaultCurrency ?? "EUR";
  const show = useMoney(currency);
  const numberLocale = useNumberLocale();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: settings?.timezone ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const carried = preset?.draft;
  const carriedCategory = carried
    ? categories.find((c) => c.slug === carried.categorySlug)?.id
    : undefined;
  const form = useForm<Values>({
    mode: "onChange",
    defaultValues: {
      date: carried?.date ?? today,
      categoryId: carriedCategory ?? preset?.categoryId ?? "",
      amount: carried?.amount ?? "",
      counterparty: carried?.counterparty ?? "",
      note: carried?.note ?? "",
      includeInBudget: carried?.includeInBudget ?? true,
    },
  });
  // Categories load after the form when the draft came from another account.
  useEffect(() => {
    if (carriedCategory && !form.getValues("categoryId"))
      form.setValue("categoryId", carriedCategory);
  }, [carriedCategory, form]);
  const [categoryId, amountText, date, counterparty, note, includeInBudget] =
    useWatch({
      control: form.control,
      name: [
        "categoryId",
        "amount",
        "date",
        "counterparty",
        "note",
        "includeInBudget",
      ],
    });
  const selected = categories.find(
    (c) => c.id === categoryId || c.slug === categoryId,
  );
  const [kindChoice, setKindChoice] = useState<Kind>(
    carried?.kind ?? preset?.kind ?? "expense",
  );
  const kind: Kind = selected
    ? selected.type === TransactionType.INCOME
      ? "income"
      : "expense"
    : kindChoice;
  const type =
    kind === "income" ? TransactionType.INCOME : TransactionType.EXPENSE;
  const ofKind = categories
    .filter((c) => c.type === type && !c.archived)
    .sort((a, b) => a.position - b.position);
  // undefined: not an amount. Amounts are always positive; the kind says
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
    Boolean(selected) &&
    Boolean(date);
  useEffect(() => {
    onDraft({
      kind,
      amount: amountText,
      date,
      counterparty,
      note,
      includeInBudget,
      categorySlug: selected?.slug ?? "",
    });
  }, [
    onDraft,
    kind,
    amountText,
    date,
    counterparty,
    note,
    includeInBudget,
    selected?.slug,
  ]);
  const switchKind = (next: Kind) => {
    setKindChoice(next);
    if (
      selected &&
      (selected.type === TransactionType.INCOME) !== (next === "income")
    )
      form.setValue("categoryId", "", { shouldDirty: true });
  };
  const submit = form.handleSubmit(async (values) => {
    setError(undefined);
    setBusy(true);
    try {
      const input = create(TransactionSchema, {
        date: parseDate(values.date),
        type: selected?.type ?? type,
        categoryId: selected?.id ?? values.categoryId,
        amount: money(parseTyped(values.amount, currency), currency),
        counterparty: values.counterparty.trim(),
        note: values.note.trim(),
        includeInBudget: kind === "expense" ? values.includeInBudget : true,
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
  const accountName =
    current.kind === "personal" ? t("personalAccount") : current.name;
  const [year = 0, month = 0] = (date || today).split("-").map(Number);
  const look = categoryAppearance(selected);
  return (
    <form
      id={formId}
      aria-label={t("newTransaction")}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="entry"
    >
      {error ? <ErrorNotice error={error} /> : null}
      <div
        className={`kind-toggle ${kind === "income" ? "is-income" : ""}`}
        role="radiogroup"
        aria-label={t("type")}
        id="transaction-kind"
      >
        <span className="kind-thumb" aria-hidden />
        {(["expense", "income"] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            id={`transaction-kind-${option}`}
            aria-checked={kind === option}
            onClick={() => switchKind(option)}
          >
            <Icon
              name={option === "expense" ? "arrowUpRight" : "arrowDownLeft"}
              size={16}
              weight={2.4}
            />
            {t(option)}
          </button>
        ))}
      </div>
      <Controller
        name="amount"
        control={form.control}
        render={({ field }) => (
          <div className="amount-entry">
            <label htmlFor="amount">
              <span className="currency" aria-hidden>
                {symbol}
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
            ) : null}
          </div>
        )}
      />
      {kind === "expense" && selected?.budgetable && includeInBudget ? (
        <BudgetImpact
          categoryId={selected.id}
          name={categoryName(selected, t)}
          icon={<CategoryTile category={selected} size={24} />}
          color={categoryColor(selected)}
          year={year}
          month={month}
          amount={amountMinor ?? 0n}
          isToday={date === today}
          show={show}
        />
      ) : year && month ? (
        <MonthImpact
          kind={kind}
          year={year}
          month={month}
          amount={amountMinor ?? 0n}
          show={show}
          note={
            kind === "income"
              ? undefined
              : selected
                ? t("notInBudget")
                : t("chooseCategoryForBudget")
          }
          title={
            kind === "income"
              ? t("moneyInMonth", {
                  month: monthName(
                    `${year}-${String(month).padStart(2, "0")}`,
                    i18n.language,
                    "long",
                  ),
                })
              : t("spentInMonth", {
                  month: monthName(
                    `${year}-${String(month).padStart(2, "0")}`,
                    i18n.language,
                    "long",
                  ),
                })
          }
        />
      ) : null}
      <List>
        <FieldRow
          label={t(kind === "income" ? "fromWhom" : "counterparty")}
          htmlFor="counterparty"
        >
          <input
            {...form.register("counterparty")}
            id="counterparty"
            className="row-input"
            placeholder={t("optional")}
            autoComplete="off"
          />
        </FieldRow>
        <FieldRow label={t("category")}>
          <span
            className="tile is-30 entry-category-tile"
            aria-hidden
            style={{ "--tile": `var(--cat-${look.color})` } as CSSProperties}
          >
            <Icon name={selected ? look.icon : "tag"} size={17} weight={2.2} />
          </span>
          <Select
            id="categoryId"
            label={t("category")}
            value={selected?.id ?? ""}
            placeholder={t("selectCategory")}
            onChange={(value) =>
              form.setValue("categoryId", value, { shouldDirty: true })
            }
            // Only categories of the kind chosen above.
            options={ofKind.map((c) => ({
              value: c.id,
              label: categoryName(c, t),
              leading: <CategoryTile category={c} size={24} />,
            }))}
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
        {kind === "expense" ? (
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
        ) : null}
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
      <div className="entry-actions">
        <button
          type="submit"
          id="transaction-form-create"
          className="button is-filled is-large is-wide"
          disabled={!valid || busy}
          aria-busy={busy || undefined}
        >
          {busy ? <span className="spinner" aria-hidden /> : null}
          {!amountMinor
            ? t("enterAmount")
            : !selected
              ? t("chooseCategory")
              : t(kind === "income" ? "addIncomeTo" : "addExpenseTo", {
                  account: accountName,
                })}
        </button>
        <p className="t-footnote secondary">{t("entriesArePermanent")}</p>
      </div>
    </form>
  );
}

/**
 * What an expense does to its budget: spent so far and this entry as one
 * bar against the budget, a mark for where an even pace would be today, and
 * a plain verdict.
 */
function BudgetImpact({
  categoryId,
  name,
  icon,
  color,
  year,
  month,
  amount,
  isToday,
  show,
}: {
  categoryId: string;
  name: string;
  icon: ReactNode;
  color: string;
  year: number;
  month: number;
  amount: bigint;
  isToday: boolean;
  show: (minor: bigint) => string;
}) {
  const { t } = useTranslation();
  const settings = useSettings().data;
  const report = useReport("categories", { year, month });
  const row = report.data?.rows.find((r) => r.key === categoryId);
  const budget = row?.budget ?? 0n;
  if (report.isPending)
    return <div className="card impact skeleton" style={{ height: 150 }} />;
  if (!budget)
    return (
      <div className="card impact" id="transaction-budget-hint">
        <div className="impact-head">
          {icon}
          <strong>{name}</strong>
          <span className="secondary">{t("noBudgetSet")}</span>
        </div>
      </div>
    );
  // What the budget has already absorbed, so this matches its "left".
  const spent = budget - (row?.variance ?? budget);
  const after = budget - spent - amount;
  const total = spent + amount;
  const scale = total > budget ? total : budget;
  const pct = (value: bigint) =>
    `${Math.max(0, Number((value * 1000n) / (scale || 1n)) / 10)}%`;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = isToday ? todayIn(settings?.timezone) : days;
  const pace =
    Number((((budget * BigInt(day)) / BigInt(days)) * 1000n) / (scale || 1n)) /
    10;
  const daysLeft = isToday ? days - day + 1 : 0;
  const wasOver = spent > budget;
  const over = after < 0n;
  const verdict = wasOver
    ? t("impactAlreadyOver", { category: name })
    : over
      ? t("impactTakesOver", { category: name })
      : daysLeft > 0
        ? t(
            Number(total) <= (Number(budget) * day) / days
              ? "impactAhead"
              : "impactBehind",
            { amount: show(after / BigInt(daysLeft)) },
          )
        : t("impactLeft", { amount: show(after), category: name });
  return (
    <div className="card impact" style={{ "--tile": color } as CSSProperties}>
      <div className="impact-head">
        {icon}
        <strong>{name}</strong>
        <span className="secondary money">
          {t("budgetAmount", { amount: show(budget) })}
        </span>
      </div>
      <div className="impact-bar" aria-hidden>
        <span className="is-spent" style={{ width: pct(spent) }} />
        <span
          className={`is-this ${over ? "is-over" : ""}`}
          style={{ width: pct(amount) }}
        />
        {isToday ? (
          <span className="impact-today" style={{ left: `${pace}%` }}>
            <span>{t("today")}</span>
          </span>
        ) : null}
      </div>
      <div className="impact-figures">
        <span>
          <span className="impact-key">
            <i className="is-spent" />
            {t("spent")}
          </span>
          <span className="money">{show(spent)}</span>
        </span>
        <span>
          <span className="impact-key">
            <i className={`is-this ${over ? "is-over" : ""}`} />
            {t("thisEntry")}
          </span>
          <span className="money">{show(amount)}</span>
        </span>
        <span className="is-end">
          <span className="impact-key">
            {over ? t("overAfterThis") : t("leftAfterThis")}
          </span>
          <span className={`money ${over ? "is-alert" : ""}`}>
            {show(over ? -after : after)}
          </span>
        </span>
      </div>
      <p
        id="transaction-budget-hint"
        className={`impact-verdict ${over || wasOver ? "is-alert" : ""}`}
      >
        {verdict}
      </p>
    </div>
  );
}

/** For income, or spending outside a budget: what the month looks like with it. */
function MonthImpact({
  kind,
  year,
  month,
  amount,
  show,
  title,
  note,
}: {
  note?: string | undefined;
  kind: Kind;
  year: number;
  month: number;
  amount: bigint;
  show: (minor: bigint) => string;
  title: string;
}) {
  const { t, i18n } = useTranslation();
  const report = useReport("daily", { year, month });
  const income = report.data?.totals?.income ?? 0n;
  const expenses = report.data?.totals?.expenses ?? 0n;
  if (report.isPending)
    return <div className="card impact skeleton" style={{ height: 150 }} />;
  const sofar = kind === "income" ? income : expenses;
  const total = sofar + amount;
  const pct = (value: bigint) =>
    `${Number((value * 1000n) / (total || 1n)) / 10}%`;
  const rate = (inc: bigint) =>
    inc > 0n
      ? `${(Number(((inc - expenses) * 1000n) / inc) / 10).toLocaleString(i18n.language, { maximumFractionDigits: 1 })}%`
      : "—";
  return (
    <div className="card impact" id="transaction-budget-hint">
      <div className="impact-head">
        <span className="tile is-24 is-neutral" aria-hidden>
          <Icon name={kind === "income" ? "briefcase" : "calendar"} size={15} />
        </span>
        <strong>{title}</strong>
        {kind === "income" ? (
          <span className="secondary">
            {t("savedRate", { rate: rate(income) })}
          </span>
        ) : null}
      </div>
      <div className="impact-bar" aria-hidden>
        <span className="is-spent" style={{ width: pct(sofar) }} />
        <span className="is-this" style={{ width: pct(amount) }} />
      </div>
      <div className="impact-figures">
        <span>
          <span className="impact-key">
            <i className="is-spent" />
            {t("soFar")}
          </span>
          <span className="money">{show(sofar)}</span>
        </span>
        <span>
          <span className="impact-key">
            <i className="is-this" />
            {t("thisEntry")}
          </span>
          <span className="money">{show(amount)}</span>
        </span>
        <span className="is-end">
          <span className="impact-key">{t("total")}</span>
          <span className="money">{show(total)}</span>
        </span>
      </div>
      <p className="impact-verdict">
        {kind === "income"
          ? t("savingsRateChange", {
              from: rate(income),
              to: rate(income + amount),
            })
          : note}
      </p>
    </div>
  );
}
