import { useQuery } from "@tanstack/react-query";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import {
  ReportResponseSchema,
  SettingsSchema,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { type Account, useAccounts } from "../shared/accounts.tsx";
import { getMessage, usePreferences } from "../shared/api.ts";
import { currentPeriod } from "../shared/period.tsx";
import { Icon } from "../ui/icons.tsx";
import { effectiveScheme, rolesFor } from "../ui/scheme.ts";
import { useEntry } from "./entry.ts";

/** How long a card takes to slide into place before the account opens. */
const slide = 560;

/**
 * One account's month at a glance, read with that account's own settings,
 * so every card shows real figures before it is opened.
 */
function useAccountSnapshot(account: Account) {
  const { current } = useAccounts();
  // The open account's figures are the ones every screen already reads, so
  // its card shares their cache instead of asking again.
  const open = account.id === current.id;
  const header: Record<string, string> = open
    ? {}
    : { "x-account-id": account.id };
  const settings = useQuery({
    queryKey: open ? ["settings"] : ["account-card", account.id, "settings"],
    queryFn: async () => getMessage("settings", SettingsSchema, header),
  });
  const timezone = settings.data?.timezone ?? "UTC";
  const currency = settings.data?.defaultCurrency ?? "EUR";
  const now = currentPeriod(timezone);
  const daily = useQuery({
    queryKey: open
      ? ["report", "daily", now.year, now.month, "", currency]
      : ["account-card", account.id, "daily", now.year, now.month, currency],
    enabled: Boolean(settings.data),
    queryFn: () =>
      getMessage(
        `reports/daily?year=${now.year}&month=${now.month}&currencyCode=${currency}`,
        ReportResponseSchema,
        header,
      ),
  });
  const totals = daily.data?.totals;
  const budget = totals?.budget ?? 0n;
  const spent = totals?.budgetedExpenses ?? 0n;
  const days = daily.data?.rows.length ?? 30;
  const today = Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      day: "2-digit",
    }).format(new Date()),
  );
  return {
    loading: settings.isPending || daily.isPending,
    settings: settings.data,
    currency,
    locale: settings.data?.locale ?? "",
    budget,
    spent,
    left: budget - spent,
    expenses: totals?.expenses ?? 0n,
    daysLeft: days - today + 1,
  };
}

/**
 * The account cards, their order and which one is in front. Choosing a card
 * slides it into place first and opens the account once it has arrived, so
 * the switch reads as one movement.
 */
export function useAccountStack() {
  const { accounts, current, switchTo, household } = useAccounts();
  const ordered = [...accounts].sort((a, b) =>
    a.kind === b.kind ? 0 : a.kind === "personal" ? -1 : 1,
  );
  const index = Math.max(
    0,
    ordered.findIndex((account) => account.id === current.id),
  );
  const [shown, setShown] = useState(index);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // A card that invites someone to share comes last until there is a household.
  const count = ordered.length + (household ? 0 : 1);
  const go = (next: number) => {
    const target = Math.max(0, Math.min(count - 1, next));
    setShown(target);
    window.clearTimeout(timer.current);
    const account = ordered[target];
    if (account && account.id !== current.id)
      timer.current = window.setTimeout(() => switchTo(account.id), slide);
  };
  return { ordered, shown, go, count, inviting: !household };
}
export type AccountStackState = ReturnType<typeof useAccountStack>;

/** "Personal", or the household's name. */
function useNames() {
  const { t } = useTranslation();
  const user = useEntry().user;
  const name = (account: Account) =>
    account.kind === "personal" ? t("personalAccount") : account.name;
  const who = (account: Account) => {
    if (account.kind === "personal") return t("justYou");
    const others = account.members
      .filter((member) => member.id !== user.id)
      .map((member) => member.displayName.split(" ")[0]);
    return others.length
      ? t("youAnd", { names: others.join(", ") })
      : t("justYou");
  };
  return { name, who };
}

/** The scheme each account is shown in, light or dark as the page is. */
function useAccountRoles(account: Account, accountScheme: string) {
  const preferences = usePreferences().data;
  const dark = document.documentElement.classList.contains("dark");
  const scheme = effectiveScheme({
    personal: preferences?.colorScheme ?? "",
    account: accountScheme,
    accountKind: account.kind,
    sameEverywhere: preferences?.sameColorsEverywhere ?? false,
  });
  return rolesFor(scheme)[dark ? "dark" : "light"];
}

