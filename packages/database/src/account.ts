import { create, fromJsonString, toJsonString } from "@bufbuild/protobuf";

import type { FinanceStore, Repository } from "../../application/src/ports.js";
import * as p from "../../contracts/src/finance/v1/finance_pb.js";
import { builtinAppearance, paletteHex } from "../../domain/src/appearance.js";
import { dateString } from "../../domain/src/finance.js";
import { assert, DomainError } from "../../domain/src/money.js";
import type { Params, Row, Sql, Value } from "./sql.js";

/**
 * Proof that a person may open an account. Only the directory issues these,
 * after checking membership in the database; `openAccount` refuses any other
 * object, so finance code cannot reach data without one.
 */
export interface Membership {
  readonly accountId: string;
  readonly userId: string;
  readonly kind: "personal" | "household";
}
const issued = new WeakSet<Membership>();
export function issueMembership(value: Membership): Membership {
  const membership = Object.freeze({ ...value });
  issued.add(membership);
  return membership;
}

/** Every table whose rows belong to one account. */
export const accountTables = [
  "application_settings",
  "categories",
  "transactions",
  "budgets",
  "recurring_commitments",
  "categorization_rules",
  "scenarios",
  "imports",
  "import_rows",
  "audit_events",
  "idempotency_keys",
] as const;

/** Observers see every statement an account connection runs (used by tests). */
type StatementObserver = (sql: string) => void;
const observers = new Set<StatementObserver>();
export function observeAccountStatements(observer: StatementObserver) {
  observers.add(observer);
  return () => observers.delete(observer);
}

