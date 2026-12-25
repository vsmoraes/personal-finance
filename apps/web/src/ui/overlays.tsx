import {
  createContext,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";

import { Button, IconButton } from "./components.tsx";
import { Icon, type SymbolName } from "./icons.tsx";

const focusable =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps focus inside an open layer, closes it with Escape, and gives focus back after. */
function useModalLayer(open: boolean, onClose: () => void) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = panel.current;
    const first =
      node?.querySelector<HTMLElement>("[data-autofocus]") ??
      node?.querySelector<HTMLElement>(focusable);
    first?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close.current();
      } else if (event.key === "Tab" && node) {
        const items = [...node.querySelectorAll<HTMLElement>(focusable)];
        const head = items[0];
        const tail = items.at(-1);
        if (!head || !tail) return;
        if (event.shiftKey && document.activeElement === head) {
          event.preventDefault();
          tail.focus();
        } else if (!event.shiftKey && document.activeElement === tail) {
          event.preventDefault();
          head.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.({ preventScroll: true });
    };
  }, [open]);
  return panel;
}

export type SheetConfirm = {
  label: string;
  id?: string;
  /** Submits this form instead of calling onClick. */
  form?: string;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
};

/**
 * Adding and editing happen in sheets that rise from the bottom (a centred
 * panel on wide screens). Close on the left, title in the middle, confirm on
 * the right, green only once the form can be saved.
 */
