import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { create } from "@bufbuild/protobuf";
import { expect, it } from "vitest";

import {
  ScenarioSchema,
  TransactionSchema,
  TransactionType,
} from "../packages/contracts/src/finance/v1/finance_pb.js";
import { openDatabase } from "../packages/database/src/index.js";
import { engineOf } from "../packages/database/src/testing.js";

it("migrates libSQL, keeps the system profile, and credits creators within an account", async () => {
  const directory = mkdtempSync(join(tmpdir(), "finance-libsql-auth-"));
  try {
    const database = await openDatabase({
      driver: "turso",
      url: `file:${join(directory, "finance.db")}`,
      authToken: "",
    });
    try {
      const people = database.directory;
      const alice = await people.findOrCreateUser({
        sub: "alice",
        name: "Alice",
        picture: "https://lh3.googleusercontent.com/alice.png",
        email: "alice@example.com",
      });
      const bob = await people.findOrCreateUser({
        sub: "bob",
        name: "Bob",
        email: "bob@example.com",
      });
      const householdId = await people.createHousehold(alice.id, "Casa");
      await people.invite(
        await people.membership(alice.id, householdId),
        "bob@example.com",
      );
      const [invite] = await people.invitesFor(bob);
      await people.acceptInvite(bob, invite?.id ?? "");
      const storeAlice = database.account(
        await people.membership(alice.id, householdId),
      );
      const storeBob = database.account(
        await people.membership(bob.id, householdId),
      );
      expect(await storeAlice.repositories.categories.list()).toHaveLength(22);
      const scenario = create(ScenarioSchema, {
        id: "shared-scenario",
        name: "Shared",
        version: 1,
      });
      await storeAlice.repositories.scenarios.save(scenario);
      expect(await storeBob.repositories.scenarios.get(scenario.id)).toEqual(
        scenario,
      );
      const transaction = create(TransactionSchema, {
        id: "shared-transaction",
        date: { year: 2026, month: 1, day: 15 },
        type: TransactionType.EXPENSE,
        categoryId: "groceries",
        amount: { minorUnits: 100n, currencyCode: "EUR" },
        version: 1,
      });
      await storeAlice.repositories.transactions.save(transaction);
      expect(
        await storeBob.repositories.transactions.get(transaction.id),
      ).toMatchObject({
        id: transaction.id,
        createdByUserId: alice.id,
        creatorDisplayName: "Alice",
        creatorPictureUrl: "https://lh3.googleusercontent.com/alice.png",
      });
      // Bob's personal account does not see the household's rows.
      const bobPersonal = database.account(
        await people.membership(bob.id, await people.personalAccountId(bob.id)),
      );
      expect(
        await bobPersonal.repositories.transactions.get(transaction.id),
      ).toBeUndefined();
      const engine = engineOf(database);
      const [row] = await engine.all(
        "SELECT created_by_user_id, created_at FROM scenarios WHERE id = ?",
        [scenario.id],
      );
      expect(row?.["created_by_user_id"]).toBe(alice.id);
      expect(typeof row?.["created_at"]).toBe("string");
      expect(
        await engine.all("SELECT id FROM users WHERE id = 'system'"),
      ).toHaveLength(1);
    } finally {
      database.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("stores assistant connections in libSQL with single-use codes and revocable grants", async () => {
  const directory = mkdtempSync(join(tmpdir(), "finance-libsql-oauth-"));
  try {
    const database = await openDatabase({
      driver: "turso",
      url: `file:${join(directory, "finance.db")}`,
      authToken: "",
    });
    try {
      const user = await database.directory.findOrCreateUser({
        sub: "carol",
        name: "Carol",
      });
      const accountId = await database.directory.personalAccountId(user.id);
      const oauth = database.oauth;
      await oauth.createClient({
        id: "client-1",
        name: "Assistant",
        redirectUris: ["https://assistant.example/cb"],
        secretHash: "",
        createdAt: new Date().toISOString(),
      });
      expect((await oauth.getClient("client-1"))?.redirectUris).toEqual([
        "https://assistant.example/cb",
      ]);
      await oauth.createCode("code-hash", {
        clientId: "client-1",
        userId: user.id,
        accountId,
        redirectUri: "https://assistant.example/cb",
        codeChallenge: "challenge",
        scope: "finance:read",
        resource: "https://finance.example/mcp",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      });
      expect((await oauth.takeCode("code-hash"))?.userId).toBe(user.id);
      expect(await oauth.takeCode("code-hash")).toBeUndefined();
      const grant = await oauth.upsertGrant(
        "grant-1",
        "client-1",
        user.id,
        accountId,
        "finance:read",
      );
      expect(
        await oauth.upsertGrant(
          "grant-2",
          "client-1",
          user.id,
          accountId,
          "finance:read finance:write",
        ),
      ).toBe(grant);
      await oauth.createToken(
        "token-hash",
        "access",
        grant,
        "finance:read finance:write",
        new Date(Date.now() + 60_000).toISOString(),
      );
      expect((await oauth.findToken("token-hash", "access"))?.clientName).toBe(
        "Assistant",
      );
      expect(await oauth.findToken("token-hash", "refresh")).toBeUndefined();
      await oauth.touchGrant(grant);
      expect(
        (await oauth.listGrants(user.id, accountId))[0]?.lastUsedAt,
      ).toBeTruthy();
      expect(await oauth.deleteGrant(grant, "someone-else")).toBe(false);
      expect(await oauth.deleteGrant(grant, user.id)).toBe(true);
      expect(await oauth.findToken("token-hash", "access")).toBeUndefined();
    } finally {
      database.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
