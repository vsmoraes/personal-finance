import type { Budget } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { request } from "../shared/api.ts";

/** The budget in force for a category in a month: the latest that has started. */
export function effectiveBudget(
  budgets: Budget[],
  categoryId: string,
  month: string,
  currency: string,
): Budget | undefined {
  return budgets
    .filter(
      (b) =>
        b.categoryId === categoryId &&
        b.amount?.currencyCode === currency &&
        b.startMonth <= month &&
        (!b.endMonth || b.endMonth >= month),
    )
    .sort((a, b) => b.startMonth.localeCompare(a.startMonth))[0];
}

/** Moves part of one category's budget to another, for this month only. */
export async function moveBudget({
  from,
  to,
  amount,
  month,
  currency,
}: {
  from: string;
  to: string;
  amount: bigint;
  month: string;
  currency: string;
}) {
  await request("budgets/move", "POST", {
    month,
    fromCategoryId: from,
    toCategoryId: to,
    amount: { minorUnits: amount.toString(), currencyCode: currency },
  });
}
