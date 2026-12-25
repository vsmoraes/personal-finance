import { createContext, useContext, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";

import type { Transaction } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  type Account,
  useAccountMenu,
  useAccounts,
} from "../shared/accounts.tsx";
import { useSettings } from "../shared/api.ts";
import { type AuthUser, UserAvatar, useSignOut } from "../shared/auth.tsx";
import { useMoney } from "../shared/money.tsx";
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
import { useMonthBudget } from "./month.ts";
import type { EntryPreset } from "./transaction-sheet.tsx";

/** Opens the transaction sheet from anywhere: new, or editing one. */
export type EntryApi = {
  openTransaction: (transaction?: Transaction, preset?: EntryPreset) => void;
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
      <AccountCards compact />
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
 * The account cards: the open account in front with what is left to spend
 * this month, the others behind it. Swiping or tapping one opens it.
 */
export function AccountCards({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const { accounts, current, switchTo } = useAccounts();
  const user = useEntry().user;
  const currency = useSettings().data?.defaultCurrency ?? "EUR";
  const money = useMoney(currency);
  const month = useMonthBudget();
  const scroller = useRef<HTMLDivElement>(null);
  const settleTimer = useRef(0);
  const ordered = [...accounts].sort((a, b) =>
    a.kind === b.kind ? 0 : a.kind === "personal" ? -1 : 1,
  );
  const index = Math.max(
    0,
    ordered.findIndex((account) => account.id === current.id),
  );
  useEffect(() => {
    const element = scroller.current;
    if (!element || compact) return;
    element.scrollTo?.({ left: index * element.clientWidth * 0.86 });
  }, [index, compact]);
  const settle = () => {
    const element = scroller.current;
    if (!element) return;
    const shown = Math.round(element.scrollLeft / (element.clientWidth * 0.86));
    const target = ordered[shown];
    if (target && target.id !== current.id) switchTo(target.id);
  };
  const who = (account: Account) => {
    if (account.kind === "personal") return t("justYou");
    const others = account.members
      .filter((member) => member.id !== user.id)
      .map((member) => member.displayName.split(" ")[0]);
    return others.length
      ? t("youAnd", { names: others.join(", ") })
      : t("justYou");
  };
  const name = (account: Account) =>
    account.kind === "personal" ? t("personalAccount") : account.name;
  const share =
    month.budget > 0n
      ? Math.min(100, Number((month.spent * 100n) / month.budget))
      : 0;
  const front = (
    <>
      <div className="account-card-top">
        <span className="account-card-name">{name(current)}</span>
        <span className="account-card-who">{who(current)}</span>
      </div>
      {month.query.isPending ? (
        <span className="skeleton" style={{ width: "60%", height: 34 }} />
      ) : month.budget > 0n ? (
        <>
          <span className="account-card-label">
            {month.left < 0n ? t("overBudget") : t("leftToSpend")}
          </span>
          <span
            className="account-card-amount money"
            id={compact ? undefined : "account-card-left"}
          >
            <Odometer
              text={money(month.left < 0n ? -month.left : month.left)}
            />
          </span>
          <span className="account-card-bar" aria-hidden>
            <span style={{ width: `${share}%` }} />
          </span>
          <span className="account-card-foot">
            <span>{t("ofAmount", { amount: money(month.budget) })}</span>
            {month.daysLeft > 0 ? (
              <span>{t("daysLeft", { count: month.daysLeft })}</span>
            ) : null}
          </span>
        </>
      ) : (
        <>
          <span className="account-card-label">{t("spentThisMonth")}</span>
          <span className="account-card-amount money">
            <Odometer text={money(month.expenses)} />
          </span>
        </>
      )}
    </>
  );
  if (compact)
    return (
      <div className="account-stack" role="group" aria-label={t("account")}>
        {ordered
          .filter((account) => account.id !== current.id)
          .map((account) => (
            <button
              key={account.id}
              type="button"
              id={`sidebar-account-${account.kind}`}
              className="account-tab"
              onClick={() => switchTo(account.id)}
              aria-label={t("switchToAccount", { name: name(account) })}
            >
              <span>{name(account)}</span>
              <span className="secondary">{who(account)}</span>
            </button>
          ))}
        <div className="account-card is-compact" aria-current="true">
          {front}
        </div>
      </div>
    );
  return (
    <div className="account-cards">
      <div
        ref={scroller}
        className="account-cards-track"
        onScroll={() => {
          window.clearTimeout(settleTimer.current);
          settleTimer.current = window.setTimeout(settle, 140);
        }}
        role="group"
        aria-label={t("account")}
      >
        {ordered.map((account) =>
          account.id === current.id ? (
            <div
              key={account.id}
              className="account-card"
              id="account-card-current"
            >
              {front}
            </div>
          ) : (
            <button
              key={account.id}
              type="button"
              id={`account-card-${account.kind}`}
              className="account-card is-other"
              onClick={() => switchTo(account.id)}
            >
              <span className="account-card-top">
                <span className="account-card-name">{name(account)}</span>
                <span className="account-card-who">{who(account)}</span>
              </span>
              <span className="account-card-label">
                {t("switchToAccount", { name: name(account) })}
              </span>
            </button>
          ),
        )}
      </div>
      {ordered.length > 1 ? (
        <div className="account-dots" aria-hidden>
          {ordered.map((account) => (
            <span
              key={account.id}
              className={account.id === current.id ? "is-on" : ""}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
const digits = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** Digits that roll into place when an amount changes. */
export function Odometer({ text }: { text: string }) {
  return (
    <span className="odometer">
      <span className="visually-hidden">{text}</span>
      <span className="odometer-digits" aria-hidden>
        {[...text].map((char, i) =>
          /\d/.test(char) ? (
            <span key={i} className="odometer-digit">
              <span style={{ transform: `translateY(-${Number(char) * 10}%)` }}>
                {digits.map((digit) => (
                  <span key={digit}>{digit}</span>
                ))}
              </span>
            </span>
          ) : (
            <span key={i}>{char}</span>
          ),
        )}
      </span>
    </span>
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
