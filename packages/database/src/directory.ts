import { createHash, randomUUID } from "node:crypto";

import { DomainError } from "../../domain/src/money.js";
import {
  deletionStatements,
  issueMembership,
  type Membership,
  seedStatements,
} from "./account.js";
import type { Engine, Params, Row } from "./sql.js";

export type AuthUser = {
  id: string;
  displayName: string;
  pictureUrl: string;
  email: string;
  language: string;
  /** system, light or dark; empty until chosen. */
  theme: string;
  /** A date pattern such as dd/MM/yyyy; empty follows the language. */
  dateFormat: string;
  /** A colour scheme ID or custom scheme; empty is the default. */
  colorScheme: string;
  /** Keep these colours in every account instead of each account's own. */
  sameColorsEverywhere: boolean;
};
export type GoogleProfile = {
  sub: string;
  name?: string;
  picture?: string;
  /** Only a verified address is stored; it is what invites are matched on. */
  email?: string;
};
export type AccountKind = "personal" | "household";
export type Member = { id: string; displayName: string; pictureUrl: string };
export type AccountSummary = {
  id: string;
  kind: AccountKind;
  name: string;
  members: Member[];
  /** Pending invites; households only. */
  invites: { id: string; email: string; createdAt: string }[];
};
export type InviteSummary = {
  id: string;
  householdId: string;
  householdName: string;
  invitedBy: string;
  createdAt: string;
};

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const text = (value: unknown) => (typeof value === "string" ? value : "");
const now = () => new Date().toISOString();
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const safeName = (profile: GoogleProfile) =>
  profile.name?.trim().slice(0, 160) || "Google user";
const safePicture = (profile: GoogleProfile) => {
  try {
    const url = new URL(profile.picture ?? "");
    return url.protocol === "https:" &&
      url.hostname.endsWith(".googleusercontent.com")
      ? url.href
      : "";
  } catch {
    return "";
  }
};
const toUser = (row: Row): AuthUser => ({
  id: text(row["id"]),
  displayName: text(row["display_name"]),
  pictureUrl: text(row["picture_url"]),
  email: text(row["email"]),
  language: text(row["language"]),
  theme: text(row["theme"]),
  dateFormat: text(row["date_format"]),
  colorScheme: text(row["color_scheme"]),
  sameColorsEverywhere: Number(row["same_colors_everywhere"] ?? 0) === 1,
});
function constraint(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /UNIQUE|constraint/i.test(message);
}

/**
 * Everything shared across accounts: people, sign-ins, accounts, members and
 * invites. It never reads finance tables, and it is the only place that
 * issues the memberships an account connection requires.
 */
