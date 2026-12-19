import { create, fromJson, toJson } from "@bufbuild/protobuf";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import * as p from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  categoryName,
  request,
  useRefresh,
  useResources,
  useSettings,
} from "../shared/api.ts";
import { CategoryTile } from "../shared/category-icons.tsx";
import { FieldRow } from "../shared/forms.tsx";
import { usePlainAmount } from "../shared/money.tsx";
import { ErrorNotice } from "../shared/ui.tsx";
import {
  Button,
  Card,
  EmptyState,
  List,
  Page,
  Row,
  SearchField,
  Section,
  SkeletonList,
  Switch,
} from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import { useToast } from "../ui/overlays.tsx";
import { type Entity, EntitySheet, type Resource } from "./entity-form.tsx";

type ListResource = Exclude<Resource, "budgets">;

/** Categories, rules, repeating costs and what-ifs: a list, then a sheet. */
export function Configuration({ resource }: { resource: ListResource }) {
  const { t, i18n } = useTranslation();
  const data = useResources(resource);
  const categories = useResources("categories").data?.categories ?? [];
  const currency = useSettings().data?.defaultCurrency ?? "EUR";
  const plain = usePlainAmount(currency);
  const [edit, setEdit] = useState<Entity | "new">();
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
      : e.$typeName === "finance.v1.RecurringCommitment"
        ? e.description
        : e.$typeName === "finance.v1.Budget"
          ? ""
          : e.name;
  const categoryOf = (e: Entity) =>
    e.$typeName === "finance.v1.Category"
      ? e
      : "categoryId" in e
        ? categories.find((c) => c.id === e.categoryId)
        : undefined;
  const monthText = (key: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${key}-15T12:00:00Z`));
  const detail = (e: Entity): string => {
    switch (e.$typeName) {
      case "finance.v1.Category":
        return e.type === p.TransactionType.INCOME
          ? t("income")
          : t(e.budgetable ? "inBudgets" : "notBudgetable");
      case "finance.v1.RecurringCommitment":
        return [
          e.intervalMonths === 1
            ? t("everyMonth")
            : t("everyMonths", { count: e.intervalMonths }),
          e.endMonth
            ? t("untilMonth", { month: monthText(e.endMonth) })
            : t("sinceMonth", { month: monthText(e.startMonth) }),
        ].join(" · ");
      case "finance.v1.CategorizationRule":
        return [
          t("moveToNamed", { name: categoryName(categoryOf(e), t) }),
          e.enabled ? "" : t("disabled"),
        ]
          .filter(Boolean)
          .join(" · ");
      case "finance.v1.Scenario":
        return t("overrideCount", { count: e.overrides.length });
      default:
        return "";
    }
  };
  const visible = entities
    .filter((entity) =>
      label(entity).toLocaleLowerCase().includes(search.toLocaleLowerCase()),
    )
    .sort((a, b) =>
      a.$typeName === "finance.v1.Category" &&
      b.$typeName === "finance.v1.Category"
        ? a.position - b.position
        : a.$typeName === "finance.v1.CategorizationRule" &&
            b.$typeName === "finance.v1.CategorizationRule"
          ? b.priority - a.priority
          : label(a).localeCompare(label(b)),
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
        ].filter((group) => group.rows.length)
      : [{ key: "all", title: "", rows: visible }];
  const tiles = resource !== "scenarios";
  return (
    <Page
      id={`page-${resource}`}
      back={{ to: "/settings", label: t("settings") }}
      title={t(`${resource}Title`)}
      subtitle={t(`${resource}Description`)}
      toolbar={
        <button
          type="button"
          id={`${resource}-create-button`}
          className="icon-button glass"
          aria-label={t(`newEntity.${resource}`)}
          title={t(`newEntity.${resource}`)}
          onClick={() => setEdit("new")}
        >
          <Icon name="plus" size={22} weight={2.2} />
        </button>
      }
    >
      {entities.length > 8 ? (
        <SearchField
          id={`${resource}-search`}
          label={t("search")}
          placeholder={t("searchEntries")}
          value={search}
          onChange={setSearch}
        />
      ) : null}
      {data.error ? (
        <ErrorNotice error={data.error} onRetry={() => void data.refetch()} />
      ) : data.isPending ? (
        <SkeletonList rows={6} tiles={tiles} label={t("loading")} />
      ) : visible.length === 0 ? (
        <Card>
          <EmptyState
            symbol={search ? "search" : "tray"}
            title={t(search ? "noMatches" : `emptyTitle.${resource}`)}
            description={t(search ? "noMatchesHelp" : `emptyHelp.${resource}`)}
          >
            {search ? null : (
              <Button
                variant="filled"
                icon="plus"
                onClick={() => setEdit("new")}
              >
                {t(`newEntity.${resource}`)}
              </Button>
            )}
          </EmptyState>
        </Card>
      ) : (
        groups.map((group) => (
          <Section
            key={group.key}
            id={`${resource}-table-${group.key}`}
            {...(group.title ? { title: group.title } : {})}
          >
            <List tiles={tiles}>
              {group.rows.map((entity) => (
                <Row
                  key={entity.id}
                  id={`${resource}-row-${entity.id}`}
                  onClick={() => setEdit(entity)}
                  {...(tiles
                    ? {
                        leading: <CategoryTile category={categoryOf(entity)} />,
                      }
                    : {})}
                  title={label(entity)}
                  subtitle={detail(entity)}
                  {...(entity.$typeName === "finance.v1.RecurringCommitment"
                    ? {
                        trailing: (
                          <span className="row-amount money">
                            {plain(entity.amount?.minorUnits ?? 0n)}
                          </span>
                        ),
                      }
                    : { chevron: true })}
                />
              ))}
            </List>
          </Section>
        ))
      )}
      {resource === "categorization-rules" && entities.length > 0 ? (
        <RulePreview />
      ) : null}
      {resource === "scenarios" ? (
        <p className="t-footnote secondary" style={{ padding: "0 16px" }}>
          {t("whatIfExample")}
        </p>
      ) : null}
      <EntitySheet
        resource={resource}
        open={Boolean(edit)}
        entity={edit === "new" ? undefined : edit}
        onClose={() => setEdit(undefined)}
      />
    </Page>
  );
}

/** Tries the rules on existing transactions, then applies them. */
function RulePreview() {
  const { t } = useTranslation();
  const refresh = useRefresh("categorization-rules");
  const toast = useToast();
  const [overwrite, setOverwrite] = useState(false);
  const [preview, setPreview] = useState<p.RulePreviewResponse>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function run(apply: boolean) {
    setBusy(true);
    try {
      const response = fromJson(
        p.RulePreviewResponseSchema,
        await request(
          "categorization-rules/preview",
          "POST",
          toJson(
            p.BulkRequestSchema,
            create(p.BulkRequestSchema, { overwriteManual: overwrite, apply }),
          ),
        ),
      );
      setPreview(apply ? undefined : response);
      if (apply) {
        refresh();
        toast.show(t("rulesApplied", { count: response.matches.length }));
      }
      setError(undefined);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Section
      title={t("previewRules")}
      footer={t("previewRulesHelp")}
      id="rules-preview-toggle"
    >
      {error ? <ErrorNotice error={error} /> : null}
      <List>
        <FieldRow label={t("overwriteManual")}>
          <Switch
            id="rules-overwrite-manual"
            label={t("overwriteManual")}
            checked={overwrite}
            onChange={(value) => {
              setOverwrite(value);
              setPreview(undefined);
            }}
          />
        </FieldRow>
        <Row
          id="rules-preview-button"
          tone="link"
          onClick={() => void run(false)}
          title={busy && !preview ? t("loading") : t("preview")}
        />
        {preview ? (
          <>
            <Row
              title={t("matches", { count: preview.matches.length })}
              {...(preview.matches.length
                ? {
                    subtitle: [
                      ...new Set(
                        preview.matches.flatMap((m) =>
                          m.reasons.map((r) => t(r)),
                        ),
                      ),
                    ]
                      .slice(0, 3)
                      .join(", "),
                  }
                : {})}
            />
            {preview.matches.length ? (
              <Row
                id="rules-apply-button"
                tone="link"
                onClick={() => void run(true)}
                title={t("applyRules")}
              />
            ) : null}
          </>
        ) : null}
      </List>
    </Section>
  );
}
