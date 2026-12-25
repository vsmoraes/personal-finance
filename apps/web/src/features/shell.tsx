import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";

import { useAccountMenu, useAccounts } from "../shared/accounts.tsx";
import { UserAvatar, useSignOut } from "../shared/auth.tsx";
import {
  nearbyMonths,
  type Period,
  periodKey,
  periodLabel,
  shiftPeriod,
} from "../shared/period.tsx";
import { IconButton } from "../ui/components.tsx";
import { Icon, type SymbolName } from "../ui/icons.tsx";
import { Menu } from "../ui/overlays.tsx";
import { useToast } from "../ui/overlays.tsx";

export { type EntryApi, EntryContext, useEntry } from "./entry.ts";
import { SidebarAccounts } from "./account-stack.tsx";
import { useEntry } from "./entry.ts";

/**
 * The avatar at the top right of each main screen. It holds everything that
 * is not one of the four tabs: switching account, the household, settings,
 * connected apps and signing out.
 */
export function AccountButton() {
  const { t } = useTranslation();
  const { user } = useEntry();
  const { current, accounts } = useAccounts();
  const switching = useAccountMenu();
  const signOut = useSignOut();
  const toast = useToast();
  return (
    <Menu
      id="account-menu"
      label={t("accountMenu")}
      trigger={(props) => (
        <button
          {...props}
          type="button"
          id="user-profile-button"
          className="icon-button glass account-button"
          aria-label={
            accounts.length > 1
              ? `${t("accountMenu")}: ${current.kind === "personal" ? t("personalAccount") : current.name}`
              : t("accountMenu")
          }
          title={user.displayName}
        >
          <UserAvatar user={user} size={36} />
          {current.kind === "household" ? (
            <span className="account-button-badge" aria-hidden>
              <Icon name="people" size={12} weight={2.4} />
            </span>
          ) : null}
        </button>
      )}
      entries={[
        { kind: "heading", label: user.displayName },
        ...switching,
        {
          id: "account-menu-household",
          label: t("household"),
          icon: "people",
          to: "/accounts",
        },
        {
          id: "account-menu-settings",
          label: t("settings"),
          icon: "sliders",
          to: "/settings",
        },
        {
          id: "account-menu-connections",
          label: t("connectedApps"),
          icon: "link",
          to: "/connections",
        },
        { kind: "separator" },
        {
          id: "sign-out-button",
          label: t("signOut"),
          icon: "signOut",
          destructive: true,
          onSelect: () => {
            signOut().catch(() =>
              toast.show(t("signOutError"), { tone: "problem" }),
            );
          },
        },
      ]}
    />
  );
}

const tabs: {
  path: string;
  id: string;
  label: string;
  icon: SymbolName;
  also?: string[];
}[] = [
  { path: "/", id: "summary", label: "summary", icon: "summary" },
  {
    path: "/transactions",
    id: "transactions",
    label: "transactions",
    icon: "transactions",
  },
  { path: "/budgets", id: "budgets", label: "budgets", icon: "budgets" },
  { path: "/plan", id: "plan", label: "plan", icon: "plan" },
  {
    path: "/reports",
    id: "reports",
    label: "reports",
    icon: "reports",
    also: ["/category-report"],
  },
];

/** Five places, then add. Floats on glass above everything on a phone. */
export function TabBar() {
  const { t } = useTranslation();
  const location = useLocation();
  const { openTransaction } = useEntry();
  return (
    <>
      <div className="scroll-fade" aria-hidden />
      <div className="tab-bar">
        <nav className="tab-bar-tabs glass" aria-label={t("mainNavigation")}>
          {tabs.map((tab) => {
            const active =
              location.pathname === tab.path ||
              (tab.also ?? []).includes(location.pathname);
            return (
              <Link
                key={tab.path}
                id={`nav-link-${tab.id}`}
                to={tab.path}
                className="tab"
                aria-label={t(tab.label)}
                aria-current={active ? "page" : undefined}
              >
                <Icon name={tab.icon} size={22} weight={active ? 2.3 : 2} />
                <span aria-hidden>{t(tab.label)}</span>
              </Link>
            );
          })}
        </nav>
        <IconButton
          id="new-transaction-button"
          icon="plus"
          label={t("newTransaction")}
          variant="accent"
          big
          onClick={() => openTransaction()}
        />
      </div>
    </>
  );
}