/**
 * The hero's colours: one layer per account in its own scheme. Moving to a
 * card fades its account's colours in while the card slides.
 */
export function HeroLayers({ stack }: { stack: AccountStackState }) {
  return (
    <div className="hero-layers" aria-hidden>
      {stack.ordered.map((account, i) => (
        <HeroLayer key={account.id} account={account} on={i === stack.shown} />
      ))}
    </div>
  );
}
function HeroLayer({ account, on }: { account: Account; on: boolean }) {
  const snapshot = useAccountSnapshot(account);
  const r = useAccountRoles(account, snapshot.settings?.colorScheme ?? "");
  return (
    <span
      style={{
        opacity: on ? 1 : 0,
        background: `radial-gradient(230px circle at 88% 14%, ${r.orb2}, transparent 70%), radial-gradient(260px circle at 6% 78%, ${r.orb1}, transparent 70%), linear-gradient(160deg, ${r.heroFrom} 0%, ${r.heroTo} 100%)`,
      }}
    />
  );
}

/**
 * Slow waves along the bottom of the hero, in the page colour: two on
 * Summary, one gentler wave over the charts on Transactions and Plan.
 */
export function HeroWaves({ single = false }: { single?: boolean }) {
  return (
    <div className={`hero-waves ${single ? "is-single" : ""}`} aria-hidden>
      <svg viewBox="0 0 780 40" preserveAspectRatio="none" aria-hidden>
        {single ? null : (
          <path
            className="hero-wave is-back"
            d="M0 20 Q 97.5 4 195 20 T 390 20 T 585 20 T 780 20 V 40 H 0 Z"
          />
        )}
        <path
          className="hero-wave is-front"
          d="M0 28 Q 97.5 16 195 28 T 390 28 T 585 28 T 780 28 V 40 H 0 Z"
        />
      </svg>
    </div>
  );
}

/**
 * The cards themselves: the open account centred, the others beside it,
 * smaller and dimmer. Swipe sideways or tap a card to bring it forward.
 */
