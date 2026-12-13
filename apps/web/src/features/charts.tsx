import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { ReportRow } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { semanticColors, theme } from "../shared/design-system.tsx";
import { monthName } from "../shared/period.tsx";

/**
 * The overview metric is the year's net savings, so the trend is the running
 * total of each month's net savings. Keep this bigint-based until rendering so
 * normalising a high-value ledger does not lose precision.
 */
export function cumulativeSavings(rows: readonly ReportRow[]): bigint[] {
  let total = 0n;
  return rows.map((row) => {
    total += row.netSavings;
    return total;
  });
}

/** Compact axis labels such as "€1.2K", in the active language. */
function useAxisFormat(currency: string) {
  const { i18n } = useTranslation();
  const formatter = new Intl.NumberFormat(i18n.language, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  });
  // Report values are minor units; charts show major units.
  return (value: unknown) =>
    typeof value === "number" ? formatter.format(value / 100) : "";
}

function useChartTheme() {
  const { token } = theme.useToken();
  const dark = document.documentElement.dataset["dsTone"] === "dark";
  return { token, colors: semanticColors(dark) };
}

function ChartTooltip({ format }: { format: (value: unknown) => string }) {
  const { token } = theme.useToken();
  return (
    <Tooltip
      formatter={(value) => format(value)}
      cursor={{ fill: token.colorFillQuaternary }}
      contentStyle={{
        background: token.colorBgElevated,
        border: `1px solid ${token.colorBorderSecondary}`,
        borderRadius: 12,
        boxShadow: token.boxShadowSecondary,
        fontSize: 13,
      }}
      labelStyle={{ color: token.colorText, fontWeight: 600 }}
    />
  );
}

/** Running net savings across the year, with the selected month marked. */
export function TrendChart({
  rows,
  currency,
  selectedMonth,
}: {
  rows: readonly ReportRow[];
  currency: string;
  selectedMonth?: number;
}) {
  const { t, i18n } = useTranslation();
  const { token, colors } = useChartTheme();
  const format = useAxisFormat(currency);
  const values = cumulativeSavings(rows);
  const data = rows.map((row, index) => ({
    name: monthName(row.key, i18n.language),
    value: Number(values[index] ?? 0n),
  }));
  if (!data.length) return null;
  const selected = selectedMonth ? data[selectedMonth - 1]?.name : undefined;
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart
        data={data}
        accessibilityLayer
        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
      >
        <defs>
          <linearGradient id="finance-trend-area" x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0"
              stopColor={token.colorPrimary}
              stopOpacity={0.22}
            />
            <stop offset="1" stopColor={token.colorPrimary} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={colors.grid} vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fill: colors.axis, fontSize: 12 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tickFormatter={format}
          tick={{ fill: colors.axis, fontSize: 12 }}
          axisLine={false}
          tickLine={false}
          width={64}
        />
        {selected && (
          <ReferenceLine
            x={selected}
            stroke={token.colorPrimary}
            strokeDasharray="3 3"
          />
        )}
        <ChartTooltip format={format} />
        <Area
          isAnimationActive={false}
          type="monotone"
          dataKey="value"
          name={t("cumulativeNetSavings")}
          stroke={token.colorPrimary}
          strokeWidth={2}
          fill="url(#finance-trend-area)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Income and expenses by month; forecast months are drawn lighter. */
export function CashflowChart({
  rows,
  currency,
}: {
  rows: readonly ReportRow[];
  currency: string;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useChartTheme();
  const format = useAxisFormat(currency);
  const data = rows.map((row) => ({
    name: monthName(row.key, i18n.language),
    income: Number(row.income),
    expenses: Number(row.expenses),
    actual: row.actual,
  }));
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart
        data={data}
        accessibilityLayer
        barGap={2}
        barCategoryGap="28%"
        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
      >
        <CartesianGrid stroke={colors.grid} vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fill: colors.axis, fontSize: 12 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tickFormatter={format}
          tick={{ fill: colors.axis, fontSize: 12 }}
          axisLine={false}
          tickLine={false}
          width={64}
        />
        <ChartTooltip format={format} />
        <Legend
          iconType="circle"
          iconSize={8}
          itemSorter={(item) => (item.dataKey === "income" ? 0 : 1)}
        />
        <Bar
          isAnimationActive={false}
          dataKey="income"
          name={t("income")}
          fill={colors.income}
          radius={[4, 4, 0, 0]}
        >
          {data.map((row) => (
            <Cell
              key={row.name}
              fill={colors.income}
              fillOpacity={row.actual ? 1 : 0.4}
            />
          ))}
        </Bar>
        <Bar
          isAnimationActive={false}
          dataKey="expenses"
          name={t("expenses")}
          fill={colors.expense}
          radius={[4, 4, 0, 0]}
        >
          {data.map((row) => (
            <Cell
              key={row.name}
              fill={colors.expense}
              fillOpacity={row.actual ? 1 : 0.4}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Net savings by month, above or below zero. */
export function NetSavingsChart({
  rows,
  currency,
}: {
  rows: readonly ReportRow[];
  currency: string;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useChartTheme();
  const format = useAxisFormat(currency);
  const data = rows.map((row) => ({
    name: monthName(row.key, i18n.language),
    netSavings: Number(row.netSavings),
    actual: row.actual,
  }));
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart
        data={data}
        accessibilityLayer
        barCategoryGap="36%"
        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
      >
        <CartesianGrid stroke={colors.grid} vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fill: colors.axis, fontSize: 12 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tickFormatter={format}
          tick={{ fill: colors.axis, fontSize: 12 }}
          axisLine={false}
          tickLine={false}
          width={64}
        />
        <ReferenceLine y={0} stroke={colors.axis} strokeOpacity={0.4} />
        <ChartTooltip format={format} />
        <Bar
          isAnimationActive={false}
          dataKey="netSavings"
          name={t("netSavings")}
          radius={[4, 4, 4, 4]}
        >
          {data.map((row) => (
            <Cell
              key={row.name}
              fill={row.netSavings < 0 ? colors.over : colors.under}
              fillOpacity={row.actual ? 1 : 0.4}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