/**
 * On wide screens the tabs become a frosted sidebar: the account cards on
 * top, then adding a transaction, the five places and Settings.
 */
export function Sidebar() {
  const { t } = useTranslation();
  const location = useLocation();
  const { openTransaction } = useEntry();
  const place = (path: string, also: string[] = []) =>
    location.pathname === path || also.includes(location.pathname)
      ? "page"
      : undefined;
  return (
    <aside className="sidebar glass" aria-label={t("mainNavigation")}>
      <div className="sidebar-brand">
        <span className="sidebar-mark" aria-hidden>
          <Icon name="summary" size={16} weight={2.4} />
        </span>
        {t("appName")}
      </div>
      <SidebarAccounts />
      <button
        type="button"
        id="sidebar-new-transaction"
        className="button is-filled is-wide"
        onClick={() => openTransaction()}
      >
        <Icon name="plus" size={18} weight={2.4} />
        {t("addTransaction")}
      </button>
      <nav className="sidebar-nav">
        {tabs.map((tab) => (
          <Link
            key={tab.path}
            id={`sidebar-link-${tab.id}`}
            to={tab.path}
            className="sidebar-link"
            aria-current={place(tab.path, tab.also)}
          >
            <Icon name={tab.icon} size={18} weight={2.1} />
            {t(tab.label)}
          </Link>
        ))}
        <span className="sidebar-rule" aria-hidden />
        <Link
          id="sidebar-link-settings"
          to="/settings"
          className="sidebar-link"
          aria-current={place("/settings")}
        >
          <Icon name="sliders" size={18} weight={2.1} />
          {t("settings")}
        </Link>
      </nav>
    </aside>
  );
}

/**
 * The month under a large title. Tapping it lists nearby months, and the
 * whole year or all time where a screen can show them.
 */
export function PeriodTitle({
  id,
  title,
  period,
  onChange,
  current,
  allowYear = false,
  allowAll = false,
}: {
  id: string;
  title: string;
  period: Period;
  onChange: (period: Period) => void;
  current: Period;
  allowYear?: boolean;
  allowAll?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const shown = periodLabel(period, i18n.language, t("allTime"));
  const same = (a: Period, b: Period) =>
    a.year === b.year && a.month === b.month;
  const months = nearbyMonths(
    period.year && period.month && periodKey(period) < periodKey(current)
      ? shiftPeriod(period, 3)
      : current,
    12,
  ).filter((month) => periodKey(month) <= periodKey(shiftPeriod(current, 1)));
  return (
    <div>
      <h1 className="t-large-title">{title}</h1>
      <Menu
        id={id}
        label={t("period")}
        align="start"
        trigger={(props) => (
          <button
            {...props}
            type="button"
            id={`${id}-button`}
            className="text-button period-button"
            aria-label={`${t("period")}: ${shown}`}
          >
            {shown}
            <Icon name="chevronDown" size={14} weight={2.6} />
          </button>
        )}
        entries={[
          ...months.map((month) => ({
            id: `${id}-${periodKey(month)}`,
            label: periodLabel(month, i18n.language),
            checked: same(month, period),
            onSelect: () => onChange(month),
          })),
          ...(allowYear || allowAll ? [{ kind: "separator" as const }] : []),
          ...(allowYear && period.year
            ? [
                {
                  id: `${id}-year`,
                  label: t("wholeYearOf", { year: period.year }),
                  checked: period.year > 0 && period.month === 0,
                  onSelect: () => onChange({ year: period.year, month: 0 }),
                },
              ]
            : []),
          ...(allowAll
            ? [
                {
                  id: `${id}-all`,
                  label: t("allTime"),
                  checked: period.year === 0,
                  onSelect: () => onChange({ year: 0, month: 0 }),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
