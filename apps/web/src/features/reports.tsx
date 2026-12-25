import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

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
import {
  ButtonLink,
  Card,
  EmptyState,
  List,
  Page,
  ProgressBar,
  Row,
  Section,
  Segmented,
  SkeletonChart,
  SkeletonFigures,
  SkeletonList,
} from "../ui/components.tsx";
import {
  DayHeatmap,
  HeatLegend,
  MonthBars,
  SavingsLine,
  Spark,
  SplitBar,
} from "../ui/report-charts.tsx";
import { todayIn } from "./month.ts";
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
 * What actually happened in a year: four totals against the year before,
 * then money in against spending month by month, where it went, how much
 * of it was kept, and the chosen month day by day. Plan looks ahead;
 * Reports looks back.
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
  const previous = useReport("monthly", year - 1);
  const byCategory = useReport("categories", year);
  const byCategoryBefore = useReport("categories", year - 1);
  const categories = useResources("categories").data?.categories ?? [];
  const thisMonth = periodKey(now);
  // Months still to come have nothing to report yet.
  const rows = (monthly.data?.rows ?? []).filter((row) => row.key <= thisMonth);
  const [picked, setPicked] = useState<number>();
  const [view, setView] = useState<"chart" | "table">("chart");
  const [pickedDay, setPickedDay] = useState<number>();
  const selected = Math.min(picked ?? rows.length - 1, rows.length - 1);
  const chosen = rows[Math.max(0, selected)];
  const [chosenYear = year, chosenMonth = 1] = (chosen?.key ?? "")
    .split("-")
    .map(Number);
  const daily = useMonthDaily(chosenYear, chosenMonth, Boolean(chosen));
  const totals = monthly.data?.totals;
  const letters = rows.map((row) =>
    monthName(row.key, i18n.language).slice(0, 1),
  );
  const long = (key: string) => monthName(key, i18n.language, "long");
  const signed = (minor: bigint) => `${minor < 0n ? "−" : "+"}${plain(minor)}`;
  const percent = (value: number) =>
    `${value.toLocaleString(i18n.language, { maximumFractionDigits: 1 })}%`;
  const rateOf = (income: bigint, net: bigint) =>
    income > 0n ? Number((net * 10000n) / income) / 100 : 0;
  const rate = totals?.savingsRate
    ? percent(Number(totals.savingsRate) / 100)
    : "—";
  // The same months of the year before, so a year in progress compares fairly.
  const before = (previous.data?.rows ?? []).filter((row) =>
    rows.some((current) => current.key.slice(5) === row.key.slice(5)),
  );
  const sum = (
    list: typeof rows,
    pick: (row: (typeof rows)[number]) => bigint,
  ) => list.reduce((total, row) => total + pick(row), 0n);
  const change = (now: bigint, then: bigint) =>
    then === 0n
      ? undefined
      : Number(((now - then) * 1000n) / (then < 0n ? -then : then)) / 10;
  const hasBefore = before.some((row) => row.income || row.expenses);
  const tiles = [
    {
      id: "reports-income",
      label: t("moneyIn"),
      value: money(totals?.income ?? 0n),
      change: change(
        sum(rows, (r) => r.income),
        sum(before, (r) => r.income),
      ),
      goodUp: true,
      spark: rows.map((row) => toMajor(row.income, currency)),
    },
    {
      id: "reports-expenses",
      label: t("spent"),
      value: money(totals?.expenses ?? 0n),
      change: change(
        sum(rows, (r) => r.expenses),
        sum(before, (r) => r.expenses),
      ),
      goodUp: false,
      spark: rows.map((row) => toMajor(row.expenses, currency)),
      color: "var(--accent)",
    },
    {
      id: "reports-net",
      label: t("netSaved"),
      value: money(totals?.netSavings ?? 0n),
      alert: (totals?.netSavings ?? 0n) < 0n,
      change: change(
        sum(rows, (r) => r.netSavings),
        sum(before, (r) => r.netSavings),
      ),
      goodUp: true,
      spark: rows.map((row) => toMajor(row.netSavings, currency)),
    },
    {
      id: "reports-rate",
      label: t("savingsRate"),
      value: rate,
      change: hasBefore
        ? rateOf(
            sum(rows, (r) => r.income),
            sum(rows, (r) => r.netSavings),
          ) -
          rateOf(
            sum(before, (r) => r.income),
            sum(before, (r) => r.netSavings),
          )
        : undefined,
      points: true,
      goodUp: true,
      spark: rows.map((row) => rateOf(row.income, row.netSavings)),
    },
  ];
  const spending = (byCategory.data?.rows ?? [])
    .filter((row) => row.expenses > 0n)
    .sort((a, b) => (a.expenses > b.expenses ? -1 : 1));
  const spentTotal = spending.reduce((total, row) => total + row.expenses, 0n);
  const top = spending.slice(0, 8);
  const rest = spending
    .slice(8)
    .reduce((total, row) => total + row.expenses, 0n);
  const lastYear = (key: string) =>
    byCategoryBefore.data?.rows.find((row) => row.key === key)?.expenses;
  const rates = rows.map((row) => rateOf(row.income, row.netSavings));
  const average = rateOf(totals?.income ?? 0n, totals?.netSavings ?? 0n) || 0;
  const dayValues = (daily.data?.rows ?? []).map((row) =>
    toMajor(row.expenses, currency),
  );
  const isNow = chosen?.key === thisMonth;
  const lastDay = isNow ? todayIn(settings?.timezone) : dayValues.length;
  const biggest = dayValues
    .slice(0, lastDay)
    .reduce((best, value, i, all) => (value > (all[best] ?? 0) ? i : best), 0);
  const dayShown = Math.min(pickedDay ?? biggest, Math.max(0, lastDay - 1));
  const weekStart = settings?.firstDayOfWeek ?? 1;
  const firstWeekday =
    (new Date(Date.UTC(chosenYear, chosenMonth - 1, 1)).getUTCDay() -
      weekStart +
      7) %
    7;
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(i18n.language, {
      weekday: "narrow",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2024, 0, 7 + ((weekStart + i) % 7)))),
  );
  const dayLabel = (i: number) =>
    new Intl.DateTimeFormat(i18n.language, {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(chosenYear, chosenMonth - 1, i + 1)));
  const noSpend = dayValues
    .slice(0, lastDay)
    .filter((value) => value === 0).length;
  const pickMonth = (index: number) => {
    setPicked(index);
    setPickedDay(undefined);
  };
  const years = [3, 2, 1, 0].map((step) => now.year - step);
  return (
    <Page
      id="page-reports"
      hero={
        <div className="year-pills" role="radiogroup" aria-label={t("year")}>
          {years.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              id={`reports-year-${option}`}
              aria-checked={option === year}
              onClick={() => {
                setPicked(undefined);
                setParams(option === now.year ? {} : { year: String(option) }, {
                  replace: true,
                });
              }}
            >
              {option}
            </button>
          ))}
        </div>
      }
      overlap
      wide
      title={t("reports")}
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
          <div className="tiles is-full" id="reports-totals">
            {tiles.map((tile) => {
              const good =
                tile.change !== undefined && tile.change >= 0 === tile.goodUp;
              return (
                <article
                  key={tile.id}
                  className="tile-card glass-strong"
                  id={tile.id}
                >
                  <span className="tile-card-head">
                    <span>{tile.label}</span>
                    {tile.change !== undefined ? (
                      <span
                        className={`change-pill ${good ? "is-good" : "is-bad"}`}
                        title={t("comparedWith", { year: year - 1 })}
                      >
                        {tile.change > 0 ? "+" : tile.change < 0 ? "−" : ""}
                        {Math.abs(tile.change).toLocaleString(i18n.language, {
                          maximumFractionDigits: 1,
                        })}
                        {tile.points ? " pp" : "%"}
                      </span>
                    ) : null}
                  </span>
                  <span
                    className={`money tile-card-value ${tile.alert ? "is-alert" : ""}`}
                  >
                    {tile.value}
                  </span>
                  <Spark
                    values={tile.spark}
                    {...(tile.color ? { color: tile.color } : {})}
                  />
                </article>
              );
            })}
          </div>
          <Section
            title={t("moneyInAndSpent")}
            id="report-cashflow-chart"
            trailing={
              <Segmented
                id="report-cashflow-view"
                label={t("showAs")}
                value={view}
                onChange={setView}
                options={[
                  { value: "chart", label: t("chart") },
                  { value: "table", label: t("table") },
                ]}
              />
            }
          >
            <Card>
              {view === "chart" ? (
                <>
                  {chosen ? (
                    <div className="chosen-month" id="report-chosen-month">
                      <div>
                        <span className="t-footnote secondary">
                          {long(chosen.key)} {chosenYear}
                        </span>
                        <span
                          className={`money chosen-month-net ${chosen.netSavings < 0n ? "is-alert" : "is-highlight"}`}
                        >
                          {money(
                            chosen.netSavings < 0n
                              ? -chosen.netSavings
                              : chosen.netSavings,
                          )}{" "}
                          <span className="t-footnote secondary">
                            {chosen.netSavings < 0n
                              ? t("moreOutThanIn")
                              : t("savedWord")}
                          </span>
                        </span>
                      </div>
                      <div className="legend is-stacked">
                        <span>
                          <i className="legend-swatch is-income" />
                          {t("moneyIn")}{" "}
                          <strong className="money">
                            {money(chosen.income)}
                          </strong>
                        </span>
                        <span>
                          <i className="legend-swatch is-expense" />
                          {t("spent")}{" "}
                          <strong className="money">
                            {money(chosen.expenses)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  ) : null}
                  <MonthBars
                    label={t("yearBarsLabel", { year })}
                    months={letters}
                    income={rows.map((row) => toMajor(row.income, currency))}
                    expenses={rows.map((row) =>
                      toMajor(row.expenses, currency),
                    )}
                    selected={selected}
                    onSelect={pickMonth}
                    describe={(i) =>
                      t("monthBarLabel", {
                        month: long(rows[i]?.key ?? ""),
                        income: money(rows[i]?.income ?? 0n),
                        spent: money(rows[i]?.expenses ?? 0n),
                      })
                    }
                    format={compact}
                  />
                </>
              ) : (
                <div className="table-card" id="report-month-table">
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
                          <th scope="row">{long(row.key)}</th>
                          <td>{plain(row.income)}</td>
                          <td>{plain(row.expenses)}</td>
                          <td
                            className={
                              row.netSavings < 0n ? "is-alert" : "is-highlight"
                            }
                          >
                            {signed(row.netSavings)}
                          </td>
                          <td
                            className={
                              (row.variance ?? 0n) < 0n
                                ? "is-alert"
                                : "secondary"
                            }
                          >
                            {budgetStatus(row.budget, row.variance)}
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
                            (totals?.netSavings ?? 0n) < 0n
                              ? "is-alert"
                              : "is-highlight"
                          }
                        >
                          {signed(totals?.netSavings ?? 0n)}
                        </td>
                        <td
                          className={
                            (totals?.variance ?? 0n) < 0n
                              ? "is-alert"
                              : "secondary"
                          }
                        >
                          {budgetStatus(totals?.budget, totals?.variance)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Card>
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
          <div className="card where" id="report-category-spending">
            <div className="where-head">
              <span className="t-footnote secondary money">
                {t("spentInYear", { amount: money(spentTotal), year })}
              </span>
            </div>
            <SplitBar
              label={t("splitLabel", {
                parts: top
                  .map(
                    (row) =>
                      `${categoryName(
                        categories.find((c) => c.id === row.key),
                        t,
                      )} ${Math.round(Number((row.expenses * 100n) / (spentTotal || 1n)))}%`,
                  )
                  .join(", "),
              })}
              parts={[
                ...top.map((row) => ({
                  key: row.key,
                  value: toMajor(row.expenses, currency),
                  color: categoryColor(
                    categories.find((c) => c.id === row.key),
                  ),
                })),
                ...(rest > 0n
                  ? [
                      {
                        key: "rest",
                        value: toMajor(rest, currency),
                        color: "var(--cat-gray)",
                      },
                    ]
                  : []),
              ]}
            />
            <div className="where-rows">
              {top.map((row) => {
                const category = categories.find((c) => c.id === row.key);
                const then = lastYear(row.key);
                const delta = then ? change(row.expenses, then) : undefined;
                return (
                  <Link
                    key={row.key}
                    className="where-row"
                    to={`/transactions?period=${year}&categoryId=${row.key}`}
                  >
                    <i
                      style={{ background: categoryColor(category) }}
                      aria-hidden
                    />
                    <span className="where-name">
                      {categoryName(category, t)}
                    </span>
                    {delta !== undefined ? (
                      <span
                        className={`where-change ${delta > 4 ? "is-alert" : delta < -4 ? "is-good" : "secondary"}`}
                        aria-label={t("changeFromYear", {
                          change: `${delta > 0 ? "+" : ""}${Math.round(delta)}%`,
                          year: year - 1,
                        })}
                      >
                        {delta > 0 ? "▲" : delta < 0 ? "▼" : ""}{" "}
                        {Math.abs(Math.round(delta))}%
                      </span>
                    ) : (
                      <span />
                    )}
                    <span className="money where-amount">
                      {plain(row.expenses)}
                    </span>
                    <span className="money where-share secondary">
                      {Math.round(
                        Number((row.expenses * 100n) / (spentTotal || 1n)),
                      )}
                      %
                    </span>
                  </Link>
                );
              })}
            </div>
            {byCategoryBefore.data?.rows.length ? (
              <p className="t-footnote secondary">
                {t("comparedWith", { year: year - 1 })}
              </p>
            ) : null}
          </div>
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
      {rows.length ? (
        <Section
          title={t("savingsRate")}
          id="report-savings-chart"
          trailing={
            <span className="t-footnote secondary">
              {t("averageRate", { rate: percent(Math.round(average)) })}
            </span>
          }
        >
          <Card>
            <SavingsLine
              label={t("savingsLineLabel", {
                year,
                rate: percent(Math.round(average)),
              })}
              months={letters}
              rates={rates}
              average={average}
              selected={selected}
              onSelect={pickMonth}
              describe={(i) =>
                t("savingsDotLabel", {
                  month: long(rows[i]?.key ?? ""),
                  rate: percent(Math.round(rates[i] ?? 0)),
                })
              }
            />
          </Card>
        </Section>
      ) : null}
      {chosen ? (
        <Section
          title={t("dayByDay", { month: long(chosen.key) })}
          id="report-days"
          trailing={
            <span className="t-footnote secondary">
              {t("noSpendDays", { count: noSpend })}
            </span>
          }
        >
          <Card>
            {daily.isPending ? (
              <SkeletonChart label={t("loading")} />
            ) : (
              <>
                <DayHeatmap
                  weekdays={weekdays}
                  firstWeekday={firstWeekday}
                  values={dayValues}
                  lastDay={lastDay}
                  selected={dayShown}
                  onSelect={setPickedDay}
                  describe={(i) =>
                    `${dayLabel(i)}: ${
                      (dayValues[i] ?? 0) > 0
                        ? money(daily.data?.rows[i]?.expenses ?? 0n)
                        : t("nothingSpent")
                    }`
                  }
                />
                <div className="heat-foot">
                  <span className="t-subhead" id="report-day-detail">
                    <strong>{dayLabel(dayShown)}</strong>{" "}
                    <span className="money is-highlight">
                      {(dayValues[dayShown] ?? 0) > 0
                        ? money(daily.data?.rows[dayShown]?.expenses ?? 0n)
                        : t("nothingSpent")}
                    </span>
                  </span>
                  <HeatLegend less={t("heatLess")} more={t("heatMore")} />
                </div>
              </>
            )}
          </Card>
        </Section>
      ) : null}
    </Page>
  );

  function budgetStatus(
    budget: bigint | undefined,
    variance: bigint | undefined,
  ) {
    return budget === undefined || budget === 0n
      ? "—"
      : (variance ?? 0n) < 0n
        ? t("moneyOver", { amount: plain(-(variance ?? 0n)) })
        : t("moneyLeft", { amount: plain(variance ?? 0n) });
  }
}

/** One month's days, for the calendar. */
function useMonthDaily(year: number, month: number, enabled: boolean) {
  const currency = useSettings().data?.defaultCurrency ?? "EUR";
  return useQuery({
    queryKey: ["report", "daily", year, month, "", currency],
    enabled,
    queryFn: () =>
      getMessage(
        `reports/daily?year=${year}&month=${month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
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
                          color="var(--brand)"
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
