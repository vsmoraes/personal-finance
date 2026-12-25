import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import {
  type Budget,
  type Category,
  ReportResponseSchema,
  type ReportRow,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  categoryName,
  getMessage,
  request,
  useRefresh,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { categoryColor, CategoryTile } from "../shared/category-icons.tsx";
import { budgetShare, useMoney } from "../shared/money.tsx";
import {
  currentPeriod,
  monthName,
  periodKey,
  periodLabel,
  shiftPeriod,
  usePeriod,
} from "../shared/period.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import { BudgetRing } from "../ui/charts.tsx";
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  List,
  Page,
  ProgressBar,
  Row,
  Section,
  SkeletonList,
} from "../ui/components.tsx";
import { Menu, useToast } from "../ui/overlays.tsx";
import { effectiveBudget } from "./budget-actions.ts";
import { EntitySheet } from "./entity-form.tsx";
import { AccountButton, PeriodTitle } from "./shell.tsx";

function monthText(key: string, locale: string) {
  return `${monthName(key, locale)} ${key.slice(0, 4)}`;
}

/** "R$ 460 left" or "R$ 112 over", for one budget. */
export function useBudgetTrail(currency: string) {
  const { t } = useTranslation();
  const money = useMoney(currency);
  return (row: ReportRow) => {
    const variance = row.variance ?? 0n;
    return variance < 0n
      ? t("moneyOver", { amount: money(-variance) })
      : t("moneyLeft", { amount: money(variance) });
  };
}

/** A budget row: tile, name, what is left, and a bar in the category colour. */
export function BudgetRow({
  row,
  category,
  onOpen,
  detail,
}: {
  row: ReportRow;
  category: Category | undefined;
  onOpen?: () => void;
  detail?: string;
}) {
  const { t } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const trail = useBudgetTrail(currency);
  const budget = row.budget ?? 0n;
  const spent = budget - (row.variance ?? 0n);
  const over = (row.variance ?? 0n) < 0n;
  return (
    <Row
      id={`budgets-row-${row.key}`}
      {...(onOpen ? { onClick: onOpen } : {})}
      wrap
      leading={<CategoryTile category={category} />}
      title={categoryName(category, t)}
      subtitle={
        detail ??
        t("spentOfBudget", { spent: money(spent), budget: money(budget) })
      }
      trailing={
        <span
          className={`t-subhead row-trail ${over ? "is-alert" : "secondary"}`}
        >
          {trail(row)}
        </span>
      }
      below={
        <span className="row-full">
          <ProgressBar
            used={Number(spent)}
            limit={Number(budget)}
            color="var(--brand)"
            label={t("budgetUsed", {
              percent: Math.round(budgetShare(spent, budget)),
            })}
          />
        </span>
      }
    />
  );
}

