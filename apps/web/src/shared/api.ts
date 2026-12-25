import {
  type DescMessage,
  fromJson,
  type JsonValue,
  type MessageShape,
  toJson,
} from "@bufbuild/protobuf";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  type Category,
  FinanceResponseSchema,
  SettingsSchema,
  UserPreferencesSchema,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
/**
 * The account every finance request works in. The server refuses finance
 * requests without one, and checks that the signed-in person belongs to it.
 */
let currentAccount = "";
/** Returns true when this replaces a different account that was open. */
export function setCurrentAccount(id: string): boolean {
  const replaced = currentAccount !== "" && currentAccount !== id;
  currentAccount = id;
  return replaced;
}
const accountFree = ["auth/", "accounts", "households", "invites/", "profile"];
/** A download link for the current account (links cannot send headers). */
export function accountUrl(path: string) {
  return `/api/v1/${path}${path.includes("?") ? "&" : "?"}account=${encodeURIComponent(currentAccount)}`;
}
export class ApiError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
export async function request(
  path: string,
  method = "GET",
  body?: JsonValue,
  headers: Record<string, string> = {},
): Promise<JsonValue> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(currentAccount &&
        !accountFree.some((prefix) => path.startsWith(prefix))
          ? { "x-account-id": currentAccount }
          : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError("NETWORK_ERROR");
  }
  if (response.status === 204) return null;
  const data: unknown = await response.json();
  if (!response.ok)
    throw new ApiError(
      typeof data === "object" &&
      data !== null &&
      "code" in data &&
      typeof data.code === "string"
        ? data.code
        : "INTERNAL_ERROR",
    );
  return data as JsonValue;
}
export async function getMessage<D extends DescMessage>(
  path: string,
  schema: D,
  headers: Record<string, string> = {},
): Promise<MessageShape<D>> {
  return fromJson(schema, await request(path, "GET", undefined, headers));
}
export async function saveMessage<D extends DescMessage>(
  path: string,
  schema: D,
  message: MessageShape<D>,
  method = "POST",
  headers: Record<string, string> = {},
): Promise<MessageShape<D>> {
  return fromJson(
    schema,
    await request(path, method, toJson(schema, message), headers),
  );
}
export function useSettings(enabled = true) {
  return useQuery({
    queryKey: ["settings"],
    queryFn: () => getMessage("settings", SettingsSchema),
    enabled,
  });
}
/** The signed-in person's own language, appearance and date format. */
export function usePreferences(enabled = true) {
  return useQuery({
    queryKey: ["preferences"],
    queryFn: () => getMessage("preferences", UserPreferencesSchema),
    enabled,
  });
}
export function useResources(path: string) {
  return useQuery({
    queryKey: [path],
    queryFn: () => getMessage(path, FinanceResponseSchema),
  });
}
export function useRefresh(_queryKey?: string) {
  const client = useQueryClient();
  return () => {
    // A sheet can change the screen behind it and the reports that depend on it.
    setTimeout(() => void client.invalidateQueries(), 0);
  };
}
export function categoryName(
  category: Category | undefined,
  t: (key: string) => string,
): string {
  return category
    ? category.builtin
      ? t(`categories.${category.slug}`)
      : category.name
    : t("unknown");
}
