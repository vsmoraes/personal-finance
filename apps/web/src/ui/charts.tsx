import { useId } from "react";

/**
 * Charts answer one question each, say what they are in words, and are drawn
 * in the label colour. Colour only appears when it carries meaning.
 */
const W = 338;

function niceMax(value: number) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value) ?? 10;
  return step * power;
}

/** Spending so far this month against an even pace to the budget. */
export function PaceChart({
  label,
  spent,
  budget,
  day,
  daysInMonth,
  format,
  labels,
}: {
  label: string;
  /** Cumulative spending at the end of each day so far (index 0 = day 1). */
  spent: number[];
  budget: number;
  /** Today's day of the month, or the month's last day for a past month. */
  day: number;
  daysInMonth: number;
  format: (value: number) => string;
  labels: { today: string; spent: string; pace: string; first: string };
}) {
  const fillId = useId();
  const plotW = 300;
  const top = Math.max(budget, ...spent, 1);
  const max = niceMax(top);
  const x = (d: number) => +((d / daysInMonth) * plotW).toFixed(1);
  const y = (v: number) => +(130 - (v / max) * 114).toFixed(1);
  const points = [[0, 0], ...spent.slice(0, day).map((v, i) => [i + 1, v])] as [
    number,
    number,
  ][];
  const line = points
    .map(([d, v], i) => `${i ? "L" : "M"}${x(d)} ${y(v)}`)
    .join(" ");
  const last = points.at(-1) ?? [0, 0];
  const todayX = x(last[0]);
  const todayY = y(last[1]);
  const grid = [0, max / 2, max];
  const ticks = [1, 8, 15, 22, daysInMonth];
  const paceEnd = budget > 0 ? budget : max;
  const labelDay = Math.min(daysInMonth - 4, Math.max(day + 4, 20));
  return (
    <svg
      className="chart"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} 156`}
    >
      <defs>
        <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--label)" stopOpacity="0.14" />
          <stop offset="1" stopColor="var(--label)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {grid.map((value) => (
        <g key={value}>
          <line
            x1="0"
            x2={plotW}
            y1={y(value)}
            y2={y(value)}
            stroke="var(--separator)"
            strokeWidth="0.6"
          />
          <text x={plotW + 6} y={y(value) + 4}>
            {format(value)}
          </text>
        </g>
      ))}
      {budget > 0 ? (
        <path
          d={`M0 130 L${x(daysInMonth)} ${y(paceEnd)}`}
          fill="none"
          stroke="var(--label-secondary)"
          strokeWidth="1.6"
          strokeDasharray="4 4"
          strokeLinecap="round"
        />
      ) : null}
      {points.length > 1 ? (
        <>
          <line
            x1={todayX}
            x2={todayX}
            y1="16"
            y2="130"
            stroke="var(--label-tertiary)"
          />
          <text x={todayX} y="10" textAnchor="middle" fontWeight="600">
            {labels.today}
          </text>
          <path
            d={`${line} L${todayX} 130 L0 130 Z`}
            fill={`url(#${fillId})`}
          />
          <path
            d={line}
            fill="none"
            stroke="var(--label)"
            strokeWidth="2.4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle
            cx={todayX}
            cy={todayY}
            r="5"
            fill="var(--label)"
            stroke="var(--surface)"
            strokeWidth="2.5"
          />
          <text
            x={todayX + (todayX > 240 ? -9 : 9)}
            y={todayY + 22}
            textAnchor={todayX > 240 ? "end" : "start"}
            fontWeight="600"
            style={{ fill: "var(--label)", fontSize: 12 }}
          >
            {labels.spent}
          </text>
        </>
      ) : null}
      {budget > 0 ? (
        <text
          x={x(labelDay)}
          y={y((paceEnd * labelDay) / daysInMonth) - 8}
          textAnchor="end"
          style={{ fontSize: 12 }}
        >
          {labels.pace}
        </text>
      ) : null}
      {ticks.map((d, index) => (
        <text key={d} x={x(d)} y="150" textAnchor="middle">
          {index === 0 ? labels.first : d}
        </text>
      ))}
    </svg>
  );
}

