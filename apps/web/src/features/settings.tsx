import { create } from "@bufbuild/protobuf";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  type Settings,
  SettingsSchema,
  type UserPreferences,
  UserPreferencesSchema,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  defaultHouseholdScheme,
  defaultScheme,
} from "../../../../packages/domain/src/appearance.ts";
import { useAccounts } from "../shared/accounts.tsx";
import {
  saveMessage,
  usePreferences,
  useRefresh,
  useSettings,
} from "../shared/api.ts";
import { dateFormats, formatDate } from "../shared/dates.ts";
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
  Switch,
} from "../ui/components.tsx";
import { Icon, type SymbolName } from "../ui/icons.tsx";
import { useToast } from "../ui/overlays.tsx";
import { SchemePicker } from "./appearance.tsx";
import { AccountButton } from "./shell.tsx";

/**
 * Your own settings, then this account's, both saved as they change. Then
 * everything that is set up once and rarely visited.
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
  const preferences = usePreferences();
  const accountName =
    current.kind === "household" ? current.name : t("personalAccount");
  return (
    <Page id="page-settings" title={t("settings")} toolbar={<AccountButton />}>
      {preferences.error ? (
        <ErrorNotice
          error={preferences.error}
          onRetry={() => void preferences.refetch()}
        />
      ) : preferences.isPending ? (
        <SkeletonList rows={3} tiles={false} label={t("loading")} />
      ) : (
        <PersonalSettings preferences={preferences.data} />
      )}
      {query.error ? (
        <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <SkeletonList rows={4} tiles={false} label={t("loading")} />
      ) : (
        <AccountSettings
          key={query.data.version}
          settings={query.data}
          name={accountName}
          shared={current.kind === "household"}
        />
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

/** Only for the signed-in person, the same in every account they open. */
function PersonalSettings({ preferences }: { preferences: UserPreferences }) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const toast = useToast();
  const [error, setError] = useState<unknown>();
  const save = async (change: Partial<UserPreferences>) => {
    setError(undefined);
    try {
      const saved = await saveMessage(
        "preferences",
        UserPreferencesSchema,
        create(UserPreferencesSchema, { ...preferences, ...change }),
        "PATCH",
      );
      client.setQueryData(["preferences"], saved);
      if (change.language) await i18n.changeLanguage(change.language);
      toast.show(t("saved"));
    } catch (e) {
      setError(e);
    }
  };
  const sample = "2026-03-14";
  return (
    <>
      {error ? <ErrorNotice error={error} /> : null}
      <Section
        title={t("yourSettings")}
        id="settings-section-personal"
        footer={t("yourColorsHelp")}
      >
        <Segmented
          id="settings-theme"
          label={t("appearance")}
          value={preferences.theme || "system"}
          onChange={(theme) => void save({ theme })}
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
        <SchemePicker
          id="settings-scheme"
          value={preferences.colorScheme}
          fallback={defaultScheme}
          onChange={(colorScheme) => void save({ colorScheme })}
        />
        <List>
          <FieldRow label={t("useAccountColors")}>
            <Switch
              id="settings-account-colors"
              label={t("useAccountColors")}
              checked={!preferences.sameColorsEverywhere}
              onChange={(on) => void save({ sameColorsEverywhere: !on })}
            />
          </FieldRow>
          <FieldRow label={t("language")}>
            <Select
              id="language"
              label={t("language")}
              value={preferences.language || i18n.language}
              onChange={(language) => void save({ language })}
              options={[
                { value: "en", label: "English" },
                { value: "es", label: "Español" },
                { value: "pt-BR", label: "Português (Brasil)" },
              ]}
            />
          </FieldRow>
          <FieldRow label={t("dateFormat")}>
            <Select
              id="dateFormat"
              label={t("dateFormat")}
              value={preferences.dateFormat}
              onChange={(dateFormat) => void save({ dateFormat })}
              options={dateFormats.map((pattern) => ({
                value: pattern,
                label: pattern
                  ? formatDate(sample, pattern, i18n.language)
                  : `${t("followLanguage")} (${formatDate(sample, "", i18n.language)})`,
              }))}
            />
          </FieldRow>
        </List>
      </Section>
    </>
  );
}

/** Shared by everyone in the account: money, time and import defaults. */
function AccountSettings({
  settings,
  name,
  shared,
}: {
  settings: Settings;
  name: string;
  shared: boolean;
}) {
  const { t, i18n } = useTranslation();
  const refresh = useRefresh("settings");
  const toast = useToast();
  const [error, setError] = useState<unknown>();
  const save = async (change: Partial<Settings>) => {
    setError(undefined);
    try {
      await saveMessage(
        "settings",
        SettingsSchema,
        create(SettingsSchema, { ...settings, ...change }),
        "PATCH",
      );
      refresh();
      toast.show(t("saved"));
    } catch (e) {
      setError(e);
    }
  };
  const example = (locale: string) =>
    new Intl.NumberFormat(locale || i18n.language, {
      style: "currency",
      currency: settings.defaultCurrency,
    }).format(1234.5);
  return (
    <>
      {error ? <ErrorNotice error={error} /> : null}
      <Section
        title={t("accountSettingsTitle", { name })}
        id="settings-section-account"
        footer={t(shared ? "accountSettingsSharedHelp" : "accountSettingsHelp")}
      >
        <List>
          <FieldRow label={t("defaultCurrency")}>
            <Select
              id="defaultCurrency"
              label={t("defaultCurrency")}
              value={settings.defaultCurrency}
              onChange={(defaultCurrency) => void save({ defaultCurrency })}
              options={currencies}
            />
          </FieldRow>
          <FieldRow label={t("numberFormat")}>
            <Select
              id="locale"
              label={t("numberFormat")}
              value={settings.locale}
              onChange={(locale) => void save({ locale })}
              options={[
                "",
                "en-US",
                "en-GB",
                "es-ES",
                "pt-BR",
                "pt-PT",
                "de-DE",
                "fr-FR",
              ].map((locale) => ({
                value: locale,
                label: locale
                  ? `${new Intl.DisplayNames([i18n.language], { type: "region" }).of(locale.split("-")[1] ?? "") ?? locale} · ${example(locale)}`
                  : `${t("followLanguage")} · ${example("")}`,
              }))}
            />
          </FieldRow>
          <FieldRow label={t("timezone")}>
            <Select
              id="timezone"
              label={t("timezone")}
              value={settings.timezone}
              onChange={(timezone) => void save({ timezone })}
              options={["UTC", ...Intl.supportedValuesOf("timeZone")].map(
                (value) => ({ value, label: value.replaceAll("_", " ") }),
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
      {shared ? (
        <Section
          title={t("accountColors")}
          id="settings-section-account-colors"
          footer={t("accountColorsHelp")}
        >
          <SchemePicker
            id="settings-account-scheme"
            value={settings.colorScheme}
            fallback={defaultHouseholdScheme}
            onChange={(colorScheme) => void save({ colorScheme })}
          />
        </Section>
      ) : null}
      <Section title={t("importDefaults")} footer={t("importDefaultsHelp")}>
        <List>
          <FieldRow label={t("importDateFormat")}>
            <Select
              id="importDateFormat"
              label={t("importDateFormat")}
              value={settings.importDateFormat || "yyyy-MM-dd"}
              onChange={(importDateFormat) => void save({ importDateFormat })}
              options={["yyyy-MM-dd", "dd/MM/yyyy", "MM/dd/yyyy"].map(
                (value) => ({ value, label: value }),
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
