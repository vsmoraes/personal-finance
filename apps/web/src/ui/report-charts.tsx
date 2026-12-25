/**
 * The charts on Reports. Each answers one question, says what it shows in
 * words, and lets a tap choose a month or a day. Bars and lines use the
 * structure colour; the accent marks spending and the chosen point; a
 * category colour means that category; red means saving went below zero.
 */

/** Money in and spending for each month, with the chosen month in full. */
export function MonthBars({
  label,
  months,
  income,
  expenses,
  selected,
  onSelect,
  describe,
  format,
}: {
  label: string;
  /** One-letter month names. */
  months: string[];
  income: number[];
  expenses: number[];
  selected: number;
  onSelect: (index: number) => void;
  /** What a month says to a screen reader. */
  describe: (index: number) => string;
  format: (value: number) => string;
}) {
  const top = niceMax(Math.max(...income, ...expenses, 1));
  const height = (value: number) => `${(Math.max(0, value) / top) * 100}%`;
  return (
    <div className="month-bars">
      <div className="month-bars-plot" role="img" aria-label={label}>
        {[1, 0.5, 0].map((share) => (
          <span
            key={share}
            className={`month-bars-grid ${share ? "is-dashed" : ""}`}
            style={{ bottom: `${share * 100}%` }}
          >
            <span>{format(top * share)}</span>
          </span>
        ))}
        <div className="month-bars-columns">
          {months.map((month, i) => (
            <button
              key={i}
              type="button"
              className="month-bars-column"
              aria-pressed={i === selected}
              aria-label={describe(i)}
              onClick={() => onSelect(i)}
            >
              <span
                className="is-income"
                style={{ height: height(income[i] ?? 0) }}
              />
              <span
                className="is-spent"
                style={{ height: height(expenses[i] ?? 0) }}
              />
            </button>
          ))}
        </div>
      </div>
      <MonthLetters months={months} selected={selected} />
    </div>
  );
}

function MonthLetters({
  months,
  selected,
}: {
  months: string[];
  selected: number;
}) {
  return (
    <div className="month-letters" aria-hidden>
      {months.map((month, i) => (
        <span key={i} className={i === selected ? "is-on" : ""}>
          {month}
        </span>
      ))}
    </div>
  );
}

/** One bar split by category, in each category's colour, largest first. */
export function SplitBar({
  label,
  parts,
}: {
  label: string;
  parts: { key: string; value: number; color: string }[];
}) {
  const total = parts.reduce((sum, part) => sum + part.value, 0) || 1;
  return (
    <div className="split-bar" role="img" aria-label={label}>
      {parts.map((part) => (
        <span
          key={part.key}
          style={{
            width: `${(part.value / total) * 100}%`,
            background: part.color,
          }}
        />
      ))}
    </div>
  );
}

/** The share of money in that was kept, each month, with the year's average. */
export function SavingsLine({
  label,
  months,
  rates,
  average,
  selected,
  onSelect,
  describe,
}: {
  label: string;
  months: string[];
  /** Percent of money in saved, per month; negative when more went out. */
  rates: number[];
  average: number;
  selected: number;
  onSelect: (index: number) => void;
  describe: (index: number) => string;
}) {
  const low = Math.min(-10, Math.floor(Math.min(...rates, 0) / 10) * 10);
  const high = Math.max(60, Math.ceil(Math.max(...rates, 0) / 10) * 10);
  const y = (value: number) => ((high - value) / (high - low)) * 100;
  const x = (i: number) =>
    months.length > 1 ? (i / (months.length - 1)) * 100 : 50;
  const line = rates
    .map((rate, i) => `${i ? "L" : "M"}${x(i) * 11} ${y(rate).toFixed(2)}`)
    .join(" ");
  const chosen = rates[selected];
  return (
    <div className="savings-line">
      <div className="savings-line-plot">
        <span className="savings-line-rule" style={{ top: `${y(0)}%` }}>
          <span>0%</span>
        </span>
        <span
          className="savings-line-rule is-dashed"
          style={{ top: `${y(high)}%` }}
        >
          <span>{high}%</span>
        </span>
        <span
          className="savings-line-average"
          style={{ top: `${y(average)}%` }}
        />
        <svg
          viewBox="0 0 1100 100"
          preserveAspectRatio="none"
          role="img"
          aria-label={label}
        >
          {rates.length > 1 ? (
            <>
              <path
                d={`${line} L${x(rates.length - 1) * 11} ${y(0)} L0 ${y(0)} Z`}
                fill="var(--accent)"
                opacity="0.12"
              />
              <path
                d={line}
                fill="none"
                stroke="var(--brand)"
                strokeWidth="2"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </>
          ) : null}
        </svg>
        {rates.map((rate, i) => (
          <button
            key={i}
            type="button"
            className={`savings-line-dot ${i === selected ? "is-on" : ""} ${rate < 0 ? "is-loss" : ""}`}
            style={{ left: `${x(i)}%`, top: `${y(rate)}%` }}
            aria-pressed={i === selected}
            aria-label={describe(i)}
            onClick={() => onSelect(i)}
          >
            <span />
          </button>
        ))}
        {chosen !== undefined ? (
          <span
            className="savings-line-tip"
            aria-hidden
            style={{
              left: `${x(selected)}%`,
              top: `${y(chosen)}%`,
              transform: `translate(${selected < 2 ? "-10%" : selected > months.length - 3 ? "-90%" : "-50%"}, -140%)`,
            }}
          >
            {months[selected]} {Math.round(chosen)}%
          </span>
        ) : null}
      </div>
      <MonthLetters months={months} selected={selected} />
    </div>
  );
}

