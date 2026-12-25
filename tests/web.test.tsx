// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import "../apps/web/src/i18n.js";

import { create, toJson } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { type ReactNode, useState } from "react";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { TransactionDetail } from "../apps/web/src/features/transaction-detail.js";
import { consolidate } from "../apps/web/src/features/transaction-feed.js";
import { TransactionSheet } from "../apps/web/src/features/transaction-sheet.js";
import {
  AccountContext,
  type AccountContextValue,
} from "../apps/web/src/shared/account-context.js";
import {
  ApiError,
  categoryName,
  getMessage,
  request,
} from "../apps/web/src/shared/api.js";
import {
  categoryAppearance,
  nearestCategoryColor,
} from "../apps/web/src/shared/category-icons.js";
import {
  budgetShare,
  HeroAmount,
  normalizeAmount,
  parseTyped,
  typedAmount,
} from "../apps/web/src/shared/money.js";
import {
  BudgetRing,
  DailySpend,
  ForecastChart,
  PaceChart,
} from "../apps/web/src/ui/charts.js";
import {
  ProgressBar,
  Segmented,
  SkeletonHero,
  SkeletonList,
  Switch,
} from "../apps/web/src/ui/components.js";
import {
  Alert,
  Menu,
  Sheet,
  ToastProvider,
  useToast,
} from "../apps/web/src/ui/overlays.js";
import { MonthBars } from "../apps/web/src/ui/report-charts.js";
import {
  effectiveScheme,
  lowestContrast,
  rolesFor,
} from "../apps/web/src/ui/scheme.js";
import * as p from "../packages/contracts/src/finance/v1/finance_pb.js";
import {
  colorSchemes,
  isColorScheme,
  schemeNeutrals,
  schemeVibrancies,
} from "../packages/domain/src/appearance.js";
import {
  builtinAppearance,
  categoryPalette,
} from "../packages/domain/src/appearance.js";

const posted: unknown[] = [];
const server = setupServer(
  http.get("/api/v1/preferences", () =>
    HttpResponse.json({ language: "en", theme: "system" }),
  ),
  http.get("/api/v1/settings", () =>
    HttpResponse.json(
      toJson(
        p.SettingsSchema,
        create(p.SettingsSchema, {
          defaultCurrency: "EUR",
          timezone: "UTC",
          language: "en",
        }),
      ),
    ),
  ),
  http.get("/api/v1/categories", () =>
    HttpResponse.json(
      toJson(
        p.FinanceResponseSchema,
        create(p.FinanceResponseSchema, {
          categories: [
            {
              id: "groceries",
              slug: "groceries",
              builtin: true,
              budgetable: true,
              type: p.TransactionType.EXPENSE,
              position: 1,
            },
            {
              id: "dining",
              slug: "dining",
              builtin: true,
              budgetable: true,
              type: p.TransactionType.EXPENSE,
              position: 2,
            },
            {
              id: "salary",
              slug: "salary",
              builtin: true,
              type: p.TransactionType.INCOME,
              position: 0,
            },
          ],
        }),
      ),
    ),
  ),
  http.get("/api/v1/reports/categories", () =>
    HttpResponse.json(
      toJson(
        p.ReportResponseSchema,
        create(p.ReportResponseSchema, {
          rows: [
            { key: "groceries", budget: 10000n, variance: 2000n },
            { key: "dining" },
          ],
        }),
      ),
    ),
  ),
  http.get("/api/v1/reports/daily", () =>
    HttpResponse.json(
      toJson(p.ReportResponseSchema, create(p.ReportResponseSchema, {})),
    ),
  ),
  http.post("/api/v1/transactions", async ({ request: req }) => {
    const body = await req.json();
    posted.push(body);
    return HttpResponse.json(body, { status: 201 });
  }),
);

beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" });
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  posted.length = 0;
});
afterAll(() => server.close());

const personal = {
  id: "acct-1",
  kind: "personal" as const,
  name: "",
  members: [],
  invites: [],
};
const accounts: AccountContextValue = {
  accounts: [personal],
  invites: [],
  personalAccountId: personal.id,
  user: { id: "u1", email: "me@example.com" },
  current: personal,
  household: undefined,
  switchTo: vi.fn(),
  refresh: vi.fn(() => Promise.resolve()),
};

