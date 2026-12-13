import { ArrowRightOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import {
  ReportResponseSchema,
  type Transaction,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { getMessage, useSettings } from "../shared/api.ts";
import { Button, Progress } from "../shared/design-system.tsx";
import { budgetShare, BudgetStatus, useMoney } from "../shared/money.tsx";
import {
  currentPeriod,
  periodKey,
  periodLabel,
  PeriodPicker,
  usePeriod,
} from "../shared/period.tsx";
import {
  EmptyState,
  ErrorNotice,
  Loading,
  PageTitle,
  StatCard,
} from "../shared/ui.tsx";
import { TrendChart } from "./charts.tsx";
import { EntryDrawer } from "./entry-drawer.tsx";
import { TransactionFeed } from "./transaction-feed.tsx";

export function Overview() {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const [period, setPeriod] = usePeriod(currentPeriod(settings?.timezone));
  const [editing, setEditing] = useState<Transaction>();
  const report = useQuery({
    queryKey: ["report", "dashboard", period.year, period.month, currency],
    queryFn: () =>
      getMessage(
        `reports/dashboard?year=${period.year}&month=${period.month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
  const totals = report.data?.totals;
  const spent =
    totals?.budget !== undefined && totals.variance !== undefined
      ? totals.budget - totals.variance
      : 0n;
  const share = budgetShare(spent, totals?.budget);
  const label = periodLabel(period, i18n.language);
  const newTransaction = () =>
    window.dispatchEvent(new Event("finance:create-transaction"));
  return (
    <div className="finance-overview">
      <PageTitle
        title={t("dashboard")}
        subtitle={t("dashboardDescription")}
        controls={
          <PeriodPicker
            id="overview-period"
            period={period}
            onChange={setPeriod}
            {...(settings?.timezone ? { timezone: settings.timezone } : {})}
          />
        }
      />
      {report.isPending ? (
        <Loading />
      ) : report.error ? (
        <ErrorNotice error={report.error} />
      ) : (
        <div className="dashboard-grid">
          <section className="finance-surface finance-balance">
            <div className="finance-balance-header">
              <div>
                <span className="finance-surface-title">{t("netSavings")}</span>
                <span className="finance-surface-caption">{label}</span>
              </div>
              <div className="finance-balance-summary">
                <div
                  className={`finance-balance-value ${totals && totals.netSavings < 0n ? "is-negative" : ""}`}
                >
                  {money(totals?.netSavings ?? 0n)}
                </div>
                <span className="finance-surface-caption">
                  {t("savingsRate")}:{" "}
                  {totals?.savingsRate
                    ? new Intl.NumberFormat(i18n.language, {
                        style: "percent",
                        maximumFractionDigits: 1,
                      }).format(Number(totals.savingsRate) / 10000)
                    : t("notApplicable")}
                </span>
              </div>
            </div>
            <div
              className="finance-chart"
              aria-label={t("cumulativeNetSavings")}
            >
              <TrendChart
                rows={report.data.rows}
                currency={currency}
                {...(period.month ? { selectedMonth: period.month } : {})}
              />
            </div>
          </section>
          <div className="finance-overview-stats">
            <StatCard
              id="overview-income"
              label={t("income")}
              value={money(totals?.income ?? 0n)}
              caption={label}
              tone="income"
            />
            <StatCard
              id="overview-expenses"
              label={t("expenses")}
              value={money(totals?.expenses ?? 0n)}
              caption={label}
              tone="expense"
            />
            <StatCard
              id="overview-budget"
              label={t("budget")}
              value={
                totals?.budget
                  ? t("spentOfBudget", {
                      spent: money(spent),
                      budget: money(totals.budget),
                    })
                  : t("noBudget")
              }
              caption={
                <>
                  <BudgetStatus
                    variance={totals?.variance}
                    currency={currency}
                  />
                  {" · "}
                  <Link
                    id="overview-budgets-link"
                    className="finance-text-link"
                    to={`/budgets?period=${periodKey(period.month ? period : { ...period, month: currentPeriod(settings?.timezone).month })}`}
                  >
                    {t("manageBudgets")}
                  </Link>
                </>
              }
            >
              {totals?.budget ? (
                <Progress
                  percent={Math.min(100, share)}
                  showInfo={false}
                  size="small"
                  status={share > 100 ? "exception" : "normal"}
                />
              ) : null}
            </StatCard>
          </div>
          <section className="finance-surface finance-recent">
            <div className="finance-surface-head">
              <span className="finance-surface-title">
                {t("recentTransactions")}
              </span>
              <Link
                id="dashboard-view-all-transactions"
                className="finance-text-link"
                to="/transactions"
              >
                {t("viewAll")} <ArrowRightOutlined aria-hidden />
              </Link>
            </div>
            <TransactionFeed
              rows={report.data.recentTransactions}
              loading={false}
              onOpen={setEditing}
              empty={
                <EmptyState
                  title={t("noTransactions")}
                  description={t("noTransactionsHelp")}
                  action={
                    <Button type="primary" onClick={newTransaction}>
                      {t("newTransaction")}
                    </Button>
                  }
                />
              }
            />
          </section>
        </div>
      )}
      <EntryDrawer
        draft={
          editing ? { resource: "transactions", entity: editing } : undefined
        }
        onClose={() => setEditing(undefined)}
      />
    </div>
  );
}