/** Savings through the year, with and without the chosen what-if. */
export function ForecastChart({
  label,
  months,
  base,
  plan,
  format,
  labels,
}: {
  label: string;
  /** One short month name per point. */
  months: string[];
  /** Cumulative savings without what-ifs. */
  base: number[];
  /** Cumulative savings with the chosen what-if, if one is on. */
  plan?: number[];
  format: (value: number) => string;
  labels: { base: string; plan: string };
}) {
  const values = [...base, ...(plan ?? []), 0];
  const high = Math.max(...values);
  const low = Math.min(...values);
  const span = high - low || 1;
  const x = (i: number) =>
    +(4 + i * (262 / Math.max(1, months.length - 1))).toFixed(1);
  const y = (v: number) => +(120 - ((v - low) / span) * 108).toFixed(1);
  const path = (series: number[]) =>
    series.map((v, i) => `${i ? "L" : "M"}${x(i)} ${y(v)}`).join(" ");
  const main = plan ?? base;
  const endBase = base.at(-1) ?? 0;
  const endMain = main.at(-1) ?? 0;
  const apart = Math.abs(y(endBase) - y(endMain)) > 26;
  const baseY = plan
    ? y(endBase) <= y(endMain)
      ? Math.min(y(endBase), y(endMain) - 26)
      : Math.max(y(endBase), y(endMain) + 26)
    : 0;
  return (
    <svg
      className="chart"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} 150`}
    >
      <line
        x1="0"
        x2="268"
        y1={y(0)}
        y2={y(0)}
        stroke="var(--separator)"
        strokeWidth="0.6"
      />
      {plan ? (
        <>
          <path
            d={`${path(base)} L${[...plan]
              .map((v, i) => `${x(i)} ${y(v)}`)
              .reverse()
              .join(" L")} Z`}
            fill="var(--label)"
            fillOpacity="0.07"
          />
          <path
            d={path(base)}
            fill="none"
            stroke="var(--label-secondary)"
            strokeWidth="1.6"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
        </>
      ) : null}
      <path
        d={path(main)}
        fill="none"
        stroke="var(--label)"
        strokeWidth="2.4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle
        cx={x(main.length - 1)}
        cy={y(endMain)}
        r="5"
        fill="var(--label)"
        stroke="var(--surface)"
        strokeWidth="2.5"
      />
      <text
        x="276"
        y={y(endMain) + 4}
        fontWeight="700"
        style={{ fill: "var(--label)", fontSize: 13 }}
      >
        {format(endMain)}
      </text>
      {plan ? (
        <>
          <text x="276" y={y(endMain) + 17}>
            {labels.plan}
          </text>
          <text
            x="276"
            y={(apart ? y(endBase) : baseY) + 4}
            fontWeight="600"
            style={{ fontSize: 13 }}
          >
            {format(endBase)}
          </text>
          <text x="276" y={(apart ? y(endBase) : baseY) + 17}>
            {labels.base}
          </text>
        </>
      ) : null}
      {months.map((month, i) => (
        <text key={i} x={x(i)} y="142" textAnchor="middle">
          {month}
        </text>
      ))}
    </svg>
  );
}

/** Money in and spending for each month, in two shades of the label colour. */
export function YearBars({
  label,
  months,
  income,
  expenses,
  actual,
  format,
}: {
  label: string;
  months: string[];
  income: number[];
  expenses: number[];
  /** False for forecast months, drawn lighter. */
  actual: boolean[];
  format: (value: number) => string;
}) {
  const max = niceMax(Math.max(...income, ...expenses, 1));
  // Reversals can leave a month below zero; bars start at zero regardless.
  const y = (v: number) => +(120 - (Math.max(0, v) / max) * 110).toFixed(1);
  const step = 306 / months.length;
  return (
    <svg
      className="chart"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} 150`}
    >
      {[0, max / 2, max].map((value) => (
        <g key={value}>
          <line
            x1="0"
            x2="306"
            y1={y(value)}
            y2={y(value)}
            stroke="var(--separator)"
            strokeWidth="0.6"
          />
          <text x="312" y={y(value) + 4}>
            {format(value)}
          </text>
        </g>
      ))}
      {months.map((month, i) => {
        const gx = 4 + i * step;
        const opacity = actual[i] ? 1 : 0.45;
        return (
          <g key={i} opacity={opacity}>
            <rect
              x={gx}
              y={y(income[i] ?? 0)}
              width="9"
              height={120 - y(income[i] ?? 0)}
              rx="3"
              fill="var(--label-tertiary)"
            />
            <rect
              x={gx + 11}
              y={y(expenses[i] ?? 0)}
              width="9"
              height={120 - y(expenses[i] ?? 0)}
              rx="3"
              fill="var(--label)"
            />
            <text x={gx + 10} y="142" textAnchor="middle">
              {month}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Net saved each month: bars above zero in the label colour, below zero in
 * red, so a month that lost money is visible at a glance.
 */
export function NetBars({
  label,
  months,
  values,
  actual,
  format,
}: {
  label: string;
  months: string[];
  values: number[];
  actual: boolean[];
  format: (value: number) => string;
}) {
  const top = niceMax(Math.max(...values, 1));
  const lowest = Math.min(...values, 0);
  const bottom = lowest < 0 ? niceMax(-lowest) : 0;
  const span = top + bottom || 1;
  const zero = 10 + (top / span) * 110;
  const y = (v: number) => +(zero - (v / span) * 110).toFixed(1);
  const step = 306 / months.length;
  const ticks = [top, 0, ...(bottom ? [-bottom] : [])];
  return (
    <svg
      className="chart"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} 150`}
    >
      {ticks.map((value) => (
        <g key={value}>
          <line
            x1="0"
            x2="306"
            y1={y(value)}
            y2={y(value)}
            stroke={value === 0 ? "var(--label-tertiary)" : "var(--separator)"}
            strokeWidth={value === 0 ? 0.8 : 0.6}
          />
          <text x="312" y={y(value) + 4}>
            {format(value)}
          </text>
        </g>
      ))}
      {values.map((value, i) => {
        const x = 6 + i * step;
        const height = Math.abs(y(value) - zero);
        return (
          <rect
            key={i}
            x={x}
            y={value >= 0 ? y(value) : zero}
            width={Math.max(6, step - 10)}
            height={Math.max(height, value ? 1.5 : 0)}
            rx="3"
            opacity={actual[i] ? 1 : 0.45}
            fill={value < 0 ? "var(--alert)" : "var(--label)"}
          />
        );
      })}
      {months.map((month, i) => (
        <text
          key={i}
          x={6 + i * step + (step - 10) / 2}
          y="146"
          textAnchor="middle"
        >
          {month}
        </text>
      ))}
    </svg>
  );
}
