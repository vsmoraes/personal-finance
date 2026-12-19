import { createContext, useContext } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";

import type { Transaction } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { useAccountMenu, useAccounts } from "../shared/accounts.tsx";
import { type AuthUser, UserAvatar, useSignOut } from "../shared/auth.tsx";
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

/** Opens the transaction sheet from anywhere: new, or editing one. */
export type EntryApi = {
  openTransaction: (
    transaction?: Transaction,
    preset?: { categoryId?: string },
  ) => void;
  user: AuthUser;
};
export const EntryContext = createContext<EntryApi>({
  openTransaction: () => undefined,
  user: { id: "", displayName: "", pictureUrl: "" },
});
export function useEntry() {
  return useContext(EntryContext);
}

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

/** Four places, then add. Floats on glass above everything. */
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
                aria-current={active ? "page" : undefined}
              >
                <Icon name={tab.icon} size={24} weight={active ? 2.3 : 1.9} />
                <span>{t(tab.label)}</span>
              </Link>
            );
          })}
        </nav>
        <IconButton
          id="new-transaction-button"
          icon="plus"
          label={t("newTransaction")}
          variant="green"
          big
          onClick={() => openTransaction()}
        />
      </div>
    </>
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
