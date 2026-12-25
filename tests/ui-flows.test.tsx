// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import "../apps/web/src/i18n.js";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { InjectOptions } from "fastify";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { type ReactNode } from "react";
import { MemoryRouter } from "react-router";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

import { buildApp } from "../apps/api/src/app.js";
import { App } from "../apps/web/src/app.js";
import { AccountsPage } from "../apps/web/src/features/accounts.js";
import { Budgets } from "../apps/web/src/features/budgets.js";
import { Configuration } from "../apps/web/src/features/configuration.js";
import { Connections } from "../apps/web/src/features/connections.js";
import { Imports } from "../apps/web/src/features/imports.js";
import { PlanPage } from "../apps/web/src/features/plan.js";
import {
  CategoryReport,
  ReportsPage,
} from "../apps/web/src/features/reports.js";
import { SettingsPage } from "../apps/web/src/features/settings.js";
import { AccountButton, EntryContext } from "../apps/web/src/features/shell.js";
import { Summary } from "../apps/web/src/features/summary.js";
import { Transactions } from "../apps/web/src/features/transactions.js";
import i18n from "../apps/web/src/i18n.js";
import { AccountProvider } from "../apps/web/src/shared/accounts.js";
import { ErrorNotice } from "../apps/web/src/shared/ui.js";
import { ToastProvider } from "../apps/web/src/ui/overlays.js";
let backend: Awaited<ReturnType<typeof buildApp>>;
let sessionCookie = "";
let accountId = "";
let accounts: unknown;
const origin = "http://localhost:8080";
const clientId = "test-web-client.apps.googleusercontent.com";
function authenticatedInject(options: InjectOptions) {
  return backend.app.inject({
    ...options,
    headers: {
      origin,
      cookie: sessionCookie,
      "x-account-id": accountId,
      ...options.headers,
    },
  });
}
const server = setupServer(
  http.all("*/api/v1/*", async ({ request }) => {
    const url = new URL(request.url);
    const body = await request.text();
    const method = request.method;
    if (
      method !== "GET" &&
      method !== "POST" &&
      method !== "PATCH" &&
      method !== "DELETE" &&
      method !== "PUT"
    )
      throw new Error("Unsupported test method");
    const response = await backend.app.inject({
      method,
      url: url.pathname + url.search,
      headers: {
        origin,
        cookie: sessionCookie,
        ...Object.fromEntries(request.headers.entries()),
      },
      ...(body ? { payload: body } : {}),
    });
    if (response.statusCode >= 400) process.stderr.write(response.body + "\n");
    return new HttpResponse(
      response.statusCode === 204 ? null : response.body,
      {
        status: response.statusCode,
        headers: {
          "content-type": String(
            response.headers["content-type"] ?? "application/json",
          ),
        },
      },
    );
  }),
);
beforeAll(() => {
  configure({ asyncUtilTimeout: 500 });
  server.listen({ onUnhandledRequest: "error" });
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("min-width: 992"),
      media: query,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
beforeEach(async () => {
  backend = await buildApp({
    database: ":memory:",
    origin,
    clientId,
    verifyGoogle: () =>
      Promise.resolve({
        sub: "ui-flow",
        aud: clientId,
        iss: "https://accounts.google.com",
        exp: Math.floor(Date.now() / 1000) + 3600,
        name: "UI Tester",
      }),
  });
  const csrf = await backend.app.inject("/api/v1/auth/csrf");
  const csrfBody = JSON.parse(csrf.body) as { csrfToken: string };
  const login = await backend.app.inject({
    method: "POST",
    url: "/api/v1/auth/google",
    headers: {
      origin,
      cookie: String(csrf.headers["set-cookie"]).split(";")[0] ?? "",
      "x-csrf-token": csrfBody.csrfToken,
    },
    payload: { credential: "test" },
  });
  sessionCookie = String(login.headers["set-cookie"]).split(";")[0] ?? "";
  accounts = JSON.parse(
    (
      await backend.app.inject({
        url: "/api/v1/accounts",
        headers: { cookie: sessionCookie },
      })
    ).body,
  );
  accountId = (accounts as { personalAccountId: string }).personalAccountId;
  await i18n.changeLanguage("en");
});
afterEach(async () => {
  cleanup();
  server.resetHandlers();
  await backend.app.close();
});
afterAll(() => server.close());
const year = new Date().getFullYear();
/** Pages read their period and filters from the URL, so render them inside a router. */
function page(node: ReactNode, url = "/") {
  return <MemoryRouter initialEntries={[url]}>{node}</MemoryRouter>;
}
function show(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  // The signed-in person's accounts are known before any page renders.
  client.setQueryData(["accounts"], accounts);
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <EntryContext.Provider
          value={{
            openTransaction: () => undefined,
            user: { id: "ui", displayName: "UI Tester", pictureUrl: "" },
          }}
        >
          <AccountProvider>{() => node}</AccountProvider>
        </EntryContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
async function seed() {
  const response = await authenticatedInject({
    method: "POST",
    url: "/api/v1/transactions",
    headers: { "idempotency-key": "test-transaction" },
    payload: {
      date: { year: new Date().getFullYear(), month: 1, day: 1 },
      type: 2,
      categoryId: "groceries",
      amount: { minorUnits: "1234", currencyCode: "EUR" },
      counterparty: "Generic entry",
      note: "Example note",
      includeInBudget: true,
    },
  });
  return JSON.parse(response.body) as { id: string };
}
/** Native selects: choose an option by its visible text. */
function choose(id: string, text: string) {
  const box = document.getElementById(id) as HTMLSelectElement | null;
  if (!box) throw new Error(`No select #${id}`);
  const option = [...box.options].find((o) => o.textContent?.trim() === text);
  if (!option) throw new Error(`No option "${text}" in #${id}`);
  fireEvent.change(box, { target: { value: option.value } });
}
function byId(id: string) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`No element #${id}`);
  return element;
}
async function budget(categoryId: string, minor: string, startMonth: string) {
  const response = await authenticatedInject({
    method: "POST",
    url: "/api/v1/budgets",
    payload: {
      categoryId,
      startMonth,
      amount: { minorUnits: minor, currencyCode: "EUR" },
    },
  });
  expect(response.statusCode, response.body).toBe(201);
}
const thisMonth = new Date().toISOString().slice(0, 7);
const today = new Date().toISOString().slice(0, 10);
async function spend(categoryId: string, minor: string, date = today) {
  const [y, m, d] = date.split("-").map(Number);
  const response = await authenticatedInject({
    method: "POST",
    url: "/api/v1/transactions",
    headers: { "idempotency-key": `${categoryId}-${minor}-${date}` },
    payload: {
      date: { year: y, month: m, day: d },
      type: 2,
      categoryId,
      amount: { minorUnits: minor, currencyCode: "EUR" },
      counterparty: `Shop ${minor}`,
      includeInBudget: true,
    },
  });
  expect(response.statusCode, response.body).toBe(201);
}

it("shows what is left to spend, the pace, and covers an overspent category for this month", async () => {
  await budget("groceries", "50000", thisMonth);
  await budget("dining", "10000", thisMonth);
  await spend("groceries", "12000");
  await spend("dining", "15000");
  show(page(<Summary />));
  // While the month loads, the hero is a skeleton, not a spinner.
  expect(screen.getAllByRole("status")[0]).toHaveAttribute("aria-busy", "true");
  // The account card and the pace card both say what is left.
  await waitFor(() =>
    expect(screen.getAllByText("Left to Spend").length).toBeGreaterThan(1),
  );
  await waitFor(() =>
    expect(within(byId("account-card-left")).getByText("€330.00")).toBeTruthy(),
  );
  expect(byId("summary-left")).toHaveTextContent("330.00");
  expect(
    screen.getByRole("img", {
      name: /Spending this month: €270\.00 of a €600\.00 budget/,
    }),
  ).toBeVisible();
  const attention = await screen.findByRole("region", {
    name: "Needs Attention",
  });
  expect(within(attention).getByText("€50.00 over")).toBeVisible();
  fireEvent.click(
    within(attention).getByRole("button", {
      name: "Move €50.00 from Groceries",
    }),
  );
  await screen.findByText(
    "Moved €50.00 from Groceries to Dining for this month.",
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("region", { name: "Needs Attention" }),
    ).toBeNull(),
  );
  const budgets = JSON.parse(
    (await authenticatedInject({ url: "/api/v1/budgets" })).body,
  ) as {
    budgets: { categoryId: string; startMonth: string; endMonth: string }[];
  };
  expect(
    budgets.budgets
      .filter((b) => b.endMonth === thisMonth)
      .map((b) => b.categoryId)
      .sort(),
  ).toEqual(["dining", "groceries"]);
});