/**
 * A month as a calendar: darker accent means more was spent that day.
 * Shades follow each day's rank among the month's spending days, so one
 * large payment does not wash out the rest.
 */
export function DayHeatmap({
  weekdays,
  firstWeekday,
  values,
  lastDay,
  selected,
  onSelect,
  describe,
}: {
  /** Narrow weekday names, starting with the week's first day. */
  weekdays: string[];
  /** Columns before day 1. */
  firstWeekday: number;
  /** Spending on each day of the month. */
  values: number[];
  /** Days after this have not happened yet. */
  lastDay: number;
  selected: number;
  onSelect: (index: number) => void;
  describe: (index: number) => string;
}) {
  const spent = values
    .slice(0, lastDay)
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  const cut = (share: number) =>
    spent[Math.min(spent.length - 1, Math.floor(share * spent.length))] ?? 0;
  const cuts = [cut(0.2), cut(0.4), cut(0.6), cut(0.8)];
  const level = (value: number) =>
    value <= 0 ? -1 : cuts.filter((c) => value > c).length;
  return (
    <div className="heatmap">
      {weekdays.map((day, i) => (
        <span key={`w${i}`} className="heatmap-weekday" aria-hidden>
          {day}
        </span>
      ))}
      {Array.from({ length: firstWeekday }, (_, i) => (
        <span key={`b${i}`} aria-hidden />
      ))}
      {values.map((value, i) => {
        const future = i >= lastDay;
        const shade = level(value);
        return (
          <button
            key={i}
            type="button"
            className={`heatmap-day is-level-${future ? "future" : shade}`}
            disabled={future}
            aria-pressed={i === selected}
            aria-label={describe(i)}
            onClick={() => onSelect(i)}
          >
            {i + 1}
          </button>
        );
      })}
    </div>
  );
}

/** The five heat shades, lightest first, for a legend. */
export function HeatLegend({ less, more }: { less: string; more: string }) {
  return (
    <span className="heat-legend" aria-hidden>
      {less}
      {[0, 1, 2, 3, 4].map((level) => (
        <i key={level} className={`is-level-${level}`} />
      ))}
      {more}
    </span>
  );
}

/** A small line of a year's values for a figure tile. */
export function Spark({
  values,
  color = "var(--brand)",
}: {
  values: number[];
  color?: string;
}) {
  if (values.length < 2) return null;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const d = values
    .map(
      (value, i) =>
        `${i ? "L" : "M"}${((i / (values.length - 1)) * 140).toFixed(1)} ${(26 - ((value - low) / span) * 22).toFixed(1)}`,
    )
    .join(" ");
  return (
    <svg
      className="spark"
      viewBox="0 0 140 30"
      preserveAspectRatio="none"
      aria-hidden
    >
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function niceMax(value: number) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value) ?? 10;
  return step * power;
}
