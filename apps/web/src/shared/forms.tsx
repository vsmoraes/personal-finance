import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type Control,
  Controller,
  type FieldValues,
  type Path,
  type RegisterOptions,
} from "react-hook-form";
import { useTranslation } from "react-i18next";

import {
  type Option,
  type OptionGroup,
  Select,
  Stepper,
  Switch,
} from "../ui/components.tsx";
import { Icon } from "../ui/icons.tsx";
import {
  type CategoryColor,
  categoryPalette,
  categorySymbols,
  CategoryTile,
  nearestCategoryColor,
  paletteHex,
} from "./category-icons.tsx";
import { normalizeAmount } from "./money.tsx";
import { monthName, shiftPeriod } from "./period.tsx";

export type { Option, OptionGroup };

/** A form row: what the field is on the left, its value on the right. */
export function FieldRow({
  label,
  htmlFor,
  error,
  help,
  children,
  stacked = false,
}: {
  label: string;
  htmlFor?: string;
  error?: string | undefined;
  help?: string | undefined;
  children: ReactNode;
  /** Put the control under the label, for wide controls like pickers. */
  stacked?: boolean;
}) {
  return (
    <div className={`row ${stacked ? "is-wrap" : ""}`}>
      <span className="row-main" style={stacked ? { flexBasis: "100%" } : {}}>
        <label className="row-title" {...(htmlFor ? { htmlFor } : {})}>
          {label}
        </label>
        {error ? (
          <span className="row-subtitle is-alert" role="alert">
            {error}
          </span>
        ) : help ? (
          <span className="row-subtitle">{help}</span>
        ) : null}
      </span>
      {stacked ? <div style={{ flexBasis: "100%" }}>{children}</div> : children}
    </div>
  );
}

