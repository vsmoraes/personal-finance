import type { Client } from "@libsql/client";

import type { Store } from "./index.js";

/** A client registered by an assistant such as Claude or ChatGPT (RFC 7591). */
export type OAuthClient = {
  id: string;
  name: string;
  redirectUris: string[];
  /** SHA-256 of the client secret; empty for public clients using PKCE only. */
  secretHash: string;
  createdAt: string;
};
export type OAuthCode = {
  clientId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  resource: string;
  expiresAt: string;
};
/** One person's approval of one client: the unit shown and revoked in Settings. */
export type OAuthGrant = {
  id: string;
  clientId: string;
  clientName: string;
  userId: string;
  scope: string;
  createdAt: string;
  lastUsedAt: string;
};
export type TokenKind = "access" | "refresh";
export type OAuthDatabase = {
  createClient(client: OAuthClient): Promise<void>;
  getClient(id: string): Promise<OAuthClient | undefined>;
  createCode(codeHash: string, code: OAuthCode): Promise<void>;
  /** Returns the code once and deletes it, so a code cannot be replayed. */
  takeCode(codeHash: string): Promise<OAuthCode | undefined>;
  upsertGrant(
    id: string,
    clientId: string,
    userId: string,
    scope: string,
  ): Promise<string>;
  createToken(
    tokenHash: string,
    kind: TokenKind,
    grantId: string,
    scope: string,
    expiresAt: string,
  ): Promise<void>;
  /** A live token and its grant, or undefined when expired, revoked or unknown. */
  findToken(
    tokenHash: string,
    kind: TokenKind,
  ): Promise<(OAuthGrant & { scope: string }) | undefined>;
  deleteToken(tokenHash: string): Promise<void>;
  touchGrant(grantId: string): Promise<void>;
  listGrants(userId: string): Promise<OAuthGrant[]>;
  /** Deletes the grant and every token issued under it. */
  deleteGrant(id: string, userId: string): Promise<boolean>;
};

type Row = Record<string, unknown>;
type Executor = {
  run(sql: string, args: (string | null)[]): Promise<number>;
  all(sql: string, args: (string | null)[]): Promise<Row[]>;
};

const text = (value: unknown) => (typeof value === "string" ? value : "");
const now = () => new Date().toISOString();
const grantColumns =
  "oauth_grants.id, oauth_grants.client_id, oauth_clients.name AS client_name, oauth_grants.user_id, oauth_grants.scope, oauth_grants.created_at, oauth_grants.last_used_at";
const toGrant = (row: Row): OAuthGrant => ({
  id: text(row["id"]),
  clientId: text(row["client_id"]),
  clientName: text(row["client_name"]),
  userId: text(row["user_id"]),
  scope: text(row["scope"]),
  createdAt: text(row["created_at"]),
  lastUsedAt: text(row["last_used_at"]),
});

