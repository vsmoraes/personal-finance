import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";

function SectionTabs({ id, items }: { id: string; items: [string, string][] }) {
  const { t } = useTranslation();
  const location = useLocation();
  return (
    <nav className="finance-section-tabs" id={id} aria-label={t("sections")}>
      {items.map(([path, label]) => (
        <Link
          key={path}
          id={`${id}-${path.slice(1)}`}
          to={path}
          className={location.pathname === path ? "active" : ""}
          aria-current={location.pathname === path ? "page" : undefined}
        >
          {t(label)}
        </Link>
      ))}
    </nav>
  );
}

/** Secondary navigation shared by every page that lives under Settings. */
export function SettingsTabs() {
  return (
    <SectionTabs
      id="settings-tabs"
      items={[
        ["/settings", "preferences"],
        ["/categories", "categoriesTitle"],
        ["/recurring-commitments", "recurring-commitments"],
        ["/categorization-rules", "categorization-rules"],
        ["/scenarios", "scenarios"],
        ["/connections", "connectedApps"],
        ["/accounts", "accountsTitle"],
      ]}
    />
  );
}

/** Secondary navigation shared by the report pages. */
export function ReportTabs() {
  return (
    <SectionTabs
      id="report-tabs"
      items={[
        ["/reports", "yearReport"],
        ["/category-report", "reportByCategory"],
      ]}
    />
  );
}
