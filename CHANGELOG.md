# Changelog

All notable changes to this project are documented in this file.

## [Unreleased]

### Added

- Accounts. Every person gets a private personal account, and people can share one household account, with its own data, by inviting each other in the app. Every household member has the same rights. An account switcher sits in the sidebar and in the phone's More sheet, and pages name the open account once you have more than one. Settings › Accounts manages the household, invites and deleting your account. Assistant connections are made for one chosen account. Settings belong to the account, except language, which is personal.
- The account is mandatory on every database connection: finance data is reachable only through an account connection opened with a membership the directory checked, every statement it runs is limited to that account, and finance tables key and reference rows by account. Lint, statement, schema and two-engine isolation tests enforce it.

### Changed

- Migration `0005_accounts` deletes financial data and assistant connections recorded before accounts existed. Sign-ins stay, and each existing person starts with an empty personal account.
- The database layer uses one engine-neutral connection for SQLite and Turso instead of Drizzle plus a separate Turso adapter. Account deletion and migrations run as atomic batches on both.

- Transactions are a ledger. Once saved, the amount, date, kind and payee never change and nothing is deleted; category, note and Count in Budget can still change. Reverse adds a linked entry for the negative amount on the same date, so the two cancel out. People, imports and assistants can only ever enter positive amounts; only reversals are negative. API: `POST /transactions/reverse` replaces deleting, and `PATCH /transactions/:id` refuses changes to what happened.
- Reports is back as its own tab: the year's totals, money in against spending, net saved by month, a month-by-month table with budget status, and where the money went. Plan keeps the forecast, what-ifs and repeating costs.
- Settings are split. Your language, appearance and date format are yours in every account (`GET`/`PATCH /preferences`); currency, number format, timezone, first day of week and import defaults belong to the account and are shared with its members. Existing choices are carried over.
- The add sheet has one category list, for the kind chosen, and no category is pre-selected.
- Categories saved before the redesign are migrated to the current symbols and palette colours; old mockups, screenshots and unused translations are gone, and the assistant consent page uses the current design.
- Redesign on the app's own design system, replacing Ant Design, Recharts, Day.js and Sass. Five tabs (Summary, Transactions, Budgets, Plan, Reports) in a floating tab bar, with a green + beside it to add a transaction from anywhere; everything else is in the avatar menu. Each colour has one job: green for what you can tap, red for problems, a palette colour per category, grey for the rest. Summary shows what is left to spend with a pace chart, what needs attention (with a one-tap move of budget from a category that has room, for this month only), budgets and recent transactions. Plan shows the year's savings, each what-if's effect with a switch to see the year with it, repeating costs, month-by-month bars and where the money went. Settings save as you change them and offer System, Light and Dark. Screens load with skeletons in the shape of their content. Every built-in category has its own symbol and colour. See `docs/design-system.md`.
- API: `GET /reports/daily` (each day of a month, with spending that counts toward budgets), `POST /budgets/move` (move budget between categories for one month in one step), and forecast responses that include the year without the chosen what-if and every what-if's effect. Report rows carry `budgetedExpenses`. Reports index transactions once per request instead of scanning them per month and category.
- Assistant connectors: `move_budget`, `reverse_transaction` (replacing `delete_transaction`), the month's pace in `get_budget_status`, each plan's effect in `get_forecast`, and palette colours and symbols in `save_category`.

### Added

- Assistant connectors: an MCP server at `/mcp` lets Claude, ChatGPT and other MCP clients list categories, search transactions, summarise a month or year, check budgets, and add or delete transactions, including by voice. Sign-in uses OAuth 2.1 with PKCE and dynamic client registration on top of Google sign-in, with read-only or read-and-write approval. Settings › Connected apps shows the connector address and lets you disconnect assistants. See `docs/assistants.md`.
- Assistant connectors cover everything the app does except Settings: editing and recategorising transactions, categories, budgets (set, copy, delete), recurring commitments, categorization rules (including preview and apply), what-if plans, the year report and forecast, and CSV imports.

### Fixed

- Assistant connectors: transactions added by an assistant are always in the currency from Settings. A different currency is refused with a message asking for the amount in the user's currency, instead of being stored. Amount searches use the Settings currency too.
- Assistant connectors: input slips (a currency like `usd` or `€`, an amount sent as text, a date not in YYYY-MM-DD, an over-long merchant) now return a plain sentence explaining the fix instead of a protocol error that looked like the connector had stopped working. Every failure says whether anything was saved. Searching by amount no longer fails, a type that contradicts the category is refused instead of ignored, read-only connections explain how to get write access, and unexpected errors no longer leak internal messages.

### Changed

- Navigation is flat: Overview, Transactions, Budgets, Reports and Import in the top bar, a global "New transaction" button, and Settings tabs for categories, recurring commitments, rules and what-if plans. Phones get a tab bar with a central "+" and a bottom More sheet.
- Every money screen uses one period picker whose month, year or all-time choice is kept in the URL.
- Transactions are grouped by day, identified by category icon and colour, filterable by amount and period, and load more as you scroll. Opening a transaction goes straight to its edit form.
- Create and edit forms open in one sheet (side drawer on desktop, bottom sheet on phones) with a sticky footer, "New …" / "Edit …" titles, and the amount first on transactions. The category now decides whether a transaction is income or an expense.
- Budgets have their own page showing spending against each budget for the month, with "Copy to next month". Category default budgets are no longer edited from the category form.
- The Monthly report and Forecast are merged into one Year view with a month table, separate cash-flow and net-savings charts, and the what-if plan picker. `/monthly` and `/forecast` redirect to it.
- The category report hides unused categories, links each category to its transactions, and offers "Set budget" where none exists.
- Budget status is shown in words ("€42 under", "€20 over") everywhere.
- Settings sections are on one page with a shared save bar and live theme preview.
- Visual refresh: solid content surfaces (glass only for the top bar and tab bar), a tighter type scale, denser rows, semantic income, expense and over-budget colours, one chart style, and higher-contrast muted text.

### Fixed

- Transaction totals covered only the visible page and mixed currencies. The API now returns per-currency totals for every matching transaction.
- A second budget with the same category, currency and start month is rejected with `BUDGET_EXISTS`.
- The timezone defaults to the browser's timezone on first use instead of UTC.
- The import stepper no longer advances before columns are detected, and import errors show on the field.
- Unknown URLs show a "Page not found" page instead of the Overview.
- The category report no longer reuses the Categories page description.
- `pnpm seed:demo` awaits its asynchronous calls and seeds data again.

## [1.0.0] - 2026-09-21

- Initial production-ready release of the personal finance application.
