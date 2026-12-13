import type { ReactNode } from "react";

export interface PageTitleProps {
  title: string;
  subtitle?: string;
  /** Period picker or other view controls, shown beside the actions. */
  controls?: ReactNode;
  actions?: ReactNode;
}

/** One page header: title, one-line description, then controls and actions. */
export function PageTitle({
  title,
  subtitle,
  controls,
  actions,
}: PageTitleProps) {
  return (
    <section className="finance-page-head">
      <div className="finance-page-head-text">
        <h1>{title}</h1>
        {subtitle && <p className="finance-page-description">{subtitle}</p>}
      </div>
      {(controls || actions) && (
        <div className="page-title-actions">
          {controls}
          {actions}
        </div>
      )}
    </section>
  );
}