it("searches, filters and opens transactions, totalling every match", async () => {
  for (let index = 0; index < 55; index += 1)
    await spend("groceries", String(100 + index), `${thisMonth}-01`);
  await spend("dining", "999", `${thisMonth}-02`);
  const opened = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <EntryContext.Provider
          value={{
            openTransaction: opened,
            user: { id: "ui", displayName: "UI Tester", pictureUrl: "" },
          }}
        >
          <AccountProvider>
            {() => page(<Transactions />, "/transactions")}
          </AccountProvider>
        </EntryContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("Shop 999");
  // Totals cover all 56 transactions, though only 50 are loaded.
  expect(byId("transactions-total-expenses")).toHaveTextContent("€79.84");
  expect(byId("transaction-load-more")).toBeVisible();
  fireEvent.click(byId("transaction-filter-button"));
  choose("transaction-filter-category", "Dining");
  fireEvent.click(await screen.findByRole("button", { name: "Done" }));
  await waitFor(() =>
    expect(byId("transactions-total-expenses")).toHaveTextContent("€9.99"),
  );
  expect(byId("transaction-filter-button")).toHaveAccessibleName("1 filter on");
  fireEvent.change(byId("transaction-filter-search"), {
    target: { value: "nothing like this" },
  });
  await screen.findByText("No Matching Transactions", {}, { timeout: 3000 });
  fireEvent.click(byId("transaction-clear-filters"));
  await waitFor(
    () =>
      expect(byId("transactions-total-expenses")).toHaveTextContent("€79.84"),
    { timeout: 3000 },
  );
  fireEvent.click(await screen.findByText("Shop 999"));
  expect(opened).toHaveBeenCalledWith(
    expect.objectContaining({ counterparty: "Shop 999" }),
  );
});

