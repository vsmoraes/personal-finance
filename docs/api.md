# REST API

All financial endpoints are under `/api/v1`. See [OpenAPI](openapi.json), generated from Protobuf descriptors and route registrations, for paths and message schemas. All requests and responses follow standard Protobuf JSON: camel-case fields, symbolic enum names, and decimal-string int64 values. Default-valued scalar fields may be omitted. Unknown body fields are rejected.

## Accounts

Every finance request names its account in the `X-Account-Id` header; download links may use `?account=<id>` instead. Without one the server answers 400 `ACCOUNT_REQUIRED`. An account the signed-in person does not belong to is answered with 404 `ACCOUNT_NOT_FOUND`, never with its data.

| Method and path                          | Does                                                                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `GET /accounts`                          | The person's accounts (personal first) with members and pending invites, invites addressed to them, and their personal account ID |
| `POST /households` `{name}`              | Creates a household with the person as its first member; 409 `ALREADY_IN_HOUSEHOLD` if they are in one                            |
| `PATCH /accounts/:id` `{name}`           | Renames a household                                                                                                               |
| `DELETE /accounts/:id`                   | Deletes a household and all its data                                                                                              |
| `POST /accounts/:id/invites` `{email}`   | Invites a Google email address; no email is sent                                                                                  |
| `DELETE /accounts/:id/invites/:inviteId` | Cancels an invite                                                                                                                 |
| `DELETE /accounts/:id/members/:userId`   | Removes a member, or leaves when it is the person themselves; the last member out deletes the household                           |
| `POST /invites/:id/accept` / `decline`   | Answers an invite addressed to the person's verified email                                                                        |
| `DELETE /profile`                        | Deletes the person, their personal account and data, and signs them out                                                           |

Settings are per account, except `language`, which is the person's own and follows them into every account.

`GET /healthz` checks process health; `GET /readyz` verifies the database is readable. Responses carry `X-Request-Id`. Errors use `application/problem+json` with `type`, `title`, `status`, stable `code`, and `requestId`.

## Transactions

```http
POST /api/v1/transactions
Content-Type: application/json
Idempotency-Key: <unique-operation-key>

{
  "date": {"year": 2026, "month": 1, "day": 15},
  "type": "TRANSACTION_TYPE_EXPENSE",
  "categoryId": "groceries",
  "amount": {"minorUnits": "1234", "currencyCode": "EUR"},
  "includeInBudget": true
}
```

The example amount is synthetic. The server assigns ID, timestamps, version, base amount, and categorization metadata. A successful create returns 201. Use `PATCH /transactions/:id` with the complete editable message and current `version`; this API's PATCH semantics replace the editable state, rather than merge omitted fields. Server-owned identity and audit fields cannot be overridden. A stale version returns 409. Deleting requires `If-Match: <version>` and returns 204 without a body.

`GET /transactions` returns one page of `transactions` plus `totals`: income, expenses, net savings and a count for every transaction matching the filter (not only the page), one entry per currency. Filters are `search`, `startDate`, `endDate`, `type`, `categoryId`, `currencyCode`, `counterparty`, `minMinorUnits` and `maxMinorUnits`.

A budget whose category, currency and start month match an existing budget is rejected with 409 `BUDGET_EXISTS`; edit the existing budget instead.

List filters: `page` (1-based), `pageSize` (maximum 100), `search`, `startDate`, `endDate`, `type`, `categoryId`, `currencyCode`, `counterparty`, `minMinorUnits`, `maxMinorUnits`, `sort`, and `descending`. Sort fields are `date`, `amount` (persisted base amount), `counterparty`, and `createdAt`; ID breaks ties. Original-amount filters should be paired with a currency filter for meaningful comparisons. Response pagination includes total count.

## Configuration

Categories, budgets, recurring commitments, rules, and scenarios support list, get, create, update, and delete. Category deletion archives the category. Restore via PATCH. Configuration updates also use current versions; deletes use If-Match. `PUT /budgets/:year/:month` writes a specific category/currency/month override. `POST /budgets/copy` copies effective configured amounts between selected months or years. Recurring commitments are independent and are not duplicated by copying.

Settings are a single application-wide message. The default currency is a preference only and can be changed without rewriting existing entries. Language supports `en`, `es`, `pt-BR`.

## Reports

