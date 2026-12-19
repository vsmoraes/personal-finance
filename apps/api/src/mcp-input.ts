import { createHash } from "node:crypto";

import { parseDate } from "../../../packages/domain/src/finance.js";
import { digits } from "../../../packages/domain/src/money.js";

/**
 * Input parsing for the assistant tools.
 *
 * Tool schemas accept loose values (numbers as text, lowercase codes, symbols)
 * and these helpers check them, so a slip from a voice request comes back as
 * a sentence the assistant can act on, never as a protocol validation error
 * that reads like the connector failed.
 */
export class InputProblem extends Error {}

const problem = (message: string): never => {
  throw new InputProblem(message);
};

const supported = new Set(Intl.supportedValuesOf("currency"));
const currencyWords: Record<string, string> = {
  "€": "EUR",
  EURO: "EUR",
  EUROS: "EUR",
  "£": "GBP",
  POUND: "GBP",
  POUNDS: "GBP",
  R$: "BRL",
  REAL: "BRL",
  REAIS: "BRL",
  US$: "USD",
  "US DOLLAR": "USD",
  "US DOLLARS": "USD",
  YEN: "JPY",
  "SWISS FRANC": "CHF",
  "SWISS FRANCS": "CHF",
};

/** An ISO 4217 code from a code, symbol or common name; the default when blank. */
export function currencyInput(value: string | undefined, fallback: string) {
  const raw = (value ?? "").trim();
  if (!raw) return fallback;
  const key = raw.toUpperCase().replace(/\s+/g, " ");
  const code = currencyWords[key] ?? key;
  if (/^[A-Z]{3}$/.test(code) && supported.has(code)) return code;
  if (["$", "DOLLAR", "DOLLARS", "¥"].includes(key))
    problem(
      `"${raw}" could mean several currencies. Ask which one and pass its three-letter code, such as USD, CAD or AUD.`,
    );
  return problem(
    `"${raw}" is not a currency this app knows. Use a three-letter ISO code such as ${fallback}, USD or GBP.`,
  );
}

/** A non-negative decimal string from a number or text such as "12,50", "€12" or "1.234,50". */
function decimalText(value: number | string | undefined, field: string) {
  if (value === undefined || value === "")
    return problem(`An ${field} is required, for example 12.50.`);
  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      return problem(`The ${field} must be a number, for example 12.50.`);
    text = value.toLocaleString("en-US", {
      useGrouping: false,
      maximumFractionDigits: 20,
    });
  } else {
    text = value.trim().replace(/[^\d.,-]/g, "");
    const comma = text.lastIndexOf(",");
    const dot = text.lastIndexOf(".");
    text =
      comma > dot
        ? text.replace(/\./g, "").replace(",", ".")
        : text.replace(/,/g, "");
  }
  if (text.startsWith("-"))
    return problem(
      `The ${field} must be more than zero. For money coming in, use an income category. To cancel a transaction, reverse it with reverse_transaction.`,
    );
  if (!/^\d+(\.\d+)?$/.test(text))
    return problem(
      `"${String(value)}" is not a valid ${field}. Use a number such as 12.50.`,
    );
  const [whole = "", fraction = ""] = text.split(".");
  if (whole.replace(/^0+/, "").length > 13)
    return problem(`The ${field} is too large.`);
  const trimmed = fraction.replace(/0+$/, "");
  return trimmed ? `${whole}.${trimmed}` : whole;
}

/** A positive amount in major units, with no more decimals than the currency allows. */
export function amountInput(
  value: number | string | undefined,
  currency: string,
  field = "amount",
): string {
  const text = decimalText(value, field);
  const places = digits(currency);
  const fraction = text.split(".")[1] ?? "";
  if (fraction.length > places && Number(Number(text).toFixed(places)) === 0)
    return problem(`The ${field} is too small for ${currency}.`);
  if (fraction.length > places)
    return problem(
      places === 0
        ? `${currency} amounts have no decimal places. Round the ${field} to a whole number.`
        : `${currency} amounts have at most ${places} decimal places. Round the ${field}, for example to ${Number(text).toFixed(places)}.`,
    );
  if (/^0+(\.0*)?$/.test(text))
    return problem(`The ${field} must be more than zero.`);
  return text;
}

/** A search bound in major units, rounded to the currency's decimals. */
export function filterAmountInput(
  value: number | string | undefined,
  currency: string,
  field: string,
) {
  if (value === undefined || value === "") return undefined;
  return Number(decimalText(value, field)).toFixed(digits(currency));
}

/** A calendar day: YYYY-MM-DD, "today" or "yesterday". */
export function dayInput(
  value: string | undefined,
  today: string,
  field = "date",
): string | undefined {
  const raw = (value ?? "").trim().toLowerCase();
  if (!raw) return undefined;
  if (raw === "today") return today;
  if (raw === "yesterday") {
    const day = new Date(`${today}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() - 1);
    return day.toISOString().slice(0, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    try {
      parseDate(raw);
      return raw;
    } catch {
      return problem(
        `${raw} is not a real calendar day. Check the ${field}. Today is ${today}.`,
      );
    }
  }
  return problem(
    `Write the ${field} as YYYY-MM-DD, for example ${today} for today.`,
  );
}

/** A whole number within a range, from a number or numeric text. */
export function wholeInput(
  value: number | string | undefined,
  field: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined || value === "") return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max)
    return problem(
      `The ${field} must be a whole number from ${min} to ${max}.`,
    );
  return number;
}

export function booleanInput(value: boolean | string | undefined) {
  if (typeof value === "boolean") return value;
  const raw = (value ?? "").trim().toLowerCase();
  if (!raw) return undefined;
  if (["true", "yes", "1"].includes(raw)) return true;
  if (["false", "no", "0"].includes(raw)) return false;
  return problem(`Use true or false, not "${value}".`);
}

export function textInput(
  value: string | undefined,
  field: string,
  max: number,
) {
  const text = (value ?? "").trim();
  if (text.length > max)
    problem(
      `The ${field} is too long (${text.length} characters, at most ${max}). Shorten it.`,
    );
  return text;
}

/** Any caller-chosen key becomes a fixed-length key; the same input maps to the same key. */
export function idempotencyInput(value: string | undefined) {
  const raw = (value ?? "").trim();
  return raw
    ? `mcp:${createHash("sha256").update(raw).digest("hex")}`
    : undefined;
}

/** A calendar month: YYYY-MM (a full date is cut to its month), or this, next or last month. */
export function monthInput(
  value: string | undefined,
  today: string,
  field = "month",
): string | undefined {
  const raw = (value ?? "").trim().toLowerCase();
  if (!raw) return undefined;
  const shift = (months: number) => {
    const day = new Date(`${today.slice(0, 7)}-15T12:00:00Z`);
    day.setUTCMonth(day.getUTCMonth() + months);
    return day.toISOString().slice(0, 7);
  };
  if (raw === "this month" || raw === "current") return shift(0);
  if (raw === "next month" || raw === "next") return shift(1);
  if (raw === "last month" || raw === "previous month") return shift(-1);
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(raw);
  const month = Number(match?.[2]);
  if (match && month >= 1 && month <= 12) return `${match[1]}-${match[2]}`;
  return problem(
    `Write the ${field} as YYYY-MM, for example ${today.slice(0, 7)} for this month.`,
  );
}