function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AccountContext.Provider value={accounts}>
          <ToastProvider>{children}</ToastProvider>
        </AccountContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

it("adds a transaction from the sheet: amount first, one category list, then the add button", async () => {
  const onClose = vi.fn();
  render(
    <Providers>
      <TransactionSheet open onClose={onClose} />
    </Providers>,
  );
  const save = screen.getByRole("button", { name: "Enter an amount" });
  // Nothing typed yet, so the add button is grey and does nothing.
  expect(save).toBeDisabled();
  const amount = screen.getByLabelText("Amount");
  await waitFor(() => expect(amount).toHaveFocus());
  fireEvent.change(amount, { target: { value: "45,90" } });
  // No category is guessed, so the button waits for one and says so.
  expect(save).toBeDisabled();
  expect(save).toHaveTextContent("Choose a category");
  const category = screen.getByLabelText<HTMLSelectElement>("Category");
  await waitFor(() => expect(category.options.length).toBeGreaterThan(1));
  // Only expense categories, since Expense is chosen above.
  expect([...category.options].map((o) => o.textContent)).not.toContain(
    "Salary",
  );
  fireEvent.change(category, { target: { value: "dining" } });
  // A negative amount is never accepted from a person.
  fireEvent.change(amount, { target: { value: "-45,90" } });
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(save).toBeDisabled();
  fireEvent.change(amount, { target: { value: "45,90" } });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(posted).toHaveLength(1);
  expect(posted[0]).toMatchObject({
    categoryId: "dining",
    type: "TRANSACTION_TYPE_EXPENSE",
    amount: { minorUnits: "4590", currencyCode: "EUR" },
  });
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Transaction added",
  );
});

it("says how much a category's budget has left after this amount", async () => {
  render(
    <Providers>
      <TransactionSheet
        open
        onClose={vi.fn()}
        preset={{ categoryId: "groceries" }}
      />
    </Providers>,
  );
  fireEvent.change(screen.getByLabelText("Amount"), {
    target: { value: "5" },
  });
  expect(await screen.findByText("Left after this")).toBeVisible();
  expect(screen.getByText("€15.00")).toBeVisible();
  expect(screen.getByText("Budget €100.00")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Amount"), {
    target: { value: "25" },
  });
  expect(await screen.findByText("Over after this")).toBeVisible();
  expect(screen.getByText("€5.00")).toBeVisible();
  expect(screen.getByText("This takes Groceries over budget.")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Amount"), {
    target: { value: "4x" },
  });
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(document.getElementById("transaction-form-create")).toBeDisabled();
});

it("reads amounts the way people type them, in either decimal style", () => {
  expect(normalizeAmount("45,90")).toBe("45.90");
  expect(normalizeAmount("45.90")).toBe("45.90");
  expect(normalizeAmount("1.234,56")).toBe("1234.56");
  expect(normalizeAmount("1,234.56")).toBe("1234.56");
  expect(normalizeAmount("1.234.567")).toBe("1234567");
  expect(normalizeAmount(" R 12 ")).toBe("R12");
  expect(parseTyped("1.234,5", "EUR")).toBe(123450n);
  expect(parseTyped("100", "JPY")).toBe(100n);
  expect(parseTyped("1,234", "JPY")).toBe(1234n);
  expect(typedAmount("12.50", "pt-BR")).toBe("12,50");
  expect(typedAmount("12.50", "en")).toBe("12.50");
  expect(budgetShare(50n, 200n)).toBe(25);
  expect(budgetShare(5n, 0n)).toBe(100);
});

it("shows a hero amount with a small currency symbol, shrinking to fit", () => {
  const { rerender } = render(
    <Providers>
      <HeroAmount value={240050n} currency="EUR" />
    </Providers>,
  );
  expect(screen.getByText("€")).toHaveClass("currency");
  expect(screen.getByText("2,400.50")).toBeVisible();
  rerender(
    <Providers>
      <HeroAmount value={-123456789012n} currency="EUR" />
    </Providers>,
  );
  const value = screen.getByText("−1,234,567,890.12");
  const size = Number.parseInt(
    value.parentElement?.style.getPropertyValue("--hero-size") ?? "0",
  );
  expect(size).toBeLessThan(52);
  expect(size).toBeGreaterThanOrEqual(26);
});

