import type { FinanceStore } from "../../application/src/ports.js";
import { type Membership, openAccount } from "./account.js";
import type { DatabaseConfig } from "./config.js";
import { createDirectory, type Directory } from "./directory.js";
import { createOAuthStore, type OAuthDatabase } from "./oauth.js";
import { type Engine, libsqlEngine, migrate, sqliteEngine } from "./sql.js";

export type { Membership } from "./account.js";
export { categorySlugs } from "./account.js";
export type {
  AccountKind,
  AccountSummary,
  AuthUser,
  Directory,
  GoogleProfile,
  InviteSummary,
} from "./directory.js";

/** Lets tests inspect the engine; nothing in the app may use it. */
export const engineKey = Symbol("engine");

/**
 * The application's only way into the database. Finance data is reachable
 * solely through `account(membership)`, and a membership comes only from the
 * directory after it checks that the person belongs to that account.
 */
export interface FinanceDatabase {
  readonly directory: Directory;
  readonly oauth: OAuthDatabase;
  account(membership: Membership): FinanceStore;
  ping(): Promise<void>;
  close(): void;
  readonly [engineKey]: Engine;
}

export async function openDatabase(
  config: DatabaseConfig,
): Promise<FinanceDatabase> {
  const engine =
    config.driver === "sqlite"
      ? sqliteEngine(config.url.replace(/^file:/, ""))
      : libsqlEngine(config.url, config.authToken);
  await migrate(engine);
  const directory = createDirectory(engine);
  await directory.seedMissingAccounts();
  return {
    directory,
    oauth: createOAuthStore(engine),
    account: (membership) => openAccount(engine, membership),
    ping: () => engine.ping(),
    close: () => engine.close(),
    [engineKey]: engine,
  };
}
