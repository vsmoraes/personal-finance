import { CopyOutlined, PlusOutlined } from "@ant-design/icons";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import {
  type Budget,
  ReportResponseSchema,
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
import { CategoryBadge } from "../shared/category-icons.tsx";
import {
  App as AntApp,
  Button,
  Modal,
  Progress,
  Typography,
} from "../shared/design-system.tsx";
import { budgetShare, BudgetStatus, useMoney } from "../shared/money.tsx";
import {
  currentPeriod,
  monthName,
  periodKey,
  periodLabel,
  PeriodPicker,
  shiftPeriod,
  usePeriod,
} from "../shared/period.tsx";
import {
  EmptyState,
  ErrorNotice,
  Loading,
  PageTitle,
  StatCard,
} from "../shared/ui.tsx";
import type { EntryDraft } from "./entry-drawer.tsx";
import { EntryDrawer } from "./entry-drawer.tsx";

function monthText(key: string, locale: string) {
  return `${monthName(key, locale)} ${key.slice(0, 4)}`;
}

export function Budgets() {
  const { t, i18n } = useTranslation();
  const { message } = AntApp.useApp();
  const settings = useSettings().data;
  const currency = settings?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const refresh = useRefresh("budgets");
  const now = currentPeriod(settings?.timezone);
  const [stored, setPeriod] = usePeriod(now);
  // Budgets are monthly, so a year or all-time link opens its first month.
  const period = stored.month
    ? stored
    : { year: stored.year || now.year, month: stored.year ? 1 : now.month };
  const month = periodKey(period);
  const [params, setParams] = useSearchParams();
  const categories = useResources("categories").data?.categories ?? [];
  const budgets = useResources("budgets");
  const report = useQuery({
    queryKey: ["report", "categories", period.year, period.month, "", currency],
    queryFn: () =>
      getMessage(
        `reports/categories?year=${period.year}&month=${period.month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
  const [draft, setDraft] = useState<EntryDraft>();
  const [deleting, setDeleting] = useState<Budget>();
  const [copying, setCopying] = useState(false);
  const [error, setError] = useState<unknown>();
  // A "create" link (from the category report) opens a prefilled new budget.
  const create = params.get("create");
  const linkedDraft: EntryDraft | undefined = create
    ? {
        resource: "budgets",
        initial: { categoryId: create, startMonth: month },
      }
    : undefined;
  const closeDraft = () => {
    setDraft(undefined);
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
  const effective = (categoryId: string) =>
    (budgets.data?.budgets ?? [])
      .filter(
        (b) =>
          b.categoryId === categoryId &&
          b.amount?.currencyCode === currency &&
          b.startMonth <= month &&
          (!b.endMonth || b.endMonth >= month),
      )
      .sort((a, b) => b.startMonth.localeCompare(a.startMonth))[0];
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
    .sort(
      (a, b) =>
        budgetShare(b.row.expenses, b.row.budget) -
        budgetShare(a.row.expenses, a.row.budget),
    );
  const unbudgeted = rows.filter(({ row }) => !row.budget);
  const totalBudget = budgeted.reduce(
    (sum, { row }) => sum + (row.budget ?? 0n),
    0n,
  );
  const totalSpent = budgeted.reduce((sum, { row }) => sum + row.expenses, 0n);
  async function copyToNextMonth() {
    setCopying(true);
    setError(undefined);
    try {
      const next = periodKey(shiftPeriod(period, 1));
      await request("budgets/copy", "POST", {
        sourceMonth: month,
        targetMonths: [next],
      });
      refresh();
      void message.success(
        t("budgetsCopied", {
          month: periodLabel(shiftPeriod(period, 1), i18n.language),
        }),
      );
    } catch (e) {
      setError(e);
    } finally {
      setCopying(false);
    }
  }
  async function remove() {
    if (!deleting) return;
    try {
      await request(`budgets/${deleting.id}`, "DELETE", undefined, {
        "if-match": String(deleting.version),
      });
      refresh();
      setDeleting(undefined);
    } catch (e) {
      setError(e);
    }
  }
  const open = (categoryId: string) => {
    const budget = effective(categoryId);
    setDraft(
      budget
        ? { resource: "budgets", entity: budget }
        : {
            resource: "budgets",
            initial: { categoryId, startMonth: month },
          },
    );
  };
  return (
    <>
      <PageTitle
        title={t("budgets")}
        subtitle={t("budgetsDescription")}
        controls={
          <PeriodPicker
            id="budgets-period"
            period={period}
            onChange={setPeriod}
            modes={["month"]}
          />
        }
        actions={
          <>
            <Button
              id="budgets-copy-button"
              icon={<CopyOutlined />}
              loading={copying}
              disabled={budgeted.length === 0}
              onClick={() => {
                void copyToNextMonth();
              }}
            >
              {t("copyToNextMonth")}
            </Button>
            <Button
              id="budgets-create-button"
              type="primary"
              icon={<PlusOutlined />}
              onClick={() =>
                setDraft({
                  resource: "budgets",
                  initial: { startMonth: month },
                })
              }
            >
              {t("newEntity.budgets")}
            </Button>
          </>
        }
      />
      {error || report.error || budgets.error ? (
        <ErrorNotice error={error ?? report.error ?? budgets.error} />
      ) : null}
      {report.isPending || budgets.isPending ? (
        <Loading />
      ) : (
        <div className="finance-report-stack">
          <section className="finance-stat-grid">
            <StatCard
              id="budgets-total"
              label={t("budgeted")}
              value={money(totalBudget)}
              caption={periodLabel(period, i18n.language)}
            />
            <StatCard
              id="budgets-spent"
              label={t("spent")}
              value={money(totalSpent)}
              caption={t("percentOfBudget", {
                percent: Math.round(budgetShare(totalSpent, totalBudget)),
              })}
              tone="expense"
            >
              {totalBudget > 0n && (
                <Progress
                  percent={Math.min(100, budgetShare(totalSpent, totalBudget))}
                  showInfo={false}
                  size="small"
                  status={totalSpent > totalBudget ? "exception" : "normal"}
                />
              )}
            </StatCard>
            <StatCard
              id="budgets-remaining"
              label={t("budgetStatus")}
              value={
                <BudgetStatus
                  variance={
                    totalBudget > 0n ? totalBudget - totalSpent : undefined
                  }
                  currency={currency}
                />
              }
              caption={t("budgetedCategories", { count: budgeted.length })}
            />
          </section>
          <section className="finance-surface" id="budgets-list">
            <div className="finance-surface-head">
              <span className="finance-surface-title">
                {t("budgetedCategoriesTitle")}
              </span>
            </div>
            {budgeted.length === 0 ? (
              <EmptyState
                title={t("noBudgets")}
                description={t("noBudgetsHelp")}
                action={
                  <Button
                    type="primary"
                    onClick={() =>
                      setDraft({
                        resource: "budgets",
                        initial: { startMonth: month },
                      })
                    }
                  >
                    {t("newEntity.budgets")}
                  </Button>
                }
              />
            ) : (
              <div className="finance-category-list">
                {budgeted.map(({ row, category }) => {
                  const share = budgetShare(row.expenses, row.budget);
                  const budget = effective(row.key);
                  return (
                    <button
                      type="button"
                      id={`budgets-row-${row.key}`}
                      className="finance-category-list-row is-button"
                      key={row.key}
                      onClick={() => open(row.key)}
                    >
                      <CategoryBadge category={category} />
                      <div className="finance-category-list-main">
                        <strong>{categoryName(category, t)}</strong>
                        <Progress
                          percent={Math.min(100, share)}
                          showInfo={false}
                          size="small"
                          status={share > 100 ? "exception" : "normal"}
                        />
                        <small>
                          {t("spentOfBudget", {
                            spent: money(row.expenses),
                            budget: money(row.budget ?? 0n),
                          })}{" "}
                          ·{" "}
                          {budget
                            ? budget.endMonth
                              ? budget.startMonth === budget.endMonth
                                ? t("budgetThisMonthOnly")
                                : t("budgetRange", {
                                    start: monthText(
                                      budget.startMonth,
                                      i18n.language,
                                    ),
                                    end: monthText(
                                      budget.endMonth,
                                      i18n.language,
                                    ),
                                  })
                              : t("budgetFrom", {
                                  start: monthText(
                                    budget.startMonth,
                                    i18n.language,
                                  ),
                                })
                            : t("defaultBudget")}
                        </small>
                      </div>
                      <span className="finance-category-list-amount">
                        <BudgetStatus
                          variance={row.variance}
                          currency={currency}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
          {unbudgeted.length > 0 && (
            <section className="finance-surface" id="budgets-unbudgeted">
              <div className="finance-surface-head">
                <span className="finance-surface-title">
                  {t("withoutBudget")}
                </span>
                <Link
                  className="finance-text-link"
                  to={`/category-report?period=${month}`}
                >
                  {t("categoryReport")}
                </Link>
              </div>
              <div className="finance-chip-list">
                {unbudgeted.map(({ row, category }) => (
                  <button
                    type="button"
                    key={row.key}
                    id={`budgets-set-${row.key}`}
                    className="finance-chip"
                    onClick={() => open(row.key)}
                  >
                    <CategoryBadge category={category} size={22} />
                    {categoryName(category, t)}
                    {row.expenses > 0n && (
                      <span className="finance-chip-meta">
                        {money(row.expenses)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      <EntryDrawer
        draft={draft ?? linkedDraft}
        onClose={closeDraft}
        onDelete={() => {
          if (
            draft?.resource === "budgets" &&
            draft.entity?.$typeName === "finance.v1.Budget"
          ) {
            setDeleting(draft.entity);
            closeDraft();
          }
        }}
      />
      <Modal
        title={t("deleteEntity.budgets")}
        open={Boolean(deleting)}
        onCancel={() => setDeleting(undefined)}
        onOk={() => {
          void remove();
        }}
        okText={t("delete")}
        cancelText={t("cancel")}
        okButtonProps={{ id: "budgets-delete-confirm", danger: true }}
      >
        <Typography.Paragraph>{t("deleteConfirmation")}</Typography.Paragraph>
      </Modal>
    </>
  );
}
