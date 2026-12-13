import { useTranslation } from "react-i18next";

import { formatMoney } from "../../../../packages/domain/src/money.ts";

/** Format minor units in the active app language. */
export function useMoney(currency: string) {
  const { i18n } = useTranslation();
  return (value: bigint, code = currency) =>
    formatMoney(value, code, i18n.language);
}

/**
 * Budget status in words. Variance is budget minus spending: positive means
 * money left, negative means overspent.
 */
export function BudgetStatus({
  variance,
  currency,
}: {
  variance: bigint | undefined;
  currency: string;
}) {
  const { t } = useTranslation();
  const money = useMoney(currency);
  if (variance === undefined)
    return <span className="finance-budget-status">{t("noBudget")}</span>;
  if (variance === 0n)
    return (
      <span className="finance-budget-status is-under">{t("budgetOn")}</span>
    );
  const over = variance < 0n;
  return (
    <span className={`finance-budget-status ${over ? "is-over" : "is-under"}`}>
      {t(over ? "budgetOver" : "budgetUnder", {
        amount: money(over ? -variance : variance),
      })}
    </span>
  );
}

/** Spending against budget as a percentage, for progress bars. */
export function budgetShare(spent: bigint, budget: bigint | undefined) {
  if (!budget || budget <= 0n) return spent > 0n ? 100 : 0;
  return Number((spent * 1000n) / budget) / 10;
}
