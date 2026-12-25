import { fromJsonString } from "@bufbuild/protobuf";
import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  request as apiRequest,
  test as base,
} from "@playwright/test";

import { FinanceResponseSchema } from "../../packages/contracts/src/finance/v1/finance_pb.js";

/**
 * Signs a synthetic person in and returns an API client for their personal
 * account, plus the session cookie to give a browser page.
 */
async function signIn(
  baseURL: string,
  credential = "synthetic-e2e-credential",
) {
  const origin = new URL(baseURL).origin;
  const session = await apiRequest.newContext({ baseURL });
  const csrf = await session.get("/api/v1/auth/csrf");
  const csrfBody = (await csrf.json()) as { csrfToken: string };
  const login = await session.post("/api/v1/auth/google", {
    headers: { origin, "x-csrf-token": csrfBody.csrfToken },
    data: { credential },
  });
  expect(login.ok()).toBe(true);
  const { personalAccountId } = (await (
    await session.get("/api/v1/accounts")
  ).json()) as { personalAccountId: string };
  const state = await session.storageState();
  await session.dispose();
  const cookies = state.cookies.filter(
    (cookie) => cookie.name === "finance_session",
  );
  const api = await apiRequest.newContext({
    baseURL,
    storageState: state,
    extraHTTPHeaders: { origin, "x-account-id": personalAccountId },
  });
  return { api, cookies, origin, personalAccountId };
}

const test = base.extend({
  request: async ({ baseURL }, provide) => {
    const { api } = await signIn(baseURL ?? "http://127.0.0.1:8083");
    await provide(api);
    await api.dispose();
  },
});

test.beforeEach(async ({ request, page, baseURL }) => {
  await page.route(
    "https://lh3.googleusercontent.com/e2e-avatar.svg",
    async (route) => {
      await route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="20" fill="#1d7658"/></svg>',
      });
    },
  );
  const origin = new URL(baseURL ?? "http://127.0.0.1:8083").origin;
  const csrf = await request.get("/api/v1/auth/csrf");
  const csrfBody = (await csrf.json()) as { csrfToken: string };
  const login = await request.post("/api/v1/auth/google", {
    headers: { origin, "x-csrf-token": csrfBody.csrfToken },
    data: { credential: "synthetic-e2e-credential" },
  });
  expect(login.ok()).toBe(true);
  const cookies = (await request.storageState()).cookies.filter(
    (cookie) => cookie.name === "finance_session",
  );
  await page.context().addCookies(
    cookies.map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      url: origin,
    })),
  );
  const settings: unknown = await (
    await request.get("/api/v1/settings")
  ).json();
  if (typeof settings === "object" && settings !== null)
    await request.patch("/api/v1/settings", {
      headers: { origin },
      data: { ...settings, language: "en" },
    });
});

/**
 * Transactions are a ledger and are never deleted, so a test cancels what it
 * added by reversing it: the pairs add up to nothing in later totals.
 */
async function reverseTransactions(request: APIRequestContext, search: string) {
  const rows = fromJsonString(
    FinanceResponseSchema,
    await (
      await request.get(`/api/v1/transactions?search=${search}&pageSize=100`)
    ).text(),
  ).transactions.filter(
    (row) => !row.reversesTransactionId && !row.reversedByTransactionId,
  );
  if (rows.length)
    await request.post("/api/v1/transactions/reverse", {
      data: {
        transactions: rows.map((row) => ({ id: row.id, version: row.version })),
      },
    });
}

const isMobile = () => test.info().project.name === "mobile";

/** Phones navigate with the tab bar; wide screens with the sidebar. */
const nav = (tab: string) =>
  isMobile() ? `#nav-link-${tab}` : `#sidebar-link-${tab}`;

/** The add button: beside the tab bar on a phone, in the sidebar otherwise. */
async function openNewTransaction(page: Page) {
  await page
    .locator(
      isMobile() ? "#new-transaction-button" : "#sidebar-new-transaction",
    )
    .click();
  await expect(
    page.getByRole("dialog", { name: "New Transaction" }),
  ).toBeVisible();
}

/**
 * A sheet slides up with its actions in reach: Cancel at the top left and a
 * green check mark at the top right, on an opaque surface.
 */