const scoped = /\b(?:\w+\.)?account_id = :account\b/;
/** Throws unless the statement is limited to the connection's account. */
export function assertAccountStatement(sql: string): void {
  const insert = /^\s*INSERT\b/i.test(sql);
  const ok = insert
    ? /\(\s*account_id\b/.test(sql) && /\(\s*:account\b/.test(sql)
    : scoped.test(sql);
  if (!ok) throw new Error(`ACCOUNT_FILTER_MISSING: ${sql.slice(0, 80)}`);
}

/**
 * The account-bound connection: it binds `:account` itself and rejects any
 * statement that is not limited to that account, or that tries to bind a
 * different one.
 */
function bound(sql: Sql, accountId: string) {
  assert(accountId.length > 0, "ACCOUNT_REQUIRED", 400);
  const params = (statement: string, values: Record<string, Value> = {}) => {
    assertAccountStatement(statement);
    if ("account" in values) throw new Error("ACCOUNT_OVERRIDE");
    for (const observer of observers) observer(statement);
    return { ...values, account: accountId };
  };
  return {
    all: (statement: string, values?: Record<string, Value>) =>
      sql.all(statement, params(statement, values)),
    run: (statement: string, values?: Record<string, Value>) =>
      sql.run(statement, params(statement, values)),
  };
}

export const defaultSettings = () =>
  create(p.SettingsSchema, {
    language: "",
    defaultCurrency: "EUR",
    timezone: "UTC",
    firstDayOfWeek: 1,
    dateFormat: "yyyy-MM-dd",
    reportYear: new Date().getUTCFullYear(),
    theme: "system",
    customBackground: "#F5F5F5",
    customSurface: "#FFFFFF",
    customAccent: "#1677FF",
    customAccentSecondary: "#69B1FF",
    customSidebarAccent: "#1677FF",
    customSidebarAccentSecondary: "#E6F4FF",
    customMode: "light",
    importCurrency: "EUR",
    importDateFormat: "yyyy-MM-dd",
    importDecimalSeparator: ".",
    version: 1,
  });

export const categorySlugs = [
  "salary",
  "freelance",
  "investment",
  "refunds",
  "other-income",
  "housing",
  "utilities",
  "phone-internet",
  "groceries",
  "transportation",
  "insurance",
  "healthcare",
  "debt",
  "dining",
  "shopping",
  "entertainment",
  "travel",
  "education",
  "gifts",
  "pets",
  "taxes",
  "other-expenses",
];

/** Statements that give a new account its settings and default categories. */
export function seedStatements(accountId: string, createdBy: string) {
  const now = new Date().toISOString();
  const statements: { sql: string; params: Params }[] = [
    {
      sql: "INSERT INTO application_settings (account_id, payload, version, created_at) VALUES (?, ?, 1, ?)",
      params: [
        accountId,
        toJsonString(p.SettingsSchema, defaultSettings()),
        now,
      ],
    },
  ];
  categorySlugs.forEach((slug, position) => {
    const category = create(p.CategorySchema, {
      id: slug,
      slug,
      builtin: true,
      type: position < 5 ? p.TransactionType.INCOME : p.TransactionType.EXPENSE,
      color: paletteHex(builtinAppearance[slug]?.color ?? "gray"),
      icon: builtinAppearance[slug]?.icon ?? "tag",
      budgetable: true,
      position,
      version: 1,
    });
    statements.push({
      sql: "INSERT INTO categories (account_id, id, payload, version, created_by_user_id, created_at) VALUES (?, ?, ?, 1, ?, ?)",
      params: [
        accountId,
        category.id,
        toJsonString(p.CategorySchema, category),
        createdBy,
        now,
      ],
    });
  });
  return statements;
}

/** Statements that delete every row an account owns, children first. */
export function deletionStatements(accountId: string) {
  return [
    "import_rows",
    "imports",
    "transactions",
    "budgets",
    "recurring_commitments",
    "categorization_rules",
    "scenarios",
    "categories",
    "application_settings",
    "audit_events",
    "idempotency_keys",
  ].map((table) => ({
    sql: `DELETE FROM ${table} WHERE account_id = ?`,
    params: [accountId],
  }));
}

type Entity = { id: string; version: number };
type Table =
  | "categories"
  | "transactions"
  | "budgets"
  | "recurring_commitments"
  | "categorization_rules"
  | "scenarios";
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Opens the account a membership grants. There is no other way to data. */
export function openAccount(sql: Sql, membership: Membership): FinanceStore {
  if (!issued.has(membership)) throw new DomainError("ACCOUNT_REQUIRED", 400);
  const { accountId, userId: actorId } = membership;
  const db = bound(sql, accountId);
  const now = () => new Date().toISOString();

  function repository<T extends Entity>(
    table: Table,
    schema: Parameters<typeof fromJsonString>[0],
  ): Repository<T> {
    const decode = (payload: unknown) =>
      fromJsonString(schema, text(payload)) as unknown as T;
    const withCreator = (row: Row) =>
      Object.assign(decode(row["payload"]), {
        createdByUserId: text(row["creator_id"]),
        creatorDisplayName: text(row["creator_name"]),
        creatorPictureUrl: text(row["creator_picture"]),
      });
    const select =
      table === "transactions"
        ? "SELECT transactions.payload, transactions.created_by_user_id AS creator_id, users.display_name AS creator_name, users.picture_url AS creator_picture FROM transactions LEFT JOIN users ON users.id = transactions.created_by_user_id WHERE transactions.account_id = :account"
        : `SELECT payload FROM ${table} WHERE account_id = :account`;
    const read = (row: Row) =>
      table === "transactions" ? withCreator(row) : decode(row["payload"]);
    return {
      list: async () => (await db.all(select)).map(read),
      get: async (id) => {
        const [row] = await db.all(
          `${select} AND ${table === "transactions" ? "transactions." : ""}id = :id`,
          { id },
        );
        return row ? read(row) : undefined;
      },
      save: async (value, expectedVersion, deduplicationKey) => {
        const payload = toJsonString(schema, value as never);
        const record = value as Entity & {
          categoryId?: string;
          amount?: p.Money;
          date?: p.Date;
          type?: number;
          counterparty?: string;
          createdAt?: string;
        };
        const columns: Record<string, Value> = {
          id: value.id,
          payload,
          version: value.version,
        };
        if (table === "transactions")
          Object.assign(columns, {
            category_id: record.categoryId ?? "",
            date: dateString(record.date),
            type: record.type ?? 0,
            currency: record.amount?.currencyCode ?? "",
            amount: String(record.amount?.minorUnits ?? 0n),
            counterparty: record.counterparty ?? "",
          });
        else if (table !== "categories" && table !== "scenarios")
          columns["category_id"] = record.categoryId ?? "";
        if (expectedVersion !== undefined) {
          const set = Object.keys(columns)
            .filter((name) => name !== "id")
            .map((name) => `${name} = :${name}`)
            .join(", ");
          const changed = await db.run(
            `UPDATE ${table} SET ${set} WHERE account_id = :account AND id = :id AND version = :expected`,
            { ...columns, expected: expectedVersion },
          );
          assert(changed === 1, "CONFLICT", 409);
          return;
        }
        Object.assign(columns, {
          created_by_user_id: actorId,
          created_at:
            table === "transactions" && record.createdAt
              ? record.createdAt
              : now(),
          ...(table === "transactions"
            ? { dedup: deduplicationKey ?? null }
            : {}),
        });
        const names = Object.keys(columns);
        await db.run(
          `INSERT INTO ${table} (account_id, ${names.join(", ")}) VALUES (:account, ${names.map((name) => `:${name}`).join(", ")})`,
          columns,
        );
      },
      remove: async (id, version) => {
        const changed = await db.run(
          `DELETE FROM ${table} WHERE account_id = :account AND id = :id AND version = :version`,
          { id, version },
        );
        assert(changed === 1, "CONFLICT", 409);
      },
    };
  }

  return {
    repositories: {
      categories: repository("categories", p.CategorySchema),
      transactions: repository("transactions", p.TransactionSchema),
      budgets: repository("budgets", p.BudgetSchema),
      commitments: repository(
        "recurring_commitments",
        p.RecurringCommitmentSchema,
      ),
      rules: repository("categorization_rules", p.CategorizationRuleSchema),
      scenarios: repository("scenarios", p.ScenarioSchema),
    },
    atomic: (operation) => sql.transaction(() => operation()),
    settings: async () => {
      const [row] = await db.all(
        "SELECT payload FROM application_settings WHERE account_id = :account",
      );
      if (!row) throw new DomainError("ACCOUNT_NOT_FOUND", 404);
      return fromJsonString(p.SettingsSchema, text(row["payload"]));
    },
    saveSettings: async (settings, expected) => {
      const changed = await db.run(
        "UPDATE application_settings SET payload = :payload, version = :version WHERE account_id = :account AND version = :expected",
        {
          payload: toJsonString(p.SettingsSchema, settings),
          version: settings.version,
          expected,
        },
      );
      assert(changed === 1, "CONFLICT", 409);
    },
    audit: async (entity, action, entityId) => {
      await db.run(
        "INSERT INTO audit_events (account_id, id, entity, action, entity_id, created_by_user_id, created_at) VALUES (:account, :id, :entity, :action, :entity_id, :actor, :now)",
        {
          id: crypto.randomUUID(),
          entity,
          action,
          entity_id: entityId,
          actor: actorId,
          now: now(),
        },
      );
    },
    deduplicationKeys: async () =>
      (
        await db.all(
          "SELECT dedup FROM transactions WHERE account_id = :account AND dedup IS NOT NULL",
        )
      ).map((row) => text(row["dedup"])),
    // Keys are per person within the account, so two members never collide.
    getIdempotency: async (key) => {
      const [row] = await db.all(
        "SELECT hash, payload FROM idempotency_keys WHERE account_id = :account AND id = :id",
        { id: `${actorId}:${key}` },
      );
      return row
        ? { hash: text(row["hash"]), payload: text(row["payload"]) }
        : undefined;
    },
    saveIdempotency: async (key, hash, payload) => {
      await db.run(
        "INSERT INTO idempotency_keys (account_id, id, hash, payload, created_by_user_id, created_at) VALUES (:account, :id, :hash, :payload, :actor, :now)",
        { id: `${actorId}:${key}`, hash, payload, actor: actorId, now: now() },
      );
    },
    getImport: async (id) => {
      const [row] = await db.all(
        "SELECT payload FROM imports WHERE account_id = :account AND id = :id",
        { id },
      );
      return row
        ? fromJsonString(p.ImportResponseSchema, text(row["payload"]))
        : undefined;
    },
    saveImport: async (value, request) => {
      const payload = toJsonString(p.ImportResponseSchema, value);
      if (!request) {
        await db.run(
          "UPDATE imports SET payload = :payload, status = :status WHERE account_id = :account AND id = :id",
          { payload, status: value.status, id: value.id },
        );
        return;
      }
      await db.run(
        "INSERT INTO imports (account_id, id, payload, request, status, created_by_user_id, created_at) VALUES (:account, :id, :payload, :request, :status, :actor, :created)",
        {
          id: value.id,
          payload,
          request: toJsonString(p.ImportRequestSchema, request),
          status: value.status,
          actor: actorId,
          created: value.createdAt,
        },
      );
      for (const row of value.rows)
        await db.run(
          "INSERT INTO import_rows (account_id, id, import_id, payload, created_by_user_id, created_at) VALUES (:account, :id, :import, :payload, :actor, :created)",
          {
            id: `${value.id}:${row.rowNumber}`,
            import: value.id,
            payload: toJsonString(p.ImportRowSchema, row),
            actor: actorId,
            created: value.createdAt,
          },
        );
    },
  };
}
