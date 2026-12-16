import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../apps/api/src/app.js";
import { googleVerifier } from "../apps/api/src/auth.js";

const origin = "http://localhost:8080";
const clientId = "test-web-client.apps.googleusercontent.com";
let directory: string;
let context: Awaited<ReturnType<typeof buildApp>>;
const claim = (sub: string) => ({
  sub,
  aud: clientId,
  iss: "https://accounts.google.com",
  exp: Math.floor(Date.now() / 1000) + 3600,
  name: sub,
  picture: "https://lh3.googleusercontent.com/test-photo",
});
function firstCookie(header: string | string[] | undefined, name: string) {
  const entries = Array.isArray(header) ? header : [header ?? ""];
  return (
    entries.find((entry) => entry.startsWith(`${name}=`))?.split(";")[0] ?? ""
  );
}
async function signIn(credential: string) {
  const csrf = await context.app.inject("/api/v1/auth/csrf");
  const csrfBody = JSON.parse(csrf.body) as { csrfToken: string };
  return context.app.inject({
    method: "POST",
    url: "/api/v1/auth/google",
    headers: {
      origin,
      cookie: firstCookie(csrf.headers["set-cookie"], "finance_csrf"),
      "x-csrf-token": csrfBody.csrfToken,
    },
    payload: { credential },
  });
}
beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "finance-auth-"));
  const webRoot = join(directory, "web");
  mkdirSync(webRoot);
  writeFileSync(
    join(webRoot, "index.html"),
    "<!doctype html><title>Login</title>",
  );
  context = await buildApp({
    database: join(directory, "data.db"),
    webRoot,
    origin,
    clientId,
    verifyGoogle: (token) => {
      if (token === "alice" || token === "bob")
        return Promise.resolve(claim(token));
      if (token === "expired")
        return Promise.resolve({ ...claim(token), exp: 1 });
      if (token === "wrong-audience")
        return Promise.resolve({ ...claim(token), aud: "other" });
      if (token === "wrong-issuer")
        return Promise.resolve({
          ...claim(token),
          iss: "https://example.invalid",
        });
      throw new Error("Invalid signature");
    },
  });
});
afterEach(async () => {
  await context.app.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("Google sign-in and shared finance access", () => {
  it("rejects malformed, expired and wrong-audience tokens and missing CSRF", async () => {
    for (const token of [
      "invalid",
      "expired",
      "wrong-audience",
      "wrong-issuer",
    ])
      expect((await signIn(token)).statusCode).toBe(401);
    expect(
      (
        await context.app.inject({
          method: "POST",
          url: "/api/v1/auth/google",
          headers: { origin },
          payload: { credential: "alice" },
        })
      ).statusCode,
    ).toBe(403);
    await expect(googleVerifier(clientId)("not-a-jwt")).rejects.toThrow();
  });
  it("blocks unauthenticated reads and writes", async () => {
    const page = await context.app.inject("/");
    expect(page.statusCode).toBe(302);
    expect(page.headers.location).toBe("/login");
    expect((await context.app.inject("/transactions")).statusCode).toBe(302);
    const login = await context.app.inject("/login");
    expect(login.statusCode).toBe(200);
    expect(login.headers["cross-origin-opener-policy"]).toBe(
      "same-origin-allow-popups",
    );
    expect(login.headers["referrer-policy"]).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(login.headers["content-security-policy"]).toContain(
      "https://accounts.google.com/gsi/style",
    );
    expect((await context.app.inject("/api/v1/categories")).statusCode).toBe(
      401,
    );
    expect(
      (await context.app.inject("/api/v1/export?format=json")).statusCode,
    ).toBe(401);
    expect((await context.app.inject("/api/v1/auth/session")).statusCode).toBe(
      401,
    );
    expect(
      (
        await context.app.inject({
          method: "POST",
          url: "/api/v1/scenarios",
          headers: { origin },
          payload: {},
        })
      ).statusCode,
    ).toBe(401);
  });
});
