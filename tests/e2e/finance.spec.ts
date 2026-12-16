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

async function removeTransactions(request: APIRequestContext, search: string) {
  const rows = fromJsonString(
    FinanceResponseSchema,
    await (await request.get(`/api/v1/transactions?search=${search}`)).text(),
  ).transactions;
  for (const row of rows)
    await request.delete(`/api/v1/transactions/${row.id}`, {
      headers: { "if-match": String(row.version) },
    });
}

const isMobile = () => test.info().project.name === "mobile";

/** The global "New transaction" action: top bar on desktop, tab bar on phones. */
async function openNewTransaction(page: Page) {
  await page
    .locator(isMobile() ? "#mobile-new-transaction" : "#topbar-new-transaction")
    .click();
}

/**
 * Create and edit forms open in one sheet with visible actions. The sheet is
 * either opaque or frosted glass: translucent only with a real blur behind it.
 */
async function expectSheet(page: Page) {
  // Only the open sheet: a previous one may still be animating closed.
  const surface = page.locator(".ant-drawer-open .finance-entry-sheet");
  await expect(surface).toBeVisible();
  const { background, blur } = await surface.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      blur: style.backdropFilter,
    };
  });
  if (/(?:\/|,)\s*0\.\d+\)/.test(background))
    expect(blur).toMatch(/blur\((?:[2-9]\d|\d{3})px\)/);
  await expect(
    page.locator(".ant-drawer-open .finance-form-actions"),
  ).toBeInViewport();
}

test("the account control opens a menu with the user's name and sign out", async ({
  page,
}) => {
  await page.goto("/");
  if (isMobile()) {
    // Phones: the avatar opens the More sheet, which holds the account.
    await page.locator("#mobile-more-button").click();
    await expect(page.locator(".finance-more-sheet")).toBeVisible();
    await expect(page.locator("#mobile-sign-out-button")).toBeVisible();
    await expect(page.locator(".finance-more-account")).toContainText(
      "E2E Tester",
    );
    return;
  }
  const profile = page.locator("#user-profile-button");
  const signOut = page.locator("#sign-out-button");
  await expect(profile).toBeVisible();
  await expect(signOut).toBeHidden();
  await profile.click();
  await expect(signOut).toBeVisible();
  await expect(page.locator(".finance-user-menu-details > span")).toHaveText(
    "E2E Tester",
  );
  await page.keyboard.press("Escape");
  await expect(signOut).toBeHidden();
});

test("the login language selector translates the page and persists", async ({
  page,
}) => {
  await page.context().clearCookies();
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.locator("#login-language-select").click();
  await page
    .locator('.finance-login-language .ant-select-item-option[title="Español"]')
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Tus finanzas, con claridad.",
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Tus finanzas, con claridad.",
  );
});

test("transaction create, filter, edit and delete use stable IDs", async ({
  page,
  request,
}) => {
  const note = `e2e-${crypto.randomUUID()}`;
  await page.goto("/transactions");
  await expect(page.locator("#page-transactions")).toBeVisible();
  await openNewTransaction(page);
  await expectSheet(page);
  await page.locator("#amount").fill("12.34");
  await page.locator("#note").fill(note);
  await page.locator("#transaction-form-create").click();
  const created = fromJsonString(
    FinanceResponseSchema,
    await (await request.get(`/api/v1/transactions?search=${note}`)).text(),
  ).transactions[0];
  expect(created?.amount?.minorUnits).toBe(1234n);
  await page.locator("#transaction-filter-search").fill(note);
  const row = page.locator(`#transaction-row-${created?.id}`);
  await expect(row.locator(".finance-category-badge")).toBeVisible();
  await row.click();
  await expectSheet(page);
  await page.locator("#amount").fill("13.45");
  await page.locator("#transaction-form-save").click();
  await expect(row).toContainText("€13.45");
  await row.click();
  await page.locator("#transaction-delete-button").click();
  await page.locator("#transaction-delete-confirm").click();
  await expect(row).toHaveCount(0);
});

