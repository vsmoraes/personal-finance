import { useTranslation } from "react-i18next";

import { decimalAmount } from "../../../../../packages/domain/src/money.ts";

/** A money amount with its cents set smaller, as in Wallet and Stocks. */
export function Amount({
  value,
  currency,
  className = "",
  signed = false,
}: {
  value: bigint;
  currency: string;
  className?: string;
  signed?: boolean;
}) {
  const { i18n } = useTranslation();
  const parts = new Intl.NumberFormat(i18n.language, {
    style: "currency",
    currency,
    ...(signed ? { signDisplay: "exceptZero" as const } : {}),
  }).formatToParts(Number(decimalAmount(value, currency)));
  const split = parts.findIndex((part) => part.type === "decimal");
  const whole = (split < 0 ? parts : parts.slice(0, split))
    .map((part) => part.value)
    .join("");
  const cents =
    split < 0
      ? ""
      : parts
          .slice(split)
          .map((p) => p.value)
          .join("");
  return (
    <span className={`finance-amount ${className}`}>
      {whole}
      {cents && <span className="finance-amount-cents">{cents}</span>}
    </span>
  );
}

/** Progress as a ring, like an Activity ring; turns warm when past 100%. */
export function Ring({
  percent,
  size = 92,
  stroke = 12,
  color,
  label,
  showValue = true,
}: {
  percent: number;
  size?: number;
  stroke?: number;
  color?: string;
  label: string;
  showValue?: boolean;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const over = percent > 100;
  const shown = Math.max(0, Math.min(100, percent));
  const tint = over ? "var(--ds-over)" : (color ?? "var(--ds-accent)");
  return (
    <svg
      className="finance-ring"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={tint}
        strokeOpacity={0.16}
        strokeWidth={stroke}
      />
      <circle
        className="finance-ring-value"
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={tint}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${(circumference * shown) / 100} ${circumference}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      {showValue && (
        <text
          x="50%"
          y="50%"
          dominantBaseline="central"
          textAnchor="middle"
          className="finance-ring-text"
          style={{ fontSize: Math.round(size * 0.2) }}
        >
          {Math.round(percent)}%
        </text>
      )}
    </svg>
  );
}

/** One bar per month; the chosen month in the accent, the rest a soft tint. */
export function MonthBars({
  values,
  selected,
  label,
  locale,
}: {
  /** Twelve values, January first; undefined for months still to come. */
  values: (bigint | undefined)[];
  /** 1–12, or 0 for none. */
  selected: number;
  label: string;
  locale: string;
}) {
  const known = values.filter((value): value is bigint => value !== undefined);
  const max = known.reduce((top, value) => {
    const size = value < 0n ? -value : value;
    return size > top ? size : top;
  }, 1n);
  const month = (index: number) =>
    new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(
      new Date(Date.UTC(2000, index, 15)),
    );
  return (
    <div className="finance-month-bars" role="img" aria-label={label}>
      {values.map((value, index) => {
        const height =
          value === undefined
            ? 0
            : Math.max(6, Number(((value < 0n ? -value : value) * 100n) / max));
        return (
          <div
            key={index}
            className={`finance-month-bar ${index + 1 === selected ? "is-selected" : ""} ${value !== undefined && value < 0n ? "is-negative" : ""} ${value === undefined ? "is-future" : ""}`}
          >
            <span
              className="finance-month-bar-fill"
              style={{ height: `${height}%` }}
            />
            <span className="finance-month-bar-label">{month(index)}</span>
          </div>
        );
      })}
    </div>
  );
}
