import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import {
  type RecurringCommitment,
  ReportResponseSchema,
  type Scenario,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  categoryName,
  getMessage,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { categoryColor, CategoryTile } from "../shared/category-icons.tsx";
import {
  HeroAmount,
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
import { ForecastChart, YearBars } from "../ui/charts.tsx";
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  List,
  Page,
  ProgressBar,
  Row,
  Section,
  SkeletonChart,
  SkeletonHero,
  SkeletonList,
  Switch,
} from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import { Menu } from "../ui/overlays.tsx";
import { type Entity, EntitySheet, type Resource } from "./entity-form.tsx";
import { AccountButton, PeriodTitle } from "./shell.tsx";

function useReport(
  kind: "forecast" | "categories",
  year: number,
  month = 0,
  scenario = "",
) {
  const currency = useSettings().data?.defaultCurrency ?? "EUR";
  return useQuery({
    queryKey: ["report", kind, year, month, scenario, currency],
    queryFn: () =>
      getMessage(
        `reports/${kind}?year=${year}&month=${month}&scenarioId=${scenario}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
}

function cumulative(values: bigint[], currency: string) {
  let running = 0;
  return values.map((value) => {
    running += toMajor(value, currency);
    return running;
  });
}

/**
 * The year ahead: what it should save, how each what-if changes that, the
 * months one by one, the costs that repeat, and where the money went.
 */
export function YearReport() {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const plain = usePlainAmount(currency);
  const compact = useCompact(currency);
  const now = currentPeriod(settings?.timezone);
  const [params, setParams] = useSearchParams();
  // In December the year is nearly done, so the plan looks at the next one.
  const planYear = now.month === 12 ? now.year + 1 : now.year;
  const year = Number(params.get("year")) || planYear;
  const scenario = params.get("scenarioId") ?? "";
  const scenarios = useResources("scenarios").data?.scenarios ?? [];
  const commitments = useResources("recurring-commitments");
  const categories = useResources("categories").data?.categories ?? [];
  // One forecast call returns the year with the chosen what-if, the year
  // without it, and every what-if's effect, so the list needs no more calls.
  const report = useReport("forecast", year, 0, scenario);
  const spending = useReport("categories", year);
  const [sheet, setSheet] = useState<{ resource: Resource; entity?: Entity }>();
  const [showMonths, setShowMonths] = useState(false);
  const set = (next: Record<string, string>) =>
    setParams(
      (old) => {
        const updated = new URLSearchParams(old);
        for (const [key, value] of Object.entries(next))
          if (value) updated.set(key, value);
          else updated.delete(key);
        return updated;
      },
      { replace: true },
    );
  const rows = report.data?.rows ?? [];
  const months = rows.map((row) =>
    monthName(row.key, i18n.language).slice(0, 1),
  );
  const chosen = scenarios.find((item) => item.id === scenario);
  const total = report.data?.totals?.netSavings ?? 0n;
  const baseline = report.data?.baseline ?? [];
  const impact = (id: string) =>
    report.data?.scenarioImpacts.find((item) => item.scenarioId === id);
  const chosenImpact = chosen ? impact(chosen.id) : undefined;
  const yearCommitments = (commitments.data?.commitments ?? []).filter(
    (c) =>
      c.amount?.currencyCode === currency &&
      c.startMonth <= `${year}-12` &&
      (!c.endMonth || c.endMonth >= `${year}-01`),
  );
  const monthly = yearCommitments
    .filter((c) => c.intervalMonths === 1)
    .reduce((sum, c) => sum + (c.amount?.minorUnits ?? 0n), 0n);
  const signed = (minor: bigint) =>
    `${minor < 0n ? "−" : "+"}${plain(minor < 0n ? -minor : minor)}`;
  const spendRows = (spending.data?.rows ?? [])
    .filter((row) => row.expenses > 0n)
    .sort((a, b) => (a.expenses > b.expenses ? -1 : 1));
  const largest = spendRows[0]?.expenses ?? 1n;
  const repeatDetail = (c: RecurringCommitment) =>
    [
      c.intervalMonths === 1
        ? t("everyMonth")
        : t("everyMonths", { count: c.intervalMonths }),
      c.contributesToBudget ? t("countedInBudgets") : "",
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <Page
      id="page-reports"
      title={t("plan")}
      titleControl={
        <div>
          <h1 className="t-large-title">{t("plan")}</h1>
          <Menu
            id="report-year"
            label={t("year")}
            align="start"
            trigger={(props) => (
              <button
                {...props}
                type="button"
                id="report-year-button"
                className="text-button period-button"
                aria-label={`${t("year")}: ${t("forecastFor", { year })}`}
              >
                {t("forecastFor", { year })}
                <Icon name="chevronDown" size={14} weight={2.6} />
              </button>
            )}
            entries={[-1, 0, 1, 2].map((step) => ({
              id: `report-year-${now.year + step}`,
              label: String(now.year + step),
              checked: year === now.year + step,
              onSelect: () =>
                set({
                  year:
                    now.year + step === planYear ? "" : String(now.year + step),
                }),
            }))}
          />
        </div>
      }
      toolbar={<AccountButton />}
    >
      {report.error ? (
        <ErrorNotice
          error={report.error}
          onRetry={() => void report.refetch()}
        />
      ) : report.isPending ? (
        <SkeletonHero label={t("loading")} />
      ) : (
        <Card id="report-savings-chart">
          <p className="t-headline">
            {t("savedBy", {
              month: `${monthName(`${year}-12`, i18n.language, "long")} ${year}`,
            })}
          </p>
          <div
            className={total < 0n ? "is-alert" : ""}
            style={{ marginTop: 4 }}
          >
            <HeroAmount
              id="report-year-savings"
              value={total}
              currency={currency}
            />
          </div>
          <p className="t-subhead secondary" id="report-forecast-note">
            {chosen && chosenImpact
              ? t(
                  chosenImpact.difference < 0n
                    ? "lessThanWithout"
                    : "moreThanWithout",
                  {
                    amount: money(
                      chosenImpact.difference < 0n
                        ? -chosenImpact.difference
                        : chosenImpact.difference,
                    ),
                    name: chosen.name,
                  },
                )
              : total < 0n
                ? t("yearShortfall")
                : t("forecastExplanation")}
          </p>
          <ForecastChart
            label={t("forecastChartLabel", { year })}
            months={months}
            base={cumulative(
              (baseline.length ? baseline : rows).map((row) => row.netSavings),
              currency,
            )}
            {...(chosen
              ? {
                  plan: cumulative(
                    rows.map((row) => row.netSavings),
                    currency,
                  ),
                }
              : {})}
            format={compact}
            labels={{
              base: t(chosen ? "without" : "saved"),
              plan: chosen?.name ?? "",
            }}
          />
        </Card>
      )}
      <Section
        title={t("whatIfs")}
        id="report-forecast-scenario"
        footer={scenarios.length ? t("whatIfHelp") : undefined}
      >
        <List>
          {scenarios.map((item: Scenario) => {
            const effect = impact(item.id);
            return (
              <Row
                key={item.id}
                id={`scenario-row-${item.id}`}
                title={item.name}
                subtitle={t("overrideCount", { count: item.overrides.length })}
                trailing={
                  <span
                    style={{ display: "flex", alignItems: "center", gap: 12 }}
                  >
                    {effect ? (
                      <span
                        className={`t-subhead money ${effect.difference < 0n ? "is-alert" : "secondary"}`}
                      >
                        {signed(effect.difference)}
                      </span>
                    ) : null}
                    <Switch
                      id={`scenario-toggle-${item.id}`}
                      label={t("includeWhatIf", { name: item.name })}
                      checked={item.id === scenario}
                      onChange={(on) => set({ scenarioId: on ? item.id : "" })}
                    />
                    <button
                      type="button"
                      className="icon-button is-plain is-small"
                      aria-label={t("editNamed", { name: item.name })}
                      id={`scenario-edit-${item.id}`}
                      onClick={() =>
                        setSheet({ resource: "scenarios", entity: item })
                      }
                    >
                      <Icon name="info" size={22} />
                    </button>
                  </span>
                }
              />
            );
          })}
          <Row
            id="scenarios-create-button"
            onClick={() => setSheet({ resource: "scenarios" })}
            tone="link"
            leading={<Icon name="plusCircle" size={24} />}
            title={t("newWhatIf")}
          />
        </List>
      </Section>
      <Section
        title={t("everyMonthTitle")}
        trailing={
          monthly > 0n ? (
            <span className="t-subhead secondary money">{money(monthly)}</span>
          ) : null
        }
      >
        {commitments.isPending ? (
          <SkeletonList rows={3} tiles={false} label={t("loading")} />
        ) : (
          <List tiles>
            {yearCommitments.map((c) => (
              <Row
                key={c.id}
                id={`recurring-commitments-row-${c.id}`}
                onClick={() =>
                  setSheet({ resource: "recurring-commitments", entity: c })
                }
                leading={
                  <CategoryTile
                    category={categories.find(
                      (item) => item.id === c.categoryId,
                    )}
                  />
                }
                title={c.description}
                subtitle={repeatDetail(c)}
                trailing={
                  <span className="row-amount money">
                    {plain(c.amount?.minorUnits ?? 0n)}
                  </span>
                }
              />
            ))}
            <Row
              id="recurring-commitments-create-button"
              onClick={() => setSheet({ resource: "recurring-commitments" })}
              tone="link"
              leading={<Icon name="plusCircle" size={24} />}
              title={t("newRepeatingCost")}
            />
          </List>
        )}
      </Section>
      {report.isPending ? (
        <SkeletonChart label={t("loading")} />
      ) : rows.length ? (
        <Section title={t("monthByMonth")} id="report-cashflow-chart">
          <Card>
            <YearBars
              label={t("yearBarsLabel", { year })}
              months={months}
              income={rows.map((row) => toMajor(row.income, currency))}
              expenses={rows.map((row) => toMajor(row.expenses, currency))}
              actual={rows.map((row) => row.actual)}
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
              <span>{t("forecastMonthsLighter")}</span>
            </div>
            <Button
              id="report-months-toggle"
              variant="plain"
              size="small"
              aria-expanded={showMonths}
              onClick={() => setShowMonths((v) => !v)}
              style={{ marginTop: 8 }}
            >
              {t(showMonths ? "hideMonths" : "showMonths")}
            </Button>
          </Card>
          {showMonths ? (
            <List id="report-month-table">
              {rows.map((row) => (
                <Row
                  key={row.key}
                  id={`report-month-${row.key}`}
                  title={`${monthName(row.key, i18n.language, "long")}${row.actual ? "" : ` · ${t("forecast")}`}`}
                  subtitle={`${t("moneyIn")} ${plain(row.income)} · ${t("spent")} ${plain(row.expenses)}`}
                  trailing={
                    <span
                      className={`row-amount money ${row.netSavings < 0n ? "is-alert" : ""}`}
                    >
                      {signed(row.netSavings)}
                    </span>
                  }
                />
              ))}
            </List>
          ) : null}
        </Section>
      ) : null}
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
        {spending.isPending ? (
          <SkeletonList rows={4} bars label={t("loading")} />
        ) : spendRows.length ? (
          <List tiles id="report-category-spending">
            {spendRows.slice(0, 6).map((row) => {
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
              symbol="plan"
              title={t("noSpending")}
              description={t("noSpendingHelp")}
            />
          </Card>
        )}
      </Section>
      {sheet ? (
        <EntitySheet
          open
          resource={sheet.resource}
          entity={sheet.entity}
          onClose={() => setSheet(undefined)}
        />
      ) : null}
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
