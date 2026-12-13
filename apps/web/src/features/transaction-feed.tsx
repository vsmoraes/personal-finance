import { SearchOutlined } from "@ant-design/icons";
import { type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import {
  type Transaction,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { dateString } from "../../../../packages/domain/src/finance.ts";
import { formatMoney } from "../../../../packages/domain/src/money.ts";
import { categoryName, useResources } from "../shared/api.ts";
import { CategoryBadge } from "../shared/category-icons.tsx";
import { formatDayHeading } from "../shared/dates.ts";
import { Input, Select, Spin } from "../shared/design-system.tsx";
import { EmptyState } from "../shared/ui.tsx";

export type TransactionFilterValues = Record<string, string>;

/** Search, type, category, amount range and sort above the transaction list. */
export function TransactionFilters({
  filters,
  onChange,
}: {
  filters: TransactionFilterValues;
  onChange: (next: TransactionFilterValues) => void;
}) {
  const { t } = useTranslation();
  const categories = useResources("categories").data?.categories ?? [];
  const update = (next: TransactionFilterValues) =>
    onChange({ ...filters, ...next });
  return (
    <div className="finance-tools finance-table-toolbar">
      <Input
        id="transaction-filter-search"
        aria-label={t("search")}
        value={filters["search"] ?? ""}
        onChange={(event) => update({ search: event.target.value })}
        prefix={<SearchOutlined aria-hidden />}
        placeholder={t("searchTransactions")}
        allowClear
      />
      <div className="finance-filter-control" id="transaction-filter-type">
        <Select
          aria-label={t("type")}
          value={filters["type"] ?? ""}
          onChange={(type) => update({ type })}
          options={[
            { value: "", label: t("allTypes") },
            { value: "TRANSACTION_TYPE_INCOME", label: t("income") },
            { value: "TRANSACTION_TYPE_EXPENSE", label: t("expenses") },
          ]}
        />
      </div>
      <div className="finance-filter-control" id="transaction-filter-category">
        <Select
          aria-label={t("category")}
          value={filters["categoryId"] ?? ""}
          onChange={(categoryId) => update({ categoryId })}
          showSearch
          optionFilterProp="label"
          options={[
            { value: "", label: t("allCategories") },
            ...categories
              .filter(
                (category) =>
                  !category.archived || category.id === filters["categoryId"],
              )
              .sort((a, b) => a.type - b.type || a.position - b.position)
              .map((category) => ({
                value: category.id,
                label: categoryName(category, t),
              })),
          ]}
        />
      </div>
      <div className="finance-filter-amount" id="transaction-filter-amount">
        <Input
          id="transaction-filter-min"
          aria-label={t("minimumAmount")}
          placeholder={t("min")}
          inputMode="decimal"
          value={filters["min"] ?? ""}
          onChange={(event) => update({ min: event.target.value })}
        />
        <span aria-hidden>–</span>
        <Input
          id="transaction-filter-max"
          aria-label={t("maximumAmount")}
          placeholder={t("max")}
          inputMode="decimal"
          value={filters["max"] ?? ""}
          onChange={(event) => update({ max: event.target.value })}
        />
      </div>
      <div className="finance-filter-control" id="transaction-filter-sort">
        <Select
          aria-label={t("sort")}
          value={`${filters["sort"] ?? "date"}:${filters["descending"] ?? "true"}`}
          onChange={(value) => {
            const [sort = "date", descending = "true"] = value.split(":");
            update({ sort, descending });
          }}
          options={[
            { value: "date:true", label: t("sortNewest") },
            { value: "date:false", label: t("sortOldest") },
            { value: "amount:true", label: t("sortLargest") },
            { value: "amount:false", label: t("sortSmallest") },
            { value: "counterparty:false", label: t("sortMerchant") },
          ]}
        />
      </div>
    </div>
  );
}

/** Transactions grouped under day headings, each led by its category. */
export function TransactionFeed({
  rows,
  loading,
  onOpen,
  groupByDay = true,
  empty,
  footer,
  onReachEnd,
}: {
  rows: Transaction[];
  loading: boolean;
  onOpen: (transaction: Transaction) => void;
  groupByDay?: boolean;
  empty?: ReactNode;
  footer?: ReactNode;
  onReachEnd?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const categories = useResources("categories").data?.categories ?? [];
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !onReachEnd || typeof IntersectionObserver === "undefined")
      return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onReachEnd();
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [onReachEnd, rows.length]);
  if (loading)
    return (
      <div className="finance-feed-loading">
        <Spin />
      </div>
    );
  if (rows.length === 0) return <>{empty ?? <EmptyState />}</>;
  const creators = new Set(rows.map((row) => row.createdByUserId));
  const groups: { key: string; rows: Transaction[] }[] = [];
  for (const row of rows) {
    const key = groupByDay ? dateString(row.date) : "all";
    const last = groups.at(-1);
    if (last?.key === key) last.rows.push(row);
    else groups.push({ key, rows: [row] });
  }
  return (
    <div className="finance-feed">
      {groups.map((group) => (
        <section className="finance-feed-day" key={group.key}>
          {groupByDay && (
            <h3 className="finance-feed-day-heading">
              {formatDayHeading(group.key, i18n.language, t)}
            </h3>
          )}
          {group.rows.map((row) => {
            const category = categories.find(
              (item) => item.id === row.categoryId,
            );
            const income = row.type === TransactionType.INCOME;
            const creator =
              row.createdByUserId === "system"
                ? t("systemUser")
                : row.creatorDisplayName || t("unknownUser");
            const name = categoryName(category, t);
            // The category has its own column on wide screens; phones show it here.
            const details = [row.note, creators.size > 1 ? creator : ""].filter(
              Boolean,
            );
            return (
              <button
                id={`transaction-row-${row.id}`}
                className="finance-transaction"
                type="button"
                key={row.id}
                onClick={() => onOpen(row)}
              >
                <CategoryBadge category={category} />
                <span className="finance-transaction-main">
                  <b>{row.counterparty || name}</b>
                  {(row.counterparty || details.length > 0) && (
                    <small>
                      {row.counterparty && (
                        <span className="finance-transaction-subcategory">
                          {name}
                          {details.length > 0 && " · "}
                        </span>
                      )}
                      {details.join(" · ")}
                    </small>
                  )}
                </span>
                <span className="finance-transaction-category">{name}</span>
                <span
                  className={`finance-transaction-amount ${income ? "finance-income" : ""}`}
                >
                  {income ? "+" : "−"}
                  {formatMoney(
                    row.amount?.minorUnits ?? 0n,
                    row.amount?.currencyCode ?? "EUR",
                    i18n.language,
                  )}
                </span>
              </button>
            );
          })}
        </section>
      ))}
      <div ref={sentinel} aria-hidden />
      {footer}
    </div>
  );
}
