import { create } from "@bufbuild/protobuf";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  type Transaction,
  TransactionSchema,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { dateString } from "../../../../packages/domain/src/finance.ts";
import {
  categoryName,
  getMessage,
  request,
  saveMessage,
  useRefresh,
  useResources,
} from "../shared/api.ts";
import { CategoryTile } from "../shared/category-icons.tsx";
import { useDates } from "../shared/dates.ts";
import { FieldRow } from "../shared/forms.tsx";
import { HeroAmount, useMoney } from "../shared/money.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import {
  Button,
  List,
  Row,
  Section,
  Select,
  Switch,
} from "../ui/components.tsx";
import { Alert, Sheet, useToast } from "../ui/overlays.tsx";

/**
 * A saved transaction. Transactions are a ledger: what happened (amount,
 * date, kind, payee) is shown but cannot change, and nothing is deleted.
 * Its category, note and whether it counts toward budgets can change, and it
 * can be reversed: a new entry for the negative amount cancels it out.
 */
export function TransactionDetail({
  transaction,
  onClose,
  onOpen,
}: {
  transaction: Transaction | undefined;
  onClose: () => void;
  /** Opens a linked transaction: the reversal, or what it reverses. */
  onOpen: (transaction: Transaction) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const refresh = useRefresh("transactions");
  const toast = useToast();
  const categories = useResources("categories").data?.categories ?? [];
  const dates = useDates();
  const [draft, setDraft] = useState<{
    id: string;
    categoryId: string;
    note: string;
    includeInBudget: boolean;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [reversing, setReversing] = useState(false);
  const currency = transaction?.amount?.currencyCode ?? "EUR";
  const money = useMoney(currency);
  if (transaction && draft?.id !== transaction.id)
    setDraft({
      id: transaction.id,
      categoryId: transaction.categoryId,
      note: transaction.note,
      includeInBudget: transaction.includeInBudget,
    });
  const value = draft?.id === transaction?.id ? draft : undefined;
  const changed =
    Boolean(transaction && value) &&
    (value?.categoryId !== transaction?.categoryId ||
      value?.note.trim() !== transaction?.note ||
      value?.includeInBudget !== transaction?.includeInBudget);
  const category = categories.find((c) => c.id === transaction?.categoryId);
  const income = transaction?.type === TransactionType.INCOME;
  const amount = transaction?.amount?.minorUnits ?? 0n;
  const close = () => {
    setError(undefined);
    onClose();
  };
  async function save() {
    if (!transaction || !value) return;
    setBusy(true);
    setError(undefined);
    try {
      await saveMessage(
        `transactions/${transaction.id}`,
        TransactionSchema,
        create(TransactionSchema, {
          ...transaction,
          categoryId: value.categoryId,
          note: value.note.trim(),
          includeInBudget: value.includeInBudget,
        }),
        "PATCH",
      );
      refresh();
      toast.show(t("transactionSaved"));
      close();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function reverse() {
    if (!transaction) return;
    setBusy(true);
    setError(undefined);
    try {
      await request("transactions/reverse", "POST", {
        transactions: [{ id: transaction.id, version: transaction.version }],
      });
      refresh();
      toast.show(t("transactionReversed"));
      setReversing(false);
      close();
    } catch (e) {
      setError(e);
      setReversing(false);
    } finally {
      setBusy(false);
    }
  }
  async function openLinked(id: string) {
    try {
      const found = await getMessage(`transactions/${id}`, TransactionSchema);
      onOpen(found);
    } catch (e) {
      setError(e);
    }
  }
  const creator =
    transaction?.createdByUserId === "system"
      ? t("systemUser")
      : transaction?.creatorDisplayName || "";
  return (
    <>
      <Sheet
        id="transaction-detail"
        open={Boolean(transaction)}
        onClose={close}
        title={t(
          transaction?.reversesTransactionId ? "reversalTitle" : "transaction",
        )}
        closeId="sheet-close"
        closeLabel={t("close")}
        confirm={{
          label: t("save"),
          id: "transaction-form-save",
          form: formId,
          disabled: !changed,
          loading: busy && !reversing,
        }}
      >
        {transaction && value ? (
          <form
            id={formId}
            className="page-stack"
            style={{ gap: 20 }}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {error ? <ErrorNotice error={error} /> : null}
            <div className="detail-hero">
              <CategoryTile category={category} size={60} />
              <p className="t-headline">
                {transaction.counterparty || categoryName(category, t)}
              </p>
              <span
                className={`${amount < 0n ? "is-negative" : ""} ${transaction.reversedByTransactionId ? "is-reversed" : ""}`}
                id="transaction-detail-amount"
              >
                {income && amount > 0n ? (
                  <span className="money t-title1 detail-sign">+</span>
                ) : null}
                <HeroAmount value={amount} currency={currency} size={44} />
              </span>
              <p className="t-subhead secondary">
                {dates.long(dateString(transaction.date))}
                {" · "}
                {t(income ? "income" : "expense")}
              </p>
            </div>
            {transaction.reversedByTransactionId ? (
              <ReversedNote id={transaction.reversedByTransactionId} />
            ) : null}
            {transaction.reversesTransactionId ? (
              <div className="card notice" id="transaction-reversal-note">
                <div className="row-main">
                  <p className="t-headline">{t("reversalTitle")}</p>
                  <p className="t-subhead secondary">{t("reversalHelp")}</p>
                </div>
                <Button
                  variant="plain"
                  size="small"
                  id="transaction-open-original"
                  onClick={() =>
                    void openLinked(transaction.reversesTransactionId)
                  }
                >
                  {t("showOriginal")}
                </Button>
              </div>
            ) : null}
            <Section footer={t("ledgerHelp")}>
              <List>
                <FieldRow label={t("category")}>
                  <Select
                    id="categoryId"
                    label={t("category")}
                    value={value.categoryId}
                    onChange={(categoryId) =>
                      setDraft({ ...value, categoryId })
                    }
                    // A transaction keeps its kind: income stays income.
                    options={categories
                      .filter(
                        (c) =>
                          c.type === transaction.type &&
                          (!c.archived || c.id === transaction.categoryId),
                      )
                      .sort((a, b) => a.position - b.position)
                      .map((c) => ({
                        value: c.id,
                        label: categoryName(c, t),
                        leading: <CategoryTile category={c} size={24} />,
                      }))}
                  />
                </FieldRow>
                <FieldRow label={t("countInBudget")}>
                  <Switch
                    id="includeInBudget"
                    label={t("countInBudget")}
                    checked={value.includeInBudget}
                    onChange={(includeInBudget) =>
                      setDraft({ ...value, includeInBudget })
                    }
                  />
                </FieldRow>
                <FieldRow label={t("note")} htmlFor="note">
                  <input
                    id="note"
                    className="row-input"
                    placeholder={t("optional")}
                    autoComplete="off"
                    maxLength={4000}
                    value={value.note}
                    onChange={(event) =>
                      setDraft({ ...value, note: event.target.value })
                    }
                  />
                </FieldRow>
              </List>
            </Section>
            <List>
              <Row
                title={t("addedByLabel")}
                value={creator || t("unknownUser")}
              />
              {transaction.importSource ? (
                <Row
                  title={t("importedFrom")}
                  value={transaction.importSource}
                />
              ) : null}
            </List>
          </form>
        ) : null}
        {transaction &&
        !transaction.reversesTransactionId &&
        !transaction.reversedByTransactionId ? (
          <Button
            id="transaction-reverse-button"
            variant="danger-plain"
            wide
            icon="uturn"
            onClick={() => setReversing(true)}
            style={{ marginTop: 24 }}
          >
            {t("reverseTransaction")}
          </Button>
        ) : null}
      </Sheet>
      <Alert
        open={reversing}
        title={t("reverseTransactionTitle")}
        message={t("reverseTransactionHelp", {
          amount: money(-amount),
          date: transaction ? dates.long(dateString(transaction.date)) : "",
        })}
        confirmLabel={t("reverse")}
        confirmId="transaction-reverse-confirm"
        cancelLabel={t("cancel")}
        busy={busy}
        onConfirm={() => void reverse()}
        onCancel={() => setReversing(false)}
      />
    </>
  );
}

/**
 * A reversed transaction shows as one entry: the original, struck through,
 * with the reason given when it was reversed. The cancelling entry stays in
 * the ledger but is not shown on its own.
 */
function ReversedNote({ id }: { id: string }) {
  const { t } = useTranslation();
  const dates = useDates();
  const reversal = useQuery({
    queryKey: ["transactions", "reversal", id],
    queryFn: () => getMessage(`transactions/${id}`, TransactionSchema),
  });
  const when = reversal.data?.createdAt
    ? dates.long(reversal.data.createdAt.slice(0, 10))
    : "";
  return (
    <div className="card notice" id="transaction-reversed-note">
      <div className="row-main">
        <p className="t-headline">{t("reversedTitle")}</p>
        <p className="t-subhead secondary">
          {when ? t("reversedOn", { date: when }) : t("reversedHelp")}
        </p>
        {reversal.data?.note ? (
          <p className="t-subhead" id="transaction-reversal-reason">
            “{reversal.data.note}”
          </p>
        ) : null}
      </div>
    </div>
  );
}
