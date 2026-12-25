import { useInfiniteQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import {
  FinanceResponseSchema,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { dateString } from "../../../../packages/domain/src/finance.ts";
import {
  accountUrl,
  categoryName,
  getMessage,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { CategoryTile } from "../shared/category-icons.tsx";
import { FieldRow } from "../shared/forms.tsx";
import {
  normalizeAmount,
  parseTyped,
  toMajor,
  useCompact,
  useMoney,
} from "../shared/money.tsx";
import {
  currentPeriod,
  periodLabel,
  periodRange,
  usePeriod,
} from "../shared/period.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import { DailySpend } from "../ui/charts.tsx";
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  List,
  Page,
  SearchField,
  Segmented,
  Select,
  SkeletonList,
} from "../ui/components.tsx";
import { Menu, Sheet } from "../ui/overlays.tsx";
import { HeroWaves } from "./account-stack.tsx";
import { todayIn, useReport } from "./month.ts";
import { AccountButton, PeriodTitle, useEntry } from "./shell.tsx";
import { consolidate, TransactionDays } from "./transaction-feed.tsx";

type Filters = Record<string, string>;
const filterKeys = [
  "search",
  "type",
  "categoryId",
  "min",
  "max",
  "sort",
  "descending",
];
const pageSize = 50;

export function Transactions() {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const compact = useCompact(settings?.defaultCurrency ?? "EUR");
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const { openTransaction } = useEntry();
  const [params, setParams] = useSearchParams();
  const today = currentPeriod(settings?.timezone);
  const [period, setPeriod] = usePeriod(today);
  const [filtering, setFiltering] = useState(false);
  const [day, setDay] = useState<string>();
  const filters: Filters = Object.fromEntries(
    filterKeys.flatMap((key) => {
      const value = params.get(key);
      return value ? [[key, value]] : [];
    }),
  );
  const setFilters = (next: Filters) =>
    setParams(
      (old) => {
        const updated = new URLSearchParams(old);
        for (const key of filterKeys) {
          if (next[key]) updated.set(key, next[key]);
          else updated.delete(key);
        }
        return updated;
      },
      { replace: true },
    );
  const update = (next: Filters) => setFilters({ ...filters, ...next });
  const deferred = useDeferredValue(filters);
  const minor = (value: string | undefined) => {
    if (!value) return undefined;
    try {
      return parseTyped(value, currency).toString();
    } catch {
      return undefined;
    }
  };
  const range = periodRange(period);
  const query = new URLSearchParams(
    Object.entries({
      search: deferred["search"],
      type: deferred["type"],
      categoryId: deferred["categoryId"],
      minMinorUnits: minor(deferred["min"]),
      maxMinorUnits: minor(deferred["max"]),
      // Amount bounds are in the Settings currency, so compare only amounts in it.
      currencyCode:
        (minor(deferred["min"]) ?? minor(deferred["max"]))
          ? currency
          : undefined,
      sort: deferred["sort"] ?? "date",
      descending: deferred["descending"] ?? "true",
      startDate: range.startDate,
      endDate: range.endDate,
    }).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();
  const list = useInfiniteQuery({
    queryKey: ["transactions", query],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      getMessage(
        `transactions?${query}&page=${pageParam}&pageSize=${pageSize}`,
        FinanceResponseSchema,
      ),
    getNextPageParam: (last) => {
      const page = last.pagination?.page ?? 1;
      return page * pageSize < (last.pagination?.total ?? 0)
        ? page + 1
        : undefined;
    },
  });
  const rows = list.data?.pages.flatMap((page) => page.transactions) ?? [];
  const totals = list.data?.pages[0]?.totals ?? [];
  const primary = totals.find((total) => total.currencyCode === currency);
  const extra = ["categoryId", "min", "max", "sort"].filter(
    (key) => filters[key],
  );
  const filtered = Object.keys(filters).some(
    (key) => !["sort", "descending"].includes(key),
  );
  const daily = useReport("daily", period, period.month > 0);
  const isMonth = period.month > 0;
  const dayValues = (daily.data?.rows ?? [])
    .slice(
      0,
      isMonth && period.year === today.year && period.month === today.month
        ? todayIn(settings?.timezone)
        : undefined,
    )
    .map((row) => toMajor(row.expenses, currency));
  const peak = Math.max(...dayValues, 0);
  const categoryList = useResources("categories").data?.categories ?? [];
  // The biggest day is named by its largest entry, such as "Rent R$1,500".
  const peakDay = dayValues.indexOf(peak) + 1;
  const peakEntry = consolidate(rows)
    .filter(
      (row) =>
        !row.reversedByTransactionId &&
        row.type !== TransactionType.INCOME &&
        row.date?.year === period.year &&
        row.date.month === period.month &&
        row.date.day === peakDay,
    )
    .sort((a, b) =>
      (a.amount?.minorUnits ?? 0n) > (b.amount?.minorUnits ?? 0n) ? -1 : 1,
    )[0];
  const peakLabel = peakEntry
    ? `${
        peakEntry.counterparty ||
        categoryName(
          categoryList.find((c) => c.id === peakEntry.categoryId),
          t,
        )
      } ${compact(peak)}`
    : compact(peak);
  const days = consolidate(rows).reduce<Record<string, number>>((all, row) => {
    const key = dateString(row.date);
    all[key] = (all[key] ?? 0) + 1;
    return all;
  }, {});
  const monthKey = `${period.year}-${String(period.month).padStart(2, "0")}`;
  // Up to today in the current month; every day in a past month.
  const stripDays =
    period.year === today.year && period.month === today.month
      ? todayIn(settings?.timezone)
      : new Date(Date.UTC(period.year, period.month, 0)).getUTCDate();
  const goToDay = (key: string) => {
    setDay(key);
    document
      .getElementById(`day-${key}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const hero = (
    <>
      <div className="hero-figures" id="transactions-summary">
        <div id="transactions-total-expenses">
          <span className="label">{t("spent")}</span>
          <span className="money">{money(primary?.expenses ?? 0n)}</span>
        </div>
        <div className="is-end" id="transactions-total-income">
          <span className="label">{t("moneyIn")}</span>
          <span className="money">{money(primary?.income ?? 0n)}</span>
        </div>
      </div>
      {primary ? (
        <p className="t-footnote secondary" id="transactions-total-net">
          {t(primary.netSavings < 0n ? "netOut" : "netIn", {
            amount: money(
              primary.netSavings < 0n
                ? -primary.netSavings
                : primary.netSavings,
            ),
          })}
        </p>
      ) : null}
      {isMonth && dayValues.some((v) => v > 0) ? (
        <DailySpend
          label={t("dailySpendLabel", {
            month: periodLabel(period, i18n.language),
          })}
          values={dayValues}
          selected={day ? Number(day.slice(8)) - 1 : undefined}
          peakLabel={peakLabel}
        />
      ) : null}
    </>
  );
  return (
    <Page
      id="page-transactions"
      hero={hero}
      waves={<HeroWaves single />}
      title={t("transactions")}
      titleControl={
        <PeriodTitle
          id="transactions-period"
          title={t("transactions")}
          period={period}
          onChange={setPeriod}
          current={today}
          allowYear
          allowAll
        />
      }
      toolbar={
        <>
          <Menu
            id="transaction-export"
            label={t("export")}
            trigger={(props) => (
              <IconButton
                {...props}
                id="transaction-export-button"
                icon="ellipsis"
                label={t("more")}
              />
            )}
            entries={[
              {
                id: "transaction-export-csv",
                label: t("exportCsv"),
                icon: "download",
                href: accountUrl("export?format=csv"),
              },
              {
                id: "transaction-export-json",
                label: t("exportJson"),
                icon: "download",
                href: accountUrl("export?format=json"),
              },
              { kind: "separator" },
              {
                id: "transaction-import-link",
                label: t("importCsv"),
                icon: "upload",
                to: "/imports",
              },
            ]}
          />
          <AccountButton />
        </>
      }
    >
      {isMonth && Object.keys(days).length ? (
        <div className="day-strip" role="group" aria-label={t("jumpToDay")}>
          {Array.from({ length: stripDays }, (_, i) => {
            const key = `${monthKey}-${String(i + 1).padStart(2, "0")}`;
            const count = days[key] ?? 0;
            const weekday = new Intl.DateTimeFormat(i18n.language, {
              weekday: "short",
              timeZone: "UTC",
            }).format(new Date(`${key}T12:00:00Z`));
            return (
              <button
                key={key}
                type="button"
                className="day-pill glass"
                aria-pressed={day === key}
                disabled={!count}
                onClick={() => goToDay(key)}
                aria-label={`${weekday} ${i + 1}: ${t("transactionCount", { count })}`}
              >
                <span>{weekday}</span>
                <strong>{i + 1}</strong>
                <i aria-hidden className={count ? "is-on" : ""} />
              </button>
            );
          }).reverse()}
        </div>
      ) : null}
      <div className="page-stack" style={{ gap: 12 }}>
        <SearchField
          id="transaction-filter-search"
          label={t("search")}
          placeholder={t("searchTransactions")}
          value={filters["search"] ?? ""}
          onChange={(search) => update({ search })}
        />
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <Segmented
            id="transaction-filter-type"
            label={t("type")}
            style={{ flex: 1 }}
            value={filters["type"] ?? ""}
            onChange={(type) => update({ type })}
            options={[
              { value: "", label: t("allShort") },
              { value: "TRANSACTION_TYPE_EXPENSE", label: t("expenses") },
              { value: "TRANSACTION_TYPE_INCOME", label: t("income") },
            ]}
          />
          <button
            type="button"
            id="transaction-filter-button"
            className={`icon-button ${extra.length ? "is-filter-on" : ""}`}
            aria-label={
              extra.length
                ? t("filtersOn", { count: extra.length })
                : t("moreFilters")
            }
            title={t("moreFilters")}
            onClick={() => setFiltering(true)}
          >
            <FilterIcon on={extra.length > 0} />
          </button>
        </div>
      </div>
      {list.error ? (
        <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />
      ) : list.isPending ? (
        <SkeletonList rows={5} />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            symbol={filtered ? "search" : "transactions"}
            title={t(filtered ? "noMatchingTransactions" : "noTransactions")}
            description={t(
              filtered ? "noMatchingTransactionsHelp" : "noTransactionsHelp",
            )}
          >
            {filtered ? (
              <Button
                id="transaction-clear-filters"
                variant="tinted"
                onClick={() => setFilters({})}
              >
                {t("clearFilters")}
              </Button>
            ) : (
              <Button
                variant="filled"
                icon="plus"
                onClick={() => openTransaction()}
              >
                {t("addTransaction")}
              </Button>
            )}
          </EmptyState>
        </Card>
      ) : (
        <>
          <TransactionDays rows={rows} onOpen={(row) => openTransaction(row)} />
          {list.hasNextPage ? (
            <Button
              id="transaction-load-more"
              variant="gray"
              wide
              loading={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {t("loadMore")}
            </Button>
          ) : null}
        </>
      )}
      <FilterSheet
        open={filtering}
        filters={filters}
        onChange={update}
        onClear={() =>
          setFilters({
            ...(filters["search"] ? { search: filters["search"] } : {}),
            ...(filters["type"] ? { type: filters["type"] } : {}),
          })
        }
        onClose={() => setFiltering(false)}
      />
    </Page>
  );
}

function FilterIcon({ on }: { on: boolean }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      aria-hidden
      className="icon"
    >
      <circle
        cx="12"
        cy="12"
        r="9.5"
        fill={on ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M7.5 9.5h9M9.5 12.5h5M11 15.5h2"
        fill="none"
        stroke={on ? "var(--surface)" : "currentColor"}
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Category, amount and order: the filters that do not fit above the list. */
function FilterSheet({
  open,
  filters,
  onChange,
  onClear,
  onClose,
}: {
  open: boolean;
  filters: Filters;
  onChange: (next: Filters) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const categories = useResources("categories").data?.categories ?? [];
  const valid = (value: string | undefined) =>
    !value || /^\d+(\.\d+)?$/.test(normalizeAmount(value));
  return (
    <Sheet
      id="transaction-filter-sheet"
      open={open}
      onClose={onClose}
      title={t("filter")}
      closeLabel={t("close")}
      confirm={{
        label: t("done"),
        id: "transaction-filter-done",
        onClick: onClose,
      }}
    >
      <div className="page-stack">
        <List>
          <FieldRow label={t("category")}>
            <Select
              id="transaction-filter-category"
              label={t("category")}
              value={filters["categoryId"] ?? ""}
              onChange={(categoryId) => onChange({ categoryId })}
              options={[
                {
                  value: "",
                  label: t("allCategories"),
                },
                ...[TransactionType.INCOME, TransactionType.EXPENSE].map(
                  (type) => ({
                    label: t(
                      type === TransactionType.INCOME ? "income" : "expenses",
                    ),
                    options: categories
                      .filter(
                        (c) =>
                          c.type === type &&
                          (!c.archived || c.id === filters["categoryId"]),
                      )
                      .sort((a, b) => a.position - b.position)
                      .map((c) => ({
                        value: c.id,
                        label: categoryName(c, t),
                        leading: <CategoryTile category={c} size={24} />,
                      })),
                  }),
                ),
              ]}
            />
          </FieldRow>
          <FieldRow label={t("sort")}>
            <Select
              id="transaction-filter-sort"
              label={t("sort")}
              value={`${filters["sort"] ?? "date"}:${filters["descending"] ?? "true"}`}
              onChange={(value) => {
                const [sort = "date", descending = "true"] = value.split(":");
                onChange(
                  sort === "date" && descending === "true"
                    ? { sort: "", descending: "" }
                    : { sort, descending },
                );
              }}
              options={[
                { value: "date:true", label: t("sortNewest") },
                { value: "date:false", label: t("sortOldest") },
                { value: "amount:true", label: t("sortLargest") },
                { value: "amount:false", label: t("sortSmallest") },
                { value: "counterparty:false", label: t("sortMerchant") },
              ]}
            />
          </FieldRow>
        </List>
        <List label={t("amount")}>
          <FieldRow
            label={t("minimumAmount")}
            htmlFor="transaction-filter-min"
            error={
              valid(filters["min"]) ? undefined : t("errors.INVALID_AMOUNT")
            }
          >
            <input
              id="transaction-filter-min"
              className="row-input"
              inputMode="decimal"
              placeholder={t("min")}
              value={filters["min"] ?? ""}
              onChange={(event) => onChange({ min: event.target.value })}
            />
          </FieldRow>
          <FieldRow
            label={t("maximumAmount")}
            htmlFor="transaction-filter-max"
            error={
              valid(filters["max"]) ? undefined : t("errors.INVALID_AMOUNT")
            }
          >
            <input
              id="transaction-filter-max"
              className="row-input"
              inputMode="decimal"
              placeholder={t("max")}
              value={filters["max"] ?? ""}
              onChange={(event) => onChange({ max: event.target.value })}
            />
          </FieldRow>
        </List>
        <Button
          id="transaction-filter-clear"
          variant="plain"
          wide
          onClick={onClear}
        >
          {t("clearFilters")}
        </Button>
      </div>
    </Sheet>
  );
}
