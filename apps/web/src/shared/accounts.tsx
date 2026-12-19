import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { MenuEntry } from "../ui/overlays.tsx";
import {
  type Account,
  AccountContext,
  type AccountsResponse,
  useAccounts,
} from "./account-context.tsx";
import { request, setCurrentAccount } from "./api.ts";
import { ErrorNotice, Loading } from "./ui.tsx";

export {
  type Account,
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
      <div className="page">
        <ErrorNotice
          error={query.error ?? new Error("ACCOUNT_NOT_FOUND")}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  return (
    <AccountContext.Provider value={value}>
      {children(value.current)}
    </AccountContext.Provider>
  );
}

/** Menu entries for switching between personal and household accounts. */
export function useAccountMenu(): MenuEntry[] {
  const { t } = useTranslation();
  const { accounts, current, switchTo } = useAccounts();
  if (accounts.length < 2) return [];
  return [
    { kind: "heading", label: t("account") },
    ...accounts.map(
      (account): MenuEntry => ({
        id: `account-switch-${account.kind}`,
        label:
          account.kind === "personal" ? t("personalAccount") : account.name,
        icon: account.kind === "household" ? "people" : "person",
        checked: account.id === current.id,
        onSelect: () => {
          if (account.id !== current.id) switchTo(account.id);
        },
      }),
    ),
    { kind: "separator" },
  ];
}
