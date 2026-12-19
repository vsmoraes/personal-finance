import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import { ReportResponseSchema } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  categoryName,
  getMessage,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { categoryColor, CategoryTile } from "../shared/category-icons.tsx";
import {
  toMajor,
  useCompact,
  useMoney,
  usePlainAmount,
} from "../shared/money.tsx";
import {
  currentPeriod,
  monthName,
  periodKey,
  usePeriod,
} from "../shared/period.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import { NetBars, YearBars } from "../ui/charts.tsx";
import {
  ButtonLink,
  Card,
  EmptyState,
  List,
  Page,
  ProgressBar,
  Row,
  Section,
  SkeletonChart,
  SkeletonFigures,
  SkeletonList,
} from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import { Menu } from "../ui/overlays.tsx";
import { AccountButton, PeriodTitle } from "./shell.tsx";

function useReport(kind: "monthly" | "categories", year: number, month = 0) {
  const currency = useSettings().data?.defaultCurrency ?? "EUR";
  return useQuery({
    queryKey: ["report", kind, year, month, "", currency],
    queryFn: () =>
      getMessage(
        `reports/${kind}?year=${year}&month=${month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
}

/**
 * What actually happened in a year: totals, money in against spending, what
 * was saved each month, every month in a table with its budget, and where
 * the money went. Plan looks ahead; Reports looks back.
 */
export function ReportsPage() {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const plain = usePlainAmount(currency);
  const compact = useCompact(currency);
  const now = currentPeriod(settings?.timezone);
  const [params, setParams] = useSearchParams();
  const year = Number(params.get("year")) || now.year;
  const monthly = useReport("monthly", year);
  const byCategory = useReport("categories", year);
  const categories = useResources("categories").data?.categories ?? [];
  const thisMonth = periodKey(now);
  // Months still to come have nothing to report yet.
  const rows = (monthly.data?.rows ?? []).filter((row) => row.key <= thisMonth);
  const totals = monthly.data?.totals;
  const letters = rows.map((row) =>
    monthName(row.key, i18n.language).slice(0, 1),
  );
  const signed = (minor: bigint) => `${minor < 0n ? "−" : "+"}${plain(minor)}`;
  const rate = totals?.savingsRate
    ? `${(Number(totals.savingsRate) / 100).toLocaleString(i18n.language, { maximumFractionDigits: 1 })}%`
    : "—";
  const spending = (byCategory.data?.rows ?? [])
    .filter((row) => row.expenses > 0n)
    .sort((a, b) => (a.expenses > b.expenses ? -1 : 1));
  const largest = spending[0]?.expenses ?? 1n;
  const status = (budget: bigint | undefined, variance: bigint | undefined) =>
    budget === undefined || budget === 0n
      ? "—"
      : (variance ?? 0n) < 0n
        ? t("moneyOver", { amount: plain(-(variance ?? 0n)) })
        : t("moneyLeft", { amount: plain(variance ?? 0n) });
  return (
    <Page
      id="page-reports"
      title={t("reports")}
      titleControl={
        <div>
          <h1 className="t-large-title">{t("reports")}</h1>
          <Menu
            id="reports-year"
            label={t("year")}
            align="start"
            trigger={(props) => (
              <button
                {...props}
                type="button"
                id="reports-year-button"
                className="text-button period-button"
                aria-label={`${t("year")}: ${year}`}
              >
                {year}
                <Icon name="chevronDown" size={14} weight={2.6} />
              </button>
            )}
            entries={[0, -1, -2, -3].map((step) => ({
              id: `reports-year-${now.year + step}`,
              label: String(now.year + step),
              checked: year === now.year + step,
              onSelect: () =>
                setParams(step ? { year: String(now.year + step) } : {}, {
                  replace: true,
                }),
            }))}
          />
        </div>
      }
      toolbar={<AccountButton />}
    >
      {monthly.error ? (
        <ErrorNotice
          error={monthly.error}
          onRetry={() => void monthly.refetch()}
        />
      ) : monthly.isPending ? (
        <>
          <SkeletonFigures count={2} />
          <SkeletonChart label={t("loading")} />
        </>
      ) : (
        <>
          <Card id="reports-totals">
            <div className="figure-grid is-two-by-two">
              <div className="figure" id="reports-income">
                <span className="t-subhead secondary">{t("moneyIn")}</span>
                <span className="money">{money(totals?.income ?? 0n)}</span>
              </div>
              <div className="figure" id="reports-expenses">
                <span className="t-subhead secondary">{t("spent")}</span>
                <span className="money">{money(totals?.expenses ?? 0n)}</span>
              </div>
              <div className="figure" id="reports-net">
                <span className="t-subhead secondary">{t("netSaved")}</span>
                <span
                  className={`money ${(totals?.netSavings ?? 0n) < 0n ? "is-alert" : ""}`}
                >
                  {money(totals?.netSavings ?? 0n)}
                </span>
              </div>
              <div className="figure" id="reports-rate">
                <span className="t-subhead secondary">{t("savingsRate")}</span>
                <span className="money">{rate}</span>
              </div>
            </div>
          </Card>
          <Section title={t("moneyInAndSpent")} id="report-cashflow-chart">
            <Card>
              <YearBars
                label={t("yearBarsLabel", { year })}
                months={letters}
                income={rows.map((row) => toMajor(row.income, currency))}
                expenses={rows.map((row) => toMajor(row.expenses, currency))}
                actual={rows.map(() => true)}
                format={compact}
              />
              <div className="legend t-footnote secondary">
                <span>
                  <i className="legend-swatch is-income" />
                  {t("moneyIn")}
                </span>
                <span>
                  <i className="legend-swatch is-expense" />
                  {t("spent")}
                </span>
              </div>
            </Card>
          </Section>
          <Section title={t("netSavedByMonth")} id="report-savings-chart">
            <Card>
              <NetBars
                label={t("netBarsLabel", { year })}
                months={letters}
                values={rows.map((row) => toMajor(row.netSavings, currency))}
                actual={rows.map(() => true)}
                format={compact}
              />
            </Card>
          </Section>
          <Section
            title={t("monthByMonth")}
            id="report-month-table"
            footer={t("monthTableHelp")}
          >
            <div className="card table-card">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">{t("month")}</th>
                    <th scope="col">{t("moneyIn")}</th>
                    <th scope="col">{t("spent")}</th>
                    <th scope="col">{t("netSaved")}</th>
                    <th scope="col">{t("budget")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key} id={`report-month-${row.key}`}>
                      <th scope="row">
                        {monthName(row.key, i18n.language, "long")}
                      </th>
                      <td>{plain(row.income)}</td>
                      <td>{plain(row.expenses)}</td>
                      <td className={row.netSavings < 0n ? "is-alert" : ""}>
                        {signed(row.netSavings)}
                      </td>
                      <td
                        className={
                          (row.variance ?? 0n) < 0n ? "is-alert" : "secondary"
                        }
                      >
                        {status(row.budget, row.variance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">{t("totalYear")}</th>
                    <td>{plain(totals?.income ?? 0n)}</td>
                    <td>{plain(totals?.expenses ?? 0n)}</td>
                    <td
                      className={
                        (totals?.netSavings ?? 0n) < 0n ? "is-alert" : ""
                      }
                    >
                      {signed(totals?.netSavings ?? 0n)}
                    </td>
                    <td
                      className={
                        (totals?.variance ?? 0n) < 0n ? "is-alert" : "secondary"
                      }
                    >
                      {status(totals?.budget, totals?.variance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Section>
        </>
      )}
      <Section
        title={t("whereItWent")}
        trailing={
          <ButtonLink
            variant="plain"
            size="small"
            to={`/category-report?period=${year}`}
            id="report-categories-link"
          >
            {t("showAll")}
          </ButtonLink>
        }
      >
        {byCategory.isPending ? (
          <SkeletonList rows={4} bars label={t("loading")} />
        ) : spending.length ? (
          <List tiles id="report-category-spending">
            {spending.slice(0, 8).map((row) => {
              const category = categories.find((c) => c.id === row.key);
              return (
                <Row
                  key={row.key}
                  wrap
                  to={`/transactions?period=${year}&categoryId=${row.key}`}
                  leading={<CategoryTile category={category} />}
                  title={categoryName(category, t)}
                  trailing={
                    <span className="row-amount money">
                      {plain(row.expenses)}
                    </span>
                  }
                  below={
                    <span className="row-full">
                      <ProgressBar
                        used={Number(row.expenses)}
                        limit={Number(largest)}
                        color={categoryColor(category)}
                      />
                    </span>
                  }
                />
              );
            })}
          </List>
        ) : (
          <Card>
            <EmptyState
              symbol="reports"
              title={t("noSpending")}
              description={t("noSpendingHelp")}
            />
          </Card>
        )}
      </Section>
    </Page>
  );
}

/** Every expense category for a month or a year, against its budget. */
export function CategoryReport() {
  const { t } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const plain = usePlainAmount(currency);
  const now = currentPeriod(settings?.timezone);
  const [period, setPeriod] = usePeriod(now);
  const year = period.year || now.year;
  const report = useReport("categories", year, period.month);
  const categories = useResources("categories").data?.categories ?? [];
  const rows = (report.data?.rows ?? [])
    .map((row) => ({ row, category: categories.find((c) => c.id === row.key) }))
    .filter(
      ({ row, category }) =>
        category && (!category.archived || row.expenses > 0n),
    )
    .sort((a, b) => (a.row.expenses > b.row.expenses ? -1 : 1));
  const total = report.data?.totals;
  return (
    <Page
      id="page-category-report"
      back={{
        to: `/plan${year !== now.year ? `?year=${year}` : ""}`,
        label: t("plan"),
      }}
      title={t("categoryReport")}
      titleControl={
        <PeriodTitle
          id="report-categories-period"
          title={t("categoryReport")}
          period={{ year, month: period.month }}
          onChange={setPeriod}
          current={now}
          allowYear
        />
      }
      toolbar={<AccountButton />}
    >
      {report.error ? (
        <ErrorNotice
          error={report.error}
          onRetry={() => void report.refetch()}
        />
      ) : report.isPending ? (
        <SkeletonList rows={6} bars label={t("loading")} />
      ) : (
        <>
          {total ? (
            <Card id="report-summary">
              <div className="figure-grid">
                <div className="figure">
                  <span className="t-subhead secondary">{t("spent")}</span>
                  <span className="money t-title2">
                    {money(total.expenses)}
                  </span>
                </div>
                <div className="figure">
                  <span className="t-subhead secondary">{t("budgeted")}</span>
                  <span className="money t-title2">
                    {money(total.budget ?? 0n)}
                  </span>
                </div>
              </div>
            </Card>
          ) : null}
          <List tiles id="report-category-spending">
            {rows.map(({ row, category }) => {
              const budget = row.budget ?? 0n;
              const over = (row.variance ?? 0n) < 0n;
              return (
                <Row
                  key={row.key}
                  id={`report-category-${row.key}`}
                  wrap
                  to={`/transactions?period=${periodKey({ year, month: period.month })}&categoryId=${row.key}`}
                  leading={<CategoryTile category={category} />}
                  title={categoryName(category, t)}
                  subtitle={
                    budget > 0n
                      ? over
                        ? t("moneyOver", {
                            amount: money(-(row.variance ?? 0n)),
                          })
                        : t("moneyLeft", { amount: money(row.variance ?? 0n) })
                      : t("noBudget")
                  }
                  trailing={
                    <span className="row-amount money">
                      {plain(row.expenses)}
                    </span>
                  }
                  below={
                    budget > 0n ? (
                      <span className="row-full">
                        <ProgressBar
                          used={Number(row.budgetedExpenses)}
                          limit={Number(budget)}
                          color={categoryColor(category)}
                        />
                      </span>
                    ) : category?.budgetable && period.month ? (
                      <span className="row-full">
                        <ButtonLink
                          variant="plain"
                          size="small"
                          id={`report-set-budget-${row.key}`}
                          to={`/budgets?period=${periodKey({ year, month: period.month })}&create=${row.key}`}
                        >
                          {t("setBudget")}
                        </ButtonLink>
                      </span>
                    ) : undefined
                  }
                />
              );
            })}
          </List>
        </>
      )}
    </Page>
  );
}