it("adds a transaction, changes its category, and reverses it instead of deleting", async () => {
  show(
    <MemoryRouter initialEntries={["/transactions"]}>
      <App />
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: "Transactions" });
  expect(
    screen.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
  fireEvent.click(byId("new-transaction-button"));
  const sheet = await screen.findByRole("dialog", { name: "New Transaction" });
  fireEvent.change(within(sheet).getByLabelText("Amount"), {
    target: { value: "12,34" },
  });
  await waitFor(() =>
    expect(
      (byId("categoryId") as HTMLSelectElement).options.length,
    ).toBeGreaterThan(1),
  );
  choose("categoryId", "Groceries");
  fireEvent.change(within(sheet).getByLabelText("Merchant or payer"), {
    target: { value: "Corner shop" },
  });
  fireEvent.click(byId("transaction-form-create"));
  await screen.findByText("Transaction added");
  fireEvent.click(await screen.findByText("Corner shop"));
  const detail = await screen.findByRole("dialog", { name: "Transaction" });
  // The amount is shown, never offered for editing.
  expect(within(detail).queryByLabelText("Amount")).toBeNull();
  expect(byId("transaction-detail-amount")).toHaveTextContent("12.34");
  choose("categoryId", "Dining");
  fireEvent.click(byId("transaction-form-save"));
  await screen.findByText("Transaction saved");
  fireEvent.click(await screen.findByText("Corner shop"));
  fireEvent.click(
    await screen.findByRole("button", { name: "Reverse Transaction" }),
  );
  const alert = await screen.findByRole("alertdialog", {
    name: "Reverse Transaction?",
  });
  fireEvent.click(within(alert).getByRole("button", { name: "Reverse" }));
  await screen.findByText("Transaction reversed");
  // Both entries stay in the ledger and cancel each other out, but the list
  // shows them as one: the original, struck through.
  await waitFor(() =>
    expect(byId("transactions-total-expenses")).toHaveTextContent("€0.00"),
  );
  const rows = document.querySelectorAll('[id^="transaction-row-"]');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveClass("is-reversed");
  expect(rows[0]).toHaveTextContent("Reversed");
  expect(screen.queryByText(/Reversal/)).toBeNull();
  const ledger = JSON.parse(
    (await authenticatedInject({ url: "/api/v1/transactions" })).body,
  ) as { transactions: unknown[] };
  expect(ledger.transactions).toHaveLength(2);
});