export function AccountStack({ stack }: { stack: AccountStackState }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const start = useRef<number | undefined>(undefined);
  return (
    <div className="account-stack-mobile">
      <div
        className="account-deck"
        role="group"
        aria-label={t("account")}
        onPointerDown={(event) => {
          start.current = event.clientX;
        }}
        onPointerUp={(event) => {
          const dx = event.clientX - (start.current ?? event.clientX);
          start.current = undefined;
          if (dx < -40) stack.go(stack.shown + 1);
          if (dx > 40) stack.go(stack.shown - 1);
        }}
      >
        {stack.ordered.map((account, i) => (
          <AccountCard
            key={account.id}
            account={account}
            offset={i - stack.shown}
            onPick={() => stack.go(i)}
          />
        ))}
        {stack.inviting ? (
          <button
            type="button"
            id="account-card-new"
            className="deck-card is-new"
            style={deckStyle(stack.ordered.length - stack.shown)}
            aria-pressed={stack.shown === stack.ordered.length}
            onClick={() =>
              stack.shown === stack.ordered.length
                ? void navigate("/accounts")
                : stack.go(stack.ordered.length)
            }
          >
            <span className="deck-card-top">
              <span className="deck-card-name">{t("newAccount")}</span>
            </span>
            <span className="deck-card-label">{t("shareMoney")}</span>
            <span className="deck-card-amount" aria-hidden>
              <Icon name="plus" size={34} weight={2.4} />
            </span>
            <span className="deck-card-foot">
              <span>{t("inviteByEmail")}</span>
            </span>
          </button>
        ) : null}
      </div>
      {stack.count > 1 ? (
        <div className="account-dots" aria-hidden>
          {Array.from({ length: stack.count }, (_, i) => (
            <span key={i} className={i === stack.shown ? "is-on" : ""} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function deckStyle(offset: number): CSSProperties {
  return {
    "--offset": offset,
    transform: `translateX(calc(-50% + ${offset} * (100% + 10px))) scale(${offset === 0 ? 1 : 0.9})`,
    opacity: offset === 0 ? 1 : 0.75,
    zIndex: offset === 0 ? 2 : 1,
  } as CSSProperties;
}

function AccountCard({
  account,
  offset,
  onPick,
}: {
  account: Account;
  offset: number;
  onPick: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { name, who } = useNames();
  const snapshot = useAccountSnapshot(account);
  const money = (minor: bigint) =>
    new Intl.NumberFormat(snapshot.locale || i18n.language, {
      style: "currency",
      currency: snapshot.currency,
    }).format(Number(minor) / 100);
  const share =
    snapshot.budget > 0n
      ? Math.min(100, Number((snapshot.spent * 100n) / snapshot.budget))
      : 0;
  const hasBudget = snapshot.budget > 0n;
  const amount = hasBudget
    ? snapshot.left < 0n
      ? -snapshot.left
      : snapshot.left
    : snapshot.expenses;
  const label = hasBudget
    ? snapshot.left < 0n
      ? t("overBudget")
      : t("leftToSpend")
    : t("spentThisMonth");
  return (
    <button
      type="button"
      id={`account-card-${account.kind}`}
      className="deck-card"
      style={deckStyle(offset)}
      aria-pressed={offset === 0}
      aria-label={`${name(account)}: ${label} ${money(amount)}`}
      onClick={onPick}
    >
      <span className="deck-card-top">
        <span className="deck-card-name">{name(account)}</span>
        <span className="deck-card-who">{who(account)}</span>
      </span>
      <span className="deck-card-label">{label}</span>
      <span
        className="deck-card-amount money"
        {...(offset === 0 ? { id: "account-card-left" } : {})}
      >
        {snapshot.loading ? (
          <span className="skeleton" style={{ width: "70%", height: 34 }} />
        ) : (
          <Odometer text={money(amount)} />
        )}
      </span>
      <span className="deck-card-bar" aria-hidden>
        <span style={{ width: `${share}%` }} />
      </span>
      <span className="deck-card-foot">
        <span>
          {hasBudget ? t("ofAmount", { amount: money(snapshot.budget) }) : ""}
        </span>
        <span>{t("daysLeft", { count: snapshot.daysLeft })}</span>
      </span>
    </button>
  );
}

/** The sidebar's version: the open account's card, the others as tabs behind. */
export function SidebarAccounts() {
  const { t } = useTranslation();
  const { name, who } = useNames();
  const { accounts, current, switchTo } = useAccounts();
  const snapshot = useAccountSnapshot(current);
  const money = (minor: bigint) =>
    new Intl.NumberFormat(snapshot.locale || undefined, {
      style: "currency",
      currency: snapshot.currency,
    }).format(Number(minor) / 100);
  const share =
    snapshot.budget > 0n
      ? Math.min(100, Number((snapshot.spent * 100n) / snapshot.budget))
      : 0;
  return (
    <div className="account-stack" role="group" aria-label={t("account")}>
      {accounts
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
        <div className="account-card-top">
          <span className="account-card-name">{name(current)}</span>
          <span className="account-card-who">{who(current)}</span>
        </div>
        {snapshot.loading ? (
          <span className="skeleton" style={{ width: "60%", height: 26 }} />
        ) : (
          <>
            <span className="account-card-label">
              {snapshot.budget > 0n
                ? snapshot.left < 0n
                  ? t("overBudget")
                  : t("leftToSpend")
                : t("spentThisMonth")}
            </span>
            <span className="account-card-amount money">
              <Odometer
                text={money(
                  snapshot.budget > 0n
                    ? snapshot.left < 0n
                      ? -snapshot.left
                      : snapshot.left
                    : snapshot.expenses,
                )}
              />
            </span>
            <span className="account-card-bar" aria-hidden>
              <span style={{ width: `${share}%` }} />
            </span>
            <span className="account-card-foot">
              <span>
                {snapshot.budget > 0n
                  ? t("ofAmount", { amount: money(snapshot.budget) })
                  : ""}
              </span>
              <span>{t("daysLeft", { count: snapshot.daysLeft })}</span>
            </span>
          </>
        )}
      </div>
    </div>
  );
}

const digits = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * Digits that roll into place: each starts at zero and turns to its value
 * once shown, and turns again whenever the amount changes.
 */
export function Odometer({ text }: { text: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return (
    <span className="odometer">
      <span className="visually-hidden">{text}</span>
      <span className="odometer-digits" aria-hidden>
        {[...text].map((char, i) =>
          /\d/.test(char) ? (
            <span key={i} className="odometer-digit">
              <span
                style={{
                  transform: `translateY(-${ready ? Number(char) : 0}em)`,
                }}
              >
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
