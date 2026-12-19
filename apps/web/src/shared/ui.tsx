import { useTranslation } from "react-i18next";

import { Button, ButtonLink, Card, Page } from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";

/** What went wrong, in words, and what to do about it. */
export function ErrorNotice({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  const code =
    error instanceof Error && "code" in error && typeof error.code === "string"
      ? error.code
      : "INVALID_INPUT";
  return (
    <div className="card notice" role="alert">
      <Icon name="warning" size={24} />
      <div className="row-main">
        <p className="t-headline">
          {t(`errors.${code}`, { defaultValue: t("errors.INVALID_INPUT") })}
        </p>
        {onRetry ? (
          <Button
            variant="tinted"
            size="small"
            onClick={onRetry}
            style={{ marginTop: 12 }}
          >
            {t("retry")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function Loading() {
  const { t } = useTranslation();
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden />
      {t("loading")}
    </div>
  );
}

export function Retry({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <div style={{ display: "grid", justifyItems: "center", padding: 16 }}>
      <Button variant="tinted" onClick={onClick}>
        {t("retry")}
      </Button>
    </div>
  );
}

export function NotFound() {
  const { t } = useTranslation();
  return (
    <Page title={t("notFoundTitle")}>
      <Card>
        <p className="t-body secondary">{t("notFoundDescription")}</p>
        <ButtonLink
          id="not-found-home"
          variant="tinted"
          to="/"
          style={{ marginTop: 16 }}
        >
          {t("backToOverview")}
        </ButtonLink>
      </Card>
    </Page>
  );
}
