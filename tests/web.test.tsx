// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import "../apps/web/src/i18n.js";

import { create, toJson } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { App as AntApp } from "antd";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { cumulativeSavings } from "../apps/web/src/features/charts.js";
import { TransactionForm } from "../apps/web/src/features/transaction-form.js";
import {
  ApiError,
  categoryName,
  getMessage,
  request,
} from "../apps/web/src/shared/api.js";
import { containPopupScroll } from "../apps/web/src/shared/contain-popup-scroll.js";
import { chartAccentColors } from "../apps/web/src/shared/design-system.js";
import * as p from "../packages/contracts/src/finance/v1/finance_pb.js";
const server = setupServer(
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
              type: p.TransactionType.EXPENSE,
            },
          ],
        }),
      ),
    ),
  ),
  http.post("/api/v1/transactions", async ({ request }) =>
    HttpResponse.json(await request.json(), { status: 201 }),
  ),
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
});
afterAll(() => server.close());
it("submits quick entry using generated contracts and shows success", async () => {
  const onSaved = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <AntApp>
        <TransactionForm onSaved={onSaved} />
      </AntApp>
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("Amount"), {
    target: { value: "12.34" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(screen.getByLabelText("Amount")).toHaveValue("");
});
it("shows translated validation feedback for invalid money", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AntApp>
        <TransactionForm />
      </AntApp>
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("Amount"), {
    target: { value: "invalid" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  await waitFor(() => expect(screen.getByRole("alert")).toBeVisible());
});
it("derives the overview trend from monthly net savings", () => {
  const values = cumulativeSavings([
    { netSavings: 120n },
    { netSavings: -20n },
    { netSavings: 80n },
  ] as p.ReportRow[]);
  expect(values).toEqual([120n, 100n, 180n]);
});
it("derives distinct chart shades from the active accent and background", () => {
  const light = chartAccentColors("#1677ff", "#f3f5f7");
  const dark = chartAccentColors("#1677ff", "#080a0d");
  const custom = chartAccentColors("#c334aa", "#f3f5f7");
  expect(new Set(light).size).toBe(12);
  expect(new Set(dark).size).toBe(12);
  expect(light).not.toEqual(dark);
  expect(light).not.toEqual(custom);
  expect(light.every((color) => color.startsWith("hsl(215,"))).toBe(true);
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
it("shows date fields in the selected date format and labels recent days", async () => {
  const { pickerFormat } = await import("../apps/web/src/shared/forms.js");
  expect(pickerFormat("dd/MM/yyyy")).toBe("DD/MM/YYYY");
  expect(pickerFormat("MM/dd/yyyy")).toBe("MM/DD/YYYY");
  expect(pickerFormat("yyyy-MM-dd")).toBe("YYYY-MM-DD");
  expect(pickerFormat(undefined)).toBe("YYYY-MM-DD");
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
});
it("parses, shifts and bounds report periods", async () => {
  const { parsePeriod, periodKey, periodRange, shiftPeriod } = await import(
    "../apps/web/src/shared/period.js"
  );
  expect(parsePeriod("2026-02")).toEqual({ year: 2026, month: 2 });
  expect(parsePeriod("2026")).toEqual({ year: 2026, month: 0 });
  expect(parsePeriod("all")).toEqual({ year: 0, month: 0 });
  expect(parsePeriod("2026-13")).toBeUndefined();
  expect(parsePeriod(null)).toBeUndefined();
  expect(periodKey({ year: 2026, month: 3 })).toBe("2026-03");
  expect(periodKey({ year: 0, month: 0 })).toBe("all");
  expect(periodRange({ year: 2024, month: 2 })).toEqual({
    startDate: "2024-02-01",
    endDate: "2024-02-29",
  });
  expect(periodRange({ year: 2026, month: 0 })).toEqual({
    startDate: "2026-01-01",
    endDate: "2026-12-31",
  });
  expect(periodRange({ year: 0, month: 0 })).toEqual({
    startDate: "",
    endDate: "",
  });
  expect(shiftPeriod({ year: 2026, month: 12 }, 1)).toEqual({
    year: 2027,
    month: 1,
  });
  expect(shiftPeriod({ year: 2026, month: 1 }, -1)).toEqual({
    year: 2025,
    month: 12,
  });
  expect(shiftPeriod({ year: 2026, month: 0 }, -1)).toEqual({
    year: 2025,
    month: 0,
  });
});
it("gives built-in categories their own icon and colour, and keeps custom choices", async () => {
  const { categoryAppearance } = await import(
    "../apps/web/src/shared/category-icons.js"
  );
  const seeded = create(p.CategorySchema, {
    slug: "groceries",
    builtin: true,
    icon: "●",
    color: "#3959A8",
    type: p.TransactionType.EXPENSE,
  });
  expect(categoryAppearance(seeded)).toEqual({
    icon: "ShoppingCartOutlined",
    color: "#2e9b6a",
  });
  const custom = create(p.CategorySchema, {
    slug: "custom-1",
    icon: "GiftOutlined",
    color: "#123456",
    type: p.TransactionType.EXPENSE,
  });
  expect(categoryAppearance(custom)).toEqual({
    icon: "GiftOutlined",
    color: "#123456",
  });
  expect(categoryAppearance(undefined).icon).toBe("TagOutlined");
});
it("describes budget status in words", async () => {
  const { BudgetStatus } = await import("../apps/web/src/shared/money.js");
  const { rerender } = render(<BudgetStatus variance={4200n} currency="EUR" />);
  expect(screen.getByText("€42.00 under")).toHaveClass("is-under");
  rerender(<BudgetStatus variance={-2000n} currency="EUR" />);
  expect(screen.getByText("€20.00 over")).toHaveClass("is-over");
  rerender(<BudgetStatus variance={0n} currency="EUR" />);
  expect(screen.getByText("On budget")).toBeVisible();
  rerender(<BudgetStatus variance={undefined} currency="EUR" />);
  expect(screen.getByText("No budget")).toBeVisible();
});

it("keeps wheel scrolling inside an open dropdown that cannot scroll", () => {
  const stop = containPopupScroll();
  document.body.innerHTML =
    '<div class="ant-select-dropdown"><div class="option">A</div></div><p class="page">Page</p>';
  const wheel = (selector: string) => {
    const event = new WheelEvent("wheel", {
      deltaY: 120,
      bubbles: true,
      cancelable: true,
    });
    document.querySelector(selector)?.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(wheel(".option")).toBe(true);
  expect(wheel(".page")).toBe(false);
  stop();
  expect(wheel(".option")).toBe(false);
  document.body.innerHTML = "";
});