test("transaction filters live in the URL and the list loads more on demand", async ({
  page,
  request,
}) => {
  const prefix = `paging-${crypto.randomUUID()}`;
  for (let index = 0; index < 55; index++)
    expect(
      (
        await request.post("/api/v1/transactions", {
          headers: { "idempotency-key": crypto.randomUUID() },
          data: {
            date: { year: 2026, month: 1, day: (index % 28) + 1 },
            type: "TRANSACTION_TYPE_EXPENSE",
            categoryId: "groceries",
            amount: { minorUnits: "100", currencyCode: "EUR" },
            note: `${prefix}-${index}`,
            includeInBudget: true,
          },
        })
      ).ok(),
    ).toBe(true);
  try {
    await page.goto("/transactions?period=2026-01");
    await page.locator("#transaction-filter-search").fill(prefix);
    await expect(page).toHaveURL(new RegExp(`search=${prefix}`));
    await expect(page.locator("#transactions-total-expenses")).toHaveText(
      /€55\.00/,
    );
    await page.locator("#transaction-filter-type").click();
    await page.keyboard.press("Escape");
    await page.locator("#transaction-filter-category").click();
    await page.keyboard.press("Escape");
    await page.locator("#transaction-filter-min").fill("0.50");
    await page.locator("#transaction-filter-max").fill("2");
    await page.locator("#transaction-filter-sort").click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.locator(".finance-transaction")).toHaveCount(50);
    await page.locator("#transaction-load-more").click();
    await expect(page.locator(".finance-transaction")).toHaveCount(55);
    await page.reload();
    await expect(page.locator("#transaction-filter-search")).toHaveValue(
      prefix,
    );
    await page.locator("#transaction-filter-min").fill("5");
    // Every seeded row is €1, so a €5 minimum must leave none.
    await expect(page.locator(".finance-transaction")).toHaveCount(0);
    await expect(page.locator("#transaction-clear-filters")).toBeVisible();
    await page.locator("#transaction-clear-filters").click();
    await expect(page.locator("#transaction-filter-search")).toHaveValue("");
  } finally {
    await removeTransactions(request, prefix);
  }
});

test("report charts draw income and expenses in distinct semantic colours", async ({
  page,
  request,
}) => {
  const prefix = `chart-colours-${crypto.randomUUID()}`;
  try {
    for (const [type, categoryId] of [
      ["TRANSACTION_TYPE_EXPENSE", "groceries"],
      ["TRANSACTION_TYPE_INCOME", "salary"],
    ] as const)
      expect(
        (
          await request.post("/api/v1/transactions", {
            headers: { "idempotency-key": crypto.randomUUID() },
            data: {
              date: { year: 2026, month: 2, day: 1 },
              type,
              categoryId,
              amount: { minorUnits: "10000", currencyCode: "EUR" },
              note: prefix,
              includeInBudget: true,
            },
          })
        ).ok(),
      ).toBe(true);
    await page.goto("/monthly?period=2026");
    await expect(page.locator("#page-reports")).toBeVisible();
    const bars = page.locator(
      "#report-cashflow-chart .recharts-bar-rectangle path",
    );
    await expect(bars.first()).toBeVisible();
    const colours = await bars.evaluateAll((items) =>
      items.map((bar) => getComputedStyle(bar).fill),
    );
    expect(new Set(colours).size).toBeGreaterThanOrEqual(2);
    await expect(
      page.locator("#report-savings-chart .recharts-bar-rectangle").first(),
    ).toBeVisible();
    await expect(page.locator("#report-month-table")).toContainText("February");
  } finally {
    await removeTransactions(request, prefix);
  }
});

