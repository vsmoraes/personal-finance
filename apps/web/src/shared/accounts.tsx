import { CheckOutlined, HomeOutlined, UserOutlined } from "@ant-design/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  type Account,
  AccountContext,
  type AccountsResponse,
  useAccountName,
  useAccounts,
} from "./account-context.tsx";
import { request, setCurrentAccount } from "./api.ts";
import { ErrorNotice, Loading, Retry } from "./ui.tsx";

export {
  type Account,
  AccountBadge,
  type Invite,
  useAccountName,
  useAccounts,
} from "./account-context.tsx";

const storageKey = "finance.account";
function remembered(): string {
  try {
    return localStorage.getItem(storageKey) ?? "";
  } catch {
    return "";
  }
}
function remember(id: string) {
  try {
    localStorage.setItem(storageKey, id);
  } catch {
    // Private browsing: the choice lasts for this tab only.
  }
}

/**
 * Loads the person's accounts and fixes the one every finance request uses.
 * Children are keyed by the account, so switching starts every screen fresh
 * and no data from the previous account can linger in a form or a cache.
 */
export function AccountProvider({
  children,
}: {
  children: (account: Account) => ReactNode;
}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => (await request("accounts")) as AccountsResponse,
  });
  const [chosen, setChosen] = useState(remembered);
  const data = query.data;
  const current =
    data?.accounts.find((account) => account.id === chosen) ??
    data?.accounts.find((account) => account.id === data.personalAccountId);
  // Whenever the open account changes (a switch, or leaving a household),
  // drop every cached answer except who is signed in and their accounts,
  // before any child renders, so nothing from the old account can show.
  if (current && setCurrentAccount(current.id))
    queryClient.removeQueries({
      predicate: (q) =>
        !["session", "accounts"].includes(String(q.queryKey[0])),
    });
  const switchTo = useCallback((id: string) => {
    remember(id);
    setChosen(id);
  }, []);
  const value = useMemo(
    () =>
      data && current
        ? {
            ...data,
            current,
            household: data.accounts.find(
              (account) => account.kind === "household",
            ),
            switchTo,
            refresh: () => query.refetch(),
          }
        : undefined,
    [data, current, switchTo, query],
  );
  if (query.isPending) return <Loading />;
  if (query.error || !value)
    return (
      <>
        <ErrorNotice error={query.error ?? new Error("ACCOUNT_NOT_FOUND")} />
        <Retry onClick={() => void query.refetch()} />
      </>
    );
  return (
    <AccountContext.Provider value={value}>
      {children(value.current)}
    </AccountContext.Provider>
  );
}

/** Personal and household accounts, with a tick on the open one. */
export function AccountSwitcher({
  onSwitch,
  idPrefix = "account-switch",
}: {
  onSwitch?: () => void;
  /** Keeps IDs unique when the switcher appears twice on a page. */
  idPrefix?: string;
}) {
  const { t } = useTranslation();
  const { accounts, current, switchTo } = useAccounts();
  const personal = useAccountName(accounts[0]);
  if (accounts.length < 2) return null;
  return (
    <div
      className="finance-account-switcher"
      role="radiogroup"
      aria-label={t("account")}
    >
      {accounts.map((account) => {
        const active = account.id === current.id;
        return (
          <button
            key={account.id}
            id={`${idPrefix}-${account.kind}`}
            type="button"
            role="radio"
            aria-checked={active}
            className={active ? "active" : ""}
            onClick={() => {
              if (!active) switchTo(account.id);
              onSwitch?.();
            }}
          >
            {account.kind === "household" ? (
              <HomeOutlined aria-hidden />
            ) : (
              <UserOutlined aria-hidden />
            )}
            <span className="label">
              {account.kind === "personal" ? personal : account.name}
            </span>
            {active && <CheckOutlined aria-hidden className="tick" />}
          </button>
        );
      })}
    </div>
  );
}
