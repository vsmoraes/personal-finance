import { create } from "@bufbuild/protobuf";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, Route, Routes, useLocation } from "react-router";

import {
  type Settings,
  SettingsSchema,
  type Transaction,
} from "../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { AccountsPage } from "./features/accounts.tsx";
import { Budgets } from "./features/budgets.tsx";
import { Configuration } from "./features/configuration.tsx";
import { Connections } from "./features/connections.tsx";
import { Imports } from "./features/imports.tsx";
import { PlanPage } from "./features/plan.tsx";
import { CategoryReport, ReportsPage } from "./features/reports.tsx";
import { SettingsPage } from "./features/settings.tsx";
import {
  type EntryApi,
  EntryContext,
  Sidebar,
  TabBar,
} from "./features/shell.tsx";
import { Summary } from "./features/summary.tsx";
import { TransactionDetail } from "./features/transaction-detail.tsx";
import {
  type EntryPreset,
  takeDraft,
  TransactionSheet,
} from "./features/transaction-sheet.tsx";
import { Transactions } from "./features/transactions.tsx";
import { AccountProvider, useAccounts } from "./shared/accounts.tsx";
import {
  saveMessage,
  usePreferences,
  useRefresh,
  useSettings,
} from "./shared/api.ts";
import {
  type AuthUser,
  currentSession,
  LoginPage,
  safeNext,
} from "./shared/auth.tsx";
import { ErrorNotice, NotFound } from "./shared/ui.tsx";
import { SkeletonScreen } from "./ui/components.tsx";
import { applyScheme, effectiveScheme } from "./ui/scheme.ts";

export function App() {
  const session = useQuery({
    queryKey: ["session"],
    queryFn: currentSession,
    retry: false,
  });
  if (session.isPending) return <SkeletonScreen />;
  if (session.isError) return <LoginPage />;
  // Already signed in on /login (for example on the way to an OAuth consent page).
  if (window.location.pathname === "/login") {
    window.location.replace(safeNext());
    return <SkeletonScreen />;
  }
  // Every screen below works in one account; switching remounts them all.
  return (
    <AccountProvider>
      {(account) => (
        <AuthenticatedApp key={account.id} user={session.data.user} />
      )}
    </AccountProvider>
  );
}

/** Follows the device's light or dark setting until Settings says otherwise. */
function useSystemDark() {
  const [dark, setDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return dark;
}

/** On first use, replace the seeded UTC timezone with the browser's own. */
function useDetectedTimezone(settings: Settings | undefined) {
  const refresh = useRefresh("settings");
  const attempted = useRef(false);
  useEffect(() => {
    if (!settings || attempted.current) return;
    attempted.current = true;
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (
      settings.version !== 1 ||
      settings.timezone !== "UTC" ||
      !detected ||
      detected === "UTC"
    )
      return;
    void saveMessage(
      "settings",
      SettingsSchema,
      create(SettingsSchema, { ...settings, timezone: detected }),
      "PATCH",
    )
      .then(refresh)
      .catch(() => undefined);
  }, [settings, refresh]);
}

/** Light, dark or the device's choice, from the person's own preferences. */
export function isDark(theme: string | undefined, systemDark: boolean) {
  return theme === "dark" || ((!theme || theme === "system") && systemDark);
}

function AuthenticatedApp({ user }: { user: AuthUser }) {
  const { t, i18n } = useTranslation();
  const settings = useSettings();
  const preferences = usePreferences();
  const systemDark = useSystemDark();
  useDetectedTimezone(settings.data);
  useEffect(() => {
    const language = preferences.data?.language;
    if (language && language !== i18n.language)
      void i18n.changeLanguage(language);
    document.documentElement.lang = i18n.language;
    document.title = t("appName");
  }, [preferences.data?.language, i18n, i18n.language, t]);
  const dark = isDark(preferences.data?.theme, systemDark);
  const { current } = useAccounts();
  const scheme = effectiveScheme({
    personal: preferences.data?.colorScheme ?? "",
    account: settings.data?.colorScheme ?? "",
    accountKind: current.kind,
    sameEverywhere: preferences.data?.sameColorsEverywhere ?? false,
  });
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    applyScheme(scheme, dark);
    return () => document.documentElement.classList.remove("dark");
  }, [dark, scheme]);
  if (settings.isPending) return <SkeletonScreen label={t("loading")} />;
  if (settings.error)
    return (
      <main className="page">
        <ErrorNotice
          error={settings.error}
          onRetry={() => void settings.refetch()}
        />
      </main>
    );
  return <Workspace user={user} />;
}

function Workspace({ user }: { user: AuthUser }) {
  const location = useLocation();
  // An entry carried over from another account opens again after the switch.
  const [entry, setEntry] = useState<{
    open: boolean;
    preset?: EntryPreset;
  }>(() => {
    const draft = takeDraft();
    return draft ? { open: true, preset: { draft } } : { open: false };
  });
  const [detail, setDetail] = useState<Transaction>();
  const api = useMemo<EntryApi>(
    () => ({
      user,
      // A saved transaction opens read-only; a new one opens the add sheet.
      openTransaction: (transaction, preset) => {
        if (transaction) setDetail(transaction);
        else setEntry({ open: true, ...(preset ? { preset } : {}) });
      },
    }),
    [user],
  );
  // Each screen starts at its top.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);
  return (
    <EntryContext.Provider value={api}>
      <Routes>
        <Route path="/" element={<Summary />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/budgets" element={<Budgets />} />
        <Route path="/plan" element={<PlanPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route
          path="/monthly"
          element={<Navigate replace to={`/reports${location.search}`} />}
        />
        <Route
          path="/forecast"
          element={<Navigate replace to={`/plan${location.search}`} />}
        />
        <Route path="/category-report" element={<CategoryReport />} />
        {(
          [
            "categories",
            "recurring-commitments",
            "categorization-rules",
            "scenarios",
          ] as const
        ).map((resource) => (
          <Route
            key={resource}
            path={`/${resource}`}
            element={<Configuration resource={resource} />}
          />
        ))}
        <Route path="/imports" element={<Imports />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/connections" element={<Connections />} />
        <Route path="/accounts" element={<AccountsPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <TabBar />
      <Sidebar />
      <TransactionSheet
        open={entry.open}
        preset={entry.preset}
        onClose={() => setEntry({ open: false })}
      />
      <TransactionDetail
        transaction={detail}
        onClose={() => setDetail(undefined)}
        onOpen={setDetail}
      />
    </EntryContext.Provider>
  );
}