test("every route, period picker and settings section is stable-ID covered", async ({
  page,
}) => {
  const pages: [string, string][] = [
    ["/", "overview"],
    ["/transactions", "transactions"],
    ["/imports", "imports"],
    ["/budgets", "budgets"],
    ["/reports", "reports"],
    ["/forecast", "reports"],
    ["/monthly", "reports"],
    ["/category-report", "category-report"],
    ["/scenarios", "scenarios"],
    ["/categories", "categories"],
    ["/recurring-commitments", "recurring-commitments"],
    ["/categorization-rules", "categorization-rules"],
    ["/settings", "settings"],
  ];
  for (const [path, name] of pages) {
    await page.goto(path);
    await expect(page.locator(`#page-${name}`)).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      name,
    ).toBe(true);
  }
  for (const [path, id] of [
    ["/", "#overview-period"],
    ["/transactions", "#transactions-period"],
    ["/budgets", "#budgets-period"],
    ["/reports", "#report-year"],
    ["/category-report", "#report-categories-period"],
  ] as const) {
    await page.goto(path);
    await page.locator(`${id} [aria-label="Next period"]`).click();
    await expect(page).toHaveURL(/period=/);
  }
  await page.goto("/reports");
  await page.locator("#report-forecast-scenario").click();
  await page.keyboard.press("Escape");
  await page.goto("/no-such-page");
  await expect(page.locator("#not-found-home")).toBeVisible();
  await page.goto("/settings");
  for (const section of ["general", "appearance", "display", "imports"])
    await expect(page.locator(`#settings-section-${section}`)).toBeVisible();
  await expect(page.locator("#settings-save-button")).toBeDisabled();
});

test("configuration create and close actions are covered for every resource", async ({
  page,
}) => {
  for (const resource of [
    "categories",
    "budgets",
    "recurring-commitments",
    "categorization-rules",
    "scenarios",
  ]) {
    await page.goto(`/${resource}`);
    await page.locator(`#${resource}-create-button`).click();
    await expect(page.locator("#entry-drawer-close")).toBeVisible();
    await page.locator("#entry-drawer-close").click();
    if (resource !== "budgets")
      await page.locator(`#${resource}-search`).fill("no-match");
  }
});

test("every configuration resource supports create, edit, and delete through its sheet", async ({
  page,
  request,
}) => {
  const suffix = crypto.randomUUID();
  const resources = [
    {
      resource: "categories",
      collection: "categories",
      value: `category-${suffix}`,
      name: "name",
    },
    {
      resource: "recurring-commitments",
      collection: "commitments",
      value: `commitment-${suffix}`,
      name: "description",
    },
    {
      resource: "categorization-rules",
      collection: "rules",
      value: `rule-${suffix}`,
      name: "name",
    },
    {
      resource: "scenarios",
      collection: "scenarios",
      value: `scenario-${suffix}`,
      name: "name",
    },
  ] as const;
  for (const item of resources) {
    await page.goto(`/${item.resource}`);
    await page.locator(`#${item.resource}-create-button`).click();
    if (
      item.resource === "recurring-commitments" ||
      item.resource === "categorization-rules"
    ) {
      await page.locator("#categoryId").fill("Groceries");
      await page.keyboard.press("Enter");
    }
    if (item.resource === "recurring-commitments")
      await page.locator("#amount").fill("10.00");
    await page.locator(`#${item.name}`).fill(item.value);
    await page.locator(`#${item.resource}-form-save`).click();
    const response = await request.get(`/api/v1/${item.resource}`);
    const entity = (
      (await response.json()) as Record<string, Array<{ id: string }>>
    )[item.collection]?.find(
      (candidate) =>
        (candidate as Record<string, unknown>)[item.name] === item.value,
    );
    expect(entity?.id, item.resource).toBeTruthy();
    await page.reload();
    await page.locator(`#${item.resource}-search`).fill(item.value);
    await page.locator(`#${item.resource}-row-${entity?.id}`).click();
    await page.locator(`#${item.name}`).fill(item.value);
    await page.locator(`#${item.resource}-form-save`).click();
    await page.locator(`#${item.resource}-search`).fill(item.value);
    await page.locator(`#${item.resource}-row-${entity?.id}`).click();
    await page.locator("#entry-delete-button").click();
    await page.locator(`#${item.resource}-delete-confirm`).click();
  }
});

