import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import {
  ReportResponseSchema,
  type ReportRow,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  categoryName,
  getMessage,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { CategoryBadge } from "../shared/category-icons.tsx";
import { Button, Progress, Select, Tag } from "../shared/design-system.tsx";
import { budgetShare, BudgetStatus, useMoney } from "../shared/money.tsx";
import {
  currentPeriod,
  monthName,
  periodKey,
  periodLabel,
  PeriodPicker,
  usePeriod,
} from "../shared/period.tsx";
import { ReportTabs } from "../shared/section-tabs.tsx";
import {
  EmptyState,
  ErrorNotice,
  Loading,
  PageTitle,
  StatCard,
} from "../shared/ui.tsx";
import { CashflowChart, NetSavingsChart } from "./charts.tsx";

function useReport(
  kind: "forecast" | "categories",
  year: number,
  month: number,
  scenario = "",
) {
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  return useQuery({
    queryKey: ["report", kind, year, month, scenario, currency],
    queryFn: () =>
      getMessage(
        `reports/${kind}?year=${year}&month=${month}&scenarioId=${scenario}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
}

function SummaryCards({
  totals,
  currency,
  caption,
}: {
  totals: ReportRow | undefined;
  currency: string;
  caption: string;
}) {
  const { t, i18n } = useTranslation();
  const money = useMoney(currency);
  return (
    <section className="finance-stat-grid is-four" id="report-summary">
      <StatCard
        label={t("income")}
        value={money(totals?.income ?? 0n)}
        caption={caption}
        tone="income"
      />
      <StatCard
        label={t("expenses")}
        value={money(totals?.expenses ?? 0n)}
        caption={caption}
        tone="expense"
      />
      <StatCard
        label={t("netSavings")}
        value={money(totals?.netSavings ?? 0n)}
        caption={`${t("savingsRate")}: ${
          totals?.savingsRate
            ? new Intl.NumberFormat(i18n.language, {
                style: "percent",
                maximumFractionDigits: 1,
              }).format(Number(totals.savingsRate) / 10000)
            : t("notApplicable")
        }`}
        tone={totals && totals.netSavings < 0n ? "negative" : "positive"}
      />
      <StatCard
        label={t("budget")}
        value={totals?.budget ? money(totals.budget) : t("noBudget")}
        caption={
          <BudgetStatus variance={totals?.variance} currency={currency} />
        }
      />
    </section>
  );
}

/** One view of the year: actual months, then forecast months, with what-if plans. */
export function YearReport() {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const now = currentPeriod(settings?.timezone);
  const [period, setPeriod] = usePeriod({ year: now.year, month: 0 });
  const [params, setParams] = useSearchParams();
  const scenario = params.get("scenarioId") ?? "";
  const scenarios = useResources("scenarios").data?.scenarios ?? [];
  const report = useReport("forecast", period.year, 0, scenario);
  const rows = report.data?.rows ?? [];
  const totals = report.data?.totals;
  const hasForecast = rows.some((row) => !row.actual);
  return (
    <>
      <PageTitle
        title={t("reports")}
        subtitle={t("reportsDescription")}
        controls={
          <>
            <PeriodPicker
              id="report-year"
              period={{ year: period.year, month: 0 }}
              onChange={setPeriod}
              modes={["year"]}
            />
            <div id="report-forecast-scenario">
              <Select
                aria-label={t("scenario")}
                value={scenario}
                onChange={(value: string) =>
                  setParams(
                    (old) => {
                      const next = new URLSearchParams(old);
                      if (value) next.set("scenarioId", value);
                      else next.delete("scenarioId");
                      return next;
                    },
                    { replace: true },
                  )
                }
                style={{ minWidth: 190 }}
                options={[
                  { value: "", label: t("baseline") },
                  ...scenarios.map((s) => ({ value: s.id, label: s.name })),
                ]}
              />
            </div>
          </>
        }
      />
      <ReportTabs />
      {report.isPending ? (
        <Loading />
      ) : report.error ? (
        <ErrorNotice error={report.error} />
      ) : (
        <div className="finance-report-stack">
          <SummaryCards
            totals={totals}
            currency={currency}
            caption={String(period.year)}
          />
          {hasForecast && (
            <p className="finance-report-note" id="report-forecast-note">
              {t("forecastExplanation")}
            </p>
          )}
          <div className="finance-report-charts">
            <section className="finance-surface" id="report-cashflow-chart">
              <div className="finance-surface-head">
                <span className="finance-surface-title">
                  {t("incomeVsExpenses")}
                </span>
                {hasForecast && (
                  <span className="finance-surface-caption">
                    {t("forecastMonthsLighter")}
                  </span>
                )}
              </div>
              <CashflowChart rows={rows} currency={currency} />
            </section>
            <section className="finance-surface" id="report-savings-chart">
              <div className="finance-surface-head">
                <span className="finance-surface-title">{t("netSavings")}</span>
              </div>
              <NetSavingsChart rows={rows} currency={currency} />
            </section>
          </div>
          <section className="finance-surface" id="report-month-table">
            <div className="finance-surface-head">
              <span className="finance-surface-title">
                {t("monthlyBreakdown")}
              </span>
            </div>
            <div className="finance-table-scroll">
              <table className="finance-data-table">
                <thead>
                  <tr>
                    <th scope="col">{t("month")}</th>
                    <th scope="col">{t("income")}</th>
                    <th scope="col">{t("expenses")}</th>
                    <th scope="col">{t("netSavings")}</th>
                    <th scope="col">{t("budget")}</th>
                    <th scope="col">{t("budgetStatus")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.key}
                      className={row.actual ? "" : "is-forecast"}
                    >
                      <th scope="row">
                        <Link
                          className="finance-text-link"
                          to={`/transactions?period=${row.key}`}
                        >
                          {monthName(row.key, i18n.language, "long")}
                        </Link>
                        {!row.actual && (
                          <Tag
                            bordered={false}
                            className="finance-forecast-tag"
                          >
                            {t("forecast")}
                          </Tag>
                        )}
                      </th>
                      <td className="is-income">{money(row.income)}</td>
                      <td>{money(row.expenses)}</td>
                      <td className={row.netSavings < 0n ? "is-over" : ""}>
                        {money(row.netSavings)}
                      </td>
                      <td>{row.budget ? money(row.budget) : "—"}</td>
                      <td>
                        <BudgetStatus
                          variance={row.variance}
                          currency={currency}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
                {totals && (
                  <tfoot>
                    <tr>
                      <th scope="row">{t("totalYear")}</th>
                      <td className="is-income">{money(totals.income)}</td>
                      <td>{money(totals.expenses)}</td>
                      <td className={totals.netSavings < 0n ? "is-over" : ""}>
                        {money(totals.netSavings)}
                      </td>
                      <td>{totals.budget ? money(totals.budget) : "—"}</td>
                      <td>
                        <BudgetStatus
                          variance={totals.variance}
                          currency={currency}
                        />
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

/** Spending per category for a month or year, ranked, with budget status. */
export function CategoryReport() {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const categories = useResources("categories").data?.categories ?? [];
  const [period, setPeriod] = usePeriod(currentPeriod(settings?.timezone));
  const [showUnused, setShowUnused] = useState(false);
  const report = useReport("categories", period.year, period.month);
  const rows = report.data?.rows ?? [];
  const totals = report.data?.totals;
  const withCategory = rows.map((row) => ({
    row,
    category: categories.find((item) => item.id === row.key),
  }));
  const expenses = withCategory
    .filter(({ category }) => category?.type !== TransactionType.INCOME)
    .sort((a, b) =>
      a.row.expenses === b.row.expenses
        ? 0
        : a.row.expenses > b.row.expenses
          ? -1
          : 1,
    );
  const used = expenses.filter(
    ({ row }) => row.expenses > 0n || (row.budget ?? 0n) > 0n,
  );
  const unused = expenses.filter((item) => !used.includes(item));
  const income = withCategory
    .filter(
      ({ category, row }) =>
        category?.type === TransactionType.INCOME && row.income > 0n,
    )
    .sort((a, b) => (a.row.income > b.row.income ? -1 : 1));
  const budgetMonth = period.month ? period : { ...period, month: 1 };
  const transactionsLink = (categoryId: string) =>
    `/transactions?period=${periodKey(period)}&categoryId=${encodeURIComponent(categoryId)}`;
  const renderRow = ({ row, category }: (typeof withCategory)[number]) => {
    const isIncome = category?.type === TransactionType.INCOME;
    const amount = isIncome ? row.income : row.expenses;
    const share = budgetShare(row.expenses, row.budget);
    return (
      <div className="finance-category-list-row" key={row.key}>
        <CategoryBadge category={category} />
        <div className="finance-category-list-main">
          <Link
            className="finance-category-list-name"
            to={transactionsLink(row.key)}
          >
            {categoryName(category, t)}
          </Link>
          {!isIncome && row.budget && row.budget > 0n ? (
            <>
              <Progress
                percent={Math.min(100, share)}
                showInfo={false}
                size="small"
                status={share > 100 ? "exception" : "normal"}
              />
              <small>
                {t("ofBudget", { budget: money(row.budget) })} ·{" "}
                <BudgetStatus variance={row.variance} currency={currency} />
              </small>
            </>
          ) : !isIncome && category?.budgetable ? (
            <small>
              <Link
                className="finance-text-link"
                to={`/budgets?period=${periodKey(budgetMonth)}&create=${encodeURIComponent(row.key)}`}
              >
                {t("setBudget")}
              </Link>
            </small>
          ) : null}
        </div>
        <strong
          className={`finance-category-list-amount ${isIncome ? "finance-income" : ""}`}
        >
          {money(amount)}
        </strong>
      </div>
    );
  };
  return (
    <>
      <PageTitle
        title={t("reports")}
        subtitle={t("categoryReportDescription")}
        controls={
          <PeriodPicker
            id="report-categories-period"
            period={period}
            onChange={setPeriod}
            {...(settings?.timezone ? { timezone: settings.timezone } : {})}
          />
        }
      />
      <ReportTabs />
      {report.isPending ? (
        <Loading />
      ) : report.error ? (
        <ErrorNotice error={report.error} />
      ) : (
        <div className="finance-report-stack">
          <SummaryCards
            totals={totals}
            currency={currency}
            caption={periodLabel(period, i18n.language)}
          />
          <section className="finance-surface" id="report-category-spending">
            <div className="finance-surface-head">
              <span className="finance-surface-title">
                {t("categoryBreakdown")}
              </span>
            </div>
            {used.length === 0 ? (
              <EmptyState
                title={t("noSpending")}
                description={t("noSpendingHelp")}
              />
            ) : (
              <div className="finance-category-list">{used.map(renderRow)}</div>
            )}
            {unused.length > 0 && (
              <>
                <Button
                  id="report-show-unused"
                  type="text"
                  className="finance-show-more"
                  onClick={() => setShowUnused((value) => !value)}
                >
                  {t(showUnused ? "hideUnused" : "showUnused", {
                    count: unused.length,
                  })}
                </Button>
                {showUnused && (
                  <div className="finance-category-list is-muted">
                    {unused.map(renderRow)}
                  </div>
                )}
              </>
            )}
          </section>
          {income.length > 0 && (
            <section className="finance-surface" id="report-category-income">
              <div className="finance-surface-head">
                <span className="finance-surface-title">{t("income")}</span>
              </div>
              <div className="finance-category-list">
                {income.map(renderRow)}
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