async function expectSheet(page: Page) {
  const sheet = page.locator(".sheet").last();
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".sheet-header")).toBeInViewport();
  const background = await sheet.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  expect(background).not.toMatch(/rgba\(.*,\s*0(\.\d+)?\)/);
}

async function choose(page: Page, id: string, label: string) {
  await page.locator(`#${id}`).selectOption({ label });
}

test("the avatar opens a menu with the person's name, settings and sign out", async ({
  page,
}) => {
  await page.goto("/");
  const profile = page.locator("#user-profile-button");
  const signOut = page.locator("#sign-out-button");
  await expect(profile).toBeVisible();
  await expect(signOut).toBeHidden();
  await profile.click();
  const menu = page.getByRole("menu", { name: "Account menu" });
  await expect(menu).toContainText("E2E Tester");
  await expect(signOut).toBeVisible();
  await expect(page.locator("#account-menu-settings")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(signOut).toBeHidden();
});

test("the login language selector translates the page and persists", async ({
  page,
}) => {
  await page.context().clearCookies();
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.locator("#login-language-select").selectOption("es");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Finanzas personales",
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Finanzas personales",
  );
});

test("the tab bar reaches every screen, and Settings reaches the rest", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("#page-summary")).toBeVisible();
  for (const [tab, pageId] of [
    ["transactions", "page-transactions"],
    ["budgets", "page-budgets"],
    ["plan", "page-plan"],
    ["reports", "page-reports"],
    ["summary", "page-summary"],
  ] as const) {
    await page.locator(nav(tab)).click();
    await expect(page.locator(`#${pageId}`)).toBeVisible();
    await expect(page.locator(nav(tab))).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
  // The tabs and the add button stay in view: a tab bar on a phone, a
  // sidebar on wider screens.
  await expect(
    page.locator(isMobile() ? ".tab-bar" : ".sidebar"),
  ).toBeInViewport();
  await expect(
    page.locator(
      isMobile() ? "#new-transaction-button" : "#sidebar-new-transaction",
    ),
  ).toBeInViewport();
  await page.locator("#user-profile-button").click();
  await page.locator("#account-menu-settings").click();
  await expect(page.locator("#page-settings")).toBeVisible();
  for (const [link, pageId] of [
    ["categories", "page-categories"],
    ["rules", "page-categorization-rules"],
    ["recurring", "page-recurring-commitments"],
    ["scenarios", "page-scenarios"],
    ["imports", "page-imports"],
    ["household", "page-accounts"],
    ["connections", "page-connections"],
  ] as const) {
    await page.locator(`#settings-link-${link}`).click();
    await expect(page.locator(`#${pageId}`)).toBeVisible();
    await page.getByRole("link", { name: "Settings" }).first().click();
    await expect(page.locator("#page-settings")).toBeVisible();
  }
  // Old addresses still land somewhere sensible.
  await page.goto("/monthly");
  await expect(page).toHaveURL(/\/reports/);
  await page.goto("/forecast");
  await expect(page).toHaveURL(/\/plan/);
});

test("adds a transaction, recategorizes it, and reverses it instead of deleting", async ({
  page,
  request,
}) => {
  const counterparty = `e2e-${crypto.randomUUID()}`;
  await page.goto("/transactions");
  await openNewTransaction(page);
  await expectSheet(page);
  await page.locator("#amount").fill("12,34");
  // One category list; the check mark waits until a category is chosen.
  await expect(page.locator("#transaction-form-create")).toBeDisabled();
  await choose(page, "categoryId", "Groceries");
  await page.locator("#counterparty").fill(counterparty);
  await page.locator("#transaction-form-create").click();
  await expect(page.getByText("Transaction added")).toBeVisible();
  await page.locator("#transaction-filter-search").fill(counterparty);
  await expect(page).toHaveURL(new RegExp(`search=${counterparty}`));
  const rows = page.locator('[id^="transaction-row-"]', {
    hasText: counterparty,
  });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("12.34");
  await rows.click();
  const detail = page.getByRole("dialog", { name: "Transaction" });
  await expect(detail).toBeVisible();
  // What happened is permanent: there is no amount to edit.
  await expect(detail.locator("#amount")).toHaveCount(0);
  await choose(page, "categoryId", "Dining");
  await page.locator("#transaction-form-save").click();
  await expect(page.getByText("Transaction saved")).toBeVisible();
  await expect(rows).toContainText("Dining");
  await rows.click();
  await page.locator("#transaction-reverse-button").click();
  await page.locator("#transaction-reverse-confirm").click();
  await expect(page.getByText("Transaction reversed")).toBeVisible();
  // The ledger keeps both entries, but the list shows one, struck through.
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveClass(/is-reversed/);
  await expect(rows).toContainText("Reversed");
  await expect(page.locator("#transactions-total-expenses")).toContainText(
    "€0.00",
  );
  // The API refuses to delete or to accept a negative amount.
  const id = await rows.first().getAttribute("id");
  expect(
    (
      await request.delete(
        `/api/v1/transactions/${id?.replace("transaction-row-", "")}`,
      )
    ).status(),
  ).toBe(404);
  const negative = await request.post("/api/v1/transactions", {
    headers: { "idempotency-key": crypto.randomUUID() },
    data: {
      date: { year: 2026, month: 1, day: 2 },
      type: "TRANSACTION_TYPE_EXPENSE",
      categoryId: "groceries",
      amount: { minorUnits: "-100", currencyCode: "EUR" },
    },
  });
  expect(negative.status()).toBe(400);
});

