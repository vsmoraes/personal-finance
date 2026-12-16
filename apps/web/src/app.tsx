import {
  ApiOutlined,
  BarChartOutlined,
  DashboardOutlined,
  ExperimentOutlined,
  FilterOutlined,
  ImportOutlined,
  PlusOutlined,
  RetweetOutlined,
  SettingOutlined,
  SwapOutlined,
  TagsOutlined,
  TeamOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import { create } from "@bufbuild/protobuf";
import { useQuery } from "@tanstack/react-query";
import en from "antd/locale/en_US.js";
import es from "antd/locale/es_ES.js";
import pt from "antd/locale/pt_BR.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, Route, Routes, useLocation } from "react-router";

import {
  type Settings,
  SettingsSchema,
} from "../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { AccountsPage } from "./features/accounts.tsx";
import { Budgets } from "./features/budgets.tsx";
import { Configuration } from "./features/configuration.tsx";
import { Connections } from "./features/connections.tsx";
import { type EntryDraft, EntryDrawer } from "./features/entry-drawer.tsx";
import { Imports } from "./features/imports.tsx";
import { Overview } from "./features/overview.tsx";
import { CategoryReport, YearReport } from "./features/reports.tsx";
import { SettingsPage } from "./features/settings.tsx";
import { Transactions } from "./features/transactions.tsx";
import {
  AccountBadge,
  AccountProvider,
  AccountSwitcher,
} from "./shared/accounts.tsx";
import { saveMessage, useRefresh, useSettings } from "./shared/api.ts";
import {
  type AuthUser,
  currentSession,
  LoginPage,
  safeNext,
  SignOutButton,
  UserAvatar,
  UserPhoto,
} from "./shared/auth.tsx";
import {
  App as AntApp,
  Button,
  ConfigProvider,
  Drawer,
} from "./shared/design-system.tsx";
import {
  applyDesignSystemTheme,
  designSystemTheme,
} from "./shared/design-system.tsx";
import { ThemePreviewContext } from "./shared/theme-preview.ts";
import { ErrorNotice, Loading, NotFound, Retry } from "./shared/ui.tsx";

export function App() {
  const session = useQuery({
    queryKey: ["session"],
    queryFn: currentSession,
    retry: false,
  });
  if (session.isPending) return <Loading />;
  if (session.isError) return <LoginPage />;
  // Already signed in on /login (for example on the way to an OAuth consent page).
  if (window.location.pathname === "/login") {
    window.location.replace(safeNext());
    return <Loading />;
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

function AuthenticatedApp({ user }: { user: AuthUser }) {
  const { t, i18n } = useTranslation();
  const settingsQuery = useSettings();
  const [preview, setPreview] = useState<Partial<Settings>>();
  const settings = useMemo(
    () =>
      settingsQuery.data ? { ...settingsQuery.data, ...preview } : undefined,
    [settingsQuery.data, preview],
  );
  useDetectedTimezone(settingsQuery.data);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (settings?.language && settings.language !== i18n.language)
      void i18n.changeLanguage(settings.language);
    document.documentElement.lang = i18n.language;
    document.title = t("appName");
  }, [settings?.language, i18n, i18n.language, t]);
  const custom = settings?.theme === "custom";
  const dark =
    settings?.theme === "dark" ||
    (custom && settings?.customMode === "dark") ||
    (settings?.theme === "system" && systemDark);
  useEffect(() => {
    document.documentElement.classList.toggle("finance-dark-mode", dark);
    return () => document.documentElement.classList.remove("finance-dark-mode");
  }, [dark]);
  useEffect(() => {
    applyDesignSystemTheme(settings, dark);
  }, [settings, dark]);
  if (settingsQuery.isPending) return <Loading />;
  if (settingsQuery.error)
    return (
      <>
        <ErrorNotice error={settingsQuery.error} />
        <Retry
          onClick={() => {
            void settingsQuery.refetch();
          }}
        />
      </>
    );
  return (
    <ThemePreviewContext.Provider value={setPreview}>
      <ConfigProvider
        locale={
          i18n.language === "es"
            ? es.default
            : i18n.language === "pt-BR"
              ? pt.default
              : en.default
        }
        theme={designSystemTheme(settings, dark)}
        // Option lists here are short. Native scrolling lets the browser keep a
        // swipe or wheel inside an open list instead of scrolling the page.
        virtual={false}
      >
        <AntApp>
          <Workspace dark={dark} user={user} />
        </AntApp>
      </ConfigProvider>
    </ThemePreviewContext.Provider>
  );
}

const settingsPaths = [
  "/settings",
  "/accounts",
  "/categories",
  "/recurring-commitments",
  "/categorization-rules",
  "/scenarios",
  "/connections",
];
const reportPaths = ["/reports", "/category-report"];

function Workspace({ dark, user }: { dark: boolean; user: AuthUser }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const [draft, setDraft] = useState<EntryDraft>();
  useEffect(() => {
    const createTransaction = () => setDraft({ resource: "transactions" });
    window.addEventListener("finance:create-transaction", createTransaction);
    return () =>
      window.removeEventListener(
        "finance:create-transaction",
        createTransaction,
      );
  }, []);
  const isActive = (path: string) =>
    path === "/reports"
      ? reportPaths.includes(location.pathname)
      : path === "/settings"
        ? settingsPaths.includes(location.pathname)
        : location.pathname === path;
  const primary = [
    {
      path: "/",
      id: "overview",
      label: t("dashboard"),
      Icon: DashboardOutlined,
    },
    {
      path: "/transactions",
      id: "transactions",
      label: t("transactions"),
      Icon: SwapOutlined,
    },
    {
      path: "/budgets",
      id: "budgets",
      label: t("budgets"),
      Icon: WalletOutlined,
    },
    {
      path: "/reports",
      id: "reports",
      label: t("reports"),
      Icon: BarChartOutlined,
    },
    {
      path: "/imports",
      id: "imports",
      label: t("imports"),
      Icon: ImportOutlined,
    },
  ];
  const organise = [
    {
      path: "/categories",
      id: "categories",
      label: t("categoriesTitle"),
      Icon: TagsOutlined,
    },
    {
      path: "/recurring-commitments",
      id: "recurring-commitments",
      label: t("recurring-commitments"),
      Icon: RetweetOutlined,
    },
    {
      path: "/categorization-rules",
      id: "categorization-rules",
      label: t("categorization-rules"),
      Icon: FilterOutlined,
    },
    {
      path: "/scenarios",
      id: "scenarios",
      label: t("scenarios"),
      Icon: ExperimentOutlined,
    },
    {
      path: "/connections",
      id: "connections",
      label: t("connectedApps"),
      Icon: ApiOutlined,
    },
    {
      path: "/accounts",
      id: "accounts",
      label: t("accountsTitle"),
      Icon: TeamOutlined,
    },
    {
      path: "/settings",
      id: "settings",
      label: t("settings"),
      Icon: SettingOutlined,
    },
  ];
  const exact = (path: string) =>
    path === "/reports"
      ? reportPaths.includes(location.pathname)
      : location.pathname === path;
  const newTransaction = () => setDraft({ resource: "transactions" });
  const navLink = ({
    path,
    id,
    label,
    Icon,
  }: {
    path: string;
    id: string;
    label: string;
    Icon: typeof SettingOutlined;
  }) => (
    <Link
      id={`nav-link-${id}`}
      key={path}
      to={path}
      className={exact(path) ? "active" : ""}
      aria-current={exact(path) ? "page" : undefined}
    >
      <Icon aria-hidden />
      <span>{label}</span>
    </Link>
  );
  return (
    <div
      className={`finance-shell ${dark ? "finance-dark" : ""} ${location.pathname === "/" ? "finance-overview-shell" : ""}`}
    >
      {/* Wide screens: a frosted sidebar, like a Mac app's source list. */}
      <aside className="finance-sidebar finance-glass">
        <Link to="/" className="finance-brand">
          <i className="finance-brand-mark" aria-hidden />
          {t("appName")}
        </Link>
        <AccountSwitcher />
        <Button
          id="topbar-new-transaction"
          className="finance-sidebar-new"
          type="primary"
          icon={<PlusOutlined />}
          onClick={newTransaction}
          block
        >
          {t("newTransaction")}
        </Button>
        <nav className="finance-nav" aria-label={t("mainNavigation")}>
          {primary.map(navLink)}
          <span className="finance-nav-section">{t("organization")}</span>
          {organise.map(navLink)}
        </nav>
        <div className="finance-sidebar-account">
          <UserPhoto user={user} compact />
          <span className="finance-sidebar-name">{user.displayName}</span>
        </div>
      </aside>
      {/* Phones: a light header; the avatar opens everything else. */}
      <header className="finance-mobile-head">
        <Link to="/" className="finance-brand">
          <i className="finance-brand-mark" aria-hidden />
          {t("appName")}
        </Link>
        <AccountBadge />
        <button
          id="mobile-more-button"
          type="button"
          className="finance-mobile-avatar"
          aria-label={t("more")}
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen(true)}
        >
          <UserAvatar user={user} />
        </button>
      </header>
      <main
        id={`page-${location.pathname === "/" ? "overview" : location.pathname.slice(1)}`}
        className="finance-content"
      >
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/budgets" element={<Budgets />} />
          <Route path="/reports" element={<YearReport />} />
          <Route
            path="/monthly"
            element={<Navigate replace to={`/reports${location.search}`} />}
          />
          <Route
            path="/forecast"
            element={<Navigate replace to={`/reports${location.search}`} />}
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
      </main>
      <EntryDrawer draft={draft} onClose={() => setDraft(undefined)} />
      <nav
        className="finance-mobilebar finance-glass"
        aria-label={t("mainNavigation")}
      >
        {[primary[0]!, primary[1]!].map(({ path, id, label, Icon }) => (
          <Link
            id={`mobile-nav-${id}`}
            key={path}
            to={path}
            className={isActive(path) ? "active" : ""}
            aria-current={isActive(path) ? "page" : undefined}
          >
            <Icon aria-hidden />
            <span>{label}</span>
          </Link>
        ))}
        <Button
          id="mobile-new-transaction"
          className="finance-mobile-add"
          type="primary"
          shape="circle"
          icon={<PlusOutlined />}
          aria-label={t("newTransaction")}
          onClick={newTransaction}
        />
        {[primary[2]!, primary[3]!].map(({ path, id, label, Icon }) => (
          <Link
            id={`mobile-nav-${id}`}
            key={path}
            to={path}
            className={isActive(path) ? "active" : ""}
            aria-current={isActive(path) ? "page" : undefined}
          >
            <Icon aria-hidden />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
      <Drawer
        open={moreOpen}
        placement="bottom"
        height="auto"
        onClose={() => setMoreOpen(false)}
        title={t("more")}
        closeIcon={null}
        extra={
          <button
            type="button"
            className="finance-sheet-close"
            onClick={() => setMoreOpen(false)}
            aria-label={t("close")}
          >
            ×
          </button>
        }
        className="finance-sheet finance-more-sheet"
        rootClassName="finance-sheet-root"
        id="mobile-more-sheet"
      >
        <AccountSwitcher
          idPrefix="mobile-account-switch"
          onSwitch={() => setMoreOpen(false)}
        />
        <div className="finance-menu-grid">
          {[
            ["/imports", t("imports"), ImportOutlined],
            ["/category-report", t("categoryReport"), BarChartOutlined],
            ["/settings", t("settings"), SettingOutlined],
          ].map(([path, label, Icon]) => {
            const ItemIcon = Icon as typeof SettingOutlined;
            return (
              <Link
                id={`mobile-more-link-${String(path).slice(1)}`}
                key={String(path)}
                to={String(path)}
                onClick={() => setMoreOpen(false)}
              >
                <ItemIcon aria-hidden /> {String(label)}
              </Link>
            );
          })}
        </div>
        <div className="finance-section-label">{t("organization")}</div>
        <div className="finance-menu-grid">
          {[
            ["/categories", t("categoriesTitle")],
            ["/recurring-commitments", t("recurring-commitments")],
            ["/categorization-rules", t("categorization-rules")],
            ["/scenarios", t("scenarios")],
            ["/connections", t("connectedApps")],
            ["/accounts", t("accountsTitle")],
          ].map(([path, label]) => (
            <Link
              id={`mobile-more-link-${String(path).slice(1)}`}
              key={path}
              to={String(path)}
              onClick={() => setMoreOpen(false)}
            >
              {label}
            </Link>
          ))}
        </div>
        <div className="finance-more-account">
          <UserPhoto user={user} />
          <SignOutButton id="mobile-sign-out-button" />
        </div>
      </Drawer>
    </div>
  );
}
