import { create, fromJson, toJson } from "@bufbuild/protobuf";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";

import {
  ImportRequestSchema,
  type ImportResponse,
  ImportResponseSchema,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { accountUrl, request, useRefresh, useSettings } from "../shared/api.ts";
import { Field, FieldRow } from "../shared/forms.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import {
  Button,
  ButtonLink,
  Card,
  List,
  Page,
  Row,
  Section,
  Select,
  SkeletonList,
} from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import { useToast } from "../ui/overlays.tsx";

const columns = [
  "date",
  "amount",
  "type",
  "category",
  "counterparty",
  "note",
  "externalId",
];

export function Imports() {
  const { t } = useTranslation();
  const settings = useSettings().data;
  const refresh = useRefresh("transactions");
  const [preview, setPreview] = useState<ImportResponse>();
  const [file, setFile] = useState<{ name: string; content: string }>();
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [previewInput, setPreviewInput] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const form = useForm({
    defaultValues: {
      source: "",
      dateFormat: settings?.importDateFormat ?? "yyyy-MM-dd",
      decimalSeparator: settings?.importDecimalSeparator ?? ".",
      defaultCurrency: settings?.defaultCurrency ?? "EUR",
      delimiter: "",
    },
  });
  // Settings can arrive after the form mounts; untouched fields follow them.
  useEffect(() => {
    if (!settings) return;
    const { dirtyFields } = form.formState;
    if (!dirtyFields.dateFormat)
      form.setValue("dateFormat", settings.importDateFormat || "yyyy-MM-dd");
    if (!dirtyFields.decimalSeparator)
      form.setValue("decimalSeparator", settings.importDecimalSeparator || ".");
  }, [settings, form]);
  const rememberKey = (source: string) =>
    `finance-import-format:${source.trim().toLocaleLowerCase()}`;
  /** Reuse the format and column mapping from the last import with this source. */
  function recallSource(source: string) {
    try {
      const saved = window.localStorage.getItem(rememberKey(source));
      if (!saved) return;
      const value = JSON.parse(saved) as {
        dateFormat?: string;
        decimalSeparator?: string;
        delimiter?: string;
        mapping?: Record<string, string>;
      };
      if (value.dateFormat) form.setValue("dateFormat", value.dateFormat);
      if (value.decimalSeparator)
        form.setValue("decimalSeparator", value.decimalSeparator);
      if (value.delimiter !== undefined)
        form.setValue("delimiter", value.delimiter);
      if (value.mapping) setMapping(value.mapping);
    } catch {
      // Private browsing can disable storage; defaults still apply.
    }
  }
  function rememberSource() {
    const values = form.getValues();
    if (!values.source.trim()) return;
    try {
      window.localStorage.setItem(
        rememberKey(values.source),
        JSON.stringify({
          dateFormat: values.dateFormat,
          decimalSeparator: values.decimalSeparator,
          delimiter: values.delimiter,
          mapping,
        }),
      );
    } catch {
      // Private browsing can disable storage.
    }
  }
  async function readFile(selected: File | undefined) {
    if (!selected) return;
    setBusy(true);
    try {
      if (selected.size > 2_000_000) throw new Error("INVALID_FILE");
      const bytes = new Uint8Array(await selected.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      setFile({ name: selected.name, content: btoa(binary) });
      setPreview(undefined);
      setMapping({});
      setError(undefined);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function inspect() {
    if (!file) return;
    // The first look at a file reuses what worked last time for this source.
    if (!preview) recallSource(form.getValues().source);
    setBusy(true);
    try {
      const response = fromJson(
        ImportResponseSchema,
        await request("imports", "POST", toImportJson()),
      );
      setPreview(response);
      setPreviewInput(JSON.stringify(toImportJson()));
      setMapping((old) =>
        Object.keys(old).length
          ? old
          : Object.fromEntries(
              columns
                .filter((key) => response.headers.includes(key))
                .map((key) => [key, key]),
            ),
      );
      setError(undefined);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  function toImportJson() {
    const values = form.getValues();
    return toJson(
      ImportRequestSchema,
      create(ImportRequestSchema, {
        ...values,
        defaultCurrency: settings?.defaultCurrency ?? "EUR",
        filename: file?.name ?? "",
        contentBase64: file?.content ?? "",
        columns: mapping,
      }),
    );
  }
  async function confirm() {
    if (!preview) return;
    setBusy(true);
    try {
      setPreview(
        fromJson(
          ImportResponseSchema,
          await request(
            `imports/${preview.id}/confirm`,
            "POST",
            {},
            { "idempotency-key": preview.id },
          ),
        ),
      );
      refresh();
      rememberSource();
      toast.show(t("importDone"));
      setError(undefined);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  const detect = form.handleSubmit(() => inspect());
  const ready = preview
    ? preview.rows.filter((r) => !r.errors.length && !r.duplicate)
    : [];
  const problems = preview ? preview.rows.filter((r) => r.errors.length) : [];
  const stale = preview
    ? previewInput !== JSON.stringify(toImportJson())
    : false;
  return (
    <Page
      id="page-imports"
      back={{ to: "/settings", label: t("settings") }}
      title={t("imports")}
      subtitle={t("importsDescription")}
    >
      <Section footer={t("uploadHelp")}>
        <label className="card drop-zone" id="import-file-upload">
          <input
            type="file"
            accept=".csv,text/csv"
            className="visually-hidden"
            onChange={(event) => {
              void readFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <span className="tile is-44 is-neutral" aria-hidden>
            <Icon name={file ? "doc" : "upload"} size={24} />
          </span>
          <span className="row-main">
            <span className="t-headline">
              {file ? file.name : t("uploadCsv")}
            </span>
            <span className="t-subhead secondary">
              {file ? t("chooseAnotherFile") : t("chooseFile")}
            </span>
          </span>
          {busy ? <span className="spinner" aria-hidden /> : null}
        </label>
      </Section>
      <form
        className="page-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void detect();
        }}
      >
        <Section footer={t("importSourceHelp")}>
          <List>
            <Field
              control={form.control}
              name="source"
              label="importSource"
              id="source"
              placeholder={t("importSourcePlaceholder")}
              validate={(value) =>
                Boolean(value.trim()) || t("importSourceRequired")
              }
            />
          </List>
        </Section>
        <List>
          <Field
            control={form.control}
            name="dateFormat"
            label="dateFormat"
            options={["yyyy-MM-dd", "dd/MM/yyyy", "MM/dd/yyyy"].map(
              (value) => ({
                value,
                label: value,
              }),
            )}
          />
          <Field
            control={form.control}
            name="decimalSeparator"
            label="decimalSeparator"
            options={[
              { value: ".", label: t("decimalDot") },
              { value: ",", label: t("decimalComma") },
            ]}
          />
          <Field
            control={form.control}
            name="delimiter"
            label="delimiter"
            options={[
              { value: "", label: t("automatic") },
              { value: ",", label: t("comma") },
              { value: ";", label: t("semicolon") },
              { value: "\t", label: t("tab") },
            ]}
          />
        </List>
        <Button
          id="import-detect"
          type="submit"
          variant={preview ? "gray" : "filled"}
          size="large"
          wide
          disabled={!file}
          loading={busy && !preview}
        >
          {t("detectColumns")}
        </Button>
      </form>
      {error ? <ErrorNotice error={error} /> : null}
      {preview ? (
        <Section
          title={t("mapColumns")}
          footer={`${t("importSignedHelp")} ${t("encoding")}: ${preview.encoding}.`}
        >
          <List>
            {columns.map((key) => (
              <FieldRow key={key} label={t(key)}>
                <Select
                  id={`map-${key}`}
                  label={t(key)}
                  value={mapping[key] ?? ""}
                  onChange={(value) =>
                    setMapping((old) => ({ ...old, [key]: value }))
                  }
                  options={[
                    { value: "", label: t("unmapped") },
                    ...preview.headers.map((value) => ({
                      value,
                      label: value,
                    })),
                  ]}
                />
              </FieldRow>
            ))}
          </List>
          <Button
            id="import-preview"
            variant={preview.rows.length && !stale ? "gray" : "filled"}
            size="large"
            wide
            style={{ marginTop: 16 }}
            loading={busy}
            disabled={busy || !mapping["date"] || !mapping["amount"]}
            onClick={() => void inspect()}
          >
            {t("preview")}
          </Button>
        </Section>
      ) : null}
      {busy && preview && !preview.rows.length ? (
        <SkeletonList rows={4} tiles={false} />
      ) : null}
      {preview && preview.rows.length > 0 ? (
        <Section
          title={t("preview")}
          footer={t("importSummary", {
            count: preview.rows.length,
            duplicates: preview.duplicates,
            imported: preview.imported,
          })}
        >
          <Card>
            <div className="figure-grid">
              <div className="figure">
                <span className="t-subhead secondary">{t("ready")}</span>
                <span className="money t-title2">{ready.length}</span>
              </div>
              <div className="figure">
                <span className="t-subhead secondary">{t("duplicate")}</span>
                <span className="money t-title2">{preview.duplicates}</span>
              </div>
              <div className="figure">
                <span className="t-subhead secondary">{t("problems")}</span>
                <span
                  className={`money t-title2 ${problems.length ? "is-alert" : ""}`}
                >
                  {problems.length}
                </span>
              </div>
            </div>
          </Card>
          <List>
            {preview.rows.slice(0, 50).map((row) => (
              <Row
                key={row.rowNumber}
                id={`import-row-${row.rowNumber}`}
                title={
                  row.transaction?.counterparty ||
                  t("rowNumber", { number: row.rowNumber })
                }
                subtitle={
                  row.errors.length
                    ? row.errors
                        .map((code) =>
                          t(`errors.${code}`, {
                            defaultValue: t("errors.INVALID_INPUT"),
                          }),
                        )
                        .join(" ")
                    : row.duplicate
                      ? t("duplicate")
                      : t("ready")
                }
                trailing={
                  row.errors.length ? (
                    <span className="is-alert">
                      <Icon name="warning" size={20} />
                    </span>
                  ) : null
                }
              />
            ))}
          </List>
          {preview.rows.length > 50 ? (
            <p className="t-footnote secondary">
              {t("moreRows", { count: preview.rows.length - 50 })}
            </p>
          ) : null}
          <div className="page-stack" style={{ gap: 10, marginTop: 16 }}>
            <Button
              id="import-confirm"
              variant="filled"
              size="large"
              wide
              loading={busy}
              disabled={
                busy ||
                preview.status === "confirmed" ||
                stale ||
                problems.length > 0
              }
              onClick={() => void confirm()}
            >
              {t(
                preview.status === "confirmed"
                  ? "importComplete"
                  : "confirmImport",
              )}
            </Button>
            {problems.length ? (
              <ButtonLink
                id="import-download-errors"
                variant="plain"
                wide
                href={accountUrl(`imports/${preview.id}/errors`)}
              >
                {t("downloadErrors")}
              </ButtonLink>
            ) : null}
          </div>
        </Section>
      ) : null}
    </Page>
  );
}