it("maps API problems, network errors, empty deletion responses and category labels", async () => {
  server.use(
    http.get("/api/v1/problem", () =>
      HttpResponse.json({ code: "CONFLICT" }, { status: 409 }),
    ),
    http.get("/api/v1/network", () => HttpResponse.error()),
    http.delete(
      "/api/v1/deletion",
      () => new HttpResponse(null, { status: 204 }),
    ),
    http.get("/api/v1/bad", () => HttpResponse.json({}, { status: 500 })),
  );
  await expect(request("problem")).rejects.toEqual(new ApiError("CONFLICT"));
  await expect(request("network")).rejects.toEqual(
    new ApiError("NETWORK_ERROR"),
  );
  await expect(request("bad")).rejects.toEqual(new ApiError("INTERNAL_ERROR"));
  expect(await request("deletion", "DELETE")).toBeNull();
  expect(await getMessage("settings", p.SettingsSchema)).toMatchObject({
    defaultCurrency: "EUR",
  });
  expect(categoryName(undefined, (key) => key)).toBe("unknown");
  expect(
    categoryName(create(p.CategorySchema, { name: "Custom" }), (key) => key),
  ).toBe("Custom");
});

it("labels recent days and parses, shifts and bounds periods", async () => {
  const { formatDayHeading } = await import("../apps/web/src/shared/dates.js");
  const today = new Date();
  const iso = (day: Date) =>
    [
      day.getFullYear(),
      String(day.getMonth() + 1).padStart(2, "0"),
      String(day.getDate()).padStart(2, "0"),
    ].join("-");
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const t = (key: string) => key;
  expect(formatDayHeading(iso(today), "en", t)).toBe("today");
  expect(formatDayHeading(iso(yesterday), "en", t)).toBe("yesterday");
  expect(formatDayHeading("2020-03-02", "en", t)).toBe("Mon, Mar 2, 2020");
  const { nearbyMonths, parsePeriod, periodKey, periodRange, shiftPeriod } =
    await import("../apps/web/src/shared/period.js");
  expect(parsePeriod("2026-02")).toEqual({ year: 2026, month: 2 });
  expect(parsePeriod("2026")).toEqual({ year: 2026, month: 0 });
  expect(parsePeriod("all")).toEqual({ year: 0, month: 0 });
  expect(parsePeriod("2026-13")).toBeUndefined();
  expect(periodKey({ year: 2026, month: 3 })).toBe("2026-03");
  expect(periodRange({ year: 2024, month: 2 })).toEqual({
    startDate: "2024-02-01",
    endDate: "2024-02-29",
  });
  expect(shiftPeriod({ year: 2026, month: 12 }, 1)).toEqual({
    year: 2027,
    month: 1,
  });
  expect(
    nearbyMonths({ year: 2026, month: 1 }, 3).map((month) => periodKey(month)),
  ).toEqual(["2026-02", "2026-01", "2025-12"]);
});

it("gives every built-in category its own symbol and a palette colour", () => {
  const seeded = create(p.CategorySchema, {
    slug: "groceries",
    builtin: true,
    icon: "unknown",
    color: "",
    type: p.TransactionType.EXPENSE,
  });
  // A symbol the app doesn't know falls back to the category's own.
  expect(categoryAppearance(seeded).icon).toBe("cart");
  const custom = create(p.CategorySchema, {
    slug: "custom-1",
    icon: "gift",
    color: "#123456",
    type: p.TransactionType.EXPENSE,
  });
  // Any stored colour is shown as the nearest palette colour.
  expect(categoryAppearance(custom)).toEqual({ icon: "gift", color: "indigo" });
  expect(categoryAppearance(undefined)).toEqual({ icon: "tag", color: "gray" });
  expect(nearestCategoryColor("#FF8D28")).toBe("orange");
  expect(nearestCategoryColor("not a colour")).toBe("gray");
  // No green, red or pink: those mean "tap here" and "problem".
  expect(categoryPalette.map((c) => c.name)).not.toContain("green");
  expect(categoryPalette.map((c) => c.name)).not.toContain("red");
  expect(Object.keys(builtinAppearance)).toHaveLength(22);
});

