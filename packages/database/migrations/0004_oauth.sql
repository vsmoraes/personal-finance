CREATE TABLE oauth_clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, secret_hash TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE oauth_grants (id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES oauth_clients(id), user_id TEXT NOT NULL REFERENCES users(id), scope TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT);
CREATE UNIQUE INDEX oauth_grants_client_user ON oauth_grants(client_id, user_id);
CREATE TABLE oauth_codes (code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, user_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, code_challenge TEXT NOT NULL, scope TEXT NOT NULL, resource TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE oauth_tokens (token_hash TEXT PRIMARY KEY, kind TEXT NOT NULL, grant_id TEXT NOT NULL REFERENCES oauth_grants(id), scope TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE INDEX oauth_tokens_grant ON oauth_tokens(grant_id);