test("budgets are created, edited, copied and deleted from the budgets page", async ({
  page,
  request,
}) => {
  const name = `budget-${crypto.randomUUID()}`;
  await page.goto("/categories");
  await page.locator("#categories-create-button").click();
  await page.locator("#name").fill(name);
  await page.locator("#categories-form-save").click();
  const category = fromJsonString(
    FinanceResponseSchema,
    await (await request.get("/api/v1/categories")).text(),
  ).categories.find((item) => item.name === name);
  expect(category).toBeDefined();
  try {
    await page.goto("/budgets?period=2026-03");
    await page.locator("#budgets-create-button").click();
    await expectSheet(page);
    await page.locator("#categoryId").fill(name);
    await page.keyboard.press("Enter");
    await page.locator("#amount").fill("25.00");
    await page.locator("#budgets-form-save").click();
    const row = page.locator(`#budgets-row-${category?.id}`);
    await expect(row).toContainText("€25.00");
    await row.click();
    await page.locator("#amount").fill("30.00");
    await page.locator("#budgets-form-save").click();
    await expect(row).toContainText("€30.00");
    await page.locator("#budgets-copy-button").click();
    await page.goto("/budgets?period=2026-04");
    await expect(row).toContainText("€30.00");
    await page.goto("/budgets?period=2026-03");
    await row.click();
    await page.locator("#entry-delete-button").click();
    await page.locator("#budgets-delete-confirm").click();
    await expect(row).toHaveCount(0);
  } finally {
    const budgets = fromJsonString(
      FinanceResponseSchema,
      await (await request.get("/api/v1/budgets")).text(),
    ).budgets.filter((item) => item.categoryId === category?.id);
    for (const budget of budgets)
      await request.delete(`/api/v1/budgets/${budget.id}`, {
        headers: { "if-match": String(budget.version) },
      });
    if (category)
      await request.delete(`/api/v1/categories/${category.id}`, {
        headers: { "if-match": String(category.version) },
      });
  }
});

test("CSV upload, mapping, preview and confirmation use IDs", async ({
  page,
  request,
}) => {
  const source = `csv-${crypto.randomUUID()}`;
  await page.goto("/imports");
  await page.locator("#import-file-upload input").setInputFiles({
    name: "native.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `date,amount,currency,counterparty\n2026-09-01,-12.34,USD,${source}`,
    ),
  });
  await page.locator("#import-detect").click();
  await expect(page.locator("#source")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#source").fill(source);
  await page.locator("#import-detect").click();
  await expect(page.locator("#import-preview")).toBeEnabled();
  await page.locator("#import-preview").click();
  await expect(page.locator("#import-confirm")).toBeEnabled();
  await page.locator("#import-confirm").click();
  // The import finishes after the click returns; wait for it.
  await expect
    .poll(
      async () =>
        fromJsonString(
          FinanceResponseSchema,
          await (
            await request.get(`/api/v1/transactions?search=${source}`)
          ).text(),
        ).transactions.length,
    )
    .toBe(1);
  await removeTransactions(request, source);
});

test("mobile More sheet exposes destinations by ID", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("#mobile-more-button").click();
  await expect(page.locator(".finance-more-sheet")).toBeVisible();
  await page.locator("#mobile-more-link-settings").click();
  await expect(page.locator("#page-settings")).toBeVisible();
  await expect(page.locator(".finance-more-sheet")).toBeHidden();
});

test("touch form fields and dropdowns keep a non-zooming font size", async ({
  page,
}) => {
  test.skip(!isMobile(), "Touch-only behavior");
  const expectReadableSize = async (selector: string) => {
    const size = await page
      .locator(selector)
      .evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).fontSize),
      );
    expect(size, selector).toBeGreaterThanOrEqual(16);
  };
  await page.goto("/transactions");
  await expectReadableSize("#transaction-filter-search");
  await expectReadableSize("#transaction-filter-type input");
  await openNewTransaction(page);
  await expectReadableSize("#amount");
  await page.goto("/imports");
  await expectReadableSize("#source");
});

