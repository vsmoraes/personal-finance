import { create, fromJson, type JsonValue, toJson } from "@bufbuild/protobuf";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import * as p from "../../../packages/contracts/src/finance/v1/finance_pb.js";
import type {
  AuthUser,
  Directory,
  Membership,
} from "../../../packages/database/src/index.js";
import { isColorScheme } from "../../../packages/domain/src/appearance.js";
import { DomainError } from "../../../packages/domain/src/money.js";

/** Requests that work across accounts; every other API call needs one. */
const accountFree = [
  "/api/v1/auth/",
  "/api/v1/accounts",
  "/api/v1/households",
  "/api/v1/invites/",
  "/api/v1/profile",
  "/api/v1/preferences",
];
export const accountHeader = "x-account-id";

function body(request: FastifyRequest, key: string): string {
  const value: unknown =
    request.body && typeof request.body === "object"
      ? (request.body as Record<string, unknown>)[key]
      : undefined;
  if (typeof value !== "string") throw new DomainError("INVALID_INPUT", 400);
  return value;
}
function param(request: FastifyRequest, key: string): string {
  const value: unknown =
    request.params && typeof request.params === "object"
      ? (request.params as Record<string, unknown>)[key]
      : undefined;
  if (typeof value !== "string") throw new DomainError("INVALID_INPUT", 400);
  return value;
}

/**
 * Resolves the account of every finance request before any handler runs.
 * The web app names it in a header (or `?account=` for download links), and
 * the directory confirms membership; there is no default account.
 */
export function registerAccounts(
  app: FastifyInstance,
  options: {
    directory: Directory;
    user: (request: FastifyRequest) => AuthUser;
    signOut: (reply: FastifyReply) => void;
  },
): { membership(request: FastifyRequest): Membership } {
  const { directory, user } = options;
  const memberships = new WeakMap<FastifyRequest, Membership>();

  app.addHook("preHandler", async (request) => {
    const path = request.url.split("?")[0] ?? "";
    if (!path.startsWith("/api/v1/")) return;
    if (accountFree.some((prefix) => path.startsWith(prefix))) return;
    const header = request.headers[accountHeader];
    const fromQuery =
      request.method === "GET" &&
      request.query &&
      typeof request.query === "object" &&
      "account" in request.query &&
      typeof request.query.account === "string"
        ? request.query.account
        : undefined;
    const accountId = typeof header === "string" ? header : fromQuery;
    if (!accountId) throw new DomainError("ACCOUNT_REQUIRED", 400);
    memberships.set(
      request,
      await directory.membership(user(request).id, accountId),
    );
  });
  const at = (request: FastifyRequest) =>
    directory.membership(user(request).id, param(request, "id"));

  app.get("/api/v1/accounts", async (request) => {
    const me = user(request);
    return {
      accounts: await directory.accounts(me.id),
      invites: await directory.invitesFor(me),
      personalAccountId: await directory.personalAccountId(me.id),
      user: { id: me.id, email: me.email },
    };
  });
  app.post("/api/v1/households", async (request, reply) => {
    const id = await directory.createHousehold(
      user(request).id,
      body(request, "name"),
    );
    return reply.code(201).send({ id });
  });
  app.patch("/api/v1/accounts/:id", async (request, reply) => {
    await directory.renameHousehold(await at(request), body(request, "name"));
    return reply.code(204).send();
  });
  app.delete("/api/v1/accounts/:id", async (request, reply) => {
    await directory.deleteHousehold(await at(request));
    return reply.code(204).send();
  });
  app.post("/api/v1/accounts/:id/invites", async (request, reply) => {
    await directory.invite(await at(request), body(request, "email"));
    return reply.code(204).send();
  });
  app.delete(
    "/api/v1/accounts/:id/invites/:inviteId",
    async (request, reply) => {
      await directory.cancelInvite(
        await at(request),
        param(request, "inviteId"),
      );
      return reply.code(204).send();
    },
  );
  app.delete("/api/v1/accounts/:id/members/:userId", async (request, reply) => {
    await directory.removeMember(await at(request), param(request, "userId"));
    return reply.code(204).send();
  });
  app.post("/api/v1/invites/:id/accept", async (request) => ({
    accountId: await directory.acceptInvite(
      user(request),
      param(request, "id"),
    ),
  }));
  app.post("/api/v1/invites/:id/decline", async (request, reply) => {
    await directory.declineInvite(user(request), param(request, "id"));
    return reply.code(204).send();
  });
  // A person's own language, appearance and date format, the same in every
  // account they open.
  const preferences = (person: AuthUser) =>
    toJson(
      p.UserPreferencesSchema,
      create(p.UserPreferencesSchema, {
        language: person.language,
        theme: person.theme || "system",
        dateFormat: person.dateFormat,
        colorScheme: person.colorScheme,
        sameColorsEverywhere: person.sameColorsEverywhere,
      }),
    );
  app.get("/api/v1/preferences", async (request) => preferences(user(request)));
  app.patch("/api/v1/preferences", async (request) => {
    const person = user(request);
    let input: p.UserPreferences;
    try {
      input = fromJson(p.UserPreferencesSchema, request.body as JsonValue, {
        ignoreUnknownFields: true,
      });
    } catch {
      throw new DomainError("INVALID_INPUT", 400);
    }
    const next = {
      // Someone who never chose a language reads English until they do.
      language: input.language || person.language || "en",
      theme: input.theme || person.theme || "system",
      dateFormat: input.dateFormat,
      colorScheme: input.colorScheme,
      sameColorsEverywhere: input.sameColorsEverywhere,
    };
    if (
      !["en", "es", "pt-BR"].includes(next.language) ||
      !["system", "light", "dark"].includes(next.theme) ||
      !["", "dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd", "d MMM yyyy"].includes(
        next.dateFormat,
      ) ||
      !isColorScheme(next.colorScheme)
    )
      throw new DomainError("INVALID_INPUT", 400);
    await directory.setPreferences(person.id, next);
    return preferences({ ...person, ...next });
  });
  app.delete("/api/v1/profile", async (request, reply) => {
    await directory.deleteUser(user(request).id);
    options.signOut(reply);
    return reply.code(204).send();
  });

  return {
    membership(request) {
      const membership = memberships.get(request);
      if (!membership) throw new DomainError("ACCOUNT_REQUIRED", 400);
      return membership;
    },
  };
}
