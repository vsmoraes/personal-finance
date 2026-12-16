import { createHash, randomUUID } from "node:crypto";

import { create } from "@bufbuild/protobuf";
import { expect, it } from "vitest";

import { csvAdapter } from "../apps/api/src/adapters/import/csv.js";
import { FinanceApplication } from "../packages/application/src/finance-application.js";
import { ReportRequestSchema } from "../packages/contracts/src/finance/v1/finance_pb.js";
import { openDatabase } from "../packages/database/src/index.js";
import { DEMO_CUTOFF, seedDemo } from "../scripts/demo/seed.js";

it("seeds realistic history, keeps settings, reconciles reports and is repeatable", async () => {
  const connection = await openDatabase({ driver: "sqlite", url: ":memory:" });
  try {
    const person = await connection.directory.findOrCreateUser({ sub: "demo" });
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
        now: () => "2026-09-20T12:00:00Z",
        hash: (value) => createHash("sha256").update(value).digest("hex"),
      },
      csvAdapter,
    );
    const settings = await finance.settings();
    expect(await seedDemo(finance, store)).toEqual({ seeded: true });
    const transactions = await finance.list("transactions");
    expect(transactions).toHaveLength(727);
    expect(
      new Set(transactions.map((tr) => tr.amount?.currencyCode)).size,
    ).toBe(6);
    expect(transactions.some((tr) => tr.ruleId)).toBe(true);
    expect(
      transactions.every(
        (tr) =>
          tr.date &&
          `${tr.date.year}-${String(tr.date.month).padStart(2, "0")}-${String(tr.date.day).padStart(2, "0")}` <=
            DEMO_CUTOFF,
      ),
    ).toBe(true);
    for (const year of [2025, 2026]) {
      const report = await finance.report(
        "monthly",
        create(ReportRequestSchema, { year }),
      );
      expect(report.rows).toHaveLength(12);
      expect(report.rows.reduce((sum, row) => sum + row.expenses, 0n)).toBe(
        report.totals?.expenses,
      );
      expect(report.rows.reduce((sum, row) => sum + row.netSavings, 0n)).toBe(
        report.totals?.netSavings,
      );
      if (year === 2025) expect(report.rows[1]?.income).toBe(0n);
    }
    expect(
      (await finance.list("categories")).some((category) => category.archived),
    ).toBe(true);
    expect(
      (await finance.list("categories")).some(
        (category) => category.defaultBudget?.minorUnits === 0n,
      ),
    ).toBe(true);
    expect(await finance.list("scenarios")).toHaveLength(3);
    expect(await seedDemo(finance, store)).toEqual({ seeded: false });
    expect(await finance.list("transactions")).toEqual(transactions);
    expect(await finance.settings()).toEqual(settings);
  } finally {
    connection.close();
  }
});