test("Reports shows the year's totals, charts, month table and categories", async ({
  page,
  request,
}) => {
  const tag = `report-${crypto.randomUUID().slice(0, 8)}`;
  await request.post("/api/v1/transactions", {
    headers: { "idempotency-key": tag },
    data: {
      date: { year: 2025, month: 4, day: 2 },
      type: "TRANSACTION_TYPE_EXPENSE",
      categoryId: "education",
      amount: { minorUnits: "4321", currencyCode: "EUR" },
      counterparty: tag,
      includeInBudget: true,
    },
  });
  await page.goto("/reports?year=2025");
  await expect(page.locator("#reports-expenses")).toContainText("€");
  await expect(page.locator("#report-cashflow-chart [role=img]")).toBeVisible();
  await expect(
    page.locator("#report-savings-chart svg[role=img]"),
  ).toBeVisible();
  // Tapping a month shows it in full and its days in the calendar.
  await page
    .locator("#report-cashflow-chart button[aria-label^='April']")
    .click();
  await expect(page.locator("#report-chosen-month")).toContainText("April");
  await expect(page.locator("#report-days")).toContainText("April");
  await page
    .locator("#report-cashflow-view")
    .getByRole("radio", { name: "Table" })
    .click();
  await expect(page.locator("#report-month-2025-04")).toContainText("43.21");
  await expect(page.locator("#report-month-table tbody tr")).toHaveCount(12);
  await expect(page.locator("#report-category-spending")).toContainText(
    "Education",
  );
  await page.locator("#report-categories-link").click();
  await expect(page.locator("#page-category-report")).toBeVisible();
  await expect(page.locator(nav("reports"))).toHaveAttribute(
    "aria-current",
    "page",
  );
  await reverseTransactions(request, tag);
});

test("filters live in the URL and the list loads more on demand", async ({
  page,
  request,
}) => {
  const tag = `bulk-${crypto.randomUUID().slice(0, 8)}`;
  for (let index = 0; index < 55; index += 1)
    await request.post("/api/v1/transactions", {
      headers: { "idempotency-key": `${tag}-${index}` },
      data: {
        date: { year: 2026, month: 2, day: 1 + (index % 27) },
        type: "TRANSACTION_TYPE_EXPENSE",
        categoryId: index % 2 ? "groceries" : "dining",
        amount: { minorUnits: String(1000 + index), currencyCode: "EUR" },
        counterparty: `${tag} ${index}`,
        includeInBudget: true,
      },
    });
  await page.goto(`/transactions?period=2026-02&search=${tag}`);
  await expect(page.locator("#transactions-total-expenses")).toContainText(
    "€564.85",
  );
  await expect(page.locator('[id^="transaction-row-"]')).toHaveCount(50);
  await page.locator("#transaction-load-more").click();
  await expect(page.locator('[id^="transaction-row-"]')).toHaveCount(55);
  await page.locator("#transaction-filter-button").click();
  await expectSheet(page);
  await choose(page, "transaction-filter-category", "Dining");
  await choose(page, "transaction-filter-sort", "Largest amount");
  await page.locator("#transaction-filter-done").click();
  await expect(page).toHaveURL(/categoryId=dining/);
  await expect(page.locator("#transactions-total-expenses")).toContainText(
    "€287.56",
  );
  await page.reload();
  await expect(page.locator("#transaction-filter-button")).toHaveAccessibleName(
    "2 filters on",
  );
  await page.getByRole("radio", { name: "Income" }).click();
  await expect(page.getByText("No Matching Transactions")).toBeVisible();
  await reverseTransactions(request, tag);
});