it("closes a sheet with Escape and keeps its check mark grey until valid", () => {
  const onClose = vi.fn();
  const onConfirm = vi.fn();
  const { rerender } = render(
    <Sheet
      open
      onClose={onClose}
      title="New Budget"
      closeLabel="Cancel"
      confirm={{ label: "Save", onClick: onConfirm, disabled: true }}
    >
      <input aria-label="Name" />
    </Sheet>,
  );
  const dialog = screen.getByRole("dialog", { name: "New Budget" });
  expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
  rerender(
    <Sheet
      open
      onClose={onClose}
      title="New Budget"
      closeLabel="Cancel"
      confirm={{ label: "Save", onClick: onConfirm }}
    >
      <input aria-label="Name" />
    </Sheet>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onConfirm).toHaveBeenCalledOnce();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});

it("asks before deleting, with Cancel and a red action", () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <Alert
      open
      title="Delete Transaction?"
      message="It will be removed from every total."
      confirmLabel="Delete"
      cancelLabel="Cancel"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  const alert = screen.getByRole("alertdialog", {
    name: "Delete Transaction?",
  });
  expect(within(alert).getByRole("button", { name: "Delete" })).toHaveClass(
    "is-danger",
  );
  fireEvent.click(within(alert).getByRole("button", { name: "Cancel" }));
  expect(onCancel).toHaveBeenCalledOnce();
  fireEvent.click(within(alert).getByRole("button", { name: "Delete" }));
  expect(onConfirm).toHaveBeenCalledOnce();
});

