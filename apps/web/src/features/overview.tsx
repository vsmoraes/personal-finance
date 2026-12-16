import {
  ArrowDownOutlined,
  ArrowRightOutlined,
  ArrowUpOutlined,
} from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import {
  ReportResponseSchema,
  type Transaction,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  categoryName,
  getMessage,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { categoryAppearance } from "../shared/category-icons.tsx";
import { Button } from "../shared/design-system.tsx";
import { budgetShare, useMoney } from "../shared/money.tsx";
import {
  currentPeriod,
  periodKey,
  periodLabel,
  PeriodPicker,
  usePeriod,
} from "../shared/period.tsx";
import {
  Amount,
  EmptyState,
  ErrorNotice,
  Loading,
  MonthBars,
  PageTitle,
  Ring,
} from "../shared/ui.tsx";
import { InviteBanner } from "./accounts.tsx";
import { EntryDrawer } from "./entry-drawer.tsx";
import { TransactionFeed } from "./transaction-feed.tsx";

export function Overview() {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const [period, setPeriod] = usePeriod(currentPeriod(settings?.timezone));
  const [editing, setEditing] = useState<Transaction>();
  const categories = useResources("categories").data?.categories ?? [];
  const report = useQuery({
    queryKey: ["report", "dashboard", period.year, period.month, currency],
    queryFn: () =>
      getMessage(
        `reports/dashboard?year=${period.year}&month=${period.month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
  const byCategory = useQuery({
    queryKey: ["report", "categories", period.year, period.month, "", currency],
    queryFn: () =>
      getMessage(
        `reports/categories?year=${period.year}&month=${period.month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
  const totals = report.data?.totals;
  const net = totals?.netSavings ?? 0n;
  const spent =
    totals?.budget !== undefined && totals.variance !== undefined
      ? totals.budget - totals.variance
      : 0n;
  const share = budgetShare(spent, totals?.budget);
  const label = periodLabel(period, i18n.language);
  const now = periodKey({
    ...currentPeriod(settings?.timezone),
    month: currentPeriod(settings?.timezone).month || 12,
  });
  const monthly = Array.from({ length: 12 }, (_, index) => {
    const key = `${period.year}-${String(index + 1).padStart(2, "0")}`;
    const row = report.data?.rows.find((candidate) => candidate.key === key);
    return key > now ? undefined : (row?.netSavings ?? 0n);
  });
  const rate = totals?.savingsRate
    ? new Intl.NumberFormat(i18n.language, {
        style: "percent",
        maximumFractionDigits: 0,
      }).format(Number(totals.savingsRate) / 10000)
    : undefined;
  const top = (byCategory.data?.rows ?? [])
    .filter((row) => row.expenses > 0n)
    .sort((a, b) => (a.expenses > b.expenses ? -1 : 1))
    .slice(0, 8);
  const largest = top[0]?.expenses ?? 1n;
  const newTransaction = () =>
    window.dispatchEvent(new Event("finance:create-transaction"));
  const budgetLink = `/budgets?period=${periodKey(period.month ? period : { ...period, month: currentPeriod(settings?.timezone).month })}`;
  return (
    <div className="finance-overview">
      <PageTitle
        title={t("dashboard")}
        controls={
          <PeriodPicker
            id="overview-period"
            period={period}
            onChange={setPeriod}
            {...(settings?.timezone ? { timezone: settings.timezone } : {})}
          />
        }
      />
      <InviteBanner />
      {report.isPending ? (
        <Loading />
      ) : report.error ? (
        <ErrorNotice error={report.error} />
      ) : (
        <div className="dashboard-grid">
          <section
            className="finance-surface finance-hero"
            id="overview-savings"
          >
            <div className="finance-hero-head">
              <div>
                <span className="finance-hero-label">
                  {net < 0n
                    ? t(
                        period.month
                          ? "overspentThisMonth"
                          : "overspentThisYear",
                      )
                    : t(period.month ? "savedThisMonth" : "savedThisYear")}
                </span>
                <Amount
                  className={`finance-hero-value ${net < 0n ? "is-negative" : ""}`}
                  value={net < 0n ? -net : net}
                  currency={currency}
                />
              </div>
              {rate && net > 0n && (
                <span className="finance-pill is-positive">
                  {t("shareOfIncome", { rate })}
                </span>
              )}
            </div>
            <MonthBars
              values={monthly}
              selected={period.month}
              locale={i18n.language}
              label={t("savingsByMonth", { year: period.year })}
            />
          </section>
          <div className="finance-overview-stats">
            <section
              className="finance-stat-card finance-tile"
              id="overview-income"
            >
              <span className="finance-tile-label">
                <span className="finance-tile-icon is-income">
                  <ArrowUpOutlined aria-hidden />
                </span>
                {t("income")}
              </span>
              <Amount
                className="finance-tile-value"
                value={totals?.income ?? 0n}
                currency={currency}
              />
              <span className="finance-tile-caption">{label}</span>
            </section>
            <section
              className="finance-stat-card finance-tile"
              id="overview-expenses"
            >
              <span className="finance-tile-label">
                <span className="finance-tile-icon is-expense">
                  <ArrowDownOutlined aria-hidden />
                </span>
                {t("spent")}
              </span>
              <Amount
                className="finance-tile-value"
                value={totals?.expenses ?? 0n}
                currency={currency}
              />
              <span className="finance-tile-caption">{label}</span>
            </section>
            <section
              className="finance-stat-card finance-budget-card"
              id="overview-budget"
            >
              {totals?.budget ? (
                <Ring
                  percent={share}
                  label={t("budgetUsed", { percent: Math.round(share) })}
                />
              ) : null}
              <div className="finance-budget-card-text">
                <span className="finance-tile-label">{t("budget")}</span>
                <strong className="finance-budget-card-value">
                  {!totals?.budget
                    ? t("noBudget")
                    : (totals.variance ?? 0n) < 0n
                      ? t("moneyOver", {
                          amount: money(-(totals.variance ?? 0n)),
                        })
                      : t("moneyLeft", {
                          amount: money(totals.variance ?? 0n),
                        })}
                </strong>
                {totals?.budget ? (
                  <span className="finance-tile-caption">
                    {t("ofAmount", { amount: money(totals.budget) })}
                  </span>
                ) : null}
                <Link
                  id="overview-budgets-link"
                  className="finance-text-link"
                  to={budgetLink}
                >
                  {t("seeBudgets")}
                </Link>
              </div>
            </section>
          </div>
          <section
            className="finance-surface finance-where"
            id="overview-categories"
          >
            <div className="finance-surface-head">
              <h2 className="finance-surface-title">{t("whereItWent")}</h2>
              <Link
                className="finance-text-link"
                to={`/category-report?period=${periodKey(period)}`}
              >
                {t("allCategories")}
              </Link>
            </div>
            {top.length ? (
              <ul className="finance-where-list">
                {top.map((row) => {
                  const category = categories.find((c) => c.id === row.key);
                  return (
                    <li key={row.key}>
                      <span className="finance-where-name">
                        {categoryName(category, t)}
                      </span>
                      <span className="finance-where-track" aria-hidden>
                        <span
                          style={{
                            width: `${Math.max(2, Number((row.expenses * 100n) / largest))}%`,
                            background: categoryAppearance(category).color,
                          }}
                        />
                      </span>
                      <span className="finance-where-amount">
                        {money(row.expenses)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="finance-surface-caption">{t("noSpendingYet")}</p>
            )}
          </section>
          <section className="finance-surface finance-recent">
            <div className="finance-surface-head">
              <h2 className="finance-surface-title">{t("recent")}</h2>
              <Link
                id="dashboard-view-all-transactions"
                className="finance-text-link"
                to="/transactions"
              >
                {t("seeAll")} <ArrowRightOutlined aria-hidden />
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