test("desktop navigation, exports, and rule preview actions have ID contracts", async ({
  page,
}) => {
  test.skip(isMobile(), "Desktop-only navigation");
  await page.goto("/");
  await page.locator("#nav-link-transactions").click();
  await expect(page.locator("#nav-link-transactions")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.locator("#transaction-export-button").click();
  await expect(page.locator("#transaction-export-csv")).toBeVisible();
  await expect(page.locator("#transaction-export-json")).toBeVisible();
  await page.locator("#nav-link-settings").click();
  await page.locator("#settings-tabs-categorization-rules").click();
  await page.locator("#rules-preview-toggle").click();
  await page.locator("#rules-overwrite-manual").check();
  await page.locator("#rules-preview-button").click();
  await expect(page.locator("#rules-apply-button")).toBeEnabled();
});

test("settings tabs scroll sideways only", async ({ page }) => {
  await page.goto("/settings");
  const tabs = page.locator("#settings-tabs");
  await expect(tabs).toBeVisible();
  const metrics = await tabs.evaluate((element) => {
    element.scrollTop = 10;
    return {
      overflowY: getComputedStyle(element).overflowY,
      scrollTop: element.scrollTop,
      overflow: element.scrollHeight - element.clientHeight,
    };
  });
  expect(metrics.overflowY).toBe("hidden");
  expect(metrics.scrollTop).toBe(0);
  expect(metrics.overflow).toBeLessThanOrEqual(0);
});

test("scrolling inside an open dropdown leaves the page where it is", async ({
  page,
}) => {
  test.skip(isMobile(), "Wheel input is desktop-only");
  await page.setViewportSize({ width: 1000, height: 520 });
  await page.goto("/transactions");
  for (const index of [0, 1]) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator("main .ant-select").nth(index).click();
    const option = page
      .locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)")
      .locator(".ant-select-item-option")
      .first();
    await expect(option).toBeVisible();
    // Let the open animation finish, as a person would before scrolling.
    await page.waitForTimeout(300);
    const box = await option.boundingBox();
    if (!box) throw new Error("The open dropdown has no options");
    await page.mouse.move(box.x + 20, box.y + 10);
    for (let step = 0; step < 6; step += 1) {
      await page.mouse.wheel(0, 250);
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.scrollY), `dropdown ${index}`).toBe(
      0,
    );
    await page.keyboard.press("Escape");
  }
});

test("a rule with amount limits saves them in the Settings currency", async ({
  page,
  request,
}) => {
  const name = `rule-amount-${crypto.randomUUID()}`;
  await page.goto("/categorization-rules");
  await page.locator("#categorization-rules-create-button").click();
  await page.locator("#categoryId").fill("Groceries");
  await page.keyboard.press("Enter");
  await page.locator("#name").fill(name);
  await page.locator("#counterpartyContains").fill("Mercadona");
  await page.locator("#minAmount").fill("10.50");
  await page.locator("#maxAmount").fill("200");
  await page.locator("#categorization-rules-form-save").click();
  await expect(
    page.locator(".ant-drawer-open .finance-entry-sheet"),
  ).toHaveCount(0);
  const rules = (
    (await (await request.get("/api/v1/categorization-rules")).json()) as {
      rules: {
        id: string;
        name: string;
        minMinorUnits?: string;
        maxMinorUnits?: string;
        currencyCode?: string;
        version: number;
      }[];
    }
  ).rules;
  const rule = rules.find((candidate) => candidate.name === name);
  expect(rule).toMatchObject({
    minMinorUnits: "1050",
    maxMinorUnits: "20000",
    currencyCode: "EUR",
  });
  await page.reload();
  await page.locator("#categorization-rules-search").fill(name);
  await page.locator(`#categorization-rules-row-${rule?.id}`).click();
  await expect(page.locator("#minAmount")).toHaveValue("10.50");
  await page.locator("#entry-delete-button").click();
  await page.locator("#categorization-rules-delete-confirm").click();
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
    await expect(
      rui.page.locator(".finance-page-head .finance-account-badge"),
    ).toContainText("Casa E2E");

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
    if (isMobile()) {
      await rui.page.locator("#mobile-more-button").click();
      await rui.page.locator("#mobile-account-switch-personal").click();
    } else await rui.page.locator("#account-switch-personal").click();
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