/** A month such as 2026-12, picked from a small calendar of months. */
export function MonthField({
  id,
  label,
  value,
  onChange,
  optional = false,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const fallbackYear = Number(
    (value || new Date().toISOString().slice(0, 7)).slice(0, 4),
  );
  const [year, setYear] = useState(fallbackYear);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);
  const shown = value
    ? `${monthName(value, i18n.language, "long")} ${value.slice(0, 4)}`
    : t("noEndMonth");
  return (
    <div className="popover-anchor" ref={root}>
      <button
        type="button"
        className="capsule-button"
        aria-label={`${label}: ${shown}`}
        aria-expanded={open}
        {...(id ? { id } : {})}
        onClick={() => {
          setYear(fallbackYear);
          setOpen((v) => !v);
        }}
      >
        {shown}
      </button>
      {open ? (
        <div
          className="menu glass is-end"
          style={{ top: "calc(100% + 8px)", padding: 16, minWidth: 280 }}
          role="dialog"
          aria-label={label}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 12,
            }}
          >
            <span className="t-headline">{year}</span>
            <span style={{ display: "flex", gap: 4 }} className="is-action">
              <button
                type="button"
                className="icon-button"
                aria-label={t("previousPeriod")}
                onClick={() => setYear((y) => y - 1)}
                style={{ color: "var(--action-text)" }}
              >
                <Icon name="chevronLeft" size={20} weight={2.4} />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={t("nextPeriod")}
                onClick={() => setYear((y) => y + 1)}
                style={{ color: "var(--action-text)" }}
              >
                <Icon name="chevronRight" size={20} weight={2.4} />
              </button>
            </span>
          </div>
          <div className="picker-grid">
            {Array.from({ length: 12 }, (_, index) => {
              const key = `${year}-${String(index + 1).padStart(2, "0")}`;
              return (
                <button
                  type="button"
                  key={key}
                  aria-pressed={key === value}
                  aria-label={`${monthName(key, i18n.language, "long")} ${year}`}
                  {...(id ? { id: `${id}-${key}` } : {})}
                  onClick={() => {
                    onChange(key);
                    setOpen(false);
                  }}
                >
                  {monthName(key, i18n.language)}
                </button>
              );
            })}
          </div>
          {optional ? (
            <button
              type="button"
              className="button is-plain is-wide"
              style={{ marginTop: 8 }}
              {...(id ? { id: `${id}-clear` } : {})}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              {t("noEndMonth")}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The ten category colours. The chosen one gets a ring. */
export function ColorField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (hex: string) => void;
  label: string;
}) {
  const { t } = useTranslation();
  const chosen: CategoryColor = nearestCategoryColor(value);
  return (
    <div className="swatches" role="radiogroup" aria-label={label}>
      {categoryPalette.map((entry) => (
        <button
          type="button"
          key={entry.name}
          role="radio"
          id={`category-color-${entry.name}`}
          aria-checked={entry.name === chosen}
          aria-label={t(`colors.${entry.name}`)}
          className="swatch"
          style={{ background: `var(--cat-${entry.name})` }}
          onClick={() => onChange(paletteHex(entry.name))}
        />
      ))}
    </div>
  );
}

/** Category symbols. The chosen one shows in the chosen colour. */
export function SymbolField({
  value,
  color,
  onChange,
  label,
}: {
  value: string;
  color: CategoryColor;
  onChange: (symbol: string) => void;
  label: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="symbols" role="radiogroup" aria-label={label}>
      {categorySymbols.map((name) => {
        const on = name === value;
        return (
          <button
            type="button"
            key={name}
            role="radio"
            id={`category-symbol-${name}`}
            aria-checked={on}
            aria-label={t(`icons.${name}`)}
            style={
              on
                ? {
                    background: `var(--cat-${color})`,
                    color: color === "yellow" ? "#3a2e00" : "#ffffff",
                  }
                : {}
            }
            onClick={() => onChange(name)}
          >
            <Icon name={name} size={22} />
          </button>
        );
      })}
    </div>
  );
}

export function Field<T extends FieldValues>({
  name,
  label,
  control,
  type = "text",
  options,
  required = false,
  help,
  id,
  placeholder,
  validate,
}: {
  name: Path<T>;
  label: string;
  control: Control<T>;
  type?:
    | "text"
    | "decimal"
    | "number"
    | "checkbox"
    | "date"
    | "month"
    | "email";
  options?: (Option | OptionGroup)[];
  required?: boolean;
  help?: string;
  id?: string;
  placeholder?: string;
  validate?: (value: string) => string | true;
}) {
  const { t } = useTranslation();
  const fieldId = id ?? name;
  const rules: RegisterOptions<T, Path<T>> = {
    required: required ? t("required") : false,
    ...(validate
      ? {
          validate: (value: unknown) =>
            validate(typeof value === "string" ? value : ""),
        }
      : type === "decimal"
        ? {
            validate: (value: unknown) =>
              !value ||
              (typeof value === "string" &&
                /^\d+(\.\d+)?$/.test(normalizeAmount(value))) ||
              t("errors.INVALID_AMOUNT"),
          }
        : {}),
  };
  return (
    <Controller
      name={name}
      control={control}
      rules={rules}
      render={({ field, fieldState }) => {
        const error = fieldState.error?.message;
        const text = t(label);
        if (type === "checkbox")
          return (
            <FieldRow label={text} help={help}>
              <Switch
                id={fieldId}
                label={text}
                checked={Boolean(field.value)}
                onChange={field.onChange}
              />
            </FieldRow>
          );
        if (options)
          return (
            <FieldRow label={text} error={error} help={help}>
              <Select
                id={fieldId}
                label={text}
                value={String(field.value ?? "")}
                onChange={field.onChange}
                onBlur={field.onBlur}
                options={options}
                placeholder={t("selectCategory")}
              />
            </FieldRow>
          );
        if (type === "month")
          return (
            <FieldRow label={text} error={error} help={help}>
              <MonthField
                id={fieldId}
                label={text}
                value={String(field.value ?? "")}
                onChange={field.onChange}
                optional={!required}
              />
            </FieldRow>
          );
        if (type === "number")
          return (
            <FieldRow label={text} htmlFor={fieldId} error={error} help={help}>
              <span className="row-value" style={{ color: "var(--label)" }}>
                {String(field.value)}
              </span>
              <Stepper
                id={fieldId}
                label={text}
                value={Number(field.value) || 0}
                min={0}
                max={999}
                onChange={(value) => field.onChange(String(value))}
              />
            </FieldRow>
          );
        if (type === "date")
          return (
            <FieldRow label={text} htmlFor={fieldId} error={error} help={help}>
              <input
                {...field}
                id={fieldId}
                type="date"
                className="capsule-input"
                aria-invalid={Boolean(error)}
              />
            </FieldRow>
          );
        return (
          <FieldRow label={text} htmlFor={fieldId} error={error} help={help}>
            <input
              {...field}
              value={String(field.value ?? "")}
              id={fieldId}
              className={`row-input ${error ? "is-invalid" : ""}`}
              type={type === "email" ? "email" : "text"}
              inputMode={
                type === "decimal"
                  ? "decimal"
                  : type === "email"
                    ? "email"
                    : undefined
              }
              placeholder={
                placeholder ??
                (type === "decimal" ? "0,00" : required ? "" : t("optional"))
              }
              aria-invalid={Boolean(error)}
              autoComplete="off"
            />
          </FieldRow>
        );
      }}
    />
  );
}

export const currencies = Intl.supportedValuesOf("currency").map((value) => ({
  value,
  label: value,
}));

/** The category tile for a picker option. */
export function categoryLeading(
  category: Parameters<typeof CategoryTile>[0]["category"],
) {
  return <CategoryTile category={category} size={24} />;
}

export { shiftPeriod };
