import dayjs from "dayjs";
import { type ReactNode } from "react";
import {
  type Control,
  Controller,
  type FieldValues,
  type Path,
  type RegisterOptions,
} from "react-hook-form";
import { useTranslation } from "react-i18next";

import { categoryIcons } from "./category-icons.tsx";
import {
  Button,
  ColorPicker,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Select,
  Switch,
} from "./design-system.tsx";

/** Date picker display pattern for the "Date format" setting; stored values stay ISO. */
export function pickerFormat(dateFormat: string | undefined) {
  return dateFormat === "dd/MM/yyyy"
    ? "DD/MM/YYYY"
    : dateFormat === "MM/dd/yyyy"
      ? "MM/DD/YYYY"
      : "YYYY-MM-DD";
}

export type Option = { value: string; label: string; icon?: ReactNode };
export type OptionGroup = { label: string; options: Option[] };

/** Sticky sheet footer: an optional destructive action on the left, Cancel and the primary action on the right. */
export function FormActions({
  submitLabel,
  submitId,
  submitting = false,
  submitDisabled = false,
  onCancel,
  onDelete,
  deleteId = "entry-delete-button",
  deleteLabel,
}: {
  submitLabel: string;
  submitId?: string;
  submitting?: boolean;
  submitDisabled?: boolean;
  onCancel?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
  deleteId?: string;
  deleteLabel?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="finance-form-actions">
      {onDelete && (
        <Button
          id={deleteId}
          htmlType="button"
          danger
          className="finance-danger-button"
          onClick={onDelete}
        >
          {deleteLabel ?? t("delete")}
        </Button>
      )}
      <span className="finance-form-actions-spacer" />
      {onCancel && (
        <Button htmlType="button" onClick={onCancel}>
          {t("cancel")}
        </Button>
      )}
      <Button
        id={submitId}
        type="primary"
        htmlType="submit"
        loading={submitting}
        disabled={submitDisabled}
      >
        {submitLabel}
      </Button>
    </div>
  );
}

/** Keep React Hook Form as the state owner; Ant Design owns presentation. */
export function FormFields({ children }: { children: ReactNode }) {
  return (
    <div className="finance-form-surface finance-form-fields">{children}</div>
  );
}

export function FormField({
  label,
  help,
  required = false,
  children,
}: {
  label?: string;
  help?: string;
  required?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Form.Item
      className="finance-form-field"
      {...(label ? { label: t(label), htmlFor: label, required } : {})}
      {...(help ? { extra: help } : {})}
    >
      {children}
    </Form.Item>
  );
}

export function Field<T extends FieldValues>({
  name,
  label,
  control,
  type = "text",
  options,
  required = false,
  presentation = "field",
  help,
  className = "",
  dateFormat,
}: {
  name: Path<T>;
  label: string;
  control: Control<T>;
  type?: string;
  options?: (Option | OptionGroup)[];
  required?: boolean;
  help?: string;
  className?: string;
  /** The "Date format" setting, used to display date fields. */
  dateFormat?: string | undefined;
  /** Use when an enclosing preference row already owns the label and help text. */
  presentation?: "field" | "control";
}) {
  const { t } = useTranslation();
  const rules: RegisterOptions<T, Path<T>> = {
    required: required ? t("required") : false,
  };
  return (
    <Controller
      name={name}
      control={control}
      rules={rules}
      render={({ field, fieldState }) => (
        <Form.Item
          className={`finance-form-field ${type === "checkbox" ? "finance-toggle-field" : ""} ${presentation === "control" ? "finance-form-control" : ""} ${className}`}
          {...(presentation === "control"
            ? {}
            : { label: t(label), htmlFor: name, required })}
          validateStatus={fieldState.error ? "error" : ""}
          help={fieldState.error?.message}
          {...(help ? { extra: help } : {})}
        >
          {type === "checkbox" ? (
            <Switch
              id={name}
              checked={Boolean(field.value)}
              onChange={field.onChange}
            />
          ) : type === "icon" ? (
            <Select
              {...field}
              id={name}
              aria-label={t(label)}
              options={categoryIcons.map((icon) => ({
                value: icon.value,
                label: t(icon.label),
                icon: icon.icon,
              }))}
              optionRender={(option) => (
                <>
                  {option.data.icon} {option.label}
                </>
              )}
            />
          ) : options ? (
            <Select
              {...field}
              id={name}
              aria-label={t(label)}
              options={options}
              showSearch
              optionFilterProp="label"
              optionRender={(option) =>
                "icon" in option.data && option.data.icon ? (
                  <span className="finance-option-with-icon">
                    {option.data.icon} {option.label}
                  </span>
                ) : (
                  option.label
                )
              }
              labelRender={(selected) => {
                const match = options
                  .flatMap((item) =>
                    "options" in item ? item.options : [item],
                  )
                  .find((item) => item.value === selected.value);
                return match?.icon ? (
                  <span className="finance-option-with-icon">
                    {match.icon} {match.label}
                  </span>
                ) : (
                  selected.label
                );
              }}
            />
          ) : type === "date" || type === "month" ? (
            <DatePicker
              id={name}
              aria-label={t(label)}
              picker={type === "month" ? "month" : "date"}
              format={type === "month" ? "YYYY-MM" : pickerFormat(dateFormat)}
              style={{ width: "100%" }}
              value={field.value ? dayjs(String(field.value)) : null}
              onChange={(value) =>
                field.onChange(
                  value
                    ? value.format(type === "month" ? "YYYY-MM" : "YYYY-MM-DD")
                    : "",
                )
              }
              onBlur={field.onBlur}
            />
          ) : type === "color" ? (
            <ColorPicker
              value={String(field.value)}
              onChange={(value) => field.onChange(value.toHexString())}
              showText
            />
          ) : type === "number" ? (
            <InputNumber
              id={name}
              aria-label={t(label)}
              stringMode
              value={String(field.value)}
              onChange={(value) => field.onChange(value ?? "")}
              onBlur={field.onBlur}
              style={{ width: "100%" }}
            />
          ) : (
            <Input
              {...field}
              id={name}
              type="text"
              inputMode={type === "decimal" ? "decimal" : undefined}
              placeholder={
                type === "decimal"
                  ? "0.00"
                  : required
                    ? undefined
                    : t("optional")
              }
              aria-invalid={Boolean(fieldState.error)}
              autoComplete="off"
            />
          )}
        </Form.Item>
      )}
    />
  );
}
export const currencies = Intl.supportedValuesOf("currency").map((value) => ({
  value,
  label: value,
}));
