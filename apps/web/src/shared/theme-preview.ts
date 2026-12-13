import { createContext, useContext } from "react";

import type { Settings } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";

/** Lets the Settings page preview theme values before they are saved. */
export const ThemePreviewContext = createContext<
  (preview: Partial<Settings> | undefined) => void
>(() => undefined);

export function useThemePreview() {
  return useContext(ThemePreviewContext);
}
