import { engineKey, type FinanceDatabase } from "./index.js";
import type { Engine } from "./sql.js";

/** Test-only access to the engine behind a database. */
export function engineOf(database: FinanceDatabase): Engine {
  return database[engineKey];
}
export {
  accountTables,
  assertAccountStatement,
  observeAccountStatements,
} from "./account.js";
export { libsqlEngine, migrate, sqliteEngine } from "./sql.js";