`/reports/dashboard`, `/reports/monthly`, `/reports/categories`, and `/reports/forecast` accept `year` and `currencyCode` (defaults to the entry currency setting); category reports accept `month` (0 means entire year). Forecast accepts optional `scenarioId` and `asOfDate`. Detail `rows` and `totals` are separate fields. Monthly rows always have twelve entries. Report amounts are original minor-unit strings for the selected currency. Transactions, budgets, commitments, and scenario overrides in other currencies are excluded. Optional budgets/variances distinguish absent budgets from zero. `savingsRate` is an exact integer count of basis points, or an empty value for zero income.

`/reports/daily` needs `year` and `month` and returns one row per day of that month, keyed `YYYY-MM-DD`; its totals carry the month's budget and variance. Every report row has `budgetedExpenses`: spending in budgeted categories that counts toward budgets, which is what `variance` is measured against. With a `scenarioId`, the forecast also returns `baseline`, the same year without that what-if. Every forecast returns `scenarioImpacts`: for each what-if, the year's net savings with it and the `difference` from the year without it.

`POST /budgets/move` takes `{month, fromCategoryId, toCategoryId, amount}` and moves that amount of budget for that month only, in one transaction: each category gets a budget for that month alone, and a budget that started that month and runs on moves to start the next month. It answers `400 BUDGET_TOO_SMALL` if the source would go below zero, and returns the two month budgets.

Transactions are a ledger. `PATCH /transactions/:id` changes only `categoryId` (to one of the same type), `note` and `includeInBudget`; any other difference is refused with `400 TRANSACTION_PERMANENT`. There is no delete. `POST /transactions/reverse` takes `{transactions: [{id, version}], note?}` (1–500) and answers `201` with the new entries: each has the negative amount, the original's date, type and category, and `reversesTransactionId`; the original gets `reversedByTransactionId`. A transaction can be reversed once (`409 ALREADY_REVERSED`) and a reversal cannot be reversed (`400 IS_REVERSAL`); a stale version cancels the whole request with `409 CONFLICT`. Changing the category of one side of a pair moves the other too. Creating or importing a transaction with an amount of zero or below answers `400 INVALID_AMOUNT`, and the link fields are ignored on input.

`GET /preferences` and `PATCH /preferences` read and change the signed-in person's own `language` (en, es, pt-BR), `theme` (system, light, dark) and `dateFormat` (empty, `dd/MM/yyyy`, `MM/dd/yyyy`, `yyyy-MM-dd` or `d MMM yyyy`), `colorScheme` (empty for the default, one of `zinc-purple`, `slate-indigo`, `navy-blurple`, `navy-gold`, `slate-pink`, `stone-teal`, or `custom:<zinc|slate|stone|navy>:<hue 0-359>:<soft|standard|vivid>`) and `sameColorsEverywhere` (keep their colours instead of each account's). They need no account. `PATCH /settings` changes the account's settings, including `locale` (a BCP 47 tag used to write amounts, or empty for each person's language) and `colorScheme` (the account's colours, written the same way; anything else is refused with `INVALID_COLOR_SCHEME`); it never changes anyone's language, theme, colours or date format.

## Imports and exports

`POST /imports` receives a filename, base64 CSV content, source, mapping, and parsing preferences; empty mappings return header detection. A mapped request persists a normalized preview with row errors, duplicate flags, and rule reasons. `POST /imports/:id/confirm` requires an idempotency header; the import ID itself is the durable idempotency scope. Any invalid row prevents all writes. `/imports/:id/errors` downloads row errors. `GET /export?format=csv` exports transactions; `format=json` exports all financial resources and settings.

## Limits and error codes

JSON bodies are limited to 3 MB; decoded CSV to 2 MB and 10,000 rows. API rate limits are 1,200 requests per minute per client address. Production does not enable cross-origin requests. Typical error codes: `INVALID_INPUT`, `INVALID_AMOUNT`, `INVALID_DATE`, `INVALID_CURRENCY`, `CATEGORY_TYPE_MISMATCH`, `CATEGORY_ARCHIVED`, `CONFLICT`, `BUDGET_EXISTS`, `IMPORT_INVALID`, `IDEMPOTENCY_CONFLICT`, `NOT_FOUND`, `DATABASE_BUSY`, and `INTERNAL_ERROR`. Database lock errors return 503 and may be retried; invalid requests return 400/422, absent resources 404, concurrency conflicts 409. Browser messages translate codes rather than displaying server exception text.

Exchange-rate endpoints have been removed. Conversion fields in the v1 Protobuf descriptors are deprecated and ignored; they are retained only to avoid reusing wire numbers. `Settings.defaultCurrency` is a preference, not a conversion target, and may be changed after recording transactions. CSV/JSON exports contain original money only. Amount sorting groups entries by ISO currency before comparing minor units.
