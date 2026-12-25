import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import type {
  AuthUser,
  Directory,
  Membership,
} from "../../../packages/database/src/index.js";
import type {
  OAuthClient,
  OAuthDatabase,
  OAuthGrant,
} from "../../../packages/database/src/oauth.js";
import { DomainError } from "../../../packages/domain/src/money.js";

/**
 * OAuth 2.1 authorization server for assistant connectors (Claude, ChatGPT).
 *
 * Assistants discover this server from the MCP endpoint's protected-resource
 * metadata, register themselves (RFC 7591), send the person here to approve
 * access while signed in with Google, and exchange the code with PKCE.
 * Tokens are opaque, stored only as SHA-256 hashes, and revocable per grant.
 */
export const scopes = {
  read: "finance:read",
  write: "finance:write",
} as const;
const supportedScopes: string[] = [scopes.read, scopes.write];
const accessTokenSeconds = 60 * 60;
const refreshTokenSeconds = 30 * 24 * 60 * 60;
const codeSeconds = 5 * 60;
const consentCookie = "finance_oauth_consent";

const randomToken = () => randomBytes(32).toString("base64url");
const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const sameText = (a: string, b: string) => {
  const left = Buffer.from(sha256(a));
  const right = Buffer.from(sha256(b));
  return timingSafeEqual(left, right);
};
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] ?? character,
  );

