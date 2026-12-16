-- Every piece of financial data now belongs to exactly one account.
-- Data recorded before accounts existed is deleted, as agreed; sign-ins stay.
DROP TABLE IF EXISTS oauth_tokens;
DROP TABLE IF EXISTS oauth_codes;
DROP TABLE IF EXISTS oauth_grants;
DROP TABLE IF EXISTS import_rows;
DROP TABLE IF EXISTS imports;
DROP TABLE IF EXISTS transactions;
DROP TABLE IF EXISTS budgets;
DROP TABLE IF EXISTS recurring_commitments;
DROP TABLE IF EXISTS categorization_rules;
DROP TABLE IF EXISTS scenarios;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS application_settings;
DROP TABLE IF EXISTS audit_events;
DROP TABLE IF EXISTS idempotency_keys;
DROP TABLE IF EXISTS legacy_exchange_rates;
DROP TABLE IF EXISTS exchange_rates;

-- People. The verified Google email matches household invites; language is
-- the one setting that belongs to the person rather than the account.
ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT '';
CREATE INDEX users_email ON users(email);

-- Accounts and who may open them. `kind` is repeated on the membership so
-- one unique index allows one personal account and at most one household.
CREATE TABLE accounts (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('personal', 'household')), name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE account_members (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK(kind IN ('personal', 'household')), joined_at TEXT NOT NULL, PRIMARY KEY (account_id, user_id));
CREATE UNIQUE INDEX account_members_one_per_kind ON account_members(user_id, kind);
CREATE TABLE household_invites (id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, email TEXT NOT NULL, invited_by TEXT REFERENCES users(id) ON DELETE SET NULL, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX household_invites_account_email ON household_invites(account_id, email);
CREATE INDEX household_invites_email ON household_invites(email);

-- Every existing person gets an empty personal account. Their settings and
-- default categories are added at startup by the account seeding step.
INSERT INTO accounts (id, kind, name, created_at) SELECT 'acct_' || id, 'personal', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users WHERE id <> 'system';
INSERT INTO account_members (account_id, user_id, kind, joined_at) SELECT 'acct_' || id, id, 'personal', strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users WHERE id <> 'system';

-- Finance tables. Keys start with the account and references carry it, so a
-- row can never point at another account's category or import.
CREATE TABLE application_settings (account_id TEXT NOT NULL PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, payload TEXT NOT NULL, version INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE categories (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id));
CREATE TABLE transactions (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, category_id TEXT NOT NULL, date TEXT NOT NULL, type INTEGER NOT NULL CHECK(type IN (1, 2)), currency TEXT NOT NULL, amount TEXT NOT NULL, counterparty TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL, dedup TEXT, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, category_id) REFERENCES categories(account_id, id));
CREATE UNIQUE INDEX transactions_dedup ON transactions(account_id, dedup);
CREATE INDEX transactions_date ON transactions(account_id, date, id);
CREATE INDEX transactions_category ON transactions(account_id, category_id);
CREATE TABLE budgets (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, category_id TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, category_id) REFERENCES categories(account_id, id));
CREATE TABLE recurring_commitments (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, category_id TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, category_id) REFERENCES categories(account_id, id));
CREATE TABLE categorization_rules (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, category_id TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, category_id) REFERENCES categories(account_id, id));
CREATE TABLE scenarios (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id));
CREATE TABLE imports (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, payload TEXT NOT NULL, request TEXT NOT NULL, status TEXT NOT NULL, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id));
CREATE TABLE import_rows (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, import_id TEXT NOT NULL, payload TEXT NOT NULL, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id), FOREIGN KEY (account_id, import_id) REFERENCES imports(account_id, id) ON DELETE CASCADE);
CREATE TABLE audit_events (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, entity TEXT NOT NULL, action TEXT NOT NULL, entity_id TEXT NOT NULL, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id));
CREATE TABLE idempotency_keys (account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, id TEXT NOT NULL, hash TEXT NOT NULL, payload TEXT NOT NULL, created_by_user_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (account_id, id));

-- Assistant connections are made for one account.
CREATE TABLE oauth_grants (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES oauth_clients(id), user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, scope TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT);
CREATE UNIQUE INDEX oauth_grants_client_user_account ON oauth_grants(client_id, user_id, account_id);
CREATE INDEX oauth_grants_account ON oauth_grants(account_id);
CREATE TABLE oauth_codes (code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, user_id TEXT NOT NULL, account_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, code_challenge TEXT NOT NULL, scope TEXT NOT NULL, resource TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE oauth_tokens (token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, grant_id TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE, scope TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE INDEX oauth_tokens_grant ON oauth_tokens(grant_id);
