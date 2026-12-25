import { type ReactNode, useId } from "react";

/**
 * Charts answer one question each and say what they are in words. Lines and
 * bars are drawn in the structure colour; the accent marks the point that
 * matters (today, the chosen month). Red only means a loss or going over.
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
            fill="var(--accent)"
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

/**
 * Savings through the year, drawn edge to edge in the hero: a solid line,
 * with the year without the chosen what-if dashed behind it, and the
 * year's end marked in the accent.
 */
export function ForecastChart({
  label,
  months,
  base,
  plan,
}: {
  label: string;
  /** One short month name per point. */
  months: string[];
  /** Cumulative savings without what-ifs. */
  base: number[];
  /** Cumulative savings with the chosen what-if, if one is on. */
  plan?: number[];
}) {
  const main = plan ?? base;
  const values = [...base, ...(plan ?? []), 0];
  const high = Math.max(...values);
  const low = Math.min(...values);
  const span = high - low || 1;
  const x = (i: number) =>
    +(18 + i * (354 / Math.max(1, months.length - 1))).toFixed(1);
  const y = (v: number) => +(92 - ((v - low) / span) * 80).toFixed(1);
  const path = (series: number[]) =>
    series.map((v, i) => `${i ? "L" : "M"}${x(i)} ${y(v)}`).join(" ");
  return (
    <svg
      className="hero-chart is-forecast"
      role="img"
      aria-label={label}
      viewBox="0 0 390 120"
    >
      {plan ? (
        <path
          d={path(base)}
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.55"
          strokeWidth="2"
          strokeDasharray="4 5"
        />
      ) : null}
      <path
        d={path(main)}
        fill="none"
        stroke="#ffffff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={x(main.length - 1)}
        cy={y(main.at(-1) ?? 0)}
        r="5"
        fill="var(--accent)"
        stroke="#ffffff"
        strokeWidth="2"
      />
      {months.map((month, i) => (
        <text key={i} x={x(i)} y="116" textAnchor="middle">
          {month}
        </text>
      ))}
    </svg>
  );
}

/**
 * Spending on each day of a month as a soft white curve along the bottom of
 * the hero, edge to edge. The biggest day is named; the chosen day gets an
 * accent dot.
 */
export function DailySpend({
  label,
  values,
  selected,
  peakLabel,
}: {
  label: string;
  /** Spending for each day so far (index 0 = day 1). */
  values: number[];
  /** Index of the chosen day, if any. */
  selected?: number | undefined;
  /** Text for the biggest day, such as what it was and its amount. */
  peakLabel?: string;
}) {
  const width = 390;
  const height = 132;
  const top = 70;
  const days = Math.max(values.length, 2);
  const max = Math.max(...values, 1);
  const x = (i: number) => +((i / (days - 1)) * width).toFixed(1);
  const y = (v: number) =>
    +(height - 30 - (v / max) * (height - 30 - top)).toFixed(1);
  const points = values.map((v, i) => [x(i), y(v)] as const);
  // A smooth path through the points (Catmull-Rom as cubic Béziers).
  const line = points
    .map(([px, py], i) => {
      if (i === 0) return `M${px} ${py}`;
      const [x0, y0] = points[i - 2] ?? points[i - 1] ?? [px, py];
      const [x1, y1] = points[i - 1] ?? [px, py];
      const [x3, y3] = points[i + 1] ?? [px, py];
      const c1x = x1 + (px - x0) / 6;
      const c1y = Math.min(height - 30, y1 + (py - y0) / 6);
      const c2x = px - (x3 - x1) / 6;
      const c2y = Math.min(height - 30, py - (y3 - y1) / 6);
      return `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${px} ${py}`;
    })
    .join(" ");
  const last = points.at(-1);
  const chosen = selected !== undefined ? points[selected] : undefined;
  const peak = points[values.indexOf(max)];
  return (
    <div className="hero-chart is-daily" role="img" aria-label={label}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        aria-hidden
      >
        {points.length > 1 && last ? (
          <>
            <path
              d={`${line} L${last[0]} ${height} L0 ${height} Z`}
              fill="#ffffff"
              fillOpacity="0.22"
            />
            <path
              d={line}
              fill="none"
              stroke="#ffffff"
              strokeWidth="2.2"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </>
        ) : null}
        {chosen ? (
          <circle
            cx={chosen[0]}
            cy={chosen[1]}
            r="5"
            fill="var(--accent)"
            stroke="#ffffff"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
      {peakLabel && peak ? (
        <span
          className="hero-chart-peak"
          style={{
            top: `${((peak[1] - 22) / height) * 100}%`,
            ...(peak[0] > width * 0.6
              ? { right: `${Math.max(4, 100 - (peak[0] / width) * 100)}%` }
              : { left: `max(16px, ${(peak[0] / width) * 100}%)` }),
          }}
        >
          ↑ {peakLabel}
        </span>
      ) : null}
    </div>
  );
}

/**
 * A month's budgets as one ring: each category's spending as an arc in its
 * colour, the rest of the budget as an empty track, in budget order.
 */
export function BudgetRing({
  label,
  parts,
  total,
  children,
}: {
  label: string;
  parts: { key: string; value: number; color: string }[];
  /** The whole budget; arcs past it are not drawn. */
  total: number;
  children?: ReactNode;
}) {
  const size = 132;
  const stroke = 14;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const gap = 2.5;
  const spentTotal = parts.reduce((sum, part) => sum + part.value, 0);
  const scale = Math.max(total, spentTotal, 1);
  const shown = parts.filter((part) => part.value > 0);
  const lengths = shown.map((part) => (part.value / scale) * circumference);
  const starts = lengths.map((_, i) =>
    lengths.slice(0, i).reduce((sum, length) => sum + length, 0),
  );
  return (
    <div className="ring" role="img" aria-label={label}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--line)"
          strokeWidth={stroke}
        />
        {shown.map((part, i) => {
          const dash = Math.max(0.5, (lengths[i] ?? 0) - gap);
          return (
            <circle
              key={part.key}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={part.color}
              strokeWidth={stroke}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-(starts[i] ?? 0)}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
        })}
      </svg>
      <div className="ring-center">{children}</div>
    </div>
  );
}