test("Summary shows the pace and moves budget to cover an overspent category", async ({
  page,
  request,
}) => {
  const month = new Date().toISOString().slice(0, 7);
  const [year, monthNumber] = month.split("-").map(Number);
  const tag = `pace-${crypto.randomUUID().slice(0, 8)}`;
  const made: string[] = [];
  for (const [categoryId, amount] of [
    ["pets", "40000"],
    ["gifts", "5000"],
  ] as const) {
    const budget = await request.post("/api/v1/budgets", {
      data: {
        categoryId,
        startMonth: month,
        endMonth: month,
        amount: { minorUnits: amount, currencyCode: "EUR" },
      },
    });
    made.push(((await budget.json()) as { id: string }).id);
  }
  await request.post("/api/v1/transactions", {
    headers: { "idempotency-key": tag },
    data: {
      date: { year, month: monthNumber, day: 1 },
      type: "TRANSACTION_TYPE_EXPENSE",
      categoryId: "gifts",
      amount: { minorUnits: "8000", currencyCode: "EUR" },
      counterparty: tag,
      includeInBudget: true,
    },
  });
  await page.goto("/");
  await expect(page.locator("#summary-hero")).toContainText("Left to Spend");
  await expect(page.locator("#summary-hero svg[role=img]")).toBeVisible();
  const attention = page.locator("#summary-attention");
  await expect(attention).toContainText("Gifts");
  await page.locator("#summary-move-budget").click();
  await expect(
    page.getByText(/Moved €30\.00 from Pets to Gifts/),
  ).toBeVisible();
  const budgets = (
    (await (await request.get("/api/v1/budgets")).json()) as {
      budgets: {
        id: string;
        categoryId: string;
        amount: { minorUnits: string };
      }[];
    }
  ).budgets;
  expect(
    budgets.find((b) => b.categoryId === "gifts" && made.includes(b.id))?.amount
      .minorUnits,
  ).toBe("8000");
  for (const budget of budgets.filter((b) => made.includes(b.id)))
    await request.delete(`/api/v1/budgets/${budget.id}`, {
      headers: { "if-match": "2" },
    });
  await reverseTransactions(request, tag);
});

