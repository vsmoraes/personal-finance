import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import { Icon } from "../ui/icons.tsx";

/** A calendar month (1–12), a whole year (month 0) or all time (year 0). */
export type Period = { year: number; month: number };
export const allTime: Period = { year: 0, month: 0 };

export function currentPeriod(timezone = "UTC"): Period {
  const [year = "1970", month = "01"] = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .split("-");
  return { year: Number(year), month: Number(month) };
}

export function parsePeriod(value: string | null): Period | undefined {
  if (value === "all") return allTime;
  const match = /^(\d{4})(?:-(\d{2}))?$/.exec(value ?? "");
  if (!match) return undefined;
  const month = Number(match[2] ?? 0);
  return month >= 0 && month <= 12
    ? { year: Number(match[1]), month }
    : undefined;
}

export function periodKey({ year, month }: Period): string {
  if (!year) return "all";
  return month ? `${year}-${String(month).padStart(2, "0")}` : String(year);
}

/** Inclusive ISO date range covered by the period. */
export function periodRange({ year, month }: Period): {
  startDate: string;
  endDate: string;
} {
  if (!year) return { startDate: "", endDate: "" };
  if (!month) return { startDate: `${year}-01-01`, endDate: `${year}-12-31` };
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const key = `${year}-${String(month).padStart(2, "0")}`;
  return { startDate: `${key}-01`, endDate: `${key}-${last}` };
}

export function shiftPeriod(period: Period, step: number): Period {
  if (!period.month) return { year: period.year + step, month: 0 };
  const index = period.year * 12 + period.month - 1 + step;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function periodLabel(
  period: Period,
  locale: string,
  allLabel = "",
): string {
  if (!period.year) return allLabel;
  if (!period.month) return String(period.year);
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(period.year, period.month - 1, 15)));
}

export function monthName(
  key: string,
  locale: string,
  width: "short" | "long" = "short",
): string {
  return new Intl.DateTimeFormat(locale, {
    month: width,
    timeZone: "UTC",
  }).format(new Date(`${key}-15T12:00:00Z`));
}

/** The selected period lives in the URL so links, reloads and Back keep it. */
export function usePeriod(fallback: Period) {
  const [params, setParams] = useSearchParams();
  const period = parsePeriod(params.get("period")) ?? fallback;
  const setPeriod = (next: Period) =>
    setParams(
      (old) => {
        const updated = new URLSearchParams(old);
        updated.set("period", periodKey(next));
        return updated;
      },
      { replace: true },
    );
  return [period, setPeriod] as const;
}

/** ‹ December 2026 › — steps through months or years. */
export function PeriodStepper({
  id,
  period,
  onChange,
}: {
  id?: string;
  period: Period;
  onChange: (period: Period) => void;
}) {
  const { t, i18n } = useTranslation();
  if (!period.year)
    return (
      <span className="capsule-button" {...(id ? { id } : {})}>
        {t("allTime")}
      </span>
    );
  return (
    <div
      className="stepper"
      style={{ height: 44, borderRadius: 22, alignItems: "center" }}
      {...(id ? { id } : {})}
    >
      <button
        type="button"
        aria-label={t("previousPeriod")}
        onClick={() => onChange(shiftPeriod(period, -1))}
        style={{ width: 40, height: 44 }}
      >
        <Icon name="chevronLeft" size={18} weight={2.4} />
      </button>
      <span
        className="t-subhead"
        aria-live="polite"
        style={{
          width: "auto",
          background: "none",
          margin: 0,
          fontWeight: 600,
          whiteSpace: "nowrap",
        }}
      >
        {periodLabel(period, i18n.language)}
      </span>
      <button
        type="button"
        aria-label={t("nextPeriod")}
        onClick={() => onChange(shiftPeriod(period, 1))}
        style={{ width: 40, height: 44 }}
      >
        <Icon name="chevronRight" size={18} weight={2.4} />
      </button>
    </div>
  );
}

/** The months around a period, newest first, for a title menu. */
export function nearbyMonths(around: Period, count = 6): Period[] {
  const base = around.month ? around : { ...around, month: 12 };
  return Array.from({ length: count }, (_, index) =>
    shiftPeriod(base, 1 - index),
  );
}