/** One implementation over a minimal SQL executor, shared by SQLite and Turso. */
function oauthDatabase(db: Executor): OAuthDatabase {
  return {
    async createClient(client) {
      await db.run(
        "INSERT INTO oauth_clients (id, name, redirect_uris, secret_hash, created_at) VALUES (?, ?, ?, ?, ?)",
        [
          client.id,
          client.name,
          JSON.stringify(client.redirectUris),
          client.secretHash,
          client.createdAt,
        ],
      );
    },
    async getClient(id) {
      const [row] = await db.all(
        "SELECT id, name, redirect_uris, secret_hash, created_at FROM oauth_clients WHERE id = ?",
        [id],
      );
      if (!row) return undefined;
      let redirectUris: string[] = [];
      try {
        const parsed: unknown = JSON.parse(text(row["redirect_uris"]));
        if (Array.isArray(parsed))
          redirectUris = parsed.filter(
            (value): value is string => typeof value === "string",
          );
      } catch {
        redirectUris = [];
      }
      return {
        id: text(row["id"]),
        name: text(row["name"]),
        redirectUris,
        secretHash: text(row["secret_hash"]),
        createdAt: text(row["created_at"]),
      };
    },
    async createCode(codeHash, code) {
      await db.run(
        "INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scope, resource, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
          codeHash,
          code.clientId,
          code.userId,
          code.redirectUri,
          code.codeChallenge,
          code.scope,
          code.resource,
          code.expiresAt,
        ],
      );
    },
    async takeCode(codeHash) {
      const [row] = await db.all(
        "SELECT client_id, user_id, redirect_uri, code_challenge, scope, resource, expires_at FROM oauth_codes WHERE code_hash = ?",
        [codeHash],
      );
      if (!row) return undefined;
      // Only the caller that deletes the row may use the code.
      const deleted = await db.run(
        "DELETE FROM oauth_codes WHERE code_hash = ?",
        [codeHash],
      );
      if (!deleted) return undefined;
      const code: OAuthCode = {
        clientId: text(row["client_id"]),
        userId: text(row["user_id"]),
        redirectUri: text(row["redirect_uri"]),
        codeChallenge: text(row["code_challenge"]),
        scope: text(row["scope"]),
        resource: text(row["resource"]),
        expiresAt: text(row["expires_at"]),
      };
      return code.expiresAt > now() ? code : undefined;
    },
    async upsertGrant(id, clientId, userId, scope) {
      await db.run(
        "INSERT INTO oauth_grants (id, client_id, user_id, scope, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, NULL) ON CONFLICT(client_id, user_id) DO UPDATE SET scope = excluded.scope",
        [id, clientId, userId, scope, now()],
      );
      const [row] = await db.all(
        "SELECT id FROM oauth_grants WHERE client_id = ? AND user_id = ?",
        [clientId, userId],
      );
      return text(row?.["id"]);
    },
    async createToken(tokenHash, kind, grantId, scope, expiresAt) {
      await db.run(
        "INSERT INTO oauth_tokens (token_hash, kind, grant_id, scope, expires_at) VALUES (?, ?, ?, ?, ?)",
        [tokenHash, kind, grantId, scope, expiresAt],
      );
    },
    async findToken(tokenHash, kind) {
      const [row] = await db.all(
        `SELECT ${grantColumns}, oauth_tokens.scope AS token_scope FROM oauth_tokens JOIN oauth_grants ON oauth_grants.id = oauth_tokens.grant_id JOIN oauth_clients ON oauth_clients.id = oauth_grants.client_id WHERE oauth_tokens.token_hash = ? AND oauth_tokens.kind = ? AND oauth_tokens.expires_at > ?`,
        [tokenHash, kind, now()],
      );
      return row
        ? { ...toGrant(row), scope: text(row["token_scope"]) }
        : undefined;
    },
    async deleteToken(tokenHash) {
      await db.run("DELETE FROM oauth_tokens WHERE token_hash = ?", [
        tokenHash,
      ]);
    },
    async touchGrant(grantId) {
      await db.run("UPDATE oauth_grants SET last_used_at = ? WHERE id = ?", [
        now(),
        grantId,
      ]);
    },
    async listGrants(userId) {
      const rows = await db.all(
        `SELECT ${grantColumns} FROM oauth_grants JOIN oauth_clients ON oauth_clients.id = oauth_grants.client_id WHERE oauth_grants.user_id = ? ORDER BY oauth_grants.created_at DESC`,
        [userId],
      );
      return rows.map(toGrant);
    },
    async deleteGrant(id, userId) {
      const [row] = await db.all(
        "SELECT id FROM oauth_grants WHERE id = ? AND user_id = ?",
        [id, userId],
      );
      if (!row) return false;
      await db.run("DELETE FROM oauth_tokens WHERE grant_id = ?", [id]);
      await db.run("DELETE FROM oauth_grants WHERE id = ?", [id]);
      return true;
    },
  };
}

export function sqliteOAuth(store: Store): OAuthDatabase {
  const db = store.sqlite;
  return oauthDatabase({
    run: (sql, args) => Promise.resolve(db.prepare(sql).run(...args).changes),
    all: (sql, args) => Promise.resolve(db.prepare(sql).all(...args) as Row[]),
  });
}

export function tursoOAuth(client: Client): OAuthDatabase {
  return oauthDatabase({
    run: async (sql, args) =>
      (await client.execute({ sql, args })).rowsAffected,
    all: async (sql, args) =>
      (await client.execute({ sql, args })).rows as unknown as Row[],
  });
}
