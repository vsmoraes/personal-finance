import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { EmptyState } from "./empty-state.tsx";
import { PageTitle } from "./page-title.tsx";

export function NotFound() {
  const { t } = useTranslation();
  return (
    <>
      <PageTitle title={t("notFoundTitle")} />
      <div className="finance-surface">
        <EmptyState
          title={t("notFoundTitle")}
          description={t("notFoundDescription")}
          action={
            <Link id="not-found-home" className="finance-text-link" to="/">
              {t("backToOverview")}
            </Link>
          }
        />
      </div>
    </>
  );
}
