import { DownloadOutlined } from "@ant-design/icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback, useDeferredValue, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import {
  FinanceResponseSchema,
  type Transaction,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { parseAmount } from "../../../../packages/domain/src/money.ts";
import {
  accountUrl,
  getMessage,
  request,
  useRefresh,
  useSettings,
} from "../shared/api.ts";
import {
  Button,
  Dropdown,
  Modal,
  Typography,
} from "../shared/design-system.tsx";
import { useMoney } from "../shared/money.tsx";
import {
  currentPeriod,
  periodLabel,
  PeriodPicker,
  periodRange,
  usePeriod,
} from "../shared/period.tsx";
import { EmptyState, ErrorNotice, PageTitle, StatCard } from "../shared/ui.tsx";
import { EntryDrawer } from "./entry-drawer.tsx";
import {
  TransactionFeed,
  TransactionFilters,
  type TransactionFilterValues,
} from "./transaction-feed.tsx";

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
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const refresh = useRefresh("transactions");
  const [params, setParams] = useSearchParams();
  const [period, setPeriod] = usePeriod(currentPeriod(settings?.timezone));
  const filters: TransactionFilterValues = Object.fromEntries(
    filterKeys.flatMap((key) => {
      const value = params.get(key);
      return value ? [[key, value]] : [];
    }),
  );
  const setFilters = (next: TransactionFilterValues) =>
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
  const deferredFilters = useDeferredValue(filters);
  const minor = (value: string | undefined) => {
    if (!value) return undefined;
    try {
      return parseAmount(value, currency).toString();
    } catch {
      return undefined;
    }
  };
  const range = periodRange(period);
  const query = new URLSearchParams(
    Object.entries({
      search: deferredFilters["search"],
      type: deferredFilters["type"],
      categoryId: deferredFilters["categoryId"],
      minMinorUnits: minor(deferredFilters["min"]),
      maxMinorUnits: minor(deferredFilters["max"]),
      // Amount bounds are in the Settings currency, so compare only amounts in it.
      currencyCode:
        (minor(deferredFilters["min"]) ?? minor(deferredFilters["max"]))
          ? currency
          : undefined,
      sort: deferredFilters["sort"] ?? "date",
      descending: deferredFilters["descending"] ?? "true",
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
  const primary = totals.find((total) => total.currencyCode === currency) ??
    totals[0] ?? {
      currencyCode: currency,
      income: 0n,
      expenses: 0n,
      netSavings: 0n,
      count: 0,
    };
  const others = totals.filter(
    (total) => total.currencyCode !== primary.currencyCode,
  );
  const [editing, setEditing] = useState<Transaction>();
  const [deleting, setDeleting] = useState<Transaction>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setError(undefined);
    try {
      await request(`transactions/${deleting.id}`, "DELETE", undefined, {
        "if-match": String(deleting.version),
      });
      refresh();
      setDeleting(undefined);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  const filtered = Object.keys(filters).some(
    (key) => !["sort", "descending"].includes(key),
  );
  const scope = periodLabel(period, i18n.language, t("allTime"));
  return (
    <>
      <PageTitle
        title={t("transactions")}
        subtitle={t("transactionsDescription")}
        controls={
          <PeriodPicker
            id="transactions-period"
            period={period}
            onChange={setPeriod}
            modes={["month", "year", "all"]}
            {...(settings?.timezone ? { timezone: settings.timezone } : {})}
          />
        }
        actions={
          <Dropdown
            menu={{
              items: [
                {
                  key: "csv",
                  label: (
                    <Typography.Link
                      id="transaction-export-csv"
                      href={accountUrl("export?format=csv")}
                    >
                      {t("exportCsv")}
                    </Typography.Link>
                  ),
                },
                {
                  key: "json",
                  label: (
                    <Typography.Link
                      id="transaction-export-json"
                      href={accountUrl("export?format=json")}
                    >
                      {t("exportJson")}
                    </Typography.Link>
                  ),
                },
              ],
            }}
          >
            <Button
              id="transaction-export-button"
              icon={<DownloadOutlined aria-hidden />}
            >
              {t("export")}
            </Button>
          </Dropdown>
        }
      />
      <section className="finance-stat-grid" id="transactions-summary">
        <StatCard
          id="transactions-total-income"
          label={t("income")}
          value={money(primary.income, primary.currencyCode)}
          caption={scope}
          tone="income"
        />
        <StatCard
          id="transactions-total-expenses"
          label={t("expenses")}
          value={money(primary.expenses, primary.currencyCode)}
          caption={scope}
          tone="expense"
        />
        <StatCard
          id="transactions-total-net"
          label={t("netSavings")}
          value={money(primary.netSavings, primary.currencyCode)}
          caption={t("transactionCount", { count: primary.count })}
          tone={primary.netSavings < 0n ? "negative" : "positive"}
        />
      </section>
      {others.length > 0 && (
        <p className="finance-other-currencies" id="transactions-other-totals">
          {t("otherCurrencies")}:{" "}
          {others
            .map(
              (total) =>
                `${total.currencyCode} ${money(total.netSavings, total.currencyCode)}`,
            )
            .join(" · ")}
        </p>
      )}
      <section className="finance-surface finance-transactions-panel">
        <TransactionFilters filters={filters} onChange={setFilters} />
        {error || list.error ? (
          <ErrorNotice error={error ?? list.error} />
        ) : null}
        <TransactionFeed
          rows={rows}
          loading={list.isPending}
          onOpen={setEditing}
          onReachEnd={loadMore}
          empty={
            <EmptyState
              title={t(filtered ? "noMatchingTransactions" : "noTransactions")}
              description={t(
                filtered ? "noMatchingTransactionsHelp" : "noTransactionsHelp",
              )}
              action={
                filtered ? (
                  <Button
                    id="transaction-clear-filters"
                    onClick={() => setFilters({})}
                  >
                    {t("clearFilters")}
                  </Button>
                ) : (
                  <Button
                    type="primary"
                    onClick={() =>
                      window.dispatchEvent(
                        new Event("finance:create-transaction"),
                      )
                    }
                  >
                    {t("newTransaction")}
                  </Button>
                )
              }
            />
          }
          footer={
            hasNextPage ? (
              <div className="finance-feed-more">
                <Button
                  id="transaction-load-more"
                  loading={isFetchingNextPage}
                  onClick={loadMore}
                >
                  {t("loadMore")}
                </Button>
              </div>
            ) : null
          }
        />
      </section>
      <EntryDrawer
        draft={
          editing ? { resource: "transactions", entity: editing } : undefined
        }
        onClose={() => setEditing(undefined)}
        onDelete={() => {
          setDeleting(editing);
          setEditing(undefined);
        }}
      />
      <Modal
        title={t("deleteTransaction")}
        open={Boolean(deleting)}
        onCancel={() => setDeleting(undefined)}
        okText={t("delete")}
        cancelText={t("cancel")}
        okButtonProps={{
          id: "transaction-delete-confirm",
          danger: true,
          loading: busy,
        }}
        onOk={() => {
          void remove();
        }}
      >
        <Typography.Paragraph>{t("deleteConfirmation")}</Typography.Paragraph>
      </Modal>
    </>
  );
}