it("reports the year: totals, charts, a month table and categories", async () => {
  await budget("groceries", "10000", thisMonth);
  await spend("groceries", "12000");
  show(page(<ReportsPage />, "/reports"));
  await waitFor(() =>
    expect(byId("reports-expenses")).toHaveTextContent("€120.00"),
  );
  expect(
    screen.getByRole("img", { name: /Money in and spending for each month/ }),
  ).toBeVisible();
  expect(
    screen.getByRole("img", { name: /Savings rate by month/ }),
  ).toBeVisible();
  expect(
    screen.getByRole("img", { name: /Spending by category: Groceries 100%/ }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "Table" }));
  const table = screen.getByRole("table");
  const row = within(table).getByRole("row", {
    name: new RegExp(
      new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(
        new Date(`${thisMonth}-15T12:00:00Z`),
      ),
    ),
  });
  expect(row).toHaveTextContent("120.00");
  expect(row).toHaveTextContent("20.00 over");
  expect(byId("report-category-spending")).toHaveTextContent("Groceries");
});

it("creates a budget, rejects a duplicate, and copies to next month", async () => {
  show(page(<Budgets />, `/budgets?period=${thisMonth}`));
  await screen.findByText("No Budgets for This Month");
  fireEvent.click(byId("budgets-more-button"));
  fireEvent.click(byId("budgets-create-button"));
  const sheet = await screen.findByRole("dialog", { name: "New Budget" });
  choose("categoryId", "Groceries");
  fireEvent.change(within(sheet).getByLabelText("Amount per Month"), {
    target: { value: "400" },
  });
  await waitFor(() => expect(byId("budgets-form-save")).toBeEnabled());
  fireEvent.click(byId("budgets-form-save"));
  await screen.findByText("Added");
  const row = await screen.findByText("Groceries");
  expect(byId("budgets-remaining")).toHaveTextContent("of €400.00");
  fireEvent.click(byId("budgets-more-button"));
  fireEvent.click(byId("budgets-create-button"));
  await screen.findByRole("dialog", { name: "New Budget" });
  choose("categoryId", "Groceries");
  fireEvent.change(screen.getByLabelText("Amount per Month"), {
    target: { value: "500" },
  });
  await waitFor(() => expect(byId("budgets-form-save")).toBeEnabled());
  fireEvent.click(byId("budgets-form-save"));
  await screen.findByText(
    "This category already has a budget starting that month. Edit it instead.",
  );
  fireEvent.click(byId("entry-drawer-close"));
  expect(row).toBeVisible();
  fireEvent.click(byId("budgets-more-button"));
  fireEvent.click(byId("budgets-copy-button"));
  await screen.findByText(/Budgets copied to/);
});

