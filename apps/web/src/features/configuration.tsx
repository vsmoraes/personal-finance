import { PlusOutlined, SearchOutlined } from "@ant-design/icons";
import { create, fromJson, toJson } from "@bufbuild/protobuf";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import { formatMoney } from "../../../../packages/domain/src/money.ts";
import {
  categoryName,
  request,
  useRefresh,
  useResources,
} from "../shared/api.ts";
import { CategoryBadge } from "../shared/category-icons.tsx";
import {
  Button,
  Checkbox,
  Collapse,
  Flex,
  Input,
  Modal,
  Table,
  type TableProps,
  Tag,
  Typography,
} from "../shared/design-system.tsx";
import { FormField } from "../shared/forms.tsx";
import { SettingsTabs } from "../shared/section-tabs.tsx";
import { EmptyState, ErrorNotice, PageTitle } from "../shared/ui.tsx";
import { type Entity, type Resource } from "./entity-form.tsx";
import { EntryDrawer } from "./entry-drawer.tsx";
export function Configuration({
  resource,
}: {
  resource: Exclude<Resource, "budgets">;
}) {
  const { t, i18n } = useTranslation();
  const data = useResources(resource);
  const categories = useResources("categories").data?.categories ?? [];
  const refresh = useRefresh(resource);
  const [edit, setEdit] = useState<Entity | "new">();
  const [deleting, setDeleting] = useState<Entity>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const entities: Entity[] = data.data
    ? resource === "categories"
      ? data.data.categories
      : resource === "recurring-commitments"
        ? data.data.commitments
        : resource === "categorization-rules"
          ? data.data.rules
          : data.data.scenarios
    : [];
  const label = (e: Entity) =>
    e.$typeName === "finance.v1.Category"
      ? categoryName(e, t)
      : e.$typeName === "finance.v1.Budget"
        ? categoryName(
            categories.find((c) => c.id === e.categoryId),
            t,
          )
        : e.$typeName === "finance.v1.RecurringCommitment"
          ? e.description
          : e.name;
  const categoryOf = (e: Entity) =>
    e.$typeName === "finance.v1.Category"
      ? e
      : "categoryId" in e
        ? categories.find((c) => c.id === e.categoryId)
        : undefined;
  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await request(`${resource}/${deleting.id}`, "DELETE", undefined, {
        "if-match": String(deleting.version),
      });
      refresh();
      setDeleting(undefined);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  const amount = (value: p.Money | undefined) =>
    value
      ? formatMoney(value.minorUnits, value.currencyCode, i18n.language)
      : t("noBudget");
  const columns: TableProps<Entity>["columns"] = [
    {
      title: t("name"),
      key: "name",
      width: 280,
      render: (_, entity) => (
        <span className="finance-name-cell">
          {resource !== "scenarios" && (
            <CategoryBadge category={categoryOf(entity)} size={30} />
          )}
          <Typography.Text id={`${resource}-row-${entity.id}`} strong>
            {label(entity)}
          </Typography.Text>
        </span>
      ),
    },
    ...(resource === "categories"
      ? [
          {
            title: t("budgeting"),
            key: "budgetable",
            width: 160,
            render: (_: unknown, e: Entity) =>
              e.$typeName === "finance.v1.Category" &&
              e.type === p.TransactionType.EXPENSE &&
              t(e.budgetable ? "inBudgets" : "notBudgetable"),
          },
        ]
      : resource === "categorization-rules"
        ? [
            {
              title: t("priority"),
              key: "priority",
              width: 100,
              render: (_: unknown, e: Entity) =>
                e.$typeName === "finance.v1.CategorizationRule" && e.priority,
            },
            {
              title: t("category"),
              key: "category",
              width: 180,
              render: (_: unknown, e: Entity) =>
                e.$typeName === "finance.v1.CategorizationRule" &&
                categoryName(
                  categories.find((c) => c.id === e.categoryId),
                  t,
                ),
            },
            {
              title: t("status"),
              key: "status",
              width: 120,
              render: (_: unknown, e: Entity) =>
                e.$typeName === "finance.v1.CategorizationRule" && (
                  <Tag
                    bordered={false}
                    color={e.enabled ? "success" : "default"}
                  >
                    {t(e.enabled ? "enabled" : "disabled")}
                  </Tag>
                ),
            },
          ]
        : resource === "scenarios"
          ? [
              {
                title: t("changes"),
                key: "changes",
                width: 140,
                render: (_: unknown, e: Entity) =>
                  e.$typeName === "finance.v1.Scenario" &&
                  t("overrideCount", { count: e.overrides.length }),
              },
              {
                title: t("currency"),
                key: "currency",
                width: 150,
                render: (_: unknown, e: Entity) =>
                  e.$typeName === "finance.v1.Scenario" &&
                  [
                    ...new Set(e.overrides.map((o) => o.amount?.currencyCode)),
                  ].join(", "),
              },
              {
                title: t("forecast"),
                key: "forecast",
                width: 140,
                render: (_: unknown, e: Entity) => (
                  <Button
                    id={`scenario-forecast-${e.id}`}
                    type="link"
                    href={`/reports?scenarioId=${e.id}`}
                    onClick={(event) => event.stopPropagation()}
                  >
                    {t("viewForecast")}
                  </Button>
                ),
              },
            ]
          : [
              {
                title: t("amount"),
                key: "amount",
                width: 180,
                render: (_: unknown, e: Entity) =>
                  "amount" in e && (
                    <Typography.Text strong className="finance-amount-cell">
                      {amount(e.amount)}
                    </Typography.Text>
                  ),
              },
              {
                title: t("period"),
                key: "period",
                width: 180,
                render: (_: unknown, e: Entity) =>
                  "startMonth" in e && (
                    <span className="finance-period-cell">
                      {e.startMonth} – {e.endMonth || t("ongoing")}
                      {e.$typeName === "finance.v1.RecurringCommitment" && (
                        <small>
                          {t("everyMonths", { count: e.intervalMonths })}
                        </small>
                      )}
                    </span>
                  ),
              },
            ]),
  ];
  const visible = entities
    .filter((entity) =>
      label(entity).toLocaleLowerCase().includes(search.toLocaleLowerCase()),
    )
    .sort((a, b) =>
      a.$typeName === "finance.v1.Category" &&
      b.$typeName === "finance.v1.Category"
        ? a.position - b.position
        : 0,
    );
  const createButton = (withId: boolean) => (
    <Button
      {...(withId ? { id: `${resource}-create-button` } : {})}
      type="primary"
      icon={<PlusOutlined />}
      onClick={() => setEdit("new")}
    >
      {t(`newEntity.${resource}`)}
    </Button>
  );
  const empty = (
    <EmptyState
      title={t(`emptyTitle.${resource}`)}
      description={t(`emptyHelp.${resource}`)}
      action={createButton(false)}
    />
  );
  const table = (rows: Entity[], id: string) => (
    <Table<Entity>
      id={id}
      rowKey="id"
      loading={data.isPending}
      dataSource={rows}
      columns={columns}
      scroll={{ x: 640 }}
      pagination={
        rows.length > 50 ? { pageSize: 50, showSizeChanger: false } : false
      }
      locale={{ emptyText: empty }}
      onRow={(entity) => ({
        onClick: () => setEdit(entity),
        style: { cursor: "pointer" },
      })}
    />
  );
  const isCategory = (e: Entity): e is p.Category =>
    e.$typeName === "finance.v1.Category";
  const groups =
    resource === "categories"
      ? [
          {
            key: "expenses",
            title: t("expenses"),
            rows: visible.filter(
              (e) =>
                isCategory(e) &&
                !e.archived &&
                e.type === p.TransactionType.EXPENSE,
            ),
          },
          {
            key: "income",
            title: t("income"),
            rows: visible.filter(
              (e) =>
                isCategory(e) &&
                !e.archived &&
                e.type === p.TransactionType.INCOME,
            ),
          },
          {
            key: "archived",
            title: t("archived"),
            rows: visible.filter((e) => isCategory(e) && e.archived),
          },
        ].filter((group) => group.key !== "archived" || group.rows.length)
      : [{ key: "all", title: "", rows: visible }];
  return (
    <>
      <PageTitle
        title={t("settings")}
        subtitle={t(`${resource}Description`)}
        actions={createButton(true)}
      />
      <SettingsTabs />
      <div className="finance-report-stack">
        {resource === "scenarios" && (
          <p className="finance-report-note">{t("whatIfExample")}</p>
        )}
        {error || data.error ? (
          <ErrorNotice error={error ?? data.error} />
        ) : null}
        <section className="finance-surface finance-list-panel">
          <Flex
            className="finance-table-toolbar"
            justify="space-between"
            align="center"
            gap="middle"
            wrap
          >
            <Input
              id={`${resource}-search`}
              aria-label={t("search")}
              placeholder={t("searchEntries")}
              prefix={<SearchOutlined aria-hidden />}
              value={search}
              allowClear
              onChange={(event) => setSearch(event.target.value)}
            />
            <Typography.Text type="secondary">
              {t("entryCount", { count: visible.length })}
            </Typography.Text>
          </Flex>
          {groups.map((group) => (
            <div key={group.key} className="finance-table-group">
              {group.title && (
                <h3 className="finance-feed-day-heading">{group.title}</h3>
              )}
              {table(group.rows, `${resource}-table-${group.key}`)}
            </div>
          ))}
        </section>
        {resource === "categorization-rules" && (
          <Collapse
            items={[
              {
                key: "preview",
                label: (
                  <span id="rules-preview-toggle">{t("previewRules")}</span>
                ),
                children: <RulePreview />,
              },
            ]}
          />
        )}
      </div>
      <EntryDrawer
        draft={
          edit
            ? { resource, ...(edit === "new" ? {} : { entity: edit }) }
            : undefined
        }
        onClose={() => setEdit(undefined)}
        onDelete={() => {
          if (edit && edit !== "new") {
            setEdit(undefined);
            setDeleting(edit);
          }
        }}
      />
      <Modal
        title={t(
          resource === "categories" ? "archive" : `deleteEntity.${resource}`,
        )}
        open={Boolean(deleting)}
        onCancel={() => setDeleting(undefined)}
        onOk={() => {
          void remove();
        }}
        okText={t(resource === "categories" ? "archive" : "delete")}
        cancelText={t("cancel")}
        okButtonProps={{
          id: `${resource}-delete-confirm`,
          danger: true,
          loading: busy,
        }}
      >
        <Typography.Paragraph>{t("deleteConfirmation")}</Typography.Paragraph>
      </Modal>
    </>
  );
}
function RulePreview() {
  const { t } = useTranslation();
  const refresh = useRefresh("categorization-rules");
  const [overwrite, setOverwrite] = useState(false);
  const [preview, setPreview] = useState<p.RulePreviewResponse>();
  const [error, setError] = useState<unknown>();
  async function run(apply: boolean) {
    try {
      setPreview(
        fromJson(
          p.RulePreviewResponseSchema,
          await request(
            "categorization-rules/preview",
            "POST",
            toJson(
              p.BulkRequestSchema,
              create(p.BulkRequestSchema, {
                overwriteManual: overwrite,
                apply,
              }),
            ),
          ),
        ),
      );
      if (apply) refresh();
      setError(undefined);
    } catch (e) {
      setError(e);
    }
  }
  return (
    <div className="finance-rule-preview">
      <p className="finance-report-note">{t("previewRulesHelp")}</p>
      <FormField>
        <Checkbox
          id="rules-overwrite-manual"
          checked={overwrite}
          onChange={(e) => setOverwrite(e.target.checked)}
        >
          {t("overwriteManual")}
        </Checkbox>
      </FormField>
      <Flex gap="small" wrap>
        <Button
          id="rules-preview-button"
          onClick={() => {
            void run(false);
          }}
        >
          {t("preview")}
        </Button>
        <Button
          id="rules-apply-button"
          disabled={!preview}
          onClick={() => {
            void run(true);
          }}
        >
          {t("applyRules")}
        </Button>
      </Flex>
      {error ? <ErrorNotice error={error} /> : null}
      {preview && (
        <>
          <Typography.Paragraph>
            {t("matches", { count: preview.matches.length })}
          </Typography.Paragraph>
          {preview.matches.map((match, index) => (
            <Typography.Paragraph key={index}>
              {match.transactionId.slice(0, 8)} ·{" "}
              {match.reasons.map((r) => t(r)).join(", ")}
            </Typography.Paragraph>
          ))}
        </>
      )}
    </div>
  );
}
