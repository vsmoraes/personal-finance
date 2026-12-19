import { createContext, useContext } from "react";
import { useTranslation } from "react-i18next";

export type Member = { id: string; displayName: string; pictureUrl: string };
export type Account = {
  id: string;
  kind: "personal" | "household";
  name: string;
  members: Member[];
  invites: { id: string; email: string; createdAt: string }[];
};
export type Invite = {
  id: string;
  householdId: string;
  householdName: string;
  invitedBy: string;
  createdAt: string;
};
export type AccountsResponse = {
  accounts: Account[];
  invites: Invite[];
  personalAccountId: string;
  user: { id: string; email: string };
};

export type AccountContextValue = AccountsResponse & {
  current: Account;
  household: Account | undefined;
  switchTo: (id: string) => void;
  refresh: () => Promise<unknown>;
};
export const AccountContext = createContext<AccountContextValue | undefined>(
  undefined,
);
export function useAccounts(): AccountContextValue {
  const value = useContext(AccountContext);
  if (!value) throw new Error("useAccounts needs an AccountProvider");
  return value;
}

/** "Personal", or the household's name. */
export function useAccountName(account?: Account): string {
  const { t } = useTranslation();
  const { current } = useAccounts();
  const shown = account ?? current;
  return shown.kind === "personal" ? t("personalAccount") : shown.name;
}
