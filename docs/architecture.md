# Architecture

The dependency direction is inward. The domain and application packages have no imports from Fastify, database drivers, Node built-ins, React, or infrastructure. ESLint and the architecture test enforce these boundaries and check cycles.

```mermaid
flowchart LR
  Web[React feature modules] --> HTTP[Fastify driving adapter]
  HTTP --> App[FinanceApplication driving port]
  App --> Domain[Exact money, rules, reports, forecast]
  App --> Ports[Repository, atomic transaction, import, runtime ports]
  SQLite[Account-bound SQLite/libSQL store] -. implements .-> Ports
  CSV[CSV decoder adapter] -. implements .-> Ports
  Root[API composition root] --> HTTP
  Root --> SQLite
  Root --> CSV
```

- **`packages/contracts`** contains generated Protobuf messages and descriptors. These are deliberately shared value representations at the boundaries; there are no parallel handwritten REST DTOs. Protobuf messages have no persistence or HTTP behavior.
- **`packages/domain`** implements deterministic monetary operations, dates, rule matching, budgeting, aggregation, and forecasting. Report totals are calculated separately from rows. Monetary arithmetic uses bigint within a single currency, never JavaScript numbers. Formatting accepts exact decimal strings through ECMA-402. Numeric chart coordinates are explicitly presentation-only.
- **`packages/application`** defines driving use cases and outbound ports. `FinanceApplication` coordinates validation, repositories, atomic writes, audits, optimistic versions, and idempotency. `FinanceStore` specifies the atomic transaction boundary. `Runtime` supplies time, IDs, and hashes. `ImportAdapter` decodes external input without introducing provider-specific logic into financial rules.
- **`packages/database`** implements the persistence ports for SQLite and Turso (libSQL) over one engine-neutral connection (`sql.ts`). Its entry point (`index.ts`) is the only thing the server may import: it exposes the **directory** (people, sessions, accounts, members, invites), the OAuth store, and `account(membership)`. A membership is issued only by the directory after a database check that the person belongs to the account; `openAccount` refuses anything else. The account connection binds `:account` itself and rejects any statement that is not limited to it (`account_id = :account`, or an insert of `:account`), so a query cannot read or write another account's rows. Finance tables key and reference rows by `(account_id, id)`, so a row cannot point at another account's category or import. ESLint blocks the drivers and internal modules outside the package. Protobuf JSON is the canonical persisted document; explicit relational columns support foreign keys, exact amounts, indexes, deduplication, and optimistic writes. Tests check every statement the app runs, every table's key, and isolation on both engines.
- **`apps/api/src/adapters`** translates HTTP and CSV at the edges. Request bodies are decoded with Protobuf's strict JSON reader and Protovalidate. Stable domain errors become problem documents; exceptions do not expose stack traces or storage paths.
- **`apps/api/src/app.ts`** is the composition root. It constructs the database adapter, application, runtime, HTTP security controls, static hosting, and graceful resource lifecycle. The entrypoint handles process signals.
- **`apps/web/src/features`** contains report, transaction, configuration, import, and settings features. Query invalidation refreshes dependent screens after mutations. React Hook Form owns view-only form state; generated messages own transport state. Shared HTTP and form components do not import backend code.

## Consistency decisions

Every financial mutation and its audit event share one immediate SQLite transaction. An update must supply the current version, and deletes of configuration records require `If-Match`. Transactions are a ledger: what happened is never changed or deleted, and a reversal adds a linked negative entry in the same database transaction that marks the original. Creates use idempotency keys; a reused key with a different transaction body produces a conflict. Import confirmation locks the database, rechecks duplicates and category availability, then writes all rows and the import status together. Financial dates remain date-only values; operational timestamps are UTC strings. Rate edits never recalculate previously persisted base amounts.

SQLite access is synchronous and deliberately short-lived. This is a local single-profile application, not a high-throughput hosted service. Filtered reports currently load the profile's records into the application layer so that exact bigint aggregation is independent of SQLite numeric coercion. For very large datasets, replace the query side with indexed projections behind the same ports, preserving exact arithmetic and currency isolation.

Google sign-in is verified at the Fastify boundary. Every finance API request requires a session and names its account in the `X-Account-Id` header (or `?account=` for download links); a pre-handler asks the directory for the membership before any handler runs, and an account the person does not belong to is answered with 404. There is no default account. Assistant connections carry their account in the OAuth grant, and the membership is checked again on every MCP request, so a connection stops working when its person leaves the account. Writes record the creator's user ID, so household members see who added what.

## Web app structure

The web app is built on its own design system in `apps/web/src/ui` (tokens, components, overlays, charts and icons; see `docs/design-system.md`). Feature screens in `apps/web/src/features` compose those components and own their query and filter state. `TransactionSheet` adds transactions and `TransactionDetail` shows saved ones read-only with their classification editable and a Reverse action; both are opened from the shell, so no screen copies an entry form. `EntitySheet` creates and edits every other record. Charts receive numeric display projections only; money calculations remain in the domain.