export function Sheet({
  open,
  onClose,
  title,
  context,
  confirm,
  closeId,
  closeLabel,
  id,
  header,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** A small line under the title, such as which account this goes into. */
  context?: ReactNode;
  /** Replaces the centred title; the title is still the dialog's name. */
  header?: ReactNode;
  confirm?: SheetConfirm;
  closeId?: string;
  closeLabel: string;
  id?: string;
  children: ReactNode;
}) {
  const panel = useModalLayer(open, onClose);
  const titleId = useId();
  if (!open) return null;
  return createPortal(
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        {...(id ? { id } : {})}
      >
        <div className="sheet-grabber" aria-hidden />
        <div className={`sheet-header ${header ? "is-custom" : ""}`}>
          {header ? (
            <button
              type="button"
              className="sheet-cancel"
              onClick={onClose}
              {...(closeId ? { id: closeId } : {})}
            >
              {closeLabel}
            </button>
          ) : (
            <IconButton
              icon="close"
              label={closeLabel}
              weight={2.2}
              onClick={onClose}
              {...(closeId ? { id: closeId } : {})}
            />
          )}
          {header ? (
            <div className="sheet-header-center">
              <h2 id={titleId} className="visually-hidden">
                {title}
              </h2>
              {header}
            </div>
          ) : (
            <h2 id={titleId}>
              {title}
              {context ? (
                <span className="sheet-account">{context}</span>
              ) : null}
            </h2>
          )}
          {confirm ? (
            confirm.loading ? (
              <span className="icon-button is-accent" aria-busy="true">
                <span className="spinner" aria-hidden />
              </span>
            ) : (
              <IconButton
                icon="check"
                label={confirm.label}
                variant="accent"
                type={confirm.form ? "submit" : "button"}
                disabled={Boolean(confirm.disabled)}
                {...(confirm.form ? { form: confirm.form } : {})}
                {...(confirm.id ? { id: confirm.id } : {})}
                {...(confirm.onClick ? { onClick: confirm.onClick } : {})}
              />
            )
          ) : (
            <span />
          )}
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Confirms before anything is lost. Names exactly what will happen. */
export function Alert({
  open,
  title,
  message,
  confirmLabel,
  confirmId,
  cancelLabel,
  destructive = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message?: ReactNode;
  confirmLabel: string;
  confirmId?: string;
  cancelLabel: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const panel = useModalLayer(open, onCancel);
  const titleId = useId();
  const messageId = useId();
  if (!open) return null;
  return createPortal(
    <div className="overlay alert-overlay">
      <div
        ref={panel}
        className="alert"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        {...(message ? { "aria-describedby": messageId } : {})}
      >
        <h2 id={titleId} className="t-headline">
          {title}
        </h2>
        {message ? (
          <p
            id={messageId}
            className="t-footnote secondary"
            style={{ marginTop: 6 }}
          >
            {message}
          </p>
        ) : null}
        <div className="alert-actions">
          <Button variant="gray" onClick={onCancel} data-autofocus>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? "danger" : "filled"}
            loading={busy}
            onClick={onConfirm}
            {...(confirmId ? { id: confirmId } : {})}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export type MenuEntry =
  | { kind: "heading"; label: string }
  | { kind: "separator" }
  | {
      kind?: "item";
      id?: string;
      label: string;
      icon?: SymbolName;
      leading?: ReactNode;
      /** Shows a check and makes the item a single choice. */
      checked?: boolean;
      destructive?: boolean;
      detail?: string;
      onSelect?: () => void;
      to?: string;
      href?: string;
    };

/** A glass menu that opens next to the button that was tapped. */
export function Menu({
  label,
  trigger,
  entries,
  align = "end",
  id,
}: {
  label: string;
  trigger: (props: {
    "aria-haspopup": "menu";
    "aria-expanded": boolean;
    "aria-controls": string;
    onClick: () => void;
  }) => ReactNode;
  entries: MenuEntry[];
  align?: "start" | "end";
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    root.current
      ?.querySelector<HTMLElement>('[role^="menuitem"]')
      ?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const items = [
      ...(root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ??
        []),
    ];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next =
      items[
        (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
          items.length
      ];
    next?.focus();
  };
  return (
    <div className="popover-anchor" ref={root} {...(id ? { id } : {})}>
      {trigger({
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "aria-controls": menuId,
        onClick: () => setOpen((value) => !value),
      })}
      {open ? (
        <div
          id={menuId}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          className={`menu glass is-${align}`}
          style={{ top: "calc(100% + 8px)" }}
          onKeyDown={move}
        >
          {entries.map((entry, index) => {
            if (entry.kind === "heading")
              return (
                <div className="menu-heading" key={index} role="presentation">
                  {entry.label}
                </div>
              );
            if (entry.kind === "separator")
              return (
                <div className="menu-separator" key={index} role="separator" />
              );
            const choice = entry.checked !== undefined;
            const body = (
              <>
                {choice ? (
                  <span className="menu-check">
                    {entry.checked ? (
                      <Icon name="check" size={18} weight={2.4} />
                    ) : null}
                  </span>
                ) : null}
                {entry.leading}
                <span className="grow">{entry.label}</span>
                {entry.detail ? (
                  <span className="t-subhead secondary">{entry.detail}</span>
                ) : null}
                {entry.icon ? <Icon name={entry.icon} size={20} /> : null}
              </>
            );
            const key = entry.id ?? `${entry.label}-${index}`;
            const common = {
              ...(entry.id ? { id: entry.id } : {}),
              role: choice ? "menuitemradio" : "menuitem",
              ...(choice ? { "aria-checked": Boolean(entry.checked) } : {}),
              className: `menu-item ${entry.destructive ? "is-destructive" : ""}`,
              tabIndex: -1,
              onClick: () => {
                setOpen(false);
                entry.onSelect?.();
              },
            };
            if (entry.to)
              return (
                <Link key={key} {...common} to={entry.to}>
                  {body}
                </Link>
              );
            if (entry.href)
              return (
                <a key={key} {...common} href={entry.href}>
                  {body}
                </a>
              );
            return (
              <button key={key} {...common} type="button">
                {body}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

type Toast = {
  id: number;
  message: string;
  tone: "done" | "problem";
  action?: { label: string; run: () => void };
};
type ToastApi = {
  show: (
    message: string,
    options?: {
      tone?: "done" | "problem";
      action?: { label: string; run: () => void };
    },
  ) => void;
};
const ToastContext = createContext<ToastApi>({ show: () => undefined });

/** Small glass messages above the tab bar that slip away after a moment. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);
  const show = useCallback<ToastApi["show"]>((message, options) => {
    counter.current += 1;
    const id = counter.current;
    setToasts((old) => [
      ...old.slice(-2),
      {
        id,
        message,
        tone: options?.tone ?? "done",
        ...(options?.action ? { action: options.action } : {}),
      },
    ]);
    setTimeout(
      () => setToasts((old) => old.filter((toast) => toast.id !== id)),
      options?.action ? 5000 : 2400,
    );
  }, []);
  const api = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-area" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div className="toast glass" key={toast.id}>
            <Icon
              name={toast.tone === "done" ? "check" : "warning"}
              size={20}
              weight={2.4}
              className={toast.tone === "problem" ? "is-alert" : ""}
            />
            <span>{toast.message}</span>
            {toast.action ? (
              <Button
                variant="plain"
                size="small"
                onClick={() => {
                  toast.action?.run();
                  setToasts((old) => old.filter((t) => t.id !== toast.id));
                }}
              >
                {toast.action.label}
              </Button>
            ) : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