test("every configuration list creates, edits and deletes through its sheet", async ({
  page,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const cases = [
    {
      resource: "categories",
      fill: async () => {
        await page.locator("#name").fill(`Cat ${suffix}`);
        await page.locator("#category-color-teal").click();
        await page.locator("#category-symbol-gift").click();
      },
      label: `Cat ${suffix}`,
      rename: async () => page.locator("#name").fill(`Cat ${suffix} 2`),
      after: `Cat ${suffix} 2`,
    },
    {
      resource: "recurring-commitments",
      fill: async () => {
        await page.locator("#description").fill(`Gym ${suffix}`);
        await choose(page, "categoryId", "Entertainment");
        await page.locator("#amount").fill("29,90");
      },
      label: `Gym ${suffix}`,
      rename: async () => page.locator("#description").fill(`Gym ${suffix} 2`),
      after: `Gym ${suffix} 2`,
    },
    {
      resource: "categorization-rules",
      fill: async () => {
        await page.locator("#name").fill(`Rule ${suffix}`);
        await choose(page, "categoryId", "Groceries");
        await page.locator("#counterpartyContains").fill("market");
      },
      label: `Rule ${suffix}`,
      rename: async () => page.locator("#name").fill(`Rule ${suffix} 2`),
      after: `Rule ${suffix} 2`,
    },
    {
      resource: "scenarios",
      fill: async () => {
        await page.locator("#name").fill(`Plan ${suffix}`);
        await page.locator("#override-add").click();
        await choose(page, "override-category-0", "Travel");
        await page.locator("#override-amount-0").fill("900");
      },
      label: `Plan ${suffix}`,
      rename: async () => page.locator("#name").fill(`Plan ${suffix} 2`),
      after: `Plan ${suffix} 2`,
    },
  ];
  for (const item of cases) {
    await page.goto(`/${item.resource}`);
    await page.locator(`#${item.resource}-create-button`).click();
    await expectSheet(page);
    await item.fill();
    await page.locator(`#${item.resource}-form-save`).click();
    const row = page.locator(`[id^="${item.resource}-row-"]`, {
      hasText: item.label,
    });
    await expect(row).toBeVisible();
    await row.click();
    await item.rename();
    await page.locator(`#${item.resource}-form-save`).click();
    const renamed = page.locator(`[id^="${item.resource}-row-"]`, {
      hasText: item.after,
    });
    await expect(renamed).toBeVisible();
    await renamed.click();
    await page.locator("#entry-delete-button").click();
    await page.locator(`#${item.resource}-delete-confirm`).click();
    if (item.resource === "categories")
      await expect(page.locator("#categories-table-archived")).toContainText(
        item.after,
      );
    else await expect(renamed).toHaveCount(0);
  }
});

test("budgets are created, edited, copied and deleted", async ({
  page,
  request,
}) => {
  await page.goto("/budgets?period=2031-04");
  await page.locator("#budgets-more-button").click();
  await page.locator("#budgets-create-button").click();
  await expectSheet(page);
  await choose(page, "categoryId", "Education");
  await page.locator("#amount").fill("250");
  await page.locator("#budgets-form-save").click();
  const row = page.locator("#budgets-row-education");
  await expect(row).toContainText("€250.00 left");
  await row.click();
  await page.locator("#amount").fill("300");
  await page.locator("#budgets-form-save").click();
  await expect(row).toContainText("€300.00 left");
  await page.locator("#budgets-more-button").click();
  await page.locator("#budgets-copy-button").click();
  await expect(page.getByText(/Budgets copied to May 2031/)).toBeVisible();
  await row.click();
  await page.locator("#entry-delete-button").click();
  await page.locator("#budgets-delete-confirm").click();
  await expect(row).toHaveCount(0);
  const leftover = (
    (await (await request.get("/api/v1/budgets")).json()) as {
      budgets: {
        id: string;
        categoryId: string;
        startMonth: string;
        version: number;
      }[];
    }
  ).budgets.filter(
    (b) => b.categoryId === "education" && b.startMonth >= "2031-04",
  );
  for (const budget of leftover)
    await request.delete(`/api/v1/budgets/${budget.id}`, {
      headers: { "if-match": String(budget.version) },
    });
});

test("Plan switches a what-if on and lists every what-if's effect", async ({
  page,
  request,
}) => {
  const name = `Car ${crypto.randomUUID().slice(0, 6)}`;
  const created = (await (
    await request.post("/api/v1/scenarios", {
      data: {
        name,
        overrides: [
          {
            month: "2032-03",
            categoryId: "transportation",
            amount: { minorUnits: "50000", currencyCode: "EUR" },
            additional: true,
          },
        ],
      },
    })
  ).json()) as { id: string; version: number };
  await page.goto("/plan?year=2032");
  const toggle = page.locator(`#scenario-toggle-${created.id}`);
  await expect(page.locator(`#scenario-row-${created.id}`)).toContainText(
    "−500.00",
  );
  await toggle.click();
  await expect(page).toHaveURL(new RegExp(`scenarioId=${created.id}`));
  await expect(page.locator("#report-forecast-note")).toContainText(
    `€500.00 less than without the ${name} what-if`,
  );
  await request.delete(`/api/v1/scenarios/${created.id}`, {
    headers: { "if-match": String(created.version) },
  });
});

test("imports a CSV: upload, map, preview and confirm", async ({
  page,
  request,
}) => {
  const tag = `csv-${crypto.randomUUID().slice(0, 8)}`;
  await page.goto("/imports");
  await page.locator("#import-file-upload input").setInputFiles({
    name: "bank.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`date,amount,counterparty\n2026-01-03,-12.34,${tag}\n`),
  });
  await page.locator("#source").fill(`bank-${tag}`);
  await page.locator("#import-detect").click();
  await expect(page.locator("#map-date")).toHaveValue("date");
  await page.locator("#import-preview").click();
  await expect(page.getByText(tag)).toBeVisible();
  await page.locator("#import-confirm").click();
  await expect(page.getByText("Import complete").first()).toBeVisible();
  await reverseTransactions(request, tag);
});

test("a rule with amount limits saves them in the Settings currency", async ({
  page,
  request,
}) => {
  const name = `rule-amount-${crypto.randomUUID()}`;
  await page.goto("/categorization-rules");
  await page.locator("#categorization-rules-create-button").click();
  await page.locator("#name").fill(name);
  await choose(page, "categoryId", "Groceries");
  await page.locator("#counterpartyContains").fill("Mercadona");
  await page.locator("#minAmount").fill("10,50");
  await page.locator("#maxAmount").fill("200");
  await page.locator("#categorization-rules-form-save").click();
  await expect(page.locator(".sheet")).toHaveCount(0);
  const rule = (
    (await (await request.get("/api/v1/categorization-rules")).json()) as {
      rules: {
        id: string;
        name: string;
        minMinorUnits?: string;
        maxMinorUnits?: string;
        currencyCode?: string;
      }[];
    }
  ).rules.find((candidate) => candidate.name === name);
  expect(rule).toMatchObject({
    minMinorUnits: "1050",
    maxMinorUnits: "20000",
    currencyCode: "EUR",
  });
  await page.reload();
  await page.locator(`#categorization-rules-row-${rule?.id}`).click();
  await expect(page.locator("#minAmount")).toHaveValue("10.50");
  await page.locator("#entry-delete-button").click();
  await page.locator("#categorization-rules-delete-confirm").click();
});

test("your settings and the account's apply at once, including dark appearance", async ({
  page,
}) => {
  await page.goto("/settings");
  await expect(page.locator("#settings-section-personal")).toBeVisible();
  await expect(page.locator("#settings-section-account")).toBeVisible();
  await page.locator("#dateFormat").selectOption("dd/MM/yyyy");
  await expect(page.getByText("Saved").first()).toBeVisible();
  await page.locator("#locale").selectOption("pt-BR");
  await page.goto("/budgets?period=2031-04");
  await page.goto("/settings");
  await expect(page.locator("#locale")).toHaveValue("pt-BR");
  await page.locator("#locale").selectOption("");
  await page.locator("#dateFormat").selectOption("");
  // A colour scheme applies at once, and back.
  const accent = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue("--accent")
        .trim(),
    );
  await page.locator("#settings-scheme-slate-pink").click();
  await expect.poll(accent).toBe("#C9237B");
  await page.locator("#settings-scheme-zinc-purple").click();
  await expect.poll(accent).toBe("#9833E6");
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  const background = await page.evaluate(
    () => getComputedStyle(document.body).backgroundColor,
  );
  // The dark page is the scheme's near-black zinc.
  expect(background).toBe("rgb(9, 9, 12)");
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("radio", { name: "System" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});

test("screens show skeletons, not spinners, while data loads", async ({
  page,
}) => {
  await page.route("**/api/v1/reports/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await page.goto("/");
  const loading = page.locator('[role=status][aria-busy="true"]').first();
  await expect(loading).toBeVisible();
  await expect(loading.locator(".skeleton").first()).toBeVisible();
  await expect(page.locator(".spinner")).toHaveCount(0);
  await expect(page.locator("#summary-hero")).toBeVisible({ timeout: 5000 });
});

test("touch fields keep a 16px font so phones never zoom", async ({ page }) => {
  test.skip(!isMobile(), "Phones only");
  await page.goto("/");
  await openNewTransaction(page);
  for (const selector of ["#counterparty", "#note", "#categoryId"]) {
    const size = await page
      .locator(selector)
      .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  }
});

/** A second browser, signed in as another synthetic person. */
async function personPage(browser: Browser, baseURL: string, name: string) {
  const person = await signIn(baseURL, `synthetic-e2e-credential:${name}`);
  const context = await browser.newContext({
    baseURL,
    ...(isMobile()
      ? {
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
        }
      : {}),
  });
  await context.route(
    "https://lh3.googleusercontent.com/e2e-avatar.svg",
    (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>',
      }),
  );
  await context.addCookies(
    person.cookies.map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      url: person.origin,
    })),
  );
  const settings = (await (
    await person.api.get("/api/v1/settings")
  ).json()) as Record<string, unknown>;
  await person.api.patch("/api/v1/settings", {
    headers: { origin: person.origin },
    data: { ...settings, language: "en" },
  });
  return { ...person, page: await context.newPage(), context };
}

