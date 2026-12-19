import { create } from "@bufbuild/protobuf";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  type Settings,
  SettingsSchema,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { useAccounts } from "../shared/accounts.tsx";
import { saveMessage, useRefresh, useSettings } from "../shared/api.ts";
import { currencies, FieldRow } from "../shared/forms.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import {
  List,
  Page,
  Row,
  Section,
  Segmented,
  Select,
  SkeletonList,
} from "../ui/components.tsx";
import { Icon, type SymbolName } from "../ui/icons.tsx";
import { useToast } from "../ui/overlays.tsx";
import { AccountButton } from "./shell.tsx";

/**
 * Preferences that apply at once, then everything that is set up once and
 * rarely visited: categories, rules, repeating costs, what-ifs, import.
 */
export function SettingsPage() {
  const { t } = useTranslation();
  const query = useSettings();
  const { current } = useAccounts();
  const link = (
    id: string,
    to: string,
    icon: SymbolName,
    label: string,
    detail?: string,
  ) => (
    <Row
      id={`settings-link-${id}`}
      to={to}
      leading={
        <span className="tile is-neutral" aria-hidden>
          <Icon name={icon} size={18} weight={2} />
        </span>
      }
      title={label}
      {...(detail ? { value: detail } : {})}
      chevron
    />
  );
  return (
    <Page id="page-settings" title={t("settings")} toolbar={<AccountButton />}>
      {query.error ? (
        <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <SkeletonList rows={4} tiles={false} label={t("loading")} />
      ) : (
        <Preferences key={query.data.version} settings={query.data} />
      )}
      <Section title={t("organize")} id="settings-section-organize">
        <List tiles>
          {link("categories", "/categories", "tag", t("categoriesTitle"))}
          {link(
            "rules",
            "/categorization-rules",
            "rules",
            t("categorization-rulesTitle"),
          )}
          {link(
            "recurring",
            "/recurring-commitments",
            "clock",
            t("recurring-commitmentsTitle"),
          )}
          {link("scenarios", "/scenarios", "whatIf", t("scenariosTitle"))}
        </List>
      </Section>
      <Section title={t("dataAndSharing")} id="settings-section-data">
        <List tiles>
          {link("imports", "/imports", "upload", t("imports"))}
          {link(
            "household",
            "/accounts",
            "person",
            t("household"),
            current.kind === "household" ? current.name : undefined,
          )}
          {link("connections", "/connections", "link", t("connectedApps"))}
        </List>
      </Section>
    </Page>
  );
}

function Preferences({ settings }: { settings: Settings }) {
  const { t, i18n } = useTranslation();
  const refresh = useRefresh("settings");
  const toast = useToast();
  const [error, setError] = useState<unknown>();
  // Each choice is saved as it is made; there is no Save button to forget.
  const save = async (change: Partial<Settings>) => {
    setError(undefined);
    try {
      await saveMessage(
        "settings",
        SettingsSchema,
        create(SettingsSchema, {
          ...settings,
          // A new account has no language saved yet; keep the one on screen.
          language: settings.language || i18n.language,
          ...change,
        }),
        "PATCH",
      );
      if (change.language) await i18n.changeLanguage(change.language);
      refresh();
      toast.show(t("saved"));
    } catch (e) {
      setError(e);
    }
  };
  // A custom theme from earlier versions shows as the mode it was based on.
  const theme =
    settings.theme === "custom"
      ? settings.customMode || "light"
      : settings.theme === "purple"
        ? "light"
        : settings.theme || "system";
  return (
    <>
      {error ? <ErrorNotice error={error} /> : null}
      <Section title={t("appearance")} id="settings-section-appearance">
        <Segmented
          id="settings-theme"
          label={t("appearance")}
          value={theme}
          onChange={(value) => void save({ theme: value })}
          options={[
            {
              value: "system",
              label: t("system"),
              id: "settings-theme-system",
            },
            { value: "light", label: t("light"), id: "settings-theme-light" },
            { value: "dark", label: t("dark"), id: "settings-theme-dark" },
          ]}
        />
      </Section>
      <Section
        title={t("preferences")}
        id="settings-section-general"
        footer={t("currencySettingsHelp")}
      >
        <List>
          <FieldRow label={t("language")}>
            <Select
              id="language"
              label={t("language")}
              value={settings.language || i18n.language}
              onChange={(language) => void save({ language })}
              options={[
                { value: "en", label: "English" },
                { value: "es", label: "Español" },
                { value: "pt-BR", label: "Português (Brasil)" },
              ]}
            />
          </FieldRow>
          <FieldRow label={t("defaultCurrency")}>
            <Select
              id="defaultCurrency"
              label={t("defaultCurrency")}
              value={settings.defaultCurrency}
              onChange={(defaultCurrency) => void save({ defaultCurrency })}
              options={currencies}
            />
          </FieldRow>
          <FieldRow label={t("timezone")}>
            <Select
              id="timezone"
              label={t("timezone")}
              value={settings.timezone}
              onChange={(timezone) => void save({ timezone })}
              options={["UTC", ...Intl.supportedValuesOf("timeZone")].map(
                (value) => ({
                  value,
                  label: value.replaceAll("_", " "),
                }),
              )}
            />
          </FieldRow>
          <FieldRow label={t("firstDayOfWeek")}>
            <Select
              id="firstDayOfWeek"
              label={t("firstDayOfWeek")}
              value={String(settings.firstDayOfWeek)}
              onChange={(value) => void save({ firstDayOfWeek: Number(value) })}
              options={[1, 0, 6].map((day) => ({
                value: String(day),
                label: new Intl.DateTimeFormat(i18n.language, {
                  weekday: "long",
                  timeZone: "UTC",
                }).format(new Date(Date.UTC(2023, 0, 1 + day))),
              }))}
            />
          </FieldRow>
        </List>
      </Section>
      <Section title={t("importDefaults")} footer={t("importDefaultsHelp")}>
        <List>
          <FieldRow label={t("dateFormat")}>
            <Select
              id="importDateFormat"
              label={t("dateFormat")}
              value={settings.importDateFormat || "yyyy-MM-dd"}
              onChange={(importDateFormat) => void save({ importDateFormat })}
              options={["yyyy-MM-dd", "dd/MM/yyyy", "MM/dd/yyyy"].map(
                (value) => ({
                  value,
                  label: value,
                }),
              )}
            />
          </FieldRow>
          <FieldRow label={t("decimalSeparator")}>
            <Select
              id="importDecimalSeparator"
              label={t("decimalSeparator")}
              value={settings.importDecimalSeparator || "."}
              onChange={(importDecimalSeparator) =>
                void save({ importDecimalSeparator })
              }
              options={[
                { value: ".", label: t("decimalDot") },
                { value: ",", label: t("decimalComma") },
              ]}
            />
          </FieldRow>
        </List>
      </Section>
    </>
  );
}
