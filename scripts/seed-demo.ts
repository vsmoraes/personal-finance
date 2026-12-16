/* eslint-disable */
// @ts-nocheck
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { create, toJson } from "@bufbuild/protobuf";
import Database from "better-sqlite3";

import { csvAdapter } from "../apps/api/src/adapters/import/csv.js";
import { FinanceApplication } from "../packages/application/src/finance-application.js";
import {
  ReportRequestSchema,
  ReportResponseSchema,
} from "../packages/contracts/src/finance/v1/finance_pb.js";
import { openDatabase } from "../packages/database/src/index.js";
import { DEMO_MARKER, seedDemo } from "./demo/seed.js";

const filename = resolve(
  process.env["DATABASE_URL"]?.replace(/^file:/, "") ?? "data/finance.db",
);
// Online backup includes the WAL and is safe while the application is running.
let backup: string | undefined;
if (existsSync(filename)) {
  const existing = new Database(filename, { readonly: true });
  try {
    backup = `${filename}.before-demo-${new Date().toISOString().replaceAll(":", "-")}.bak`;
    await existing.backup(backup);
  } finally {
    existing.close();
  }
}
const connection = await openDatabase({
  driver: "sqlite",
  url: `file:${filename}`,
});
try {
  // Demo data goes into one person's personal account: DEMO_EMAIL's, or the
  // most recent person to sign in.
  const email = process.env["DEMO_EMAIL"]?.trim().toLowerCase();
  const raw = new Database(filename, { readonly: true });
  const person = raw
    .prepare(
      email
        ? "SELECT id FROM users WHERE email = ?"
        : "SELECT id FROM users WHERE id <> 'system' ORDER BY created_at DESC LIMIT 1",
    )
    .get(...(email ? [email] : [])) as { id: string } | undefined;
  raw.close();
  if (!person)
    throw new Error(
      "Sign in to the app once first; demo data is added to your personal account.",
    );
  const store = connection.account(
    await connection.directory.membership(
      person.id,
      await connection.directory.personalAccountId(person.id),
    ),
  );
  const finance = new FinanceApplication(
    store,
    {
      id: randomUUID,
      now: () => new Date().toISOString(),
      hash: (value) => createHash("sha256").update(value).digest("hex"),
    },
    csvAdapter,
  );
  const result = await seedDemo(finance, store);
  const counts = Object.fromEntries(
    await Promise.all(
      (
        [
          "transactions",
          "categories",
          "budgets",
          "commitments",
          "rules",
          "scenarios",
        ] as const
      ).map(async (resource) => [
        resource,
        (await finance.list(resource)).length,
      ]),
    ),
  );
  const reports = await Promise.all(
    [2025, 2026].map(async (year) => ({
      year,
      report: toJson(
        ReportResponseSchema,
        await finance.report("monthly", create(ReportRequestSchema, { year })),
      ),
    })),
  );
  process.stdout.write(
    JSON.stringify(
      {
        status: result.seeded ? "seeded" : "already-seeded",
        database: filename,
        backup,
        counts,
        reports,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  connection.close();
}
