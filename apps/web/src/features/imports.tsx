import { InboxOutlined } from "@ant-design/icons";
import { create, fromJson, toJson } from "@bufbuild/protobuf";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";

import {
  ImportRequestSchema,
  type ImportResponse,
  ImportResponseSchema,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { accountUrl, request, useRefresh, useSettings } from "../shared/api.ts";
import {
  Button,
  Card,
  Flex,
  Form,
  Input,
  Select,
  Space,
  Spin,
  Steps,
  Table,
  Tag,
  Typography,
  Upload,
} from "../shared/design-system.tsx";
import { Field } from "../shared/forms.tsx";
import { ErrorNotice, PageTitle, Preference } from "../shared/ui.tsx";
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
    setBusy(true);
    try {
      const response = fromJson(
        ImportResponseSchema,
        await request("imports", "POST", toImportJson()),
      );
      setPreview(response);
      setPreviewInput(JSON.stringify(toImportJson()));
      if (!Object.keys(mapping).length)
        setMapping(
          Object.fromEntries(
            [
              "date",
              "amount",
              "type",
              "category",
              "counterparty",
              "note",
              "externalId",
            ]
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
      setError(undefined);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  const detect = form.handleSubmit(() => inspect());
  return (
    <>
      <PageTitle title={t("imports")} subtitle={t("importsDescription")} />
      <Steps
        className="finance-import-steps"
        size="small"
        responsive={false}
        labelPlacement="vertical"
        current={
          preview?.status === "confirmed"
            ? 3
            : preview?.rows.length
              ? 2
              : preview
                ? 1
                : 0
        }
        items={["upload", "mapColumns", "preview", "confirm"].map((key) => ({
          title: t(key),
        }))}
      />
      <Card className="finance-page-form-card">
        <Form.Item className="finance-import-upload" extra={t("uploadHelp")}>
          <div id="import-file-upload">
            <Upload.Dragger
              accept=".csv,text/csv"
              maxCount={1}
              beforeUpload={(selected) => {
                void readFile(selected);
                return false;
              }}
              fileList={
                file
                  ? [{ uid: file.name, name: file.name, status: "done" }]
                  : []
              }
              onRemove={() => {
                setFile(undefined);
                setPreview(undefined);
                setMapping({});
              }}
            >
              <Spin spinning={busy}>
                <Space direction="vertical" align="center" size="middle">
                  <InboxOutlined aria-hidden style={{ fontSize: 32 }} />
                  <Typography.Text strong>{t("uploadCsv")}</Typography.Text>
                </Space>
              </Spin>
            </Upload.Dragger>
          </div>
        </Form.Item>
        <Form
          className="finance-page-form"
          layout="vertical"
          onFinish={() => {
            void detect();
          }}
        >
          <div className="finance-preference-card">
            <Preference
              label={`${t("importSource")} *`}
              help={t("importSourceHelp")}
            >
              <Controller
                control={form.control}
                name="source"
                rules={{ required: t("importSourceRequired") }}
                render={({ field, fieldState }) => (
                  <Form.Item
                    className="finance-form-field finance-form-control"
                    validateStatus={fieldState.error ? "error" : ""}
                    help={fieldState.error?.message}
                  >
                    <Input
                      {...field}
                      id="source"
                      aria-label={t("importSource")}
                      placeholder={t("importSourcePlaceholder")}
                      aria-invalid={Boolean(fieldState.error)}
                      autoComplete="off"
                      onBlur={() => {
                        field.onBlur();
                        recallSource(field.value);
                      }}
                    />
                  </Form.Item>
                )}
              />
            </Preference>
            <Preference label={t("dateFormat")}>
              <Field
                control={form.control}
                name="dateFormat"
                label="dateFormat"
                presentation="control"
                options={["yyyy-MM-dd", "dd/MM/yyyy", "MM/dd/yyyy"].map(
                  (value) => ({ value, label: value }),
                )}
              />
            </Preference>
            <Preference label={t("decimalSeparator")}>
              <Field
                control={form.control}
                name="decimalSeparator"
                label="decimalSeparator"
                presentation="control"
                options={[
                  { value: ".", label: t("decimalDot") },
                  { value: ",", label: t("decimalComma") },
                ]}
              />
            </Preference>
            <Preference label={t("delimiter")}>
              <Field
                control={form.control}
                name="delimiter"
                label="delimiter"
                presentation="control"
                options={[
                  { value: "", label: t("automatic") },
                  { value: ",", label: t("comma") },
                  { value: ";", label: t("semicolon") },
                  { value: "\t", label: t("tab") },
                ]}
              />
            </Preference>
          </div>
          <div className="finance-settings-actions">
            <Button
              id="import-detect"
              type="primary"
              htmlType="submit"
              disabled={!file}
              loading={busy}
            >
              {t("detectColumns")}
            </Button>
          </div>
        </Form>
      </Card>
      {error ? <ErrorNotice error={error} /> : null}
      {preview && (
        <Card className="finance-page-form-card" title={t("mapColumns")}>
          <Typography.Paragraph>
            {t("encoding")}: {preview.encoding}
          </Typography.Paragraph>
          <div className="finance-preference-card">
            {[
              "date",
              "amount",
              "type",
              "category",
              "counterparty",
              "note",
              "externalId",
            ].map((key) => (
              <Preference key={key} label={t(key)}>
                <Select
                  id={`map-${key}`}
                  aria-label={t(key)}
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
              </Preference>
            ))}
          </div>
          <Typography.Paragraph>{t("importSignedHelp")}</Typography.Paragraph>
          <div className="finance-settings-actions">
            <Button
              id="import-preview"
              type="primary"
              loading={busy}
              disabled={busy || !mapping["date"] || !mapping["amount"]}
              onClick={() => {
                void inspect();
              }}
            >
              {t("preview")}
            </Button>
          </div>
        </Card>
      )}
      {preview && preview.rows.length > 0 && (
        <Card className="finance-page-form-card" title={t("preview")}>
          <Typography.Paragraph>
            {t("importSummary", {
              count: preview.rows.length,
              duplicates: preview.duplicates,
              imported: preview.imported,
            })}
          </Typography.Paragraph>
          <Table
            rowKey="rowNumber"
            size="small"
            scroll={{ x: 500, y: 350 }}
            pagination={{ pageSize: 20, showSizeChanger: false }}
            dataSource={preview.rows}
            columns={[
              { title: t("row"), dataIndex: "rowNumber", width: 70 },
              {
                title: t("counterparty"),
                key: "counterparty",
                render: (_, row) => row.transaction?.counterparty,
              },
              {
                title: t("currency"),
                key: "currency",
                render: (_, row) => row.transaction?.amount?.currencyCode,
              },
              {
                title: t("status"),
                key: "status",
                render: (_, row) => (
                  <Flex wrap gap="small">
                    {row.duplicate && <Tag>{t("duplicate")}</Tag>}
                    {row.errors.length
                      ? row.errors.map((code, index) => (
                          <Tag color="error" key={index}>
                            {t(`errors.${code}`, {
                              defaultValue: t("errors.INVALID_INPUT"),
                            })}
                          </Tag>
                        ))
                      : !row.duplicate && (
                          <Tag color="success">{t("ready")}</Tag>
                        )}
                  </Flex>
                ),
              },
            ]}
          />
          <Flex gap="small" wrap>
            <Button
              id="import-download-errors"
              href={accountUrl(`imports/${preview.id}/errors`)}
            >
              {t("downloadErrors")}
            </Button>
            <Button
              id="import-confirm"
              type="primary"
              loading={busy}
              disabled={
                busy ||
                preview.status === "confirmed" ||
                previewInput !== JSON.stringify(toImportJson()) ||
                preview.rows.some((r) => r.errors.length > 0)
              }
              onClick={() => {
                void confirm();
              }}
            >
              {t(
                preview.status === "confirmed"
                  ? "importComplete"
                  : "confirmImport",
              )}
            </Button>
          </Flex>
        </Card>
      )}
    </>
  );
}
