import { buildApp } from "../apps/api/src/app.js";

// Test-only server: the production entry point never imports this verifier.
const { app } = await buildApp({
  database: ":memory:",
  origin: "http://127.0.0.1:8083",
  clientId: "e2e-placeholder.apps.googleusercontent.com",
  // Every test and browser shares one address, so the whole suite would
  // otherwise run into the limit meant for one person.
  rateLimit: 6000,
  verifyGoogle: (credential) => {
    // "synthetic-e2e-credential" is the main tester; ":<name>" adds others.
    const [base, name] = credential.split(":");
    if (base !== "synthetic-e2e-credential" || (name && !/^[a-z]+$/.test(name)))
      return Promise.reject(new Error("Invalid test credential"));
    return Promise.resolve({
      sub: name ? `synthetic-e2e-${name}` : "synthetic-e2e-user",
      aud: "e2e-placeholder.apps.googleusercontent.com",
      iss: "https://accounts.google.com",
      exp: Math.floor(Date.now() / 1000) + 3600,
      name: name ? name.charAt(0).toUpperCase() + name.slice(1) : "E2E Tester",
      picture: "https://lh3.googleusercontent.com/e2e-avatar.svg",
      email: `${name ?? "tester"}@example.com`,
      emailVerified: true,
    });
  },
});
await app.listen({ port: 8083, host: "127.0.0.1" });