it("opens a menu, moves through it with arrow keys and closes on choice", () => {
  const chosen = vi.fn();
  render(
    <MemoryRouter>
      <Menu
        label="Period"
        trigger={(props) => (
          <button type="button" {...props}>
            December
          </button>
        )}
        entries={[
          { kind: "heading", label: "Months" },
          { label: "December", checked: true, onSelect: chosen },
          { label: "November", checked: false, onSelect: chosen },
          { kind: "separator" },
          { label: "Sign Out", destructive: true },
        ]}
      />
    </MemoryRouter>,
  );
  const trigger = screen.getByRole("button", { name: "December" });
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(trigger);
  const menu = screen.getByRole("menu", { name: "Period" });
  const items = [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
  expect(items[0]).toHaveFocus();
  expect(items[0]).toHaveAttribute("aria-checked", "true");
  fireEvent.keyDown(menu, { key: "ArrowDown" });
  expect(items[1]).toHaveFocus();
  fireEvent.keyDown(menu, { key: "ArrowUp" });
  fireEvent.keyDown(menu, { key: "ArrowUp" });
  expect(items[2]).toHaveFocus();
  expect(items[2]).toHaveClass("is-destructive");
  fireEvent.click(items[1] as HTMLElement);
  expect(chosen).toHaveBeenCalledOnce();
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});

it("shows toasts with an Undo action and lets them slip away", () => {
  vi.useFakeTimers();
  const undo = vi.fn();
  function Trigger() {
    const toast = useToast();
    return (
      <button
        type="button"
        onClick={() =>
          toast.show("Transaction deleted", {
            action: { label: "Undo", run: undo },
          })
        }
      >
        Delete
      </button>
    );
  }
  render(
    <ToastProvider>
      <Trigger />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(screen.getByText("Transaction deleted")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(undo).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  act(() => {
    vi.advanceTimersByTime(10_000);
  });
  expect(screen.queryByText("Transaction deleted")).not.toBeInTheDocument();
  vi.useRealTimers();
});

it("uses switches, segmented controls and progress bars that assistive tech can read", () => {
  const onSwitch = vi.fn();
  const onSegment = vi.fn();
  render(
    <>
      <Switch label="Count in Budget" checked={false} onChange={onSwitch} />
      <Segmented
        label="Type"
        value="all"
        onChange={onSegment}
        options={[
          { value: "all", label: "All" },
          { value: "income", label: "Income" },
        ]}
      />
      <ProgressBar
        used={150}
        limit={100}
        color="var(--cat-orange)"
        label="150% of budget used"
      />
    </>,
  );
  fireEvent.click(screen.getByRole("switch", { name: "Count in Budget" }));
  expect(onSwitch).toHaveBeenCalledWith(true);
  expect(screen.getByRole("radio", { name: "All" })).toBeChecked();
  fireEvent.click(screen.getByRole("radio", { name: "Income" }));
  expect(onSegment).toHaveBeenCalledWith("income");
  const bar = screen.getByRole("img", { name: "150% of budget used" });
  // Over budget: the category colour, then red after a gap.
  expect(bar.children).toHaveLength(2);
});

it("draws loading skeletons in the shape of the content, announced once", () => {
  render(
    <>
      <SkeletonHero label="Loading" />
      <SkeletonList rows={4} bars label="Loading budgets" />
    </>,
  );
  const groups = screen.getAllByRole("status");
  expect(groups).toHaveLength(2);
  expect(groups[1]).toHaveAccessibleName("Loading budgets");
  expect(groups[1]).toHaveAttribute("aria-busy", "true");
  expect(groups[1]?.querySelectorAll(".row")).toHaveLength(4);
  expect(groups[1]?.querySelectorAll(".row-full .skeleton")).toHaveLength(4);
  // Blocks are decoration; only the group speaks.
  for (const block of document.querySelectorAll(".skeleton"))
    expect(block).toHaveAttribute("aria-hidden", "true");
});

it("draws the charts as labelled images, whatever the amounts", () => {
  const format = (value: number) => String(Math.round(value));
  render(
    <>
      <PaceChart
        label="Spending this month"
        spent={[100, 400, 900]}
        budget={6000}
        day={3}
        daysInMonth={31}
        format={format}
        labels={{
          today: "Today",
          spent: "Spent",
          pace: "Even pace",
          first: "1 Dec",
        }}
      />
      <ForecastChart
        label="Savings through 2027"
        months={"JFMAMJJASOND".split("")}
        base={Array.from({ length: 12 }, (_, i) => (i + 1) * 3750)}
        plan={Array.from({ length: 12 }, (_, i) => (i + 1) * 2750)}
      />
      <MonthBars
        label="Each month of 2027"
        months={"JFMAMJJASOND".split("")}
        income={Array.from({ length: 12 }, () => 8200)}
        expenses={Array.from({ length: 12 }, () => 9_999_999)}
        selected={2}
        onSelect={() => undefined}
        describe={(i) => `Month ${i + 1}`}
        format={format}
      />
      <DailySpend
        label="Each day of December"
        values={[0, 1500, 32, 0, 280]}
        peakLabel="1.5K"
        selected={4}
      />
      <BudgetRing
        label="Budgets used"
        total={6000}
        parts={[
          { key: "a", value: 1500, color: "var(--cat-brown)" },
          { key: "b", value: 9_999_999, color: "var(--cat-orange)" },
        ]}
      />
    </>,
  );
  expect(
    screen.getByRole("img", { name: "Spending this month" }),
  ).toBeVisible();
  const forecast = screen.getByRole("img", { name: "Savings through 2027" });
  // With a what-if on, the year without it is the dashed line behind.
  expect(forecast.querySelectorAll("path")).toHaveLength(2);
  expect(forecast).toHaveTextContent("JFMAMJJASOND");
  const bars = screen.getByRole("img", { name: "Each month of 2027" });
  // Very large amounts scale the axis rather than breaking the drawing.
  for (const bar of bars.querySelectorAll<HTMLElement>(".is-spent"))
    expect(parseFloat(bar.style.height)).toBeLessThanOrEqual(100);
  expect(screen.getByRole("button", { name: "Month 3" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    screen.getByRole("img", { name: "Each day of December" }),
  ).toHaveTextContent("1.5K");
  expect(screen.getByRole("img", { name: "Budgets used" })).toBeVisible();
});

it("shows a saved transaction as a ledger entry: classification changes, the rest is permanent", async () => {
  const reversed: unknown[] = [];
  const patched: unknown[] = [];
  server.use(
    http.post("/api/v1/transactions/reverse", async ({ request: req }) => {
      reversed.push(await req.json());
      return HttpResponse.json({ transactions: [] }, { status: 201 });
    }),
    http.patch("/api/v1/transactions/t1", async ({ request: req }) => {
      const body = await req.json();
      patched.push(body);
      return HttpResponse.json(body);
    }),
    http.get("/api/v1/preferences", () =>
      HttpResponse.json({
        language: "en",
        theme: "system",
        dateFormat: "dd/MM/yyyy",
      }),
    ),
  );
  const transaction = create(p.TransactionSchema, {
    id: "t1",
    version: 3,
    date: { year: 2026, month: 3, day: 14 },
    type: p.TransactionType.EXPENSE,
    categoryId: "groceries",
    amount: { minorUnits: 4590n, currencyCode: "EUR" },
    counterparty: "Corner shop",
    includeInBudget: true,
    creatorDisplayName: "Ana",
  });
  const onClose = vi.fn();
  render(
    <Providers>
      <TransactionDetail
        transaction={transaction}
        onClose={onClose}
        onOpen={vi.fn()}
      />
    </Providers>,
  );
  const dialog = screen.getByRole("dialog", { name: "Transaction" });
  // What happened is shown, not editable.
  expect(within(dialog).getByText("Corner shop")).toBeVisible();
  expect(within(dialog).queryByLabelText("Amount")).toBeNull();
  expect(await within(dialog).findByText(/14\/03\/2026/)).toBeVisible();
  const save = within(dialog).getByRole("button", { name: "Save" });
  expect(save).toBeDisabled();
  const category = within(dialog).getByLabelText<HTMLSelectElement>("Category");
  await waitFor(() => expect(category.options.length).toBe(2));
  fireEvent.change(category, { target: { value: "dining" } });
  expect(save).toBeEnabled();
  fireEvent.click(save);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(patched[0]).toMatchObject({
    id: "t1",
    categoryId: "dining",
    amount: { minorUnits: "4590", currencyCode: "EUR" },
    counterparty: "Corner shop",
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Reverse Transaction" }),
  );
  const alert = await screen.findByRole("alertdialog", {
    name: "Reverse Transaction?",
  });
  expect(alert).toHaveTextContent("A new entry of -€45.90 on 14/03/2026");
  fireEvent.click(within(alert).getByRole("button", { name: "Reverse" }));
  await waitFor(() =>
    expect(reversed).toEqual([{ transactions: [{ id: "t1", version: 3 }] }]),
  );
});

it("works out every colour scheme with readable text in light and dark", () => {
  for (const scheme of colorSchemes)
    expect(lowestContrast(rolesFor(scheme)), scheme).toBeGreaterThanOrEqual(5);
  for (const neutral of schemeNeutrals)
    for (const vibrancy of schemeVibrancies)
      for (let hue = 0; hue < 360; hue += 15) {
        const scheme = `custom:${neutral}:${hue}:${vibrancy}`;
        expect(isColorScheme(scheme)).toBe(true);
        expect(lowestContrast(rolesFor(scheme)), scheme).toBeGreaterThanOrEqual(
          4.9,
        );
      }
  expect(isColorScheme("custom:zinc:360:vivid")).toBe(false);
  expect(isColorScheme("purple")).toBe(false);
  // Households start in their own colours unless a person keeps theirs.
  expect(
    effectiveScheme({
      personal: "navy-gold",
      account: "",
      accountKind: "household",
      sameEverywhere: false,
    }),
  ).toBe("slate-pink");
  expect(
    effectiveScheme({
      personal: "navy-gold",
      account: "stone-teal",
      accountKind: "household",
      sameEverywhere: true,
    }),
  ).toBe("navy-gold");
});

it("shows a reversed transaction once, struck through", () => {
  const original = create(p.TransactionSchema, {
    id: "a",
    reversedByTransactionId: "b",
  });
  const reversal = create(p.TransactionSchema, {
    id: "b",
    reversesTransactionId: "a",
  });
  const other = create(p.TransactionSchema, { id: "c" });
  expect(consolidate([reversal, original, other]).map((t) => t.id)).toEqual([
    "a",
    "c",
  ]);
});