it("turns a what-if on and shows the year with and without it", async () => {
  const next = new Date().getFullYear() + 1;
  await authenticatedInject({
    method: "POST",
    url: "/api/v1/scenarios",
    payload: {
      name: "New Car",
      overrides: [
        {
          month: `${next}-03`,
          categoryId: "transportation",
          amount: { minorUnits: "120000", currencyCode: "EUR" },
          additional: true,
        },
      ],
    },
  });
  show(page(<PlanPage />, `/plan?year=${next}`));
  const row = await screen.findByText("New Car");
  const item = row.closest(".what-if") as HTMLElement;
  expect(await within(item).findByText("−1,200.00")).toBeVisible();
  fireEvent.click(
    within(item).getByRole("button", { name: "Include New Car" }),
  );
  await waitFor(() =>
    expect(byId("report-forecast-note").textContent).toBe(
      "€1,200.00 less than without the New Car what-if",
    ),
  );
  // The year without the what-if is drawn dashed behind the line with it.
  const chart = screen.getByRole("img", {
    name: `Savings through ${next}, month by month.`,
  });
  expect(chart.querySelectorAll("path[stroke-dasharray]")).toHaveLength(1);
});

it("switches the category report between months", async () => {
  await seed();
  show(page(<CategoryReport />, `/category-report?period=${year}-01`));
  await screen.findByText("12.34");
  fireEvent.click(byId("report-categories-period-button"));
  fireEvent.click(
    await screen.findByRole("menuitemradio", { name: `All of ${year}` }),
  );
  await screen.findByText("12.34");
});

