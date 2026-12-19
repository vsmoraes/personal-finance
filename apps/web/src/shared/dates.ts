import { useTranslation } from "react-i18next";

import { usePreferences } from "./api.ts";

function localDay(offset: number): string {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, "0"),
    String(day.getDate()).padStart(2, "0"),
  ].join("-");
}

/** "Today", "Yesterday", or a short weekday and date such as "Mon, 8 Dec". */
export function formatDayHeading(
  iso: string,
  locale: string,
  t: (key: string) => string,
): string {
  if (iso === localDay(0)) return t("today");
  if (iso === localDay(-1)) return t("yesterday");
  const instant = new Date(`${iso}T12:00:00Z`);
  const sameYear = iso.slice(0, 4) === localDay(0).slice(0, 4);
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(instant);
}

/** Date patterns a person can pick; empty follows their language. */
export const dateFormats = [
  "",
  "dd/MM/yyyy",
  "MM/dd/yyyy",
  "yyyy-MM-dd",
  "d MMM yyyy",
] as const;

/** Writes YYYY-MM-DD in a chosen pattern, or the language's own medium date. */
export function formatDate(
  iso: string,
  pattern: string,
  locale: string,
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [year = "", month = "", day = ""] = iso.split("-");
  const instant = new Date(`${iso}T12:00:00Z`);
  switch (pattern) {
    case "dd/MM/yyyy":
      return `${day}/${month}/${year}`;
    case "MM/dd/yyyy":
      return `${month}/${day}/${year}`;
    case "yyyy-MM-dd":
      return iso;
    case "d MMM yyyy":
      return `${Number(day)} ${new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(instant)} ${year}`;
    default:
      return new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(instant);
  }
}

/** Dates as this person chose to see them, in every account. */
export function useDates() {
  const { i18n } = useTranslation();
  const pattern = usePreferences().data?.dateFormat ?? "";
  return {
    pattern,
    long: (iso: string) => formatDate(iso, pattern, i18n.language),
  };
}