export function Budgets() {
  const { t, i18n } = useTranslation();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const refresh = useRefresh("budgets");
  const toast = useToast();
  const now = currentPeriod(settings?.timezone);
  const [stored, setPeriod] = usePeriod(now);
  // Budgets are monthly, so a year or all-time link opens one of its months.
  const period = stored.month
    ? stored
    : {
        year: stored.year || now.year,
        month: stored.year === now.year || !stored.year ? now.month : 1,
      };
  const month = periodKey(period);
  const [params, setParams] = useSearchParams();
  const categories = useResources("categories").data?.categories ?? [];
  const budgets = useResources("budgets");
  const commitments =
    useResources("recurring-commitments").data?.commitments ?? [];
  const report = useQuery({
    queryKey: ["report", "categories", period.year, period.month, "", currency],
    queryFn: () =>
      getMessage(
        `reports/categories?year=${period.year}&month=${period.month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
  const [sheet, setSheet] = useState<{
    entity?: Budget;
    initial?: Record<string, string>;
  }>();
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<unknown>();
  // A "create" link (from the category report) opens a prefilled new budget.
  const create = params.get("create");
  const open =
    sheet ??
    (create
      ? { initial: { categoryId: create, startMonth: month } }
      : undefined);
  const close = () => {
    setSheet(undefined);
    if (create)
      setParams(
        (old) => {
          const next = new URLSearchParams(old);
          next.delete("create");
          return next;
        },
        { replace: true },
      );
  };
  const all = budgets.data?.budgets ?? [];
  const expenseCategories = categories.filter(
    (c) => c.type === TransactionType.EXPENSE && c.budgetable && !c.archived,
  );
  const rows = (report.data?.rows ?? [])
    .map((row) => ({
      row,
      category: expenseCategories.find((c) => c.id === row.key),
    }))
    .filter(({ category }) => category);
  const budgeted = rows
    .filter(({ row }) => (row.budget ?? 0n) > 0n)
    .sort((a, b) => (a.category?.position ?? 0) - (b.category?.position ?? 0));
  const unbudgeted = rows.filter(({ row }) => !row.budget);
  const totalBudget = budgeted.reduce(
    (sum, { row }) => sum + (row.budget ?? 0n),
    0n,
  );
  const totalSpent = budgeted.reduce(
    (sum, { row }) => sum + ((row.budget ?? 0n) - (row.variance ?? 0n)),
    0n,
  );
  const left = totalBudget - totalSpent;
  const last = new Date(Date.UTC(period.year, period.month, 0)).getUTCDate();
  const today = new Date().getDate();
  const daysLeft =
    period.year === now.year && period.month === now.month
      ? last - today + 1
      : 0;
  const repeating = commitments.filter(
    (c) =>
      c.contributesToBudget &&
      c.amount?.currencyCode === currency &&
      c.startMonth <= month &&
      (!c.endMonth || c.endMonth >= month) &&
      budgeted.some(({ row }) => row.key === c.categoryId),
  );
  const openBudget = (categoryId: string) => {
    const budget = effectiveBudget(all, categoryId, month, currency);
    setSheet(
      budget
        ? { entity: budget }
        : { initial: { categoryId, startMonth: month } },
    );
  };
  const describe = (categoryId: string) => {
    const budget = effectiveBudget(all, categoryId, month, currency);
    if (!budget) return "";
    if (budget.endMonth)
      return budget.startMonth === budget.endMonth
        ? t("budgetThisMonthOnly")
        : t("budgetRange", {
            start: monthText(budget.startMonth, i18n.language),
            end: monthText(budget.endMonth, i18n.language),
          });
    // An ongoing budget is the usual case and needs no note.
    return "";
  };
  async function copyToNextMonth() {
    setCopying(true);
    setError(undefined);
    try {
      const next = shiftPeriod(period, 1);
      await request("budgets/copy", "POST", {
        sourceMonth: month,
        targetMonths: [periodKey(next)],
      });
      refresh();
      toast.show(
        t("budgetsCopied", { month: periodLabel(next, i18n.language) }),
      );
    } catch (e) {
      setError(e);
    } finally {
      setCopying(false);
    }
  }
  const loading = report.isPending || budgets.isPending;
  return (
    <Page
      id="page-budgets"
      hero
      overlap={budgeted.length > 0}
      title={t("budgets")}
      titleControl={
        <PeriodTitle
          id="budgets-period"
          title={t("budgets")}
          period={period}
          onChange={setPeriod}
          current={now}
        />
      }
      toolbar={
        <>
          <Menu
            id="budgets-actions"
            label={t("actions")}
            trigger={(props) => (
              <IconButton
                {...props}
                id="budgets-more-button"
                icon="ellipsis"
                label={t("more")}
              />
            )}
            entries={[
              {
                id: "budgets-create-button",
                label: t("newEntity.budgets"),
                icon: "plus",
                onSelect: () => setSheet({ initial: { startMonth: month } }),
              },
              ...(budgeted.length > 0
                ? [
                    {
                      id: "budgets-copy-button",
                      label: copying ? t("loading") : t("copyToNextMonth"),
                      icon: "copy" as const,
                      onSelect: () => void copyToNextMonth(),
                    },
                  ]
                : []),
              { kind: "separator" },
              {
                id: "budgets-report-link",
                label: t("categoryReport"),
                icon: "plan",
                to: `/category-report?period=${month}`,
              },
            ]}
          />
          <AccountButton />
        </>
      }
    >
      {error || report.error || budgets.error ? (
        <ErrorNotice
          error={error ?? report.error ?? budgets.error}
          onRetry={() => {
            setError(undefined);
            void report.refetch();
            void budgets.refetch();
          }}
        />
      ) : null}
      {loading ? (
        <SkeletonList rows={4} />
      ) : budgeted.length === 0 ? (
        <Card>
          <EmptyState
            symbol="budgets"
            title={t("noBudgets")}
            description={t("noBudgetsHelp")}
          >
            <Button
              variant="filled"
              icon="plus"
              onClick={() => setSheet({ initial: { startMonth: month } })}
            >
              {t("newEntity.budgets")}
            </Button>
          </EmptyState>
        </Card>
      ) : (
        <>
          <Section
            footer={
              repeating.length
                ? t("repeatingCounted", {
                    names: new Intl.ListFormat(i18n.language, {
                      type: "conjunction",
                    }).format(
                      [...new Set(repeating.map((c) => c.description))].slice(
                        0,
                        3,
                      ),
                    ),
                    count: repeating.length,
                  })
                : undefined
            }
          >
            <Card id="budgets-remaining" className="ring-card glass-strong">
              <BudgetRing
                label={t("budgetUsed", {
                  percent: Math.round(budgetShare(totalSpent, totalBudget)),
                })}
                total={Number(totalBudget)}
                parts={budgeted.map(({ row, category }) => ({
                  key: row.key,
                  value: Number((row.budget ?? 0n) - (row.variance ?? 0n)),
                  color: categoryColor(category),
                }))}
              >
                <span className="t-footnote secondary">
                  {left < 0n ? t("over") : t("left")}
                </span>
                <span
                  className={`money ring-amount ${left < 0n ? "is-alert" : ""}`}
                  id="budgets-left"
                >
                  {money(left < 0n ? -left : left)}
                </span>
                <span className="t-footnote secondary" id="budgets-total">
                  {t("ofAmount", { amount: money(totalBudget) })}
                </span>
              </BudgetRing>
              <div className="ring-notes">
                {daysLeft > 0 ? (
                  <strong>{t("daysToGo", { count: daysLeft })}</strong>
                ) : null}
                <span className="t-footnote secondary" id="budgets-spent">
                  {left > 0n && daysLeft > 0
                    ? t("perDayLeft", {
                        amount: money(left / BigInt(daysLeft)),
                        count: daysLeft,
                      })
                    : t("spentOfBudget", {
                        spent: money(totalSpent),
                        budget: money(totalBudget),
                      })}
                </span>
                {budgeted
                  .filter(({ row }) => (row.variance ?? 0n) < 0n)
                  .slice(0, 2)
                  .map(({ row, category }) => (
                    <span key={row.key} className="ring-over">
                      <i aria-hidden />
                      {t("categoryIsOver", {
                        category: categoryName(category, t),
                      })}
                    </span>
                  ))}
              </div>
            </Card>
          </Section>
          <List tiles id="budgets-list">
            {budgeted.map(({ row, category }) => (
              <BudgetRow
                key={row.key}
                row={row}
                category={category}
                detail={[
                  t("ofAmount", { amount: money(row.budget ?? 0n) }),
                  describe(row.key),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onOpen={() => openBudget(row.key)}
              />
            ))}
          </List>
        </>
      )}
      {!loading && unbudgeted.length > 0 ? (
        <Section
          id="budgets-unbudgeted"
          title={t("notBudgetedTitle")}
          footer={t("notBudgetedHelp")}
        >
          <List tiles>
            {unbudgeted.map(({ row, category }) => (
              <Row
                key={row.key}
                id={`budgets-set-${row.key}`}
                onClick={() => openBudget(row.key)}
                leading={<CategoryTile category={category} />}
                title={categoryName(category, t)}
                {...(row.expenses > 0n
                  ? {
                      subtitle: t("spentAmount", {
                        amount: money(row.expenses),
                      }),
                    }
                  : {})}
                trailing={
                  <span className="t-body is-action">{t("setBudget")}</span>
                }
              />
            ))}
          </List>
        </Section>
      ) : null}
      <EntitySheet
        resource="budgets"
        open={Boolean(open)}
        entity={open?.entity}
        initial={open?.initial}
        onClose={close}
      />
    </Page>
  );
}