it("creates a category with a colour and symbol, then archives it", async () => {
  show(page(<Configuration resource="categories" />, "/categories"));
  await screen.findByText("Groceries");
  fireEvent.click(byId("categories-create-button"));
  const sheet = await screen.findByRole("dialog", { name: "New Category" });
  fireEvent.change(within(sheet).getByLabelText("Name"), {
    target: { value: "Board games" },
  });
  fireEvent.click(within(sheet).getByRole("radio", { name: "Purple" }));
  fireEvent.click(within(sheet).getByRole("radio", { name: "Gift" }));
  expect(within(sheet).getByRole("radio", { name: "Gift" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  fireEvent.click(byId("categories-form-save"));
  await screen.findByText("Board games");
  const categories = JSON.parse(
    (await authenticatedInject({ url: "/api/v1/categories" })).body,
  ) as {
    categories: { name: string; color: string; icon: string; id: string }[];
  };
  const created = categories.categories.find((c) => c.name === "Board games");
  expect(created).toMatchObject({ color: "#CB30E0", icon: "gift" });
  fireEvent.click(screen.getByText("Board games"));
  fireEvent.click(
    await screen.findByRole("button", { name: "Archive Category" }),
  );
  fireEvent.click(byId("categories-delete-confirm"));
  await screen.findByText("Category archived");
  expect(
    await screen.findByRole("region", { name: "Archived" }),
  ).toHaveTextContent("Board games");
});

it("tries rules on existing transactions before applying them", async () => {
  await seed();
  await authenticatedInject({
    method: "POST",
    url: "/api/v1/categorization-rules",
    payload: {
      name: "Generic",
      categoryId: "dining",
      priority: 1,
      enabled: true,
      counterpartyContains: "generic",
    },
  });
  show(
    page(
      <Configuration resource="categorization-rules" />,
      "/categorization-rules",
    ),
  );
  fireEvent.click(await screen.findByText("Preview"));
  await screen.findByText("0 transactions would change");
  fireEvent.click(screen.getByRole("switch", { name: /manual/i }));
  fireEvent.click(screen.getByText("Preview"));
  await screen.findByText("1 transaction would change");
  fireEvent.click(byId("rules-apply-button"));
  await screen.findByText("Rules applied to 1 transaction");
});

it("keeps your own settings apart from the account's, saving each as it changes", async () => {
  show(page(<SettingsPage />, "/settings"));
  await screen.findByRole("heading", { name: "Settings" });
  expect(screen.getByRole("link", { name: /Categories/ })).toHaveAttribute(
    "href",
    "/categories",
  );
  // Yours: appearance, language and date format.
  fireEvent.click(await screen.findByRole("radio", { name: "Dark" }));
  await screen.findByText("Saved");
  choose("dateFormat", "14/03/2026");
  await waitFor(async () => {
    const preferences = JSON.parse(
      (await authenticatedInject({ url: "/api/v1/preferences" })).body,
    ) as { theme: string; dateFormat: string };
    expect(preferences).toMatchObject({
      theme: "dark",
      dateFormat: "dd/MM/yyyy",
    });
  });
  // The account's: currency and number format, shared with its members.
  expect(
    await screen.findByRole("region", { name: "Personal Account" }),
  ).toBeVisible();
  await waitFor(() => expect(byId("locale")).toBeEnabled());
  fireEvent.change(byId("locale"), { target: { value: "pt-BR" } });
  await waitFor(async () => {
    const settings = JSON.parse(
      (await authenticatedInject({ url: "/api/v1/settings" })).body,
    ) as { locale: string };
    expect(settings.locale).toBe("pt-BR");
  });
  choose("language", "Español");
  await screen.findByRole(
    "heading",
    { name: "Configuración" },
    { timeout: 2000 },
  );
  await i18n.changeLanguage("en");
});

it("shows the sign-in-free shell, the account menu, not-found and recoverable errors", async () => {
  show(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: "Summary" });
  expect(byId("nav-link-summary")).toHaveAttribute("aria-current", "page");
  expect(byId("sidebar-link-summary")).toHaveAttribute("aria-current", "page");
  fireEvent.click(byId("user-profile-button"));
  const menu = screen.getByRole("menu", { name: "Account menu" });
  expect(within(menu).getByText("UI Tester")).toBeVisible();
  expect(within(menu).getByRole("menuitem", { name: /Sign Out/ })).toHaveClass(
    "is-destructive",
  );
  cleanup();
  show(
    <MemoryRouter initialEntries={["/no-such-page"]}>
      <App />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("heading", { name: "Page Not Found" }),
  ).toBeVisible();
  cleanup();
  const retry = vi.fn();
  show(<ErrorNotice error={new Error("invalid")} onRetry={retry} />);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
});

it("keeps the first step and shows the source error on its field", async () => {
  show(page(<Imports />, "/imports"));
  const content = "date,amount\n2026-01-01,-12.34";
  const file = new File([content], "generic.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", {
    value: () => Promise.resolve(new TextEncoder().encode(content).buffer),
  });
  fireEvent.change(document.querySelector("#import-file-upload input")!, {
    target: { files: [file] },
  });
  await waitFor(() => expect(byId("import-detect")).toBeEnabled());
  fireEvent.click(byId("import-detect"));
  await screen.findByText("Enter the bank or account this file comes from.");
  expect(document.getElementById("import-preview")).toBeNull();
});

it("uploads, maps, previews and confirms an atomic CSV import", async () => {
  show(page(<Imports />, "/imports"));
  const content =
    "date,amount,counterparty\n2026-01-01,-12.34,Generic CSV entry";
  const file = new File([content], "generic.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", {
    value: () => Promise.resolve(new TextEncoder().encode(content).buffer),
  });
  fireEvent.change(document.querySelector("#import-file-upload input")!, {
    target: { files: [file] },
  });
  fireEvent.change(byId("source"), { target: { value: "generic-test" } });
  await waitFor(() => expect(byId("import-detect")).toBeEnabled());
  fireEvent.click(byId("import-detect"));
  await screen.findByRole("region", { name: "Map Columns" });
  await waitFor(() => expect(byId("import-preview")).toBeEnabled());
  fireEvent.click(byId("import-preview"));
  await screen.findByText("Generic CSV entry");
  await waitFor(() => expect(byId("import-confirm")).toBeEnabled());
  fireEvent.click(byId("import-confirm"));
  await screen.findByRole(
    "button",
    { name: "Import Complete" },
    { timeout: 5000 },
  );
});

it("shows errors with Try again when screens cannot load", async () => {
  server.use(http.get("*/api/v1/*", () => HttpResponse.error()));
  for (const component of [
    <PlanPage key="plan" />,
    <ReportsPage key="reports" />,
    <Transactions key="history" />,
    <SettingsPage key="settings" />,
    <Configuration key="config" resource="categories" />,
  ]) {
    show(page(component));
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("button", { name: "Try again" }).length,
    ).toBeGreaterThan(0);
    cleanup();
  }
});

it("shows the connector address and disconnects an approved assistant", async () => {
  const { createHash } = await import("node:crypto");
  const redirectUri = "https://assistant.example/cb";
  const client = JSON.parse(
    (
      await backend.app.inject({
        method: "POST",
        url: "/oauth/register",
        payload: {
          client_name: "Voice Assistant",
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: "none",
        },
      })
    ).body,
  ) as { client_id: string };
  const verifier = "v".repeat(43);
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: redirectUri,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  const consent = await backend.app.inject({
    url: `/oauth/authorize?${query}`,
    headers: { cookie: sessionCookie },
  });
  const nonce = /name="consent" value="([^"]+)"/.exec(consent.body)?.[1] ?? "";
  const approved = await backend.app.inject({
    method: "POST",
    url: "/oauth/authorize",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin,
      cookie: `${sessionCookie}; ${String(consent.headers["set-cookie"]).split(";")[0]}`,
    },
    payload: new URLSearchParams({
      ...Object.fromEntries(query.entries()),
      consent: nonce,
      account_id: accountId,
      decision: "approve",
      allow_write: "1",
    }).toString(),
  });
  const code =
    new URL(String(approved.headers.location)).searchParams.get("code") ?? "";
  const token = await backend.app.inject({
    method: "POST",
    url: "/oauth/token",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: client.client_id,
      redirect_uri: redirectUri,
    }).toString(),
  });
  expect(token.statusCode).toBe(200);
  show(page(<Connections />, "/connections"));
  await screen.findByText("Voice Assistant");
  expect(
    (document.getElementById("connections-mcp-url") as HTMLInputElement).value,
  ).toBe(`${origin}/mcp`);
  expect(screen.getByText(/Make changes/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  const alert = await screen.findByRole("alertdialog");
  fireEvent.click(within(alert).getByRole("button", { name: "Disconnect" }));
  await screen.findByText("No Assistants Connected");
});

it("creates a household, invites someone, and switches between accounts", async () => {
  show(
    page(
      <>
        <AccountButton />
        <AccountsPage />
      </>,
      "/accounts",
    ),
  );
  // One account only: the menu has nothing to switch between.
  fireEvent.click(byId("user-profile-button"));
  expect(document.getElementById("account-switch-personal")).toBeNull();
  fireEvent.click(byId("user-profile-button"));
  fireEvent.change(byId("household-create-name"), {
    target: { value: "Casa" },
  });
  fireEvent.click(byId("household-create-submit"));
  await waitFor(() => expect(byId("household-name")).toHaveValue("Casa"), {
    timeout: 3000,
  });
  fireEvent.change(byId("household-invite-email"), {
    target: { value: "partner@example.com" },
  });
  fireEvent.click(byId("household-invite-submit"));
  expect(await screen.findByText("partner@example.com")).toBeInTheDocument();
  fireEvent.click(byId("user-profile-button"));
  expect(byId("account-switch-household")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  fireEvent.click(byId("account-switch-personal"));
  await waitFor(() => {
    fireEvent.click(byId("user-profile-button"));
    expect(byId("account-switch-personal")).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});
