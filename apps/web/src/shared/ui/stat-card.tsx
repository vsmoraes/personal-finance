import type { ReactNode } from "react";

/** One stat card for every page: label, value, optional caption or progress. */
export function StatCard({
  id,
  label,
  value,
  caption,
  tone = "neutral",
  children,
}: {
  id?: string;
  label: string;
  value: ReactNode;
  caption?: ReactNode;
  tone?: "neutral" | "income" | "expense" | "positive" | "negative";
  children?: ReactNode;
}) {
  return (
    <section className={`finance-stat-card is-${tone}`} id={id}>
      <span className="finance-stat-card-label">{label}</span>
      <strong className="finance-stat-card-value">{value}</strong>
      {children}
      {caption && <span className="finance-stat-card-caption">{caption}</span>}
    </section>
  );
}
