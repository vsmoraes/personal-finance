import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import { ReportResponseSchema } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  categoryName,
  getMessage,
  useRefresh,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { CategoryTile } from "../shared/category-icons.tsx";
import { HeroAmount, toMajor, useCompact, useMoney } from "../shared/money.tsx";
import { currentPeriod, periodKey, usePeriod } from "../shared/period.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import { PaceChart } from "../ui/charts.tsx";
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  List,
  Page,
  Section,
  SkeletonHero,
  SkeletonList,
} from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import { useToast } from "../ui/overlays.tsx";
import {
  AccountStack,
  HeroLayers,
  HeroWaves,
  useAccountStack,
} from "./account-stack.tsx";
import { InviteBanner } from "./accounts.tsx";
import { moveBudget } from "./budget-actions.ts";
import { BudgetRow } from "./budgets.tsx";
import { AccountButton, PeriodTitle, useEntry } from "./shell.tsx";
import { consolidate, TransactionRow } from "./transaction-feed.tsx";

/**
 * The month at a glance: what is left to spend and whether spending is on
 * pace, what needs attention, budgets and the latest transactions.
 */
export function Summary() {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const compact = useCompact(currency);
  const { openTransaction } = useEntry();
  const navigate = useNavigate();
  const stack = useAccountStack();
  const now = currentPeriod(settings?.timezone);
  const [stored, setPeriod] = usePeriod(now);
  // Summary is about one month; a year link opens its current or first month.
  const period = stored.month
    ? stored
    : {
        year: stored.year || now.year,
        month: !stored.year || stored.year === now.year ? now.month : 1,
      };
  const month = periodKey(period);
  const categories = useResources("categories").data?.categories ?? [];
  const query = (kind: string) => ({
    queryKey: ["report", kind, period.year, period.month, "", currency],
    queryFn: () =>
      getMessage(
        `reports/${kind}?year=${period.year}&month=${period.month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
  // One call each: the month's days for the pace, its categories for
  // budgets, and the dashboard for recent transactions.
  const daily = useQuery(query("daily"));
  const byCategory = useQuery(query("categories"));
  const dashboard = useQuery(query("dashboard"));
  const totals = daily.data?.totals;
  const budget = totals?.budget ?? 0n;
  const spent = totals?.budgetedExpenses ?? 0n;
  const left = budget - spent;
  const days = daily.data?.rows.length ?? 30;
  const isCurrent = period.year === now.year && period.month === now.month;
  const isPast = month < periodKey(now);
  const today = isCurrent
    ? Number(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: settings?.timezone ?? "UTC",
          day: "2-digit",
        }).format(new Date()),
      )
    : isPast
      ? days
      : 0;
  const daysLeft = isCurrent ? days - today + 1 : 0;
  const cumulative = (daily.data?.rows ?? [])
    .slice(0, today)
    .reduce<
      number[]
    >((sums, row) => [...sums, (sums.at(-1) ?? 0) + toMajor(row.budgetedExpenses, currency)], []);
  const rows = (byCategory.data?.rows ?? [])
    .map((row) => ({
      row,
      category: categories.find((c) => c.id === row.key),
    }))
    .filter(
      ({ row, category }) =>
        category && !category.archived && (row.budget ?? 0n) > 0n,
    );
  const over = rows
    .filter(({ row }) => (row.variance ?? 0n) < 0n)
    .sort((a, b) => ((a.row.variance ?? 0n) < (b.row.variance ?? 0n) ? -1 : 1));
  const recent = consolidate(dashboard.data?.recentTransactions ?? []).slice(
    0,
    5,
  );
  const heroLoading = daily.isPending;
  const income = totals?.income ?? 0n;
  const expenses = totals?.expenses ?? 0n;
  const savedRate =
    income > 0n
      ? `${(Number(((income - expenses) * 1000n) / income) / 10).toLocaleString(i18n.language, { maximumFractionDigits: 1 })}%`
      : "—";
  const deskFigures = (
    <div className="hero-figures">
      <div>
        <span className="label">
          {budget > 0n
            ? left < 0n
              ? t("overBudget")
              : t("leftToSpend")
            : t("spentThisMonth")}
        </span>
        <span className="money" style={{ fontSize: 40, lineHeight: "48px" }}>
          {money(budget > 0n ? (left < 0n ? -left : left) : expenses)}
        </span>
      </div>
      <div className="is-end">
        <span className="label">{t("moneyIn")}</span>
        <span className="money">{money(income)}</span>
      </div>
    </div>
  );
  return (
    <Page
      id="page-summary"
      wide
      title={t("summary")}
      titleControl={
        <PeriodTitle
          id="summary-period"
          title={t("summary")}
          period={period}
          onChange={setPeriod}
          current={now}
        />
      }
      toolbar={<AccountButton />}
      heroBackdrop={<HeroLayers stack={stack} />}
      waves={<HeroWaves />}
      hero={
        <>
          <div className="only-phone">
            <AccountStack stack={stack} />
          </div>
          <div className="only-desk">{deskFigures}</div>
        </>
      }
    >
      <InviteBanner />
      <div
        className="quick-actions only-phone is-full"
        role="group"
        aria-label={t("quickActions")}
      >
        {(
          [
            [
              "expense",
              "minus",
              () => openTransaction(undefined, { kind: "expense" }),
            ],
            [
              "income",
              "plus",
              () => openTransaction(undefined, { kind: "income" }),
            ],
            [
              "move",
              "transfer",
              () => void navigate(`/budgets?period=${month}`),
            ],
            ["import", "download", () => void navigate("/imports")],
          ] as const
        ).map(([key, icon, run]) => (
          <button
            key={key}
            type="button"
            id={`summary-quick-${key}`}
            className="quick-action"
            onClick={run}
          >
            <span aria-hidden>
              <Icon name={icon} size={20} weight={2.2} />
            </span>
            {t(`quick_${key}`)}
          </button>
        ))}
      </div>
      <Section title={t("thisMonth")} id="summary-month">
        <div className="card figure-row">
          <div>
            <span className="money">{compact(toMajor(income, currency))}</span>
            <span className="t-footnote secondary">{t("moneyIn")}</span>
          </div>
          <div>
            <span className="money">
              {compact(toMajor(expenses, currency))}
            </span>
            <span className="t-footnote secondary">{t("spent")}</span>
          </div>
          <div>
            <span className="money is-highlight">{savedRate}</span>
            <span className="t-footnote secondary">{t("saved")}</span>
          </div>
        </div>
      </Section>
      {daily.error ? (
        <ErrorNotice error={daily.error} onRetry={() => void daily.refetch()} />
      ) : heroLoading ? (
        <SkeletonHero label={t("loading")} />
      ) : budget > 0n ? (
        <Section title={t("spendingPace")}>
          <Card id="summary-hero">
            <p className="t-subhead secondary">
              {left < 0n ? t("overBudget") : t("leftToSpend")}
            </p>
            <div className={left < 0n ? "is-alert" : ""}>
              <HeroAmount
                id="summary-left"
                value={left < 0n ? -left : left}
                currency={currency}
              />
            </div>
            <p className="t-subhead secondary" id="summary-pace-note">
              {left > 0n && daysLeft > 0
                ? t("perDayLeft", {
                    amount: money(left / BigInt(daysLeft)),
                    count: daysLeft,
                  })
                : t("spentOfBudget", {
                    spent: money(spent),
                    budget: money(budget),
                  })}
            </p>
            {today > 0 ? (
              <PaceChart
                label={t("paceChartLabel", {
                  spent: money(spent),
                  budget: money(budget),
                })}
                spent={cumulative}
                budget={toMajor(budget, currency)}
                day={today}
                daysInMonth={days}
                format={compact}
                labels={{
                  today: t(isCurrent ? "today" : "endOfMonth"),
                  spent: t("spent"),
                  pace: t("evenPace"),
                  first: new Intl.DateTimeFormat(i18n.language, {
                    day: "numeric",
                    month: "short",
                    timeZone: "UTC",
                  }).format(new Date(`${month}-01T12:00:00Z`)),
                }}
              />
            ) : null}
            <div className="chart-footer t-footnote secondary">
              <span id="summary-spent">
                {t("spentAmount", { amount: money(spent) })}
              </span>
              <span id="summary-budget">
                {t("budgetAmount", { amount: money(budget) })}
              </span>
            </div>
          </Card>
        </Section>
      ) : (
        <Card id="summary-hero">
          <p className="t-headline">{t("spentThisMonth")}</p>
          <HeroAmount
            id="summary-left"
            value={totals?.expenses ?? 0n}
            currency={currency}
          />
          <EmptyState
            symbol="budgets"
            title={t("noBudgets")}
            description={t("summaryNoBudgetsHelp")}
          >
            <ButtonLink variant="tinted" to={`/budgets?period=${month}`}>
              {t("setBudgets")}
            </ButtonLink>
          </EmptyState>
        </Card>
      )}
      {over.length > 0 ? (
        <NeedsAttention
          over={over}
          rows={rows}
          month={month}
          currency={currency}
          movable={isCurrent || !isPast}
        />
      ) : null}
      <Section
        title={t("budgets")}
        trailing={
          rows.length ? (
            <ButtonLink
              variant="plain"
              size="small"
              to={`/budgets?period=${month}`}
              id="summary-budgets-link"
            >
              {t("showAll")}
            </ButtonLink>
          ) : null
        }
      >
        {byCategory.isPending ? (
          <SkeletonList rows={3} bars label={t("loading")} />
        ) : byCategory.error ? (
          <ErrorNotice
            error={byCategory.error}
            onRetry={() => void byCategory.refetch()}
          />
        ) : rows.length ? (
          <List tiles id="summary-budgets">
            {[...rows]
              // Closest to their limit first: that is where attention goes.
              .sort((a, b) =>
                Number(
                  (b.row.budgetedExpenses * 1000n) / (b.row.budget ?? 1n) -
                    (a.row.budgetedExpenses * 1000n) / (a.row.budget ?? 1n),
                ),
              )
              .slice(0, 3)
              .map(({ row, category }) => (
                <BudgetRow key={row.key} row={row} category={category} />
              ))}
          </List>
        ) : (
          <Card>
            <p className="t-subhead secondary">{t("summaryNoBudgetsHelp")}</p>
          </Card>
        )}
      </Section>
      <Section
        title={t("recent")}
        trailing={
          recent.length ? (
            <ButtonLink
              variant="plain"
              size="small"
              to="/transactions"
              id="summary-transactions-link"
            >
              {t("showAll")}
            </ButtonLink>
          ) : null
        }
      >
        {dashboard.isPending ? (
          <SkeletonList rows={4} label={t("loading")} />
        ) : dashboard.error ? (
          <ErrorNotice
            error={dashboard.error}
            onRetry={() => void dashboard.refetch()}
          />
        ) : recent.length ? (
          <List tiles id="summary-recent">
            {recent.map((row) => (
              <TransactionRow
                key={row.id}
                transaction={row}
                onOpen={(item) => openTransaction(item)}
                detail={new Intl.DateTimeFormat(i18n.language, {
                  day: "numeric",
                  month: "short",
                  timeZone: "UTC",
                }).format(
                  new Date(
                    Date.UTC(
                      row.date?.year ?? 1970,
                      (row.date?.month ?? 1) - 1,
                      row.date?.day ?? 1,
                    ),
                  ),
                )}
              />
            ))}
          </List>
        ) : (
          <Card>
            <EmptyState
              symbol="transactions"
              title={t("noTransactions")}
              description={t("noTransactionsHelp")}
            >
              <Button
                variant="filled"
                icon="plus"
                onClick={() => openTransaction()}
              >
                {t("addTransaction")}
              </Button>
            </EmptyState>
          </Card>
        )}
      </Section>
    </Page>
  );
}

type Pair = {
  row: { key: string; variance?: bigint | undefined };
  category: Parameters<typeof categoryName>[0];
};

/**
 * Categories over their budget. For the worst one, offers to cover it from
 * a category with room left, for this month only.
 */
function NeedsAttention({
  over,
  rows,
  month,
  currency,
  movable,
}: {
  over: Pair[];
  rows: Pair[];
  month: string;
  currency: string;
  movable: boolean;
}) {
  const { t } = useTranslation();
  const money = useMoney(currency);
  const toast = useToast();
  const refresh = useRefresh("budgets");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const worst = over[0];
  if (!worst) return null;
  const amount = -(worst.row.variance ?? 0n);
  const room = rows
    .filter(
      ({ row }) => (row.variance ?? 0n) >= amount && row.key !== worst.row.key,
    )
    .sort((a, b) =>
      (a.row.variance ?? 0n) > (b.row.variance ?? 0n) ? -1 : 1,
    )[0];
  const cover = async () => {
    if (!room) return;
    setBusy(true);
    setError(undefined);
    try {
      await moveBudget({
        from: room.row.key,
        to: worst.row.key,
        amount,
        month,
        currency,
      });
      refresh();
      toast.show(
        t("budgetMoved", {
          amount: money(amount),
          from: categoryName(room.category, t),
          to: categoryName(worst.category, t),
        }),
      );
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title={t("needsAttention")} id="summary-attention">
      <div className="card attention">
        {error ? <ErrorNotice error={error} /> : null}
        <div className="attention-head">
          <CategoryTile category={worst.category} size={44} />
          <div className="row-main">
            <p className="t-headline">{categoryName(worst.category, t)}</p>
            <p className="t-subhead is-alert" style={{ fontWeight: 600 }}>
              {t("moneyOver", { amount: money(amount) })}
            </p>
          </div>
        </div>
        {over.length > 1 ? (
          <p className="t-subhead secondary">
            {t("alsoOver", {
              names: over
                .slice(1, 4)
                .map(({ category }) => categoryName(category, t))
                .join(", "),
              count: over.length - 1,
            })}
          </p>
        ) : null}
        {room && movable ? (
          <>
            <p className="t-subhead secondary">
              {t("roomLeft", {
                category: categoryName(room.category, t),
                amount: money(room.row.variance ?? 0n),
              })}
            </p>
            <Button
              id="summary-move-budget"
              variant="filled"
              wide
              loading={busy}
              onClick={() => void cover()}
            >
              {t("moveFrom", {
                amount: money(amount),
                category: categoryName(room.category, t),
              })}
            </Button>
          </>
        ) : null}
      </div>
    </Section>
  );
}
