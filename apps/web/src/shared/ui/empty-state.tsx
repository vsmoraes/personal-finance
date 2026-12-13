import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Says what the list is for and offers its first action. */
export function EmptyState({
  title,
  description,
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="finance-empty-state" role="status">
      <strong>{title ?? t("empty")}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
