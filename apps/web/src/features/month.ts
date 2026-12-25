import { useQuery } from "@tanstack/react-query";

import { ReportResponseSchema } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { getMessage, useSettings } from "../shared/api.ts";
import { currentPeriod, type Period, periodKey } from "../shared/period.tsx";

/** One report for a month or a year, cached under the key every screen shares. */
export function useReport(
  kind: "daily" | "categories" | "dashboard" | "monthly",
  period: Period,
  enabled = true,
) {
  const currency = useSettings().data?.defaultCurrency ?? "EUR";
  return useQuery({
    enabled,
    queryKey: ["report", kind, period.year, period.month, "", currency],
    queryFn: () =>
      getMessage(
        `reports/${kind}?year=${period.year}&month=${period.month}&currencyCode=${currency}`,
        ReportResponseSchema,
      ),
  });
}

/** Today's day of the month, in the account's timezone. */
export function todayIn(timezone: string | undefined): number {
  return Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone ?? "UTC",
      day: "2-digit",
    }).format(new Date()),
  );
}

/**
 * Where a month stands against its budget: what is left, what was spent,
 * and how many days remain. Past months count every day; future months none.
 */
export function useMonthBudget(period?: Period) {
  const settings = useSettings().data;
  const now = currentPeriod(settings?.timezone);
  const shown = period ?? now;
  const daily = useReport("daily", shown);
  const totals = daily.data?.totals;
  const budget = totals?.budget ?? 0n;
  const spent = totals?.budgetedExpenses ?? 0n;
  const days = daily.data?.rows.length ?? 30;
  const isCurrent = shown.year === now.year && shown.month === now.month;
  const isPast = periodKey(shown) < periodKey(now);
  const today = isCurrent ? todayIn(settings?.timezone) : isPast ? days : 0;
  return {
    query: daily,
    budget,
    spent,
    left: budget - spent,
    income: totals?.income ?? 0n,
    expenses: totals?.expenses ?? 0n,
    days,
    today,
    daysLeft: isCurrent ? days - today + 1 : 0,
    isCurrent,
    isPast,
  };
}
