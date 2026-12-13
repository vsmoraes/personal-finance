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
