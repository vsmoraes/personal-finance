# Assistant connectors (Claude, ChatGPT)

Personal Finance exposes a [Model Context Protocol](https://modelcontextprotocol.io) server so assistants such as Claude and ChatGPT can read and manage your finances for you, including from their voice modes. For example: "I spent €12 at Mercadona on groceries", "How much did I spend on dining in November?", "Am I over budget this month?", "Set my groceries budget to €400 from next month."

## Connect an assistant

The connector address is `<APP_ORIGIN>/mcp`, for example `https://personal-finance-henna-six.vercel.app/mcp`. Settings › Connected apps shows it with a copy button.

- **Claude:** Plugins › add a custom connector and paste the address. Claude calls the server from Anthropic's cloud, so the app must be reachable on the public internet.
- **ChatGPT:** on Plus or Pro, first turn on Developer mode (Settings › Security and login); Business, Enterprise and Edu workspaces need an admin to allow custom MCP connectors. Then Plugins › + › add a custom MCP server, paste the address and choose OAuth.

The assistant then opens a sign-in window. Sign in with Google as usual, then approve access. Reading is always included; making changes is a checkbox you can leave off. Settings › Connected apps lists every approved assistant with when it was last used, and **Disconnect** revokes it immediately.

## Tools

Assistants can do everything the app does except change Settings. Each area's tools live in their own file under `apps/api/src/mcp/`.

| Area          | Tool                          | Access | What it does                                                                                   |
| ------------- | ----------------------------- | ------ | ---------------------------------------------------------------------------------------------- |
| Transactions  | `search_transactions`         | read   | Filter by text, dates, category, type and amount; newest matches plus totals                   |
|               | `add_transaction`             | write  | Records an expense or income; optional `idempotency_key` makes retries safe                    |
|               | `update_transaction`          | write  | Changes amount, category, merchant, date, note or budget inclusion                             |
|               | `recategorize_transactions`   | write  | Moves up to 1000 transactions to a category                                                    |
|               | `delete_transaction`          | write  | Deletes one transaction, or several together with `ids`                                        |
| Categories    | `list_categories`             | read   | Categories with default monthly budgets and IDs; optionally archived ones                      |
|               | `save_category`               | write  | Creates or updates: name, type, budgeted, default monthly budget, colour, symbol, archived     |
|               | `delete_category`             | write  | Archives a category (past transactions keep it)                                                |
| Budgets       | `list_budgets`                | read   | Default and month-specific budgets with IDs                                                    |
|               | `get_budget_status`           | read   | Spent against budget per category for a month or year, and this month's pace                   |
|               | `set_budget`                  | write  | Budget from a month on, for one month, or for a range                                          |
|               | `delete_budget`               | write  | Deletes a month-specific or range budget                                                       |
|               | `copy_budgets`                | write  | Copies a month's budgets to other months, or a year to another year                            |
|               | `move_budget`                 | write  | Moves budget from one category to another for a single month                                   |
| Recurring     | `list_recurring_commitments`  | read   | Rent, subscriptions, salary and other regular amounts                                          |
|               | `save_recurring_commitment`   | write  | Adds or updates one                                                                            |
|               | `delete_recurring_commitment` | write  | Deletes one                                                                                    |
| Rules         | `list_rules`                  | read   | Categorization rules in the order they run                                                     |
|               | `save_rule`                   | write  | Adds or updates a rule                                                                         |
|               | `delete_rule`                 | write  | Deletes a rule                                                                                 |
|               | `preview_rules`               | read   | Which transactions the rules would move, without changing anything                             |
|               | `apply_rules`                 | write  | Runs the rules over existing transactions                                                      |
| What-if plans | `list_plans`                  | read   | Plans and their changes                                                                        |
|               | `save_plan`                   | write  | Creates or updates a plan and its list of changes                                              |
|               | `delete_plan`                 | write  | Deletes a plan                                                                                 |
| Reports       | `get_summary`                 | read   | Income, expenses, savings rate and top categories for a month or year                          |
|               | `get_year_report`             | read   | Actual figures for each month of a year                                                        |
|               | `get_forecast`                | read   | Actual past months and forecast future months, optionally with a plan, and every plan's effect |
| Imports       | `preview_import`              | write  | Reads CSV text: first the headers, then a preview with a column mapping                        |
|               | `confirm_import`              | write  | Saves a previewed import, skipping duplicates                                                  |

Write tools are listed for every connection, but on a read-only connection they change nothing and explain how to reconnect with write access. The server's instructions ask assistants to read back what will change and get confirmation before any write; the tools also carry MCP `readOnlyHint` and `destructiveHint` annotations so clients can prompt.

Tools run through the same application layer as the web UI: the same validation, money rules and idempotency, and transactions are attributed to the person who approved the connection.

## How sign-in works

The app is its own OAuth 2.1 authorization server, built for the MCP authorization specification:

1. An unauthenticated call to `POST /mcp` returns `401` with `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp"`.
2. The assistant reads the protected-resource metadata (RFC 9728) and the authorization-server metadata at `/.well-known/oauth-authorization-server` (RFC 8414).
3. It registers itself at `POST /oauth/register` (dynamic client registration, RFC 7591). Redirect URIs must be HTTPS, or HTTP on a loopback host.
4. It sends you to `GET /oauth/authorize` with PKCE (`S256` only). If you are signed out you go through Google sign-in first and come back. The consent page shows the app's name and where you'll return to.
5. It exchanges the code at `POST /oauth/token`, then calls `/mcp` with `Authorization: Bearer <token>`.

Security properties:

- Access tokens last 1 hour, refresh tokens 30 days and rotate on every use. Authorization codes last 5 minutes and work once.
- Only SHA-256 hashes of codes, tokens and client secrets are stored (`oauth_*` tables, migration `0004_oauth.sql`).
- Confidential clients must present their secret; public clients rely on PKCE.
- The consent form carries a single-use nonce cookie and checks the `Origin` header. Its Content-Security-Policy allows form submission only to this app and the registered redirect origin.
- `/oauth/*` and `/mcp` share the API rate limit.
- Disconnecting deletes the grant and every token issued under it.

## Configuration

No new environment variables. `APP_ORIGIN` must be the public HTTPS address, because it is the OAuth issuer and the `resource` assistants are bound to. The MCP server is stateless (no MCP sessions), so it works with several instances and on Vercel.

## Endpoints

| Method and path                                   | Purpose                                                                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------- |
| `POST /mcp`                                       | MCP Streamable HTTP endpoint (JSON responses). `GET` and `DELETE` return 405. |
| `GET /.well-known/oauth-protected-resource[/mcp]` | Protected-resource metadata                                                   |
| `GET /.well-known/oauth-authorization-server`     | Authorization-server metadata                                                 |
| `POST /oauth/register`                            | Dynamic client registration                                                   |
| `GET`, `POST /oauth/authorize`                    | Consent page and decision                                                     |
| `POST /oauth/token`                               | Authorization-code and refresh-token grants                                   |
| `POST /oauth/revoke`                              | Token revocation (RFC 7009)                                                   |
| `GET /api/v1/connections`                         | Signed-in: the connector address and your approved assistants                 |
| `DELETE /api/v1/connections/:id`                  | Signed-in: disconnect an assistant                                            |

## Currency

Assistants can only add transactions in the currency from Settings, the same as the web form. `add_transaction` takes an optional `currency` only as a check: when the user names a different currency, the tool refuses and asks for the amount in their own currency, rather than storing it or relabelling it.

## Errors

Every tool failure comes back as a normal tool result with `isError: true` and one plain sentence: what was wrong, how to fix it, and, for writes, whether anything changed ("Nothing was saved."). Assistants relay these instead of reporting a broken connector.

- Tool schemas are deliberately loose (numbers as text, lowercase or symbol currencies, `today`/`yesterday`), and the values are checked inside the tool. Strict schemas would make the MCP SDK reject a slip with a protocol validation error, which assistants show as the connector failing.
- Application error codes are mapped to sentences in `apps/api/src/mcp.ts`; unexpected errors are logged and returned without internal details.
- If the database is unreachable while checking the token, `/mcp` answers 503 with a JSON-RPC error and `Retry-After`.
