# Verification record

Verified on 2026-09-20 with Node 24.12.0, pnpm 10.17.1, Chromium 140, and Docker Compose 5.1.1. Commands below were executed from the repository root. `corepack pnpm` resolves the pinned package manager and is equivalent to `pnpm` after Corepack activation.

| Command                                                  | Result                                                                                                                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `corepack pnpm install --frozen-lockfile`                | Passed in Docker builds; lockfile accepted without updates                                                                                                          |
| `corepack pnpm proto:lint`                               | Passed                                                                                                                                                              |
| `corepack pnpm proto:generate`                           | Passed; generated TypeScript includes validation descriptors                                                                                                        |
| `corepack pnpm proto:check`                              | Passed; regeneration preserved the source digest                                                                                                                    |
| `corepack pnpm proto:breaking`                           | Passed against checked-in initial contract baseline                                                                                                                 |
| `corepack pnpm api:generate`                             | Passed                                                                                                                                                              |
| `corepack pnpm api:check`                                | Passed; OpenAPI matches contracts and routes                                                                                                                        |
| `corepack pnpm format:check`                             | Passed                                                                                                                                                              |
| `corepack pnpm lint`                                     | Passed                                                                                                                                                              |
| `corepack pnpm typecheck`                                | Passed                                                                                                                                                              |
| `corepack pnpm test`                                     | 104 tests passed across six suites                                                                                                                                  |
| `corepack pnpm test:integration`                         | 31 integration tests passed using temporary SQLite databases                                                                                                        |
| `corepack pnpm build`                                    | Passed; compiled API and browser assets produced                                                                                                                    |
| `corepack pnpm test:e2e`                                 | 18 tests passed across six Chromium viewport/device profiles                                                                                                        |
| `corepack pnpm test:docker`                              | Passed; built image, started Compose, created a transaction, restarted and recreated the container, verified its persisted amount, and removed the test transaction |
| `corepack pnpm audit --audit-level=low`                  | No known vulnerabilities found                                                                                                                                      |
| `curl --fail --show-error http://127.0.0.1:8080/healthz` | HTTP 200, `{"status":"ok"}`                                                                                                                                         |
| `curl --fail --show-error http://127.0.0.1:8080/readyz`  | HTTP 200, `{"status":"ready"}`                                                                                                                                      |
| `docker-compose ps --format json`                        | Container running with `Health: healthy`                                                                                                                            |

## Coverage

The coverage run includes domain, application, persistence, HTTP adapters, browser features, and browser shared components. Generated files and executable bootstrap modules are excluded. Thresholds remain enforced in `vitest.config.ts`.

| Scope                        | Statements | Branches |
| ---------------------------- | ---------- | -------- |
| Overall                      | 92.42%     | 84.48%   |
| Financial domain and reports | 100%       | 95.21%   |

## Browser acceptance

Profiles: desktop and generic mobile (Pixel 5). Playwright drives every tab, the add sheet, the read-only transaction sheet with Reverse, filters kept in the address, budgets and the one-tap budget move, Plan's what-ifs, Reports' charts and month table, every configuration list, CSV import, personal and account settings, dark appearance, skeleton loading, and the household invite between two people. It also checks that the API refuses to delete a transaction or accept a negative one. Every screen was checked for sideways overflow at 320 and 390 pixels wide.

Component tests use React Testing Library and MSW, with real Fastify injection behind the HTTP boundary for every screen. Integration tests verify invalid input, idempotency conflicts, the ledger rules (permanent amounts, reversals that cancel out, reversal pairs kept in one category, no negative entries), personal preferences apart from account settings, the preference and category-look migrations, preview validation, duplicate imports, rollback after category archival, SQLite writer contention, and database reopen behavior.

## Operational and review notes

The deployed service is bound to `127.0.0.1:8080`; the host database is `./data/finance.db`. The container runs without root privileges, has a read-only application filesystem, and passes its health check after recreation.

The web app has no third-party component or chart library: the production build is about 23 kB of CSS and 240 kB of gzipped JavaScript. Browser testing used Chromium device emulation, not physical devices or WebKit.

Application source and seeds were reviewed for provider-specific import code, embedded personal entities or financial assumptions, and savings-account workflows. Normal startup seeds contain only generic category slugs and application defaults. The opt-in demo seed adds synthetic records through application ports.