export function createDirectory(engine: Engine) {
  const userColumns =
    "id, display_name, picture_url, email, language, theme, date_format, color_scheme, same_colors_everywhere";
  async function one(sql: string, params: Params) {
    const [row] = await engine.all(sql, params);
    return row;
  }
  async function household(userId: string) {
    return one(
      "SELECT account_id FROM account_members WHERE user_id = ? AND kind = 'household'",
      [userId],
    );
  }
  function newAccount(
    id: string,
    kind: AccountKind,
    name: string,
    userId: string,
  ) {
    return [
      {
        sql: "INSERT INTO accounts (id, kind, name, created_at) VALUES (?, ?, ?, ?)",
        params: [id, kind, name, now()],
      },
      {
        sql: "INSERT INTO account_members (account_id, user_id, kind, joined_at) VALUES (?, ?, ?, ?)",
        params: [id, userId, kind, now()],
      },
      ...seedStatements(id, userId),
    ];
  }
  /** Removes an account and everything that hangs off it, atomically. */
  function accountRemoval(accountId: string) {
    return [
      ...deletionStatements(accountId),
      {
        sql: "DELETE FROM oauth_tokens WHERE grant_id IN (SELECT id FROM oauth_grants WHERE account_id = ?)",
        params: [accountId],
      },
      {
        sql: "DELETE FROM oauth_codes WHERE account_id = ?",
        params: [accountId],
      },
      {
        sql: "DELETE FROM oauth_grants WHERE account_id = ?",
        params: [accountId],
      },
      {
        sql: "DELETE FROM household_invites WHERE account_id = ?",
        params: [accountId],
      },
      {
        sql: "DELETE FROM account_members WHERE account_id = ?",
        params: [accountId],
      },
      { sql: "DELETE FROM accounts WHERE id = ?", params: [accountId] },
    ];
  }
  /** One person's way out of a household; the last one out deletes it. */
  async function departure(accountId: string, userId: string) {
    const [count] = await engine.all(
      "SELECT COUNT(*) AS members FROM account_members WHERE account_id = ?",
      [accountId],
    );
    if (Number(count?.["members"] ?? 0) <= 1) return accountRemoval(accountId);
    return [
      {
        sql: "DELETE FROM oauth_tokens WHERE grant_id IN (SELECT id FROM oauth_grants WHERE account_id = ? AND user_id = ?)",
        params: [accountId, userId],
      },
      {
        sql: "DELETE FROM oauth_grants WHERE account_id = ? AND user_id = ?",
        params: [accountId, userId],
      },
      {
        sql: "DELETE FROM oauth_codes WHERE account_id = ? AND user_id = ?",
        params: [accountId, userId],
      },
      {
        sql: "DELETE FROM account_members WHERE account_id = ? AND user_id = ?",
        params: [accountId, userId],
      },
    ];
  }

  const directory = {
    async findOrCreateUser(profile: GoogleProfile): Promise<AuthUser> {
      const email = profile.email ? normalizeEmail(profile.email) : "";
      const existing = await one(
        `SELECT ${userColumns} FROM users WHERE google_sub = ?`,
        [profile.sub],
      );
      const id = existing ? text(existing["id"]) : randomUUID();
      if (existing)
        await engine.run(
          "UPDATE users SET display_name = ?, picture_url = ?, email = ? WHERE id = ?",
          [safeName(profile), safePicture(profile), email, id],
        );
      else
        await engine.run(
          "INSERT INTO users (id, google_sub, display_name, picture_url, created_at, email) VALUES (?, ?, ?, ?, ?, ?)",
          [
            id,
            profile.sub,
            safeName(profile),
            safePicture(profile),
            now(),
            email,
          ],
        );
      await directory.ensurePersonalAccount(id);
      const row = await one(`SELECT ${userColumns} FROM users WHERE id = ?`, [
        id,
      ]);
      if (!row) throw new Error("USER_CREATE_FAILED");
      return toUser(row);
    },
    /** Every person has exactly one personal account; this creates it once. */
    async ensurePersonalAccount(userId: string): Promise<void> {
      const found = await one(
        "SELECT account_id FROM account_members WHERE user_id = ? AND kind = 'personal'",
        [userId],
      );
      if (found) return;
      try {
        await engine.batch(
          newAccount(`acct_${randomUUID()}`, "personal", "", userId),
        );
      } catch (error) {
        // A parallel sign-in created it first.
        if (!constraint(error)) throw error;
      }
    },
    /** Accounts created by the migration get their settings and categories. */
    async seedMissingAccounts(): Promise<void> {
      const rows = await engine.all(
        "SELECT accounts.id, account_members.user_id FROM accounts JOIN account_members ON account_members.account_id = accounts.id WHERE accounts.id NOT IN (SELECT account_id FROM application_settings)",
      );
      for (const row of rows)
        await engine.batch(
          seedStatements(text(row["id"]), text(row["user_id"])),
        );
    },
    async createSession(userId: string, token: string, expiresAt: string) {
      await engine.run(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
        [hash(token), userId, expiresAt],
      );
    },
    async sessionUser(token: string): Promise<AuthUser | undefined> {
      const row = await one(
        "SELECT users.id, users.display_name, users.picture_url, users.email, users.language, users.theme, users.date_format, users.color_scheme, users.same_colors_everywhere FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?",
        [hash(token), now()],
      );
      return row ? toUser(row) : undefined;
    },
    async deleteSession(token: string) {
      await engine.run("DELETE FROM sessions WHERE token_hash = ?", [
        hash(token),
      ]);
    },
    /** A person's own language, appearance and date format. */
    async setPreferences(
      userId: string,
      preferences: {
        language: string;
        theme: string;
        dateFormat: string;
        colorScheme: string;
        sameColorsEverywhere: boolean;
      },
    ) {
      await engine.run(
        "UPDATE users SET language = ?, theme = ?, date_format = ?, color_scheme = ?, same_colors_everywhere = ? WHERE id = ?",
        [
          preferences.language.slice(0, 16),
          preferences.theme.slice(0, 16),
          preferences.dateFormat.slice(0, 32),
          preferences.colorScheme.slice(0, 40),
          preferences.sameColorsEverywhere ? 1 : 0,
          userId,
        ],
      );
    },
    async setLanguage(userId: string, language: string) {
      await engine.run("UPDATE users SET language = ? WHERE id = ?", [
        language.slice(0, 16),
        userId,
      ]);
    },

    /**
     * The only way to obtain a membership: a database check that this person
     * belongs to this account. Anything else is "not found", so the answer
     * never confirms that someone else's account exists.
     */
    async membership(userId: string, accountId: string): Promise<Membership> {
      const row = accountId
        ? await one(
            "SELECT kind FROM account_members WHERE account_id = ? AND user_id = ?",
            [accountId, userId],
          )
        : undefined;
      if (!row) throw new DomainError("ACCOUNT_NOT_FOUND", 404);
      return issueMembership({
        accountId,
        userId,
        kind: text(row["kind"]) === "household" ? "household" : "personal",
      });
    },
    async personalAccountId(userId: string): Promise<string> {
      const row = await one(
        "SELECT account_id FROM account_members WHERE user_id = ? AND kind = 'personal'",
        [userId],
      );
      if (!row) throw new DomainError("ACCOUNT_NOT_FOUND", 404);
      return text(row["account_id"]);
    },
    async accounts(userId: string): Promise<AccountSummary[]> {
      const rows = await engine.all(
        "SELECT accounts.id, accounts.kind, accounts.name FROM account_members JOIN accounts ON accounts.id = account_members.account_id WHERE account_members.user_id = ? ORDER BY accounts.kind DESC",
        [userId],
      );
      const result: AccountSummary[] = [];
      for (const row of rows) {
        const id = text(row["id"]);
        const kind =
          text(row["kind"]) === "household" ? "household" : "personal";
        const members = (
          await engine.all(
            "SELECT users.id, users.display_name, users.picture_url FROM account_members JOIN users ON users.id = account_members.user_id WHERE account_members.account_id = ? ORDER BY account_members.joined_at",
            [id],
          )
        ).map((member) => ({
          id: text(member["id"]),
          displayName: text(member["display_name"]),
          pictureUrl: text(member["picture_url"]),
        }));
        const invites =
          kind === "household"
            ? (
                await engine.all(
                  "SELECT id, email, created_at FROM household_invites WHERE account_id = ? ORDER BY created_at",
                  [id],
                )
              ).map((invite) => ({
                id: text(invite["id"]),
                email: text(invite["email"]),
                createdAt: text(invite["created_at"]),
              }))
            : [];
        result.push({ id, kind, name: text(row["name"]), members, invites });
      }
      return result;
    },

    async createHousehold(userId: string, name: string): Promise<string> {
      const clean = name.trim().slice(0, 60);
      if (!clean) throw new DomainError("NAME_REQUIRED", 400);
      if (await household(userId))
        throw new DomainError("ALREADY_IN_HOUSEHOLD", 409);
      const id = `acct_${randomUUID()}`;
      try {
        await engine.batch(newAccount(id, "household", clean, userId));
      } catch (error) {
        if (constraint(error))
          throw new DomainError("ALREADY_IN_HOUSEHOLD", 409);
        throw error;
      }
      return id;
    },
    async renameHousehold(membership: Membership, name: string) {
      if (membership.kind !== "household")
        throw new DomainError("NOT_A_HOUSEHOLD", 400);
      const clean = name.trim().slice(0, 60);
      if (!clean) throw new DomainError("NAME_REQUIRED", 400);
      await engine.run("UPDATE accounts SET name = ? WHERE id = ?", [
        clean,
        membership.accountId,
      ]);
    },
    async invite(membership: Membership, email: string) {
      if (membership.kind !== "household")
        throw new DomainError("NOT_A_HOUSEHOLD", 400);
      const address = normalizeEmail(email);
      if (!emailPattern.test(address) || address.length > 254)
        throw new DomainError("INVALID_EMAIL", 400);
      const member = await one(
        "SELECT 1 FROM account_members JOIN users ON users.id = account_members.user_id WHERE account_members.account_id = ? AND users.email = ?",
        [membership.accountId, address],
      );
      if (member) throw new DomainError("ALREADY_MEMBER", 409);
      await engine.run(
        "INSERT INTO household_invites (id, account_id, email, invited_by, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id, email) DO NOTHING",
        [randomUUID(), membership.accountId, address, membership.userId, now()],
      );
    },
    async cancelInvite(membership: Membership, inviteId: string) {
      const changed = await engine.run(
        "DELETE FROM household_invites WHERE id = ? AND account_id = ?",
        [inviteId, membership.accountId],
      );
      if (!changed) throw new DomainError("INVITE_NOT_FOUND", 404);
    },
    /** Pending invites addressed to this person's verified email. */
    async invitesFor(user: AuthUser): Promise<InviteSummary[]> {
      if (!user.email) return [];
      return (
        await engine.all(
          "SELECT household_invites.id, household_invites.account_id, accounts.name, household_invites.created_at, users.display_name AS invited_by FROM household_invites JOIN accounts ON accounts.id = household_invites.account_id LEFT JOIN users ON users.id = household_invites.invited_by WHERE household_invites.email = ? AND household_invites.account_id NOT IN (SELECT account_id FROM account_members WHERE user_id = ?) ORDER BY household_invites.created_at",
          [user.email, user.id],
        )
      ).map((row) => ({
        id: text(row["id"]),
        householdId: text(row["account_id"]),
        householdName: text(row["name"]),
        invitedBy: text(row["invited_by"]),
        createdAt: text(row["created_at"]),
      }));
    },
    async acceptInvite(user: AuthUser, inviteId: string): Promise<string> {
      const invite = user.email
        ? await one(
            "SELECT account_id FROM household_invites WHERE id = ? AND email = ?",
            [inviteId, user.email],
          )
        : undefined;
      if (!invite) throw new DomainError("INVITE_NOT_FOUND", 404);
      if (await household(user.id))
        throw new DomainError("ALREADY_IN_HOUSEHOLD", 409);
      const accountId = text(invite["account_id"]);
      try {
        await engine.batch([
          {
            sql: "INSERT INTO account_members (account_id, user_id, kind, joined_at) VALUES (?, ?, 'household', ?)",
            params: [accountId, user.id, now()],
          },
          {
            sql: "DELETE FROM household_invites WHERE id = ?",
            params: [inviteId],
          },
        ]);
      } catch (error) {
        if (constraint(error))
          throw new DomainError("ALREADY_IN_HOUSEHOLD", 409);
        throw error;
      }
      return accountId;
    },
    async declineInvite(user: AuthUser, inviteId: string) {
      const changed = user.email
        ? await engine.run(
            "DELETE FROM household_invites WHERE id = ? AND email = ?",
            [inviteId, user.email],
          )
        : 0;
      if (!changed) throw new DomainError("INVITE_NOT_FOUND", 404);
    },
    /** Any member may remove any other member, or themselves (leaving). */
    async removeMember(membership: Membership, userId: string) {
      if (membership.kind !== "household")
        throw new DomainError("NOT_A_HOUSEHOLD", 400);
      const target = await one(
        "SELECT 1 FROM account_members WHERE account_id = ? AND user_id = ?",
        [membership.accountId, userId],
      );
      if (!target) throw new DomainError("MEMBER_NOT_FOUND", 404);
      await engine.batch(await departure(membership.accountId, userId));
    },
    async deleteHousehold(membership: Membership) {
      if (membership.kind !== "household")
        throw new DomainError("NOT_A_HOUSEHOLD", 400);
      await engine.batch(accountRemoval(membership.accountId));
    },
    /** Deletes a person, their personal account and data, and their sign-ins. */
    async deleteUser(userId: string) {
      const shared = await household(userId);
      const statements = shared
        ? await departure(text(shared["account_id"]), userId)
        : [];
      const personal = await one(
        "SELECT account_id FROM account_members WHERE user_id = ? AND kind = 'personal'",
        [userId],
      );
      if (personal)
        statements.push(...accountRemoval(text(personal["account_id"])));
      statements.push(
        {
          sql: "UPDATE household_invites SET invited_by = NULL WHERE invited_by = ?",
          params: [userId],
        },
        { sql: "DELETE FROM sessions WHERE user_id = ?", params: [userId] },
        { sql: "DELETE FROM users WHERE id = ?", params: [userId] },
      );
      await engine.batch(statements);
    },
  };
  return directory;
}
export type Directory = ReturnType<typeof createDirectory>;
