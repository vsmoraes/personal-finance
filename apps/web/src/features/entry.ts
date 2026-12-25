import { createContext, useContext } from "react";

import type { Transaction } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import type { AuthUser } from "../shared/auth.tsx";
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