function cookie(request: FastifyRequest, name: string): string | undefined {
  return request.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function field(source: unknown, key: string): string {
  if (!source || typeof source !== "object") return "";
  const value: unknown = Reflect.get(source, key);
  return typeof value === "string" ? value : "";
}

/** Redirect URIs must be HTTPS, or HTTP on a loopback host for local clients. */
function allowedRedirect(uri: string): boolean {
  try {
    const url = new URL(uri);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    return (
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

export function normalizeScope(requested: string): string {
  const asked = requested.split(/\s+/).filter(Boolean);
  const granted = (asked.length ? asked : supportedScopes).filter((scope) =>
    supportedScopes.includes(scope),
  );
  if (!granted.includes(scopes.read)) granted.unshift(scopes.read);
  return [...new Set(granted)].join(" ");
}

export type TokenIdentity = {
  user: Pick<AuthUser, "id">;
  scopes: string[];
  grant: OAuthGrant;
};

export function registerOAuth(
  app: FastifyInstance,
  options: {
    database: OAuthDatabase;
    directory: Directory;
    origin: string;
    secure: boolean;
    user(request: FastifyRequest): AuthUser;
    /** The account the signed-in web app is working in. */
    membership(request: FastifyRequest): Membership;
  },
) {
  const { database, origin, secure } = options;
  const resource = `${origin}/mcp`;
  const endpoints = {
    authorization: `${origin}/oauth/authorize`,
    token: `${origin}/oauth/token`,
    registration: `${origin}/oauth/register`,
    revocation: `${origin}/oauth/revoke`,
  };

  // Token, registration and revocation requests use form encoding (RFC 6749).
  if (!app.hasContentTypeParser("application/x-www-form-urlencoded"))
    app.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 20_000 },
      (_request, body, done) => {
        done(
          null,
          Object.fromEntries(new URLSearchParams(String(body)).entries()),
        );
      },
    );

  const oauthError = (
    reply: FastifyReply,
    status: number,
    error: string,
    description?: string,
  ) =>
    reply
      .code(status)
      .header("cache-control", "no-store")
      .send({
        error,
        ...(description ? { error_description: description } : {}),
      });

  const authorizationMetadata = {
    issuer: origin,
    authorization_endpoint: endpoints.authorization,
    token_endpoint: endpoints.token,
    registration_endpoint: endpoints.registration,
    revocation_endpoint: endpoints.revocation,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: [
      "none",
      "client_secret_post",
      "client_secret_basic",
    ],
    scopes_supported: supportedScopes,
  };
  const resourceMetadata = {
    resource,
    authorization_servers: [origin],
    scopes_supported: supportedScopes,
    bearer_methods_supported: ["header"],
    resource_name: "Personal Finance",
  };
  app.get("/.well-known/oauth-authorization-server", async () => ({
    ...authorizationMetadata,
  }));
  app.get("/.well-known/oauth-protected-resource", async () => ({
    ...resourceMetadata,
  }));
  app.get("/.well-known/oauth-protected-resource/mcp", async () => ({
    ...resourceMetadata,
  }));

  /** Dynamic client registration. Anyone may register; only a signed-in person can approve. */
  app.post("/oauth/register", async (request, reply) => {
    const body = request.body;
    const name = field(body, "client_name").trim().slice(0, 120) || "Assistant";
    const raw: unknown =
      body && typeof body === "object"
        ? Reflect.get(body, "redirect_uris")
        : undefined;
    const redirectUris = Array.isArray(raw)
      ? raw.filter((uri): uri is string => typeof uri === "string")
      : [];
    if (
      !redirectUris.length ||
      redirectUris.length > 10 ||
      redirectUris.some((uri) => uri.length > 2000 || !allowedRedirect(uri))
    )
      return oauthError(reply, 400, "invalid_redirect_uri");
    const method =
      field(body, "token_endpoint_auth_method") || "client_secret_post";
    if (
      !authorizationMetadata.token_endpoint_auth_methods_supported.includes(
        method,
      )
    )
      return oauthError(reply, 400, "invalid_client_metadata");
    const secret = method === "none" ? "" : randomToken();
    const client: OAuthClient = {
      id: randomUUID(),
      name,
      redirectUris,
      secretHash: secret ? sha256(secret) : "",
      createdAt: new Date().toISOString(),
    };
    await database.createClient(client);
    return reply
      .code(201)
      .header("cache-control", "no-store")
      .send({
        client_id: client.id,
        client_name: client.name,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: method,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        client_id_issued_at: Math.floor(Date.now() / 1000),
        ...(secret
          ? { client_secret: secret, client_secret_expires_at: 0 }
          : {}),
      });
  });

  type AuthorizeRequest = {
    client: OAuthClient;
    redirectUri: string;
    state: string;
    codeChallenge: string;
    scope: string;
  };
  /** Validates an authorization request; errors that can be returned to the client redirect. */
  async function authorizeRequest(
    source: unknown,
  ): Promise<AuthorizeRequest | { error: string; redirect?: string }> {
    const client = await database.getClient(field(source, "client_id"));
    if (!client) return { error: "Unknown application." };
    const redirectUri = field(source, "redirect_uri") || client.redirectUris[0];
    if (!redirectUri || !client.redirectUris.includes(redirectUri))
      return { error: "This application's return address is not registered." };
    const state = field(source, "state");
    const fail = (error: string) => {
      const url = new URL(redirectUri);
      url.searchParams.set("error", error);
      if (state) url.searchParams.set("state", state);
      url.searchParams.set("iss", origin);
      return { error, redirect: url.href };
    };
    if (field(source, "response_type") !== "code")
      return fail("unsupported_response_type");
    const codeChallenge = field(source, "code_challenge");
    if (
      field(source, "code_challenge_method") !== "S256" ||
      !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)
    )
      return fail("invalid_request");
    const requestedResource = field(source, "resource");
    if (requestedResource && requestedResource !== resource)
      return fail("invalid_target");
    return {
      client,
      redirectUri,
      state,
      codeChallenge,
      scope: normalizeScope(field(source, "scope")),
    };
  }

  function errorPage(reply: FastifyReply, message: string) {
    return reply
      .code(400)
      .type("text/html; charset=utf-8")
      .send(page("Can't connect", `<p>${escape(message)}</p>`, ""));
  }

  // The session hook has already sent signed-out people to /login?next=…
  app.get("/oauth/authorize", async (request, reply) => {
    const checked = await authorizeRequest(request.query);
    if ("error" in checked)
      return checked.redirect
        ? reply.redirect(checked.redirect)
        : errorPage(reply, checked.error);
    const user = options.user(request);
    const accounts = await options.directory.accounts(user.id);
    const accountName = (account: (typeof accounts)[number]) =>
      account.kind === "personal" ? "Personal" : `${account.name} (household)`;
    const nonce = randomToken();
    const asksWrite = checked.scope.split(" ").includes(scopes.write);
    const redirectOrigin = new URL(checked.redirectUri).origin;
    const hidden = (name: string, value: string) =>
      `<input type="hidden" name="${name}" value="${escape(value)}">`;
    const body = `
      <p class="lead"><strong>${escape(checked.client.name)}</strong> wants to use your Personal Finance data.</p>
      <p class="muted">Signed in as ${escape(user.displayName)}. After you approve, you'll return to ${escape(new URL(checked.redirectUri).host)}.</p>
      <form method="post" action="/oauth/authorize">
        ${hidden("client_id", checked.client.id)}
        ${hidden("redirect_uri", checked.redirectUri)}
        ${hidden("state", checked.state)}
        ${hidden("code_challenge", checked.codeChallenge)}
        ${hidden("code_challenge_method", "S256")}
        ${hidden("response_type", "code")}
        ${hidden("scope", checked.scope)}
        ${hidden("resource", resource)}
        ${hidden("consent", nonce)}
        <fieldset class="accounts">
          <legend>Which account can it use?</legend>
          ${accounts
            .map(
              (account, index) =>
                `<label><input type="radio" name="account_id" value="${escape(account.id)}"${index === 0 ? " checked" : ""} id="oauth-account-${account.kind}"><span>${escape(accountName(account))}</span></label>`,
            )
            .join("")}
          <small>It can only see and change this account. To use another account too, connect again.</small>
        </fieldset>
        <ul class="scopes">
          <li><span class="check">✓</span><div><strong>Read your finances</strong><small>Transactions, categories, budgets, rules, plans and reports.</small></div></li>
          ${
            asksWrite
              ? `<li><label><input type="checkbox" name="allow_write" value="1" checked><div><strong>Make changes</strong><small>Add, edit and delete transactions, categories, budgets, rules and plans, and import files. Settings stay off-limits. The assistant should confirm with you before it changes anything.</small></div></label></li>`
              : ""
          }
        </ul>
        <div class="actions">
          <button type="submit" name="decision" value="deny" class="secondary">Cancel</button>
          <button type="submit" name="decision" value="approve" id="oauth-approve">Allow access</button>
        </div>
      </form>
      <p class="muted small">You can disconnect this app at any time in Settings › Connected apps.</p>`;
    return reply
      .header(
        "set-cookie",
        `${consentCookie}=${nonce}; Path=/oauth; SameSite=Strict; HttpOnly; Max-Age=600${secure ? "; Secure" : ""}`,
      )
      .header("cache-control", "no-store")
      .header(
        "content-security-policy",
        `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${redirectOrigin}; frame-ancestors 'none'; base-uri 'none'`,
      )
      .type("text/html; charset=utf-8")
      .send(page("Connect an assistant", body, ""));
  });

  app.post("/oauth/authorize", async (request, reply) => {
    const requestOrigin = request.headers.origin;
    if (requestOrigin && requestOrigin !== origin)
      throw new DomainError("ORIGIN_REJECTED", 403);
    const nonce = cookie(request, consentCookie);
    const sent = field(request.body, "consent");
    if (!nonce || !sent || !sameText(nonce, sent))
      return errorPage(
        reply,
        "This approval form expired. Start again from your assistant.",
      );
    reply.header(
      "set-cookie",
      `${consentCookie}=; Path=/oauth; SameSite=Strict; HttpOnly; Max-Age=0${secure ? "; Secure" : ""}`,
    );
    const checked = await authorizeRequest(request.body);
    if ("error" in checked)
      return checked.redirect
        ? reply.redirect(checked.redirect, 303)
        : errorPage(reply, checked.error);
    const target = new URL(checked.redirectUri);
    if (checked.state) target.searchParams.set("state", checked.state);
    target.searchParams.set("iss", origin);
    if (field(request.body, "decision") !== "approve") {
      target.searchParams.set("error", "access_denied");
      return reply.redirect(target.href, 303);
    }
    const scope =
      field(request.body, "allow_write") === "1"
        ? checked.scope
        : normalizeScope(scopes.read);
    // The chosen account must be one this person belongs to.
    const membership = await options.directory
      .membership(options.user(request).id, field(request.body, "account_id"))
      .catch(() => undefined);
    if (!membership)
      return errorPage(
        reply,
        "Choose one of your accounts. Start again from your assistant.",
      );
    const code = randomToken();
    await database.createCode(sha256(code), {
      clientId: checked.client.id,
      userId: membership.userId,
      accountId: membership.accountId,
      redirectUri: checked.redirectUri,
      codeChallenge: checked.codeChallenge,
      scope,
      resource,
      expiresAt: new Date(Date.now() + codeSeconds * 1000).toISOString(),
    });
    target.searchParams.set("code", code);
    return reply.redirect(target.href, 303);
  });

  /** Confidential clients must present their secret; public clients rely on PKCE. */
  async function authenticateClient(
    request: FastifyRequest,
  ): Promise<OAuthClient | undefined> {
    let id = field(request.body, "client_id");
    let secret = field(request.body, "client_secret");
    const basic = request.headers.authorization;
    if (basic?.startsWith("Basic ")) {
      const decoded = Buffer.from(basic.slice(6), "base64").toString("utf8");
      const separator = decoded.indexOf(":");
      if (separator > 0) {
        id = decodeURIComponent(decoded.slice(0, separator));
        secret = decodeURIComponent(decoded.slice(separator + 1));
      }
    }
    const client = id ? await database.getClient(id) : undefined;
    if (!client) return undefined;
    if (client.secretHash && !sameText(sha256(secret), client.secretHash))
      return undefined;
    return client;
  }

  async function issueTokens(grantId: string, scope: string) {
    const access = randomToken();
    const refresh = randomToken();
    await database.createToken(
      sha256(access),
      "access",
      grantId,
      scope,
      new Date(Date.now() + accessTokenSeconds * 1000).toISOString(),
    );
    await database.createToken(
      sha256(refresh),
      "refresh",
      grantId,
      scope,
      new Date(Date.now() + refreshTokenSeconds * 1000).toISOString(),
    );
    return {
      access_token: access,
      token_type: "Bearer",
      expires_in: accessTokenSeconds,
      refresh_token: refresh,
      scope,
    };
  }

  app.post("/oauth/token", async (request, reply) => {
    const client = await authenticateClient(request);
    if (!client) return oauthError(reply, 401, "invalid_client");
    const grantType = field(request.body, "grant_type");
    if (grantType === "authorization_code") {
      const code = await database.takeCode(sha256(field(request.body, "code")));
      const verifier = field(request.body, "code_verifier");
      const challenge = createHash("sha256")
        .update(verifier)
        .digest("base64url");
      const requested = field(request.body, "resource");
      if (
        !code ||
        code.clientId !== client.id ||
        code.redirectUri !==
          (field(request.body, "redirect_uri") || code.redirectUri) ||
        !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
        !sameText(challenge, code.codeChallenge) ||
        (requested && requested !== code.resource)
      )
        return oauthError(reply, 400, "invalid_grant");
      const grantId = await database.upsertGrant(
        randomUUID(),
        client.id,
        code.userId,
        code.accountId,
        code.scope,
      );
      return reply
        .header("cache-control", "no-store")
        .send(await issueTokens(grantId, code.scope));
    }
    if (grantType === "refresh_token") {
      const presented = sha256(field(request.body, "refresh_token"));
      const grant = await database.findToken(presented, "refresh");
      if (!grant || grant.clientId !== client.id)
        return oauthError(reply, 400, "invalid_grant");
      // Refresh tokens rotate: each one works once.
      await database.deleteToken(presented);
      return reply
        .header("cache-control", "no-store")
        .send(await issueTokens(grant.id, grant.scope));
    }
    return oauthError(reply, 400, "unsupported_grant_type");
  });

  app.post("/oauth/revoke", async (request, reply) => {
    const client = await authenticateClient(request);
    if (!client) return oauthError(reply, 401, "invalid_client");
    const token = sha256(field(request.body, "token"));
    for (const kind of ["access", "refresh"] as const) {
      const grant = await database.findToken(token, kind);
      if (grant?.clientId === client.id) await database.deleteToken(token);
    }
    return reply.code(200).send({});
  });

  // Signed-in management of connections, used by Settings › Connected apps.
  app.get("/api/v1/connections", async (request) => ({
    mcpUrl: resource,
    connections: (
      await database.listGrants(
        options.user(request).id,
        options.membership(request).accountId,
      )
    ).map((grant) => ({
      id: grant.id,
      clientName: grant.clientName,
      scopes: grant.scope.split(" "),
      createdAt: grant.createdAt,
      lastUsedAt: grant.lastUsedAt,
    })),
  }));
  app.delete("/api/v1/connections/:id", async (request, reply) => {
    const id = field(request.params, "id");
    if (!(await database.deleteGrant(id, options.user(request).id)))
      throw new DomainError("NOT_FOUND", 404);
    return reply.code(204).send();
  });

  return {
    resource,
    resourceMetadataUrl: `${origin}/.well-known/oauth-protected-resource/mcp`,
    /** Resolves a bearer access token to the person and scopes it acts for. */
    async verify(
      header: string | undefined,
    ): Promise<TokenIdentity | undefined> {
      if (!header?.startsWith("Bearer ")) return undefined;
      const grant = await database.findToken(
        sha256(header.slice(7).trim()),
        "access",
      );
      if (!grant) return undefined;
      await database.touchGrant(grant.id);
      return {
        user: { id: grant.userId },
        scopes: grant.scope.split(" "),
        grant,
      };
    },
  };
}

/** A small standalone page in the app's look; it needs no scripts. */
function page(title: string, body: string, extraHead: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escape(title)} · Personal Finance</title>
${extraHead}
<style>
  /* The app's look, in its default colours: zinc neutrals, a deep structure colour and one purple accent for what you act on. */
  :root { color-scheme: light dark; --background:#fafafc; --tint:#f4ecfe; --surface:#fff; --label:#18181d; --secondary:#57575d; --separator:#e4e4e8; --fill:#f3f4f8; --structure:#18181d; --action:#9833e6; --on-action:#fff; --action-text:#8c20d8; }
  @media (prefers-color-scheme: dark) { :root { --background:#09090c; --tint:#1a1124; --surface:#18181d; --label:#f5f5f7; --secondary:#9e9ea4; --separator:#323238; --fill:#27272c; --structure:#e4e4e8; --action:#b364fc; --on-action:#100a18; --action-text:#c38efb; } }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100dvh; display:grid; place-items:center; padding:24px; background:linear-gradient(180deg, var(--background) 0%, var(--background) 38%, var(--tint) 100%); color:var(--label); font:16px/22px Manrope, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { width:min(100%, 440px); padding:28px 24px; border-radius:22px; background:var(--surface); box-shadow:0 14px 34px rgba(21,21,26,.1); }
  .mark { display:grid; place-items:center; width:60px; height:60px; border-radius:18px; background:var(--structure); margin:0 0 18px; }
  .mark::before { content:""; width:24px; height:24px; border-radius:6px; border:3px solid var(--action); }
  h1 { margin:0 0 12px; font-size:28px; line-height:34px; font-weight:800; letter-spacing:-.3px; }
  .lead { margin:0 0 4px; font-size:17px; }
  .muted { color:var(--secondary); margin:0 0 16px; font-size:15px; line-height:20px; }
  .small { font-size:13px; line-height:18px; margin:16px 0 0; }
  .accounts { border:0; margin:0 0 20px; padding:0; }
  .accounts legend { font-weight:600; margin-bottom:8px; }
  .accounts label { display:flex; gap:12px; align-items:center; min-height:44px; padding:10px 0; border-bottom:.5px solid var(--separator); }
  .accounts small { display:block; color:var(--secondary); margin-top:8px; font-size:13px; }
  .scopes { list-style:none; margin:0 0 20px; padding:0; border-top:.5px solid var(--separator); }
  .scopes li { padding:12px 0; border-bottom:.5px solid var(--separator); }
  .scopes li, .scopes label { display:flex; gap:12px; align-items:flex-start; }
  .scopes small { display:block; color:var(--secondary); font-size:15px; line-height:20px; }
  .check { color:var(--action-text); font-weight:700; width:18px; text-align:center; }
  input[type=checkbox], input[type=radio] { width:20px; height:20px; margin:1px 0 0; accent-color:var(--action); }
  .actions { display:flex; gap:10px; justify-content:stretch; }
  button { flex:1; height:52px; padding:0 18px; border-radius:26px; border:0; background:var(--action); color:var(--on-action); font:800 16px Manrope, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; cursor:pointer; }
  button.secondary { background:var(--fill); color:var(--label); }
  button:focus-visible { outline:2px solid var(--action); outline-offset:2px; }
</style>
</head>
<body><main><i class="mark" aria-hidden="true"></i><h1>${escape(title)}</h1>${body}</main></body>
</html>`;
}
