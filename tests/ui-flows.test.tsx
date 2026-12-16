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
import { App as AntApp, ConfigProvider } from "antd";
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
import { Overview } from "../apps/web/src/features/overview.js";
import {
  CategoryReport,
  YearReport,
} from "../apps/web/src/features/reports.js";
import { SettingsPage } from "../apps/web/src/features/settings.js";
import { Transactions } from "../apps/web/src/features/transactions.js";
import i18n from "../apps/web/src/i18n.js";
import {
  AccountProvider,
  AccountSwitcher,
} from "../apps/web/src/shared/accounts.js";
import { ErrorNotice, Retry } from "../apps/web/src/shared/ui.js";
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
      <ConfigProvider theme={{ token: { motion: false } }}>
        <AntApp>
          <AccountProvider>{() => node}</AccountProvider>
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>,
  );
}
function openCreate(resource: string) {
  fireEvent.click(document.getElementById(`${resource}-create-button`)!);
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
async function select(
  label: string,
  text: string,
  scope: Pick<typeof screen, "getAllByRole"> = screen,
) {
  const boxes = scope.getAllByRole("combobox", { name: label });
  const box = boxes[boxes.length - 1]!;
  fireEvent.mouseDown(box);
  if (box instanceof HTMLInputElement && !box.readOnly)
    fireEvent.change(box, { target: { value: text } });
  await waitFor(() =>
    expect(
      [
        ...document.querySelectorAll(
          ".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content",
        ),
      ].some((e) => e.textContent?.trim() === text),
    ).toBe(true),
  );
  const choice = [
    ...document.querySelectorAll(
      ".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content",
    ),
  ].find((e) => e.textContent?.trim() === text);
  if (choice) fireEvent.click(choice);
}
it.each([
  ["overview", () => <Overview />, `/?period=${year}`],
  ["year report", () => <YearReport />, `/reports?period=${year}`],
  [
    "category report",
    () => <CategoryReport />,
    `/category-report?period=${year}`,
  ],
] as const)(
  "renders the %s with detail rows and summaries",
  async (_name, component, url) => {
    await seed();
    show(page(component(), url));
    await waitFor(() =>
      expect(screen.queryByText("Loading…")).not.toBeInTheDocument(),
    );
    expect((await screen.findAllByText("€12.34")).length).toBeGreaterThan(0);
  },
);
it("switches the category report between months with the period picker", async () => {
  await seed();
  show(page(<CategoryReport />, `/category-report?period=${year}-01`));
  await screen.findAllByText("€12.34");
  fireEvent.click(screen.getByRole("button", { name: "Next period" }));
  await screen.findByText(`February ${year}`, { exact: false });
});
it("creates a custom category through the real HTTP adapter", async () => {
  show(page(<Configuration resource="categories" />, "/categories"));
  await screen.findByText("Groceries");
  openCreate("categories");
  const dialog = await screen.findByRole("dialog");
  expect(
    within(dialog).queryByLabelText(/Default monthly budget/),
  ).not.toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("Name"), {
    target: { value: "Custom category" },
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create category" }),
  );
  await screen.findByText("Custom category");
  const row = screen.getByText("Custom category").closest("tr");
  expect(row).not.toBeNull();
});
it("creates a budget from the budgets page and rejects a duplicate", async () => {
  show(page(<Budgets />, "/budgets"));
  await screen.findByText("No budgets for this month");
  openCreate("budgets");
  const dialog = await screen.findByRole("dialog");
  const scope = within(dialog);
  await select("Category", "Groceries", scope);
  fireEvent.change(scope.getByLabelText("Amount"), {
    target: { value: "20.00" },
  });
  fireEvent.click(scope.getByRole("button", { name: "Create budget" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  await screen.findByText("€0.00 of €20.00", { exact: false });
  openCreate("budgets");
  const again = within(await screen.findByRole("dialog"));
  await select("Category", "Groceries", again);
  fireEvent.change(again.getByLabelText("Amount"), {
    target: { value: "30.00" },
  });
  fireEvent.click(again.getByRole("button", { name: "Create budget" }));
  await screen.findByText(/already has a budget starting that month/);
});
it.each([
  ["recurring-commitments", "No recurring items yet", "Create recurring item"],
  ["categorization-rules", "No rules yet", "Create rule"],
  ["scenarios", "No what-if plans yet", "Create plan"],
] as const)(
  "creates %s with accessible forms",
  async (resource, emptyTitle, submit) => {
    show(page(<Configuration resource={resource} />, `/${resource}`));
    expect((await screen.findAllByText(emptyTitle)).length).toBeGreaterThan(0);
    openCreate(resource);
    const dialog = await screen.findByRole("dialog");
    const scope = within(dialog);
    if (resource !== "scenarios") await select("Category", "Groceries", scope);
    if (resource === "recurring-commitments") {
      fireEvent.change(scope.getByLabelText("Amount"), {
        target: { value: "20.00" },
      });
      fireEvent.change(scope.getByLabelText("Description"), {
        target: { value: "Monthly commitment" },
      });
    }
    if (resource === "categorization-rules" || resource === "scenarios")
      fireEvent.change(scope.getByLabelText("Name"), {
        target: { value: "Generic configuration" },
      });
    if (resource === "categorization-rules")
      fireEvent.change(scope.getByLabelText("Counterparty contains"), {
        target: { value: "example" },
      });
    fireEvent.click(scope.getByRole("button", { name: submit }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  },
  5_000,
);
it("previews rule application", async () => {
  show(
    page(
      <Configuration resource="categorization-rules" />,
      "/categorization-rules",
    ),
  );
  fireEvent.click(screen.getByText("Preview rule matches"));
  fireEvent.click(screen.getByLabelText("Allow replacing manual categories"));
  fireEvent.click(screen.getByRole("button", { name: "Preview" }));
  await screen.findByText("Matches: 0");
  fireEvent.click(screen.getByRole("button", { name: "Apply rules" }));
});
it("opens a transaction straight into its edit form and saves it", async () => {
  const transaction = await seed();
  show(page(<Transactions />, "/transactions?period=all"));
  await screen.findByText("Generic entry");
  fireEvent.click(
    document.getElementById(`transaction-row-${transaction.id}`)!,
  );
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Edit transaction")).toBeVisible();
  expect(
    document.getElementById("transaction-delete-button"),
  ).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("Amount"), {
    target: { value: "15.50" },
  });
  fireEvent.click(document.getElementById("transaction-form-save")!);
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  await screen.findAllByText("€15.50");
});
it("totals every transaction in the period, not only the loaded rows", async () => {
  for (const [index, amount] of ["1000", "2500"].entries())
    await authenticatedInject({
      method: "POST",
      url: "/api/v1/transactions",
      headers: { "idempotency-key": `totals-${index}` },
      payload: {
        date: { year, month: 1, day: index + 1 },
        type: 2,
        categoryId: "groceries",
        amount: { minorUnits: amount, currencyCode: "EUR" },
        includeInBudget: true,
      },
    });
  show(page(<Transactions />, `/transactions?period=${year}-01`));
  await waitFor(() =>
    expect(
      document.getElementById("transactions-total-expenses"),
    ).toHaveTextContent("€35.00"),
  );
  expect(document.getElementById("transactions-total-net")).toHaveTextContent(
    "2 transactions",
  );
});
it("saves settings and translates the application", async () => {
  show(page(<SettingsPage />, "/settings"));
  await waitFor(() =>
    expect(document.getElementById("reportYear")).toBeTruthy(),
  );
  expect(document.getElementById("settings-save-button")).toBeDisabled();
  fireEvent.change(document.getElementById("reportYear")!, {
    target: { value: "2027" },
  });
  await waitFor(() =>
    expect(document.getElementById("settings-save-button")).toBeEnabled(),
  );
  fireEvent.click(document.getElementById("settings-save-button")!);
  await waitFor(() =>
    expect(document.getElementById("settings-save-button")).toBeDisabled(),
  );
  await select("Language", "Español");
  fireEvent.click(document.getElementById("settings-save-button")!);
  await waitFor(() =>
    expect(document.getElementById("settings-save-button")).toHaveTextContent(
      "Guardar cambios",
    ),
  );
});
it("renders import controls, application navigation, and recoverable errors", async () => {
  show(page(<Imports />, "/imports"));
  expect(screen.getByRole("button", { name: "Choose CSV file" })).toBeVisible();
  cleanup();
  show(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: "Overview" });
  expect(screen.getByTitle("UI Tester")).toBeVisible();
  expect(document.getElementById("page-overview")).toBeVisible();
  cleanup();
  show(
    <MemoryRouter initialEntries={["/no-such-page"]}>
      <App />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  cleanup();
  const retry = vi.fn();
  show(
    <>
      <ErrorNotice error={new Error("invalid")} />
      <Retry onClick={retry} />
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
});
it("shows the import source error on the field and keeps the first step", async () => {
  show(page(<Imports />, "/imports"));
  const content = "date,amount\n2026-01-01,-12.34";
  const file = new File([content], "generic.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", {
    value: () => Promise.resolve(new TextEncoder().encode(content).buffer),
  });
  fireEvent.change(document.querySelector("#import-file-upload input")!, {
    target: { files: [file] },
  });
  await waitFor(() =>
    expect(document.getElementById("import-detect")).toBeEnabled(),
  );
  fireEvent.click(document.getElementById("import-detect")!);
  await screen.findByText("Enter the bank or account this file comes from.");
  expect(
    document.querySelector(".finance-import-steps .ant-steps-item-process"),
  ).toHaveTextContent("Upload");
});
it("uploads, maps, previews and confirms an atomic CSV import", async () => {
  show(page(<Imports />, "/imports"));
  const content =
    "date,amount,counterparty\n2026-01-01,-12.34,Generic CSV entry";
  const file = new File([content], "generic.csv", { type: "text/csv" });
  Object.defineProperty(file, "arrayBuffer", {
    value: () => Promise.resolve(new TextEncoder().encode(content).buffer),
  });
  const fileInput = document.querySelector("#import-file-upload input");
  expect(fileInput).not.toBeNull();
  if (!fileInput) throw new Error("Upload input missing");
  fireEvent.change(fileInput, {
    target: { files: [file] },
  });
  fireEvent.change(document.getElementById("source")!, {
    target: { value: "generic-test" },
  });
  await waitFor(() =>
    expect(document.getElementById("import-detect")).toBeEnabled(),
  );
  fireEvent.click(document.getElementById("import-detect")!);
  await screen.findByText(/Encoding:/);
  await waitFor(() =>
    expect(document.getElementById("import-preview")).toBeEnabled(),
  );
  fireEvent.click(document.getElementById("import-preview")!);
  await screen.findByText(/Generic CSV entry/);
  await waitFor(() =>
    expect(document.getElementById("import-confirm")).toBeEnabled(),
  );
  fireEvent.click(document.getElementById("import-confirm")!);
  await screen.findByRole(
    "button",
    { name: "Import complete" },
    { timeout: 5000 },
  );
});
it("renders network failures for reports, history, settings and configuration", async () => {
  server.use(http.get("*/api/v1/*", () => HttpResponse.error()));
  for (const component of [
    <YearReport key="report" />,
    <Transactions key="history" />,
    <SettingsPage key="settings" />,
    <Configuration key="config" resource="categories" />,
  ]) {
    show(page(component));
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThan(0);
    cleanup();
  }
});

it("uses the configured report currency without combining original amounts", async () => {
  await seed();
  const response = await authenticatedInject({
    method: "POST",
    url: "/api/v1/transactions",
    headers: { "idempotency-key": "native-currency-ui" },
    payload: {
      date: { year, month: 1, day: 2 },
      type: 2,
      categoryId: "groceries",
      amount: { minorUnits: "5678", currencyCode: "USD" },
      includeInBudget: true,
    },
  });
  expect(response.statusCode).toBe(201);
  show(page(<YearReport />, `/reports?period=${year}`));
  await screen.findAllByText("€12.34");
  cleanup();
  const settings = JSON.parse(
    (await authenticatedInject({ method: "GET", url: "/api/v1/settings" }))
      .body,
  ) as Record<string, unknown>;
  const updated = await authenticatedInject({
    method: "PATCH",
    url: "/api/v1/settings",
    payload: { ...settings, language: "en", defaultCurrency: "USD" },
  });
  expect(updated.statusCode, updated.body).toBe(200);
  show(page(<YearReport />, `/reports?period=${year}`));
  await screen.findAllByText("$56.78", {}, { timeout: 3000 });
  expect(screen.queryByText("€12.34")).not.toBeInTheDocument();
});

it("opens the same entry sheet for transactions and categories", async () => {
  show(
    <MemoryRouter initialEntries={["/transactions?period=all"]}>
      <App />
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(document.getElementById("topbar-new-transaction")).toBeTruthy(),
  );
  expect(
    screen.queryByLabelText("Amount", { exact: true }),
  ).not.toBeInTheDocument();
  fireEvent.click(document.getElementById("topbar-new-transaction")!);
  let dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("New transaction")).toBeVisible();
  fireEvent.change(within(dialog).getByLabelText("Amount", { exact: true }), {
    target: { value: "12.34" },
  });
  fireEvent.click(document.getElementById("transaction-form-create")!);
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  await screen.findAllByText("€12.34");
  fireEvent.click(document.getElementById("nav-link-settings")!);
  await waitFor(() =>
    expect(document.getElementById("settings-tabs-categories")).toBeTruthy(),
  );
  fireEvent.click(document.getElementById("settings-tabs-categories")!);
  await waitFor(() =>
    expect(document.getElementById("categories-create-button")).toBeTruthy(),
  );
  fireEvent.click(document.getElementById("categories-create-button")!);
  dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("New category")).toBeVisible();
  fireEvent.change(within(dialog).getByLabelText("Name"), {
    target: { value: "Overview category" },
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Create category" }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(
    (await authenticatedInject({ method: "GET", url: "/api/v1/categories" }))
      .body,
  ).toContain("Overview category");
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
  expect(screen.getByText("Make changes")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Disconnect/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
  await screen.findByText("No assistants connected");
});

it("creates a household, invites someone, and switches between accounts", async () => {
  show(
    page(
      <>
        <AccountSwitcher />
        <AccountsPage />
      </>,
      "/accounts",
    ),
  );
  // One account only: no switcher yet.
  expect(document.getElementById("account-switch-personal")).toBeNull();
  fireEvent.change(document.getElementById("household-create-name")!, {
    target: { value: "Casa" },
  });
  fireEvent.click(document.getElementById("household-create-submit")!);
  await waitFor(
    () => expect(document.getElementById("household-name")).toHaveValue("Casa"),
    { timeout: 3000 },
  );
  // Creating it opens the household, and the switcher appears.
  await waitFor(() =>
    expect(document.getElementById("account-switch-household")).toHaveAttribute(
      "aria-checked",
      "true",
    ),
  );
  fireEvent.change(document.getElementById("household-invite-email")!, {
    target: { value: "partner@example.com" },
  });
  fireEvent.click(document.getElementById("household-invite-submit")!);
  expect(await screen.findByText("partner@example.com")).toBeInTheDocument();
  fireEvent.click(document.getElementById("account-switch-personal")!);
  await waitFor(() =>
    expect(document.getElementById("account-switch-personal")).toHaveAttribute(
      "aria-checked",
      "true",
    ),
  );
});
