import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import {
  type RecurringCommitment,
  ReportResponseSchema,
  type Scenario,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { getMessage, useResources, useSettings } from "../shared/api.ts";
import { CategoryTile } from "../shared/category-icons.tsx";
import {
  toMajor,
  useCompact,
  useMoney,
  usePlainAmount,
} from "../shared/money.tsx";
import { currentPeriod, monthName } from "../shared/period.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import { ForecastChart } from "../ui/charts.tsx";
import { List, Page, Row, Section, SkeletonList } from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import { Menu } from "../ui/overlays.tsx";
import { type Entity, EntitySheet, type Resource } from "./entity-form.tsx";
import { AccountButton } from "./shell.tsx";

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
 * The year ahead: what it should save, how each what-if changes that, and
 * the costs that repeat. What already happened is in Reports.
 */
export function PlanPage() {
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
  const [sheet, setSheet] = useState<{ resource: Resource; entity?: Entity }>();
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
  const repeatDetail = (c: RecurringCommitment) =>
    [
      c.intervalMonths === 1
        ? t("everyMonth")
        : t("everyMonths", { count: c.intervalMonths }),
      c.contributesToBudget ? t("countedInBudgets") : "",
    ]
      .filter(Boolean)
      .join(" · ");
  const hero = report.isPending ? (
    <span className="skeleton" style={{ height: 160, opacity: 0.3 }} />
  ) : report.error ? null : (
    <div id="report-savings-chart" className="hero-body-inner">
      <div className="hero-figures">
        <div>
          <span className="label">
            {t("savedBy", {
              month: `${monthName(`${year}-12`, i18n.language, "long")} ${year}`,
            })}
          </span>
          <span
            className="money"
            id="report-year-savings"
            style={{ fontSize: 36, lineHeight: "44px" }}
          >
            {total < 0n ? "−" : ""}
            {money(total < 0n ? -total : total)}
          </span>
        </div>
      </div>
      <p className="t-footnote secondary" id="report-forecast-note">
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
    </div>
  );
  return (
    <Page
      id="page-plan"
      hero={hero}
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
      ) : null}
      <Section
        title={t("whatIfs")}
        id="report-forecast-scenario"
        footer={scenarios.length ? t("whatIfHelp") : undefined}
      >
        <div className="what-ifs">
          {scenarios.map((item: Scenario) => {
            const effect = impact(item.id);
            const on = item.id === scenario;
            return (
              <article
                key={item.id}
                id={`scenario-row-${item.id}`}
                className={`what-if glass-strong ${on ? "is-on" : ""}`}
              >
                <button
                  type="button"
                  id={`scenario-toggle-${item.id}`}
                  className="what-if-pick"
                  aria-pressed={on}
                  aria-label={t("includeWhatIf", { name: item.name })}
                  onClick={() => set({ scenarioId: on ? "" : item.id })}
                />
                <span className="t-footnote what-if-count">
                  {t("overrideCount", { count: item.overrides.length })}
                </span>
                <span className="what-if-name">{item.name}</span>
                {effect ? (
                  <span
                    className={`money what-if-amount ${effect.difference < 0n && !on ? "" : ""}`}
                  >
                    {signed(effect.difference)}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="icon-button is-plain is-small what-if-edit"
                  aria-label={t("editNamed", { name: item.name })}
                  id={`scenario-edit-${item.id}`}
                  onClick={() =>
                    setSheet({ resource: "scenarios", entity: item })
                  }
                >
                  <Icon name="info" size={20} />
                </button>
              </article>
            );
          })}
          <button
            type="button"
            id="scenarios-create-button"
            className="what-if is-new"
            onClick={() => setSheet({ resource: "scenarios" })}
          >
            <Icon name="plusCircle" size={24} />
            {t("newWhatIf")}
          </button>
        </div>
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
