import { create, fromJsonString, toJsonString } from "@bufbuild/protobuf";

import * as p from "../../contracts/src/finance/v1/finance_pb.js";
import { isColorScheme } from "../../domain/src/appearance.js";
import {
  applyRules,
  categoryReport,
  dailyReport,
  dateString,
  forecast,
  monthIndex,
  monthlyReport,
  totalRows,
} from "../../domain/src/finance.js";
import { assert, digits, DomainError } from "../../domain/src/money.js";
import type { FinanceUseCases, ReportKind } from "./finance-use-cases.js";
import { importService } from "./imports.js";
import type {
  FinanceStore,
  ImportAdapter,
  ResourceMap,
  Runtime,
} from "./ports.js";
import { ResourceUseCases } from "./resource-use-cases.js";
import { service } from "./service.js";

/** Driving port for the product. No HTTP, SQL, filesystem, or wall-clock dependencies. */
export class FinanceApplication implements FinanceUseCases {
  private readonly service;
  private readonly resources;
  readonly imports;
  constructor(
    private readonly store: FinanceStore,
    private readonly runtime: Runtime,
    adapter: ImportAdapter,
  ) {
    this.service = service(store, runtime);
    this.resources = new ResourceUseCases(store, runtime, this.service);
    this.imports = importService(store, this.service, runtime, adapter);
  }
  async list<K extends keyof ResourceMap>(
    resource: K,
  ): Promise<ResourceMap[K][]> {
    return this.resources.list(resource);
  }
  async get<K extends keyof ResourceMap>(
    resource: K,
    id: string,
  ): Promise<ResourceMap[K]> {
    return this.resources.get(resource, id);
  }
  save<K extends keyof ResourceMap>(
    resource: K,
    input: ResourceMap[K],
    id?: string,
  ): Promise<ResourceMap[K]> {
    return this.resources.save(resource, input, id);
  }
  remove<K extends keyof ResourceMap>(
    resource: K,
    id: string,
    version: number,
  ): Promise<void> {
    return this.resources.remove(resource, id, version);
  }
  settings(): Promise<p.Settings> {
    return this.store.settings();
  }
  updateSettings(s: p.Settings): Promise<p.Settings> {
    return this.store.atomic(async () => {
      const old = await this.store.settings();
      assert(s.version === old.version, "CONFLICT", 409);
      // Language, theme and date format are each person's own and saved with
      // their preferences; the account keeps whatever it had.
      s.language = old.language;
      s.theme = old.theme;
      s.dateFormat = old.dateFormat || "yyyy-MM-dd";
      s.customMode = old.customMode;
      if (s.locale) {
        try {
          s.locale = Intl.getCanonicalLocales(s.locale)[0] ?? "";
        } catch {
          throw new DomainError("INVALID_LOCALE");
        }
      }
      if (!isColorScheme(s.colorScheme))
        throw new DomainError("INVALID_COLOR_SCHEME");
      digits(s.defaultCurrency);
      s.baseCurrency = "";
      digits(s.importCurrency);
      try {
        new Intl.DateTimeFormat("en", { timeZone: s.timezone }).format();
      } catch {
        throw new DomainError("INVALID_TIMEZONE");
      }
      assert(
        s.firstDayOfWeek >= 0 &&
          s.firstDayOfWeek <= 6 &&
          s.reportYear >= 1900 &&
          s.reportYear <= 9999,
      );
      assert(
        ["yyyy-MM-dd", "dd/MM/yyyy", "MM/dd/yyyy"].includes(
          s.importDateFormat,
        ) && [".", ","].includes(s.importDecimalSeparator),
      );
      s.version++;
      await this.store.saveSettings(s, old.version);
      await this.store.audit("settings", "update", "application");
      return s;
    });
  }
  async transactions(filter: p.ListRequest): Promise<p.FinanceResponse> {
    const rows = await this.service.filterTransactions(filter);
    const page = filter.page || 1;
    const pageSize = filter.pageSize || 25;
    const totals = new Map<string, p.CurrencyTotals>();
    for (const row of rows) {
      const currencyCode = row.amount?.currencyCode ?? "";
      const total =
        totals.get(currencyCode) ??
        create(p.CurrencyTotalsSchema, { currencyCode });
      const amount = row.amount?.minorUnits ?? 0n;
      if (row.type === p.TransactionType.INCOME) total.income += amount;
      else total.expenses += amount;
      total.netSavings = total.income - total.expenses;
      total.count++;
      totals.set(currencyCode, total);
    }
    return create(p.FinanceResponseSchema, {
      transactions: rows.slice((page - 1) * pageSize, page * pageSize),
      pagination: { page, pageSize, total: rows.length },
      totals: [...totals.values()].sort((a, b) =>
        a.currencyCode.localeCompare(b.currencyCode),
      ),
    });
  }
  createTransaction(input: p.Transaction, key: string): Promise<p.Transaction> {
    assert(key.length >= 8 && key.length <= 200, "IDEMPOTENCY_REQUIRED");
    const hash = this.runtime.hash(toJsonString(p.TransactionSchema, input));
    return this.store.atomic(async () => {
      const cached = await this.store.getIdempotency(`transaction:${key}`);
      if (cached) {
        assert(cached.hash === hash, "IDEMPOTENCY_CONFLICT", 409);
        return fromJsonString(p.TransactionSchema, cached.payload);
      }
      const transaction = await this.service.normalizeTransaction(input);
      await this.service.saveTransaction(transaction);
      const saved = await this.service.transaction(transaction.id);
      await this.store.saveIdempotency(
        `transaction:${key}`,
        hash,
        toJsonString(p.TransactionSchema, saved),
      );
      return saved;
    });
  }
  /**
   * Transactions are a ledger: what happened (amount, date, kind, payee) is
   * permanent. Only how it is classified can change: its category, its note,
   * and whether it counts toward budgets.
   */
  updateTransaction(id: string, input: p.Transaction): Promise<p.Transaction> {
    return this.store.atomic(async () => {
      const previous = await this.get("transactions", id);
      assert(input.version === previous.version, "CONFLICT", 409);
      assert(
        input.type === previous.type &&
          input.counterparty === previous.counterparty &&
          dateString(input.date) === dateString(previous.date) &&
          input.amount?.minorUnits === previous.amount?.minorUnits &&
          input.amount?.currencyCode === previous.amount?.currencyCode,
        "TRANSACTION_PERMANENT",
      );
      const transaction = await this.service.normalizeTransaction(
        input,
        previous,
      );
      await this.service.saveTransaction(transaction, previous);
      return this.service.transaction(transaction.id);
    });
  }
  recategorize(input: p.BulkRequest): Promise<void> {
    return this.store.atomic(async () => {
      assert(
        input.transactionIds.length > 0 && input.transactionIds.length <= 1000,
      );
      for (const id of input.transactionIds) {
        const old = await this.get("transactions", id);
        await this.service.category(input.categoryId, old.type);
        await this.service.saveTransaction(
          {
            ...old,
            categoryId: input.categoryId,
            categorizationSource: p.CategorizationSource.MANUAL,
            ruleId: "",
            version: old.version + 1,
            updatedAt: this.runtime.now(),
          },
          old,
        );
      }
    });
  }
  /**
   * Cancels transactions the ledger way: each gets a new entry for the
   * negative amount, on the same date and in the same category, so the two
   * add up to nothing in every total. Nothing is deleted. A transaction can
   * be reversed once, and a reversal cannot itself be reversed. Any version
   * mismatch cancels the whole request.
   */
  reverseTransactions(
    input: p.ReverseTransactionsRequest,
  ): Promise<p.Transaction[]> {
    return this.store.atomic(async () => {
      assert(input.transactions.length > 0 && input.transactions.length <= 500);
      assert(input.note.length <= 4000);
      const ids = new Set<string>();
      const reversals: p.Transaction[] = [];
      for (const { id, version } of input.transactions) {
        assert(!ids.has(id));
        ids.add(id);
        const original = await this.get("transactions", id);
        assert(original.version === version, "CONFLICT", 409);
        assert(!original.reversesTransactionId, "IS_REVERSAL");
        assert(!original.reversedByTransactionId, "ALREADY_REVERSED", 409);
        const reversal = create(p.TransactionSchema, {
          id: this.runtime.id(),
          ...(original.date ? { date: original.date } : {}),
          type: original.type,
          categoryId: original.categoryId,
          amount: {
            minorUnits: -(original.amount?.minorUnits ?? 0n),
            currencyCode: original.amount?.currencyCode ?? "",
          },
          counterparty: original.counterparty,
          note: input.note.trim(),
          includeInBudget: original.includeInBudget,
          categorizationSource: original.categorizationSource,
          ruleId: original.ruleId,
          reversesTransactionId: original.id,
          createdAt: this.runtime.now(),
          updatedAt: this.runtime.now(),
          version: 1,
        });
        await this.store.repositories.transactions.save(reversal);
        await this.store.audit("transaction", "reverse", reversal.id);
        await this.store.repositories.transactions.save(
          create(p.TransactionSchema, {
            ...original,
            reversedByTransactionId: reversal.id,
            version: original.version + 1,
            updatedAt: this.runtime.now(),
          }),
          original.version,
        );
        reversals.push(await this.service.transaction(reversal.id));
      }
      return reversals;
    });
  }
  previewRules(input: p.BulkRequest): Promise<p.RulePreviewResponse> {
    return this.store.atomic(async () => {
      const matches: p.RuleMatch[] = [];
      const rules = await this.list("rules");
      const transactions = input.transactionIds.length
        ? await Promise.all(
            input.transactionIds.map((id) => this.get("transactions", id)),
          )
        : await this.list("transactions");
      for (const old of transactions) {
        const result = applyRules(old, rules, input.overwriteManual);
        matches.push(...result.matches);
        if (input.apply && result.matches.length) {
          await this.service.category(
            result.transaction.categoryId,
            result.transaction.type,
          );
          result.transaction.version++;
          result.transaction.updatedAt = this.runtime.now();
          await this.service.saveTransaction(result.transaction, old);
        }
      }
      return create(p.RulePreviewResponseSchema, { matches });
    });
  }
  putBudget(year: string, month: string, input: p.Budget): Promise<p.Budget> {
    return this.store.atomic(async () => {
      input.startMonth = `${year}-${month.padStart(2, "0")}`;
      input.endMonth = input.startMonth;
      await this.service.validateBudget(input);
      const existing = (await this.list("budgets")).find(
        (b) =>
          b.categoryId === input.categoryId &&
          b.startMonth === input.startMonth &&
          b.endMonth === input.endMonth &&
          b.amount?.currencyCode === input.amount?.currencyCode,
      );
      const id =
        existing?.id ??
        `${input.categoryId}:${input.amount?.currencyCode}:${input.startMonth}`;
      const old = existing;
      assert(!old || old.version === input.version, "CONFLICT", 409);
      input.id = id;
      input.version = (old?.version ?? 0) + 1;
      await this.store.repositories.budgets.save(input, old?.version);
      await this.store.audit("budgets", "update", id);
      return input;
    });
  }
  copyBudgets(input: p.BudgetCopyRequest): Promise<void> {
    return this.store.atomic(async () => {
      const pairs: [string, string][] = [];
      if (input.sourceYear) {
        assert(
          input.sourceYear >= 1900 &&
            input.targetYear >= 1900 &&
            input.sourceYear <= 9999 &&
            input.targetYear <= 9999,
        );
        for (let m = 1; m <= 12; m++)
          pairs.push([
            `${input.sourceYear}-${String(m).padStart(2, "0")}`,
            `${input.targetYear}-${String(m).padStart(2, "0")}`,
          ]);
      } else {
        monthIndex(input.sourceMonth);
        assert(
          input.targetMonths.length > 0 && input.targetMonths.length <= 120,
        );
        for (const target of input.targetMonths) {
          monthIndex(target);
          pairs.push([input.sourceMonth, target]);
        }
      }
      const data = await this.service.reportData();
      const stored = await this.list("budgets");
      for (const [source, target] of pairs)
        for (const c of data.categories) {
          const currencies = new Set([
            ...data.budgets
              .filter((b) => b.categoryId === c.id)
              .map((b) => b.amount?.currencyCode),
            c.defaultBudget?.currencyCode,
          ]);
          for (const currency of currencies) {
            if (!currency || !c.budgetable) continue;
            const sourceBudget = data.budgets
              .filter(
                (b) =>
                  b.categoryId === c.id &&
                  b.amount?.currencyCode === currency &&
                  b.startMonth <= source &&
                  (!b.endMonth || b.endMonth >= source),
              )
              .sort(
                (a, b) =>
                  b.startMonth.localeCompare(a.startMonth) ||
                  a.id.localeCompare(b.id),
              )[0];
            const amount =
              sourceBudget?.amount ??
              (c.defaultBudget?.currencyCode === currency
                ? c.defaultBudget
                : undefined);
            if (!amount) continue;
            const existing = stored.find(
              (b) =>
                b.categoryId === c.id &&
                b.startMonth === target &&
                b.endMonth === target &&
                b.amount?.currencyCode === currency,
            );
            const id = existing?.id ?? `${c.id}:${currency}:${target}`;
            const copied = create(p.BudgetSchema, {
              id,
              categoryId: c.id,
              startMonth: target,
              endMonth: target,
              amount,
              version: (existing?.version ?? 0) + 1,
            });
            await this.store.repositories.budgets.save(
              copied,
              existing?.version,
            );
            if (existing) stored.splice(stored.indexOf(existing), 1, copied);
            else stored.push(copied);
            await this.store.audit("budgets", "copy", id);
          }
        }
    });
  }
  /**
   * Moves part of one category's budget to another for one month only, in
   * one step. Each category gets a budget for that month alone, so the months
   * around it keep their amounts. Limits are moved, not their repeating costs.
   */
  moveBudget(input: p.BudgetMoveRequest): Promise<p.Budget[]> {
    return this.store.atomic(async () => {
      monthIndex(input.month);
      const amount = input.amount;
      assert(amount && amount.minorUnits > 0n, "INVALID_AMOUNT");
      assert(input.fromCategoryId !== input.toCategoryId);
      const currency = amount.currencyCode;
      const stored = await this.list("budgets");
      const saved: p.Budget[] = [];
      const next = (() => {
        const index = monthIndex(input.month) + 1;
        return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
      })();
      for (const [categoryId, delta] of [
        [input.fromCategoryId, -amount.minorUnits],
        [input.toCategoryId, amount.minorUnits],
      ] as const) {
        const category = await this.get("categories", categoryId);
        assert(
          category.type === p.TransactionType.EXPENSE &&
            category.budgetable &&
            !category.archived,
          "NOT_BUDGETABLE",
        );
        const current = stored
          .filter(
            (b) =>
              b.categoryId === categoryId &&
              b.amount?.currencyCode === currency &&
              b.startMonth <= input.month &&
              (!b.endMonth || b.endMonth >= input.month),
          )
          .sort(
            (a, b) =>
              b.startMonth.localeCompare(a.startMonth) ||
              a.id.localeCompare(b.id),
          )[0];
        const base =
          current?.amount?.minorUnits ??
          (category.defaultBudget?.currencyCode === currency
            ? category.defaultBudget.minorUnits
            : 0n);
        const limit = base + delta;
        assert(limit >= 0n, "BUDGET_TOO_SMALL");
        if (
          current &&
          current.startMonth === input.month &&
          current.endMonth !== input.month
        ) {
          // A range that starts this month now starts next month.
          const moved = create(p.BudgetSchema, {
            ...current,
            startMonth: next,
            version: current.version + 1,
          });
          await this.service.validateBudget(moved);
          await this.store.repositories.budgets.save(moved, current.version);
          await this.store.audit("budgets", "update", moved.id);
        }
        const only =
          current?.startMonth === input.month &&
          current.endMonth === input.month
            ? current
            : undefined;
        const budget = create(p.BudgetSchema, {
          id: only?.id ?? `${categoryId}:${currency}:${input.month}`,
          categoryId,
          startMonth: input.month,
          endMonth: input.month,
          amount: { minorUnits: limit, currencyCode: currency },
          version: (only?.version ?? 0) + 1,
        });
        await this.service.validateBudget(budget);
        await this.store.repositories.budgets.save(budget, only?.version);
        await this.store.audit(
          "budgets",
          only ? "update" : "create",
          budget.id,
        );
        saved.push(budget);
      }
      return saved;
    });
  }
  async report(
    kind: ReportKind,
    request: p.ReportRequest,
  ): Promise<p.ReportResponse> {
    const settings = await this.settings();
    const year = request.year || settings.reportYear;
    assert(
      year >= 1900 && year <= 9999 && request.month >= 0 && request.month <= 12,
    );
    const data = await this.service.reportData(
      request.currencyCode || settings.defaultCurrency,
    );
    let rows = monthlyReport(data, year);
    let totals = totalRows(
      request.month
        ? rows.filter((row) => Number(row.key.slice(5)) === request.month)
        : rows,
    );
    if (kind === "categories") rows = categoryReport(data, year, request.month);
    if (kind === "daily") {
      assert(request.month >= 1, "INVALID_INPUT");
      rows = dailyReport(data, year, request.month);
    }
    let baseline: p.ReportRow[] = [];
    let scenarioImpacts: p.ScenarioImpact[] = [];
    if (kind === "forecast") {
      const scenario = request.scenarioId
        ? await this.get("scenarios", request.scenarioId)
        : undefined;
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: settings.timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date(this.runtime.now()));
      const asOf = request.asOfDate || today;
      const without = forecast(data, year, asOf);
      const withoutNet = totalRows(without).netSavings;
      rows = scenario ? forecast(data, year, asOf, scenario) : without;
      totals = totalRows(rows);
      if (scenario) baseline = without;
      // Every what-if's effect on the year, so a list of them needs one call.
      scenarioImpacts = (await this.list("scenarios")).map((item) => {
        const net =
          item.id === scenario?.id
            ? totals.netSavings
            : totalRows(forecast(data, year, asOf, item)).netSavings;
        return create(p.ScenarioImpactSchema, {
          scenarioId: item.id,
          netSavings: net,
          difference: net - withoutNet,
        });
      });
    }
    return create(p.ReportResponseSchema, {
      rows,
      totals,
      currencyCode: data.currency,
      baseline,
      scenarioImpacts,
      recentTransactions:
        kind === "dashboard"
          ? data.transactions
              .filter((t) => t.amount?.currencyCode === data.currency)
              .sort((a, b) =>
                dateString(b.date).localeCompare(dateString(a.date)),
              )
              .slice(0, 8)
          : [],
    });
  }
  async export(): Promise<p.FinanceResponse> {
    return create(p.FinanceResponseSchema, {
      transactions: await this.list("transactions"),
      categories: await this.list("categories"),
      settings: await this.settings(),
      budgets: await this.list("budgets"),
      commitments: await this.list("commitments"),
      rules: await this.list("rules"),
      scenarios: await this.list("scenarios"),
    });
  }
}