test("keeps each person's money private", async ({
  page,
  browser,
  baseURL,
}) => {
  const other = await personPage(
    browser,
    baseURL ?? "",
    `private${test.info().project.name}`,
  );
  try {
    const note = `private-${Date.now()}`;
    const created = await other.api.post("/api/v1/transactions", {
      headers: { origin: other.origin, "idempotency-key": `key-${note}` },
      data: {
        date: { year: 2026, month: 3, day: 2 },
        type: "TRANSACTION_TYPE_EXPENSE",
        categoryId: "groceries",
        amount: { minorUnits: "4321", currencyCode: "EUR" },
        counterparty: note,
        includeInBudget: true,
      },
    });
    expect(created.status()).toBe(201);
    await other.page.goto(`/transactions?period=2026-03&search=${note}`);
    await expect(other.page.getByText(note).first()).toBeVisible();
    await page.goto(`/transactions?period=2026-03&search=${note}`);
    await expect(page.locator("#page-transactions")).toBeVisible();
    await expect(page.getByText(note)).toHaveCount(0);
  } finally {
    await other.context.close();
    await other.api.dispose();
  }
});

test("shares a household after an in-app invite, and keeps personal money apart", async ({
  browser,
  baseURL,
}) => {
  const project = test.info().project.name;
  const ana = await personPage(browser, baseURL ?? "", `ana${project}`);
  const rui = await personPage(browser, baseURL ?? "", `rui${project}`);
  let householdId = "";
  try {
    // Ana creates the household and invites Rui by email, in the app.
    await ana.page.goto("/accounts");
    await ana.page.locator("#household-create-name").fill("Casa E2E");
    await ana.page.locator("#household-create-submit").click();
    await expect(ana.page.locator("#household-name")).toHaveValue("Casa E2E");
    await ana.page
      .locator("#household-invite-email")
      .fill(`rui${project}@example.com`);
    await ana.page.locator("#household-invite-submit").click();
    await expect(ana.page.getByText(`rui${project}@example.com`)).toBeVisible();
    householdId = (
      (await (await ana.api.get("/api/v1/accounts")).json()) as {
        accounts: { id: string; kind: string }[];
      }
    ).accounts.find((account) => account.kind === "household")!.id;

    // Rui sees the invite on the Overview and accepts it.
    await rui.page.goto("/");
    await expect(rui.page.locator("#invite-banner")).toContainText("Casa E2E");
    await rui.page.locator("#invite-banner-accept").click();
    await rui.page.locator("#user-profile-button").click();
    await expect(rui.page.locator("#account-switch-household")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await rui.page.keyboard.press("Escape");

    // Money Ana adds to the household shows for Rui, not in his personal account.
    const note = `shared-${Date.now()}`;
    const created = await ana.api.post("/api/v1/transactions", {
      headers: {
        origin: ana.origin,
        "x-account-id": householdId,
        "idempotency-key": `key-${note}`,
      },
      data: {
        date: { year: 2026, month: 3, day: 2 },
        type: "TRANSACTION_TYPE_EXPENSE",
        categoryId: "groceries",
        amount: { minorUnits: "999", currencyCode: "EUR" },
        counterparty: note,
        includeInBudget: true,
      },
    });
    expect(created.status()).toBe(201);
    await rui.page.goto(`/transactions?period=2026-03&search=${note}`);
    await expect(rui.page.getByText(note).first()).toBeVisible();
    await rui.page.locator("#user-profile-button").click();
    await rui.page.locator("#account-switch-personal").click();
    await expect(rui.page.locator("#page-transactions")).toBeVisible();
    await expect(rui.page.getByText(note)).toHaveCount(0);
  } finally {
    if (householdId)
      await ana.api.delete(`/api/v1/accounts/${householdId}`, {
        headers: { origin: ana.origin },
      });
    for (const person of [ana, rui]) {
      await person.context.close();
      await person.api.dispose();
    }
  }
});
