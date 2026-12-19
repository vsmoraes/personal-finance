import { useTranslation } from "react-i18next";

import {
  digits,
  formatMoney,
  parseAmount,
} from "../../../../packages/domain/src/money.ts";
import { useSettings } from "./api.ts";

/**
 * How this account writes numbers: its own locale when one is set in the
 * account settings, otherwise the person's language.
 */
export function useNumberLocale() {
  const { i18n } = useTranslation();
  return useSettings().data?.locale || i18n.language;
}

/** Format minor units the way this account writes money. */
export function useMoney(currency: string) {
  const locale = useNumberLocale();
  return (value: bigint, code = currency) => formatMoney(value, code, locale);
}

/** Minor units as a plain number of major units, for drawing charts. */
export function toMajor(minor: bigint, currency: string): number {
  return Number(minor) / 10 ** digits(currency);
}

/** Short axis labels such as "3 mil" or "3K", in the active language. */
export function useCompact(currency: string) {
  const locale = useNumberLocale();
  const format = new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  void currency;
  return (value: number) => format.format(value);
}

/** The currency symbol and the number, for amounts shown large. */
export function moneyParts(
  minor: bigint,
  currency: string,
  locale: string,
): { symbol: string; number: string; negative: boolean } {
  const parts = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
  }).formatToParts(
    Number(minor < 0n ? -minor : minor) / 10 ** digits(currency),
  );
  const symbol = parts.find((part) => part.type === "currency")?.value ?? "";
  const number = parts
    .filter((part) => !["currency", "literal"].includes(part.type))
    .map((part) => part.value)
    .join("");
  return { symbol, number, negative: minor < 0n };
}

/**
 * An amount at hero size. The size steps down to fit, so a large figure
 * never wraps or runs into the next thing.
 */
export function HeroAmount({
  value,
  currency,
  size = 52,
  id,
}: {
  value: bigint;
  currency: string;
  size?: number;
  id?: string;
}) {
  const locale = useNumberLocale();
  const { symbol, number, negative } = moneyParts(value, currency, locale);
  const text = `${negative ? "−" : ""}${number}`;
  const fitted = Math.max(
    26,
    Math.min(size, Math.floor(270 / (text.length * 0.6))),
  );
  return (
    <span
      className="money money-hero"
      style={{ ["--hero-size" as string]: `${fitted}px` }}
      {...(id ? { id } : {})}
    >
      <span className="currency">{symbol}</span>
      <span className="value">{text}</span>
    </span>
  );
}

/**
 * Accepts amounts the way people type them: "45,90", "45.90" or "1.234,56".
 * The last comma or point is the decimal mark; the others group thousands.
 */
export function normalizeAmount(text: string): string {
  const trimmed = text.replace(/[\s\u00a0]/g, "").replace(/^[+−-]/, "");
  const marks = trimmed.match(/[.,]/g) ?? [];
  if (marks.length === 0) return trimmed;
  // One kind of mark repeated, as in "1.234.567", only groups thousands.
  if (new Set(marks).size === 1 && marks.length > 1)
    return trimmed.replace(/[.,]/g, "");
  const last = Math.max(trimmed.lastIndexOf(","), trimmed.lastIndexOf("."));
  return `${trimmed.slice(0, last).replace(/[.,]/g, "")}.${trimmed.slice(last + 1)}`;
}

/** Parse what someone typed into minor units, or throw INVALID_AMOUNT. */
export function parseTyped(text: string, currency: string): bigint {
  // A currency without cents, like yen, only ever uses marks to group thousands.
  if (digits(currency) === 0)
    return parseAmount(normalizeAmount(text).replace(".", ""), currency);
  return parseAmount(normalizeAmount(text), currency);
}

/** Amount input as the person's language writes it: 45,90 or 45.90. */
export function typedAmount(decimal: string, locale: string): string {
  if (!decimal) return "";
  const separator = new Intl.NumberFormat(locale)
    .formatToParts(1.5)
    .find((part) => part.type === "decimal")?.value;
  return separator === "," ? decimal.replace(".", ",") : decimal;
}

/**
 * Budget status in words. Variance is budget minus spending: positive means
 * money left, negative means overspent.
 */
export function useBudgetWords(currency: string) {
  const { t } = useTranslation();
  const money = useMoney(currency);
  return (variance: bigint | undefined) => {
    if (variance === undefined) return t("noBudget");
    if (variance === 0n) return t("budgetOn");
    return variance < 0n
      ? t("budgetOver", { amount: money(-variance) })
      : t("budgetUnder", { amount: money(variance) });
  };
}

/** Spending against budget as a percentage. */
export function budgetShare(spent: bigint, budget: bigint | undefined) {
  if (!budget || budget <= 0n) return spent > 0n ? 100 : 0;
  return Number((spent * 1000n) / budget) / 10;
}

/** An amount without its currency symbol, as list rows show it. */
export function usePlainAmount(currency: string) {
  const locale = useNumberLocale();
  return (value: bigint, code = currency) => {
    const places = digits(code);
    const magnitude = value < 0n ? -value : value;
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: places,
      maximumFractionDigits: places,
    }).format(Number(magnitude) / 10 ** places);
  };
}

/** The symbol a currency is written with in the active language. */
export function currencySymbol(currency: string, locale: string) {
  return (
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find((part) => part.type === "currency")?.value ?? currency
  );
}
