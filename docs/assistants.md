# Assistant connectors (Claude, ChatGPT)

Personal Finance exposes a [Model Context Protocol](https://modelcontextprotocol.io) server so assistants such as Claude and ChatGPT can read and add transactions for you, including from their voice modes. For example: "I spent €12 at Mercadona on groceries", "How much did I spend on dining in November?", "Am I over budget this month?"

## Connect an assistant

The connector address is `<APP_ORIGIN>/mcp`, for example `https://personal-finance-henna-six.vercel.app/mcp`. Settings › Connected apps shows it with a copy button.

- **Claude:** Customize › Connectors, add a custom connector and paste the address. Claude calls the server from Anthropic's cloud, so the app must be reachable on the public internet.
- **ChatGPT:** Plugins › + › Add custom MCP server, paste the address and choose OAuth. Custom MCP servers are available to ChatGPT Business and Enterprise/Edu workspaces.

The assistant then opens a sign-in window. Sign in with Google as usual, then approve access. Reading is always included; adding and deleting transactions is a checkbox you can leave off. Settings › Connected apps lists every approved assistant with when it was last used, and **Disconnect** revokes it immediately.

## Tools

| Tool                  | Access | What it does                                                                                                                       |
| --------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `list_categories`     | read   | Income and expense categories with their IDs                                                                                       |
| `search_transactions` | read   | Filter by text, dates, category, type and amount; returns the newest matches plus totals for every match                           |
| `get_summary`         | read   | Income, expenses, net savings, savings rate and top spending categories for a month or year                                        |
| `get_budget_status`   | read   | Spent against budget for each category, with what is left or over                                                                  |
| `add_transaction`     | write  | Records an expense or income; the category decides which. Accepts an optional `idempotency_key` so retries never create duplicates |
| `delete_transaction`  | write  | Deletes one transaction by ID, for undoing a mistaken entry                                                                        |

Write tools are listed for every connection, but on a read-only connection they change nothing and explain how to reconnect with write access. The server's instructions ask assistants to read the details back and get confirmation before adding or deleting; the tools also carry MCP `readOnlyHint` and `destructiveHint` annotations so clients can prompt.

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
