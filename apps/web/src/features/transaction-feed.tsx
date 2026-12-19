import { useTranslation } from "react-i18next";

import {
  type Transaction,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { dateString } from "../../../../packages/domain/src/finance.ts";
import { categoryName, useResources } from "../shared/api.ts";
import { CategoryTile } from "../shared/category-icons.tsx";
import { formatDayHeading } from "../shared/dates.ts";
import { usePlainAmount } from "../shared/money.tsx";
import { List, Row, Section } from "../ui/components.tsx";

/** One transaction: who, which category, and the amount; + for money in. */
export function TransactionRow({
  transaction,
  onOpen,
  showCreator = false,
  detail,
}: {
  transaction: Transaction;
  onOpen: (transaction: Transaction) => void;
  showCreator?: boolean;
  detail?: string;
}) {
  const { t } = useTranslation();
  const categories = useResources("categories").data?.categories ?? [];
  const amount = usePlainAmount(transaction.amount?.currencyCode ?? "EUR");
  const category = categories.find(
    (item) => item.id === transaction.categoryId,
  );
  const income = transaction.type === TransactionType.INCOME;
  const name = categoryName(category, t);
  const creator =
    transaction.createdByUserId === "system"
      ? t("systemUser")
      : transaction.creatorDisplayName || t("unknownUser");
  const subtitle = [
    transaction.counterparty ? name : "",
    transaction.reversesTransactionId ? t("reversalRow") : "",
    transaction.reversedByTransactionId ? t("reversedRow") : "",
    detail ?? "",
    transaction.note,
    showCreator ? creator : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Row
      id={`transaction-row-${transaction.id}`}
      onClick={() => onOpen(transaction)}
      leading={<CategoryTile category={category} />}
      title={transaction.counterparty || name}
      {...(subtitle ? { subtitle } : {})}
      trailing={
        <span
          className={`row-amount money ${transaction.reversedByTransactionId ? "is-reversed" : ""}`}
        >
          {(transaction.amount?.minorUnits ?? 0n) < 0n
            ? "−"
            : income
              ? "+"
              : ""}
          {amount(transaction.amount?.minorUnits ?? 0n)}
        </span>
      }
    />
  );
}

/** Transactions under day headings, each day with its net total. */
export function TransactionDays({
  rows,
  onOpen,
}: {
  rows: Transaction[];
  onOpen: (transaction: Transaction) => void;
}) {
  const { t, i18n } = useTranslation();
  const amount = usePlainAmount(rows[0]?.amount?.currencyCode ?? "EUR");
  const creators = new Set(rows.map((row) => row.createdByUserId));
  const groups: { key: string; rows: Transaction[] }[] = [];
  for (const row of rows) {
    const key = dateString(row.date);
    const last = groups.at(-1);
    if (last?.key === key) last.rows.push(row);
    else groups.push({ key, rows: [row] });
  }
  return (
    <>
      {groups.map((group) => {
        const net = group.rows.reduce(
          (sum, row) =>
            sum +
            (row.type === TransactionType.INCOME ? 1n : -1n) *
              (row.amount?.minorUnits ?? 0n),
          0n,
        );
        return (
          <Section
            key={group.key}
            headline
            title={formatDayHeading(group.key, i18n.language, t)}
            trailing={
              <span className="t-subhead secondary money">
                {net < 0n ? "−" : "+"}
                {amount(net)}
              </span>
            }
          >
            <List tiles>
              {group.rows.map((row) => (
                <TransactionRow
                  key={row.id}
                  transaction={row}
                  onOpen={onOpen}
                  showCreator={creators.size > 1}
                />
              ))}
            </List>
          </Section>
        );
      })}
    </>
  );
}
