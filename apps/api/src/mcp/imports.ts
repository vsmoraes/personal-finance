import { create } from "@bufbuild/protobuf";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.js";
import { InputProblem, textInput } from "../mcp-input.js";
import { domainMessages, result, type Toolkit } from "./toolkit.js";

const fields = [
  "date",
  "amount",
  "merchant",
  "note",
  "category",
  "type",
  "external_id",
] as const;
/** Tool field names → the import service's column keys. */
const columnKey: Record<(typeof fields)[number], string> = {
  date: "date",
  amount: "amount",
  merchant: "counterparty",
  note: "note",
  category: "category",
  type: "type",
  external_id: "externalId",
};

/** CSV import: preview with a column mapping, then confirm. */
export function registerImportTools(server: McpServer, kit: Toolkit) {
  const { finance, writes, context, describe } = kit;

  const summary = async (response: p.ImportResponse) => {
    const { categories, show } = await context();
    const valid = response.rows.filter((row) => !row.errors.length);
    const failed = response.rows.filter((row) => row.errors.length);
    const sample = valid.slice(0, 10).map((row) =>
      row.transaction
        ? {
            row: row.rowNumber,
            ...describe(row.transaction, categories, show),
            duplicate: row.duplicate,
          }
        : { row: row.rowNumber },
    );
    const problems = failed.slice(0, 10).map((row) => ({
      row: row.rowNumber,
      errors: row.errors.map((code) => domainMessages[code] ?? code),
    }));
    return { valid, failed, sample, problems };
  };

  server.registerTool(
    "preview_import",
    {
      title: "Preview a CSV import",
      description:
        "Reads a bank or spreadsheet CSV the user shared and shows what would be imported, without saving transactions. First call it with just csv and source to get the column headers; then call it again with a column for at least date and amount. Amounts are in the user's currency; negative amounts become expenses unless a type column says otherwise. Then call confirm_import with the returned id after the user agrees.",
      inputSchema: {
        csv: z.string().optional().describe("The CSV text, header row first."),
        source: z
          .string()
          .optional()
          .describe("Where it came from, such as the bank's name."),
        columns: z
          .object({
            date: z.string().optional(),
            amount: z.string().optional(),
            merchant: z.string().optional(),
            note: z.string().optional(),
            category: z.string().optional(),
            type: z.string().optional(),
            external_id: z.string().optional(),
          })
          .optional()
          .describe("Which CSV header holds each field."),
        date_format: z
          .string()
          .optional()
          .describe("yyyy-MM-dd (default), dd/MM/yyyy or MM/dd/yyyy."),
        decimal_separator: z
          .string()
          .optional()
          .describe('"." (default) or ",".'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (input) =>
      writes(async () => {
        const csv = input.csv ?? "";
        if (!csv.trim())
          throw new InputProblem("Pass the CSV text, header row first.");
        if (Buffer.byteLength(csv) > 2_000_000)
          throw new InputProblem(
            "The file is too large to import here (over 2 MB). Import it from the app's Import page.",
          );
        const source = textInput(input.source, "source", 100);
        if (!source)
          throw new InputProblem(
            "Say where the file came from, such as the bank's name.",
          );
        const format = (input.date_format ?? "yyyy-MM-dd").trim();
        if (!["yyyy-MM-dd", "dd/MM/yyyy", "MM/dd/yyyy"].includes(format))
          throw new InputProblem(
            "The date format must be yyyy-MM-dd, dd/MM/yyyy or MM/dd/yyyy.",
          );
        const separator = (input.decimal_separator ?? ".").trim() || ".";
        if (![".", ","].includes(separator))
          throw new InputProblem('The decimal separator must be "." or ",".');
        const mapping = input.columns;
        const columns: Record<string, string> = {};
        for (const field of fields) {
          const header = mapping?.[field]?.trim();
          if (header) columns[columnKey[field]] = header;
        }
        const mapped = Object.keys(columns).length > 0;
        if (mapped && (!columns["date"] || !columns["amount"]))
          throw new InputProblem("Map at least the date and amount columns.");
        const response = await finance.imports.preview(
          create(p.ImportRequestSchema, {
            filename: `${source}.csv`,
            contentBase64: Buffer.from(csv, "utf8").toString("base64"),
            source,
            columns,
            dateFormat: format,
            decimalSeparator: separator,
          }),
        );
        if (!mapped)
          return result(
            `The file has these columns: ${response.headers.join(", ")}. Call preview_import again with columns for at least date and amount.`,
            { headers: response.headers },
          );
        const { valid, failed, sample, problems } = await summary(response);
        const duplicates = valid.filter((row) => row.duplicate).length;
        return result(
          [
            `${valid.length} row${valid.length === 1 ? "" : "s"} ready${duplicates ? `, of which ${duplicates} look like duplicates and will be skipped` : ""}; ${failed.length} with errors.`,
            ...sample.map((row) =>
              "date" in row
                ? `Row ${row.row}: ${row.date} · ${row.type === "income" ? "+" : "−"}${row.amount} · ${row.merchant || row.category} · ${row.category}${row.duplicate ? " (duplicate)" : ""}`
                : `Row ${row.row}`,
            ),
            ...problems.map((row) => `Row ${row.row}: ${row.errors.join(" ")}`),
            failed.length
              ? "Fix the mapping or the file and preview again; an import with errors cannot be confirmed."
              : `Nothing is saved yet. After the user agrees, call confirm_import with id ${response.id}.`,
          ].join("\n"),
          {
            id: response.id,
            ready: valid.length,
            duplicates,
            errors: failed.length,
            sample,
            problems,
          },
        );
      }, "Nothing was imported."),
  );

  server.registerTool(
    "confirm_import",
    {
      title: "Confirm a CSV import",
      description:
        "Saves the transactions from a preview_import, skipping duplicates. Only after the user has seen the preview and agreed.",
      inputSchema: {
        id: z.string().optional().describe("The id preview_import returned."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (input) =>
      writes(async () => {
        const id = (input.id ?? "").trim();
        if (!id)
          throw new InputProblem("Pass the id that preview_import returned.");
        const response = await finance.imports.confirm(id);
        return result(
          `Imported ${response.imported} transaction${response.imported === 1 ? "" : "s"}${response.duplicates ? `, skipped ${response.duplicates} duplicate${response.duplicates === 1 ? "" : "s"}` : ""}.`,
          { imported: response.imported, duplicates: response.duplicates },
        );
      }, "Nothing was imported."),
  );
}
