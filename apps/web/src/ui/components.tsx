import {
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  useId,
} from "react";
import { Link } from "react-router";

import { Icon, type SymbolName } from "./icons.tsx";

export type ButtonVariant =
  | "filled"
  | "tinted"
  | "gray"
  | "plain"
  | "danger"
  | "danger-plain";

type ButtonLook = {
  variant?: ButtonVariant;
  size?: "large" | "medium" | "small";
  wide?: boolean;
  loading?: boolean;
  icon?: SymbolName;
};

function buttonClass({
  variant = "gray",
  size = "medium",
  wide = false,
}: {
  variant?: ButtonLook["variant"] | undefined;
  size?: ButtonLook["size"] | undefined;
  wide?: boolean | undefined;
}) {
  return [
    "button",
    `is-${variant}`,
    size === "medium" ? "" : `is-${size}`,
    wide ? "is-wide" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Six kinds, loudest to quietest. A screen has at most one filled button. */
export function Button({
  variant,
  size,
  wide,
  loading = false,
  icon,
  children,
  className = "",
  type = "button",
  disabled,
  ...props
}: ButtonLook & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      type={type}
      disabled={Boolean(disabled) || loading}
      aria-busy={loading || undefined}
      className={`${buttonClass({ variant, size, wide })} ${className}`}
    >
      {loading ? (
        <span className="spinner" aria-hidden />
      ) : icon ? (
        <Icon name={icon} size={size === "small" ? 18 : 20} weight={2.2} />
      ) : null}
      {children}
    </button>
  );
}

/** A button that goes somewhere: an in-app route or a download. */
export function ButtonLink({
  to,
  href,
  variant,
  size,
  wide,
  icon,
  children,
  className = "",
  ...props
}: ButtonLook & {
  to?: string;
  href?: string;
  children: ReactNode;
} & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const content = (
    <>
      {icon ? <Icon name={icon} size={20} weight={2.2} /> : null}
      {children}
    </>
  );
  const classes = `${buttonClass({ variant, size, wide })} ${className}`;
  return to ? (
    <Link {...props} to={to} className={classes}>
      {content}
    </Link>
  ) : (
    <a {...props} href={href} className={classes}>
      {content}
    </a>
  );
}

/** A round button for one symbol. Glass in bars; the accent only for add and confirm. */
export function IconButton({
  icon,
  label,
  variant = "glass",
  big = false,
  className = "",
  type = "button",
  weight,
  ...props
}: {
  icon: SymbolName;
  label: string;
  variant?: "glass" | "accent" | "plain";
  big?: boolean;
  weight?: number;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      type={type}
      aria-label={label}
      title={label}
      className={`icon-button ${variant === "glass" ? "glass" : variant === "accent" ? "is-accent" : ""} ${big ? "is-big" : ""} ${className}`}
    >
      <Icon
        name={icon}
        size={big ? 26 : 22}
        weight={weight ?? (variant === "accent" ? 2.5 : 2)}
      />
    </button>
  );
}

/**
 * Every screen opens with a title. The five main screens put it in the hero:
 * a deep header with the screen's headline figure or chart, which the first
 * card can overlap. Other screens use a plain title on the page.
 */
export function Page({
  id,
  title,
  subtitle,
  titleControl,
  toolbar,
  back,
  hero,
  heroBackdrop,
  waves,
  overlap = false,
  wide = false,
  children,
}: {
  id?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Replaces the plain title, for a title that opens a menu. */
  titleControl?: ReactNode;
  toolbar?: ReactNode;
  back?: { to: string; label: string };
  /** Shows the deep header; anything given is drawn inside it. */
  hero?: ReactNode;
  /** Drawn behind the hero's content, such as each account's colours. */
  heroBackdrop?: ReactNode;
  /** Ends the hero in moving waves instead of rounded corners. */
  waves?: ReactNode;
  /** The first card sits over the bottom of the hero. */
  overlap?: boolean;
  /** Lets cards sit side by side on wide screens. */
  wide?: boolean;
  children: ReactNode;
}) {
  const isHero = hero !== undefined;
  return (
    <div
      className={`page ${isHero ? "has-hero" : ""} ${wide ? "is-wide" : ""}`}
      {...(id ? { id } : {})}
    >
      <header
        className={`page-header ${isHero ? "is-hero" : ""} ${waves ? "has-waves" : ""}`}
      >
        {heroBackdrop}
        <div className="page-header-top">
          {back ? (
            <Link
              to={back.to}
              className="icon-button glass page-back"
              aria-label={back.label}
              title={back.label}
            >
              <Icon name="chevronLeft" weight={2.2} />
            </Link>
          ) : null}
          <div className="page-header-text">
            {titleControl ?? <h1 className="t-large-title">{title}</h1>}
            {subtitle ? (
              <div className="t-subhead page-subtitle">{subtitle}</div>
            ) : null}
          </div>
          {toolbar ? <div className="page-toolbar">{toolbar}</div> : null}
        </div>
        {isHero && hero !== true && hero !== null ? (
          <div className="hero-body">{hero}</div>
        ) : null}
        {waves}
      </header>
      <div className={`page-stack ${overlap ? "is-overlap" : ""}`}>
        {children}
      </div>
    </div>
  );
}

/** A titled group: a header 10 above its card, an optional footnote below. */
export function Section({
  id,
  title,
  headline = false,
  trailing,
  footer,
  footerTone,
  children,
}: {
  id?: string;
  title?: ReactNode;
  /** Smaller Headline-style title, as used for days in Transactions. */
  headline?: boolean;
  trailing?: ReactNode;
  footer?: ReactNode;
  footerTone?: "alert";
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section
      className="section"
      {...(id ? { id } : {})}
      {...(title ? { "aria-labelledby": headingId } : {})}
    >
      {title || trailing ? (
        <div className="section-header">
          {title ? (
            <h2 id={headingId} className={headline ? "t-headline" : "t-title2"}>
              {title}
            </h2>
          ) : (
            <span />
          )}
          {trailing}
        </div>
      ) : null}
      {children}
      {footer ? (
        <p
          className={`section-footer ${footerTone === "alert" ? "is-alert" : ""}`}
        >
          {footer}
        </p>
      ) : null}
    </section>
  );
}

export function List({
  id,
  tiles = false,
  children,
  label,
}: {
  id?: string;
  /** Rows lead with a tile, so hairlines start where the text starts. */
  tiles?: boolean;
  children: ReactNode;
  label?: string;
}) {
  return (
    <div
      className={`list ${tiles ? "with-tiles" : ""}`}
      {...(id ? { id } : {})}
      {...(label ? { role: "group", "aria-label": label } : {})}
    >
      {children}
    </div>
  );
}

type RowContent = {
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  value?: ReactNode;
  trailing?: ReactNode;
  chevron?: boolean;
  tone?: "destructive" | "link";
  wrap?: boolean;
  below?: ReactNode;
  className?: string;
};

function RowInner({
  leading,
  title,
  subtitle,
  value,
  trailing,
  chevron,
  below,
}: RowContent) {
  return (
    <>
      {leading}
      <span className="row-main">
        <span className="row-title">{title}</span>
        {subtitle ? <span className="row-subtitle">{subtitle}</span> : null}
      </span>
      {value !== undefined ? <span className="row-value">{value}</span> : null}
      {trailing}
      {chevron ? (
        <Icon name="chevronRight" size={16} weight={2.6} className="chevron" />
      ) : null}
      {below}
    </>
  );
}

/** One line in a list. Tappable rows are buttons or links, never bare divs. */
export function Row({
  id,
  onClick,
  to,
  href,
  ...content
}: RowContent & {
  id?: string;
  onClick?: () => void;
  to?: string;
  href?: string;
}) {
  const classes = [
    "row",
    content.tone === "destructive" ? "is-destructive" : "",
    content.tone === "link" ? "is-link" : "",
    content.wrap ? "is-wrap" : "",
    content.className ?? "",
  ].join(" ");
  const idProp = id ? { id } : {};
  if (to)
    return (
      <Link {...idProp} to={to} className={classes}>
        <RowInner {...content} />
      </Link>
    );
  if (href)
    return (
      <a {...idProp} href={href} className={classes}>
        <RowInner {...content} />
      </a>
    );
  if (onClick)
    return (
      <button {...idProp} type="button" className={classes} onClick={onClick}>
        <RowInner {...content} />
      </button>
    );
  return (
    <div {...idProp} className={classes}>
      <RowInner {...content} />
    </div>
  );
}

export function Card({
  id,
  children,
  className = "",
  style,
}: {
  id?: string;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <section
      className={`card ${className}`}
      {...(id ? { id } : {})}
      {...(style ? { style } : {})}
    >
      {children}
    </section>
  );
}

/** Two or three choices that change what a screen shows. */
export function Segmented<T extends string | number>({
  id,
  label,
  options,
  value,
  onChange,
  style,
}: {
  id?: string;
  label: string;
  options: { value: T; label: string; id?: string }[];
  value: T;
  onChange: (value: T) => void;
  style?: CSSProperties;
}) {
  return (
    <div
      className="segmented"
      role="radiogroup"
      aria-label={label}
      {...(id ? { id } : {})}
      {...(style ? { style } : {})}
    >
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          {...(option.id ? { id: option.id } : {})}
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Turns something on or off right away. The accent colour when on. */
export function Switch({
  id,
  label,
  checked,
  onChange,
  disabled = false,
}: {
  id?: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      {...(id ? { id } : {})}
      onClick={() => onChange(!checked)}
    />
  );
}

export function Stepper({
  label,
  value,
  min = 1,
  max = 120,
  onChange,
  id,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
  id?: string;
}) {
  return (
    <div
      className="stepper"
      role="group"
      aria-label={label}
      {...(id ? { id } : {})}
    >
      <button
        type="button"
        aria-label={`${label} −`}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Icon name="minus" size={16} weight={2.4} />
      </button>
      <span />
      <button
        type="button"
        aria-label={`${label} +`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Icon name="plus" size={16} weight={2.4} />
      </button>
    </div>
  );
}

export type Option = { value: string; label: string; leading?: ReactNode };
export type OptionGroup = { label: string; options: Option[] };

/**
 * Picks from a list. The device's own picker opens on tap, so it works with
 * touch, keyboard and screen readers; the row shows the choice.
 */
export function Select({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  onBlur,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: (Option | OptionGroup)[];
  placeholder?: string;
  onBlur?: () => void;
}) {
  const flat = options.flatMap((item) =>
    "options" in item ? item.options : [item],
  );
  const selected = flat.find((option) => option.value === value);
  return (
    <span className="select-wrap">
      {selected?.leading}
      <span className="select-label">
        {selected?.label ?? placeholder ?? ""}
      </span>
      <Icon name="chevronUpDown" size={14} weight={2.4} />
      <select
        {...(id ? { id } : {})}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...(onBlur ? { onBlur } : {})}
      >
        {placeholder && !selected ? (
          <option value={value}>{placeholder}</option>
        ) : null}
        {options.map((item) =>
          "options" in item ? (
            <optgroup key={item.label} label={item.label}>
              {item.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          ) : (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ),
        )}
      </select>
    </span>
  );
}

export function SearchField({
  id,
  label,
  placeholder,
  value,
  onChange,
}: {
  id?: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="field" role="search">
      <Icon name="search" size={18} />
      <input
        {...(id ? { id } : {})}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
      {value ? (
        <button
          type="button"
          className="clear"
          aria-label={`${label}: ×`}
          onClick={() => onChange("")}
        >
          <Icon name="clear" size={18} />
        </button>
      ) : null}
    </div>
  );
}

/**
 * One bar per budget. It fills with the category colour; anything past the
 * limit continues in red after a small gap.
 */
export function ProgressBar({
  used,
  limit,
  color,
  thick = false,
  label,
}: {
  used: number;
  limit: number;
  color: string;
  thick?: boolean;
  label?: string;
}) {
  const over = limit > 0 && used > limit;
  const cut =
    limit <= 0
      ? used > 0
        ? 100
        : 0
      : over
        ? (limit / used) * 100
        : (used / limit) * 100;
  return (
    <span
      className={`progress ${thick ? "is-thick" : ""}`}
      {...(label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true })}
    >
      <span
        style={{
          left: 0,
          width: `${over ? cut - 0.8 : Math.min(100, cut)}%`,
          background: color,
        }}
      />
      {over ? (
        <span
          style={{
            left: `${cut + 0.8}%`,
            width: `${99.2 - cut}%`,
            background: "var(--alert)",
          }}
        />
      ) : null}
    </span>
  );
}

export function EmptyState({
  symbol = "tray",
  title,
  description,
  children,
}: {
  symbol?: SymbolName;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty" role="status">
      <span className="empty-symbol">
        <Icon name={symbol} size={30} weight={1.8} />
      </span>
      <h3 className="t-title3">{title}</h3>
      {description ? <p>{description}</p> : null}
      {children ? <div className="empty-actions">{children}</div> : null}
    </div>
  );
}

/**
 * Skeletons stand in for content while it loads, in the content's own
 * shape, so nothing jumps when it arrives. They shimmer gently unless
 * reduced motion is on, and are announced once as loading.
 */
export function Skeleton({
  width,
  height = 14,
  radius,
  style,
}: {
  width?: number | string;
  height?: number | string;
  radius?: number;
  style?: CSSProperties;
}) {
  return (
    <span
      className="skeleton"
      aria-hidden
      style={{
        width: width ?? "100%",
        height,
        ...(radius !== undefined ? { borderRadius: radius } : {}),
        ...style,
      }}
    />
  );
}

/** Wraps skeletons so assistive tech hears "Loading" once, not every block. */
export function SkeletonGroup({
  label = "Loading",
  children,
  className,
  style,
  id,
}: {
  label?: string;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  id?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={`skeleton-group ${className ?? ""}`}
      style={style}
      {...(id ? { id } : {})}
    >
      {children}
    </div>
  );
}

/** Loading a list: the rows' shapes, no spinner. */
export function SkeletonList({
  rows = 3,
  tiles = true,
  bars = false,
  heading = false,
  label,
}: {
  rows?: number;
  /** Rows start with a category tile. */
  tiles?: boolean;
  /** Rows carry a progress bar, as budget rows do. */
  bars?: boolean;
  /** A day or section heading above the list. */
  heading?: boolean;
  label?: string;
}) {
  // Fixed widths that vary row to row, so the list reads as text, not stripes.
  const widths = [132, 96, 154, 110, 140, 88, 124];
  return (
    <SkeletonGroup {...(label ? { label } : {})}>
      {heading ? (
        <Skeleton width={120} height={13} style={{ margin: "4px 16px 10px" }} />
      ) : null}
      <div className={`list ${tiles ? "with-tiles" : ""}`}>
        {Array.from({ length: rows }, (_, index) => (
          <div
            className={`row ${bars ? "is-wrap" : ""}`}
            key={index}
            style={{ minHeight: tiles ? 62 : 48 }}
          >
            {tiles ? <Skeleton width={30} height={30} radius={8} /> : null}
            <span className="row-main">
              <Skeleton
                width={widths[index % widths.length] ?? 120}
                height={15}
              />
              <Skeleton
                width={(widths[(index + 3) % widths.length] ?? 90) * 0.6}
                height={12}
                style={{ marginTop: 8 }}
              />
            </span>
            <Skeleton width={58 + (index % 3) * 10} height={15} />
            {bars ? (
              <span className="row-full">
                <Skeleton height={6} radius={3} />
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </SkeletonGroup>
  );
}

/** Loading a hero card: a label, a large amount, a line, and a chart. */
export function SkeletonHero({
  chart = true,
  label,
}: {
  chart?: boolean;
  label?: string;
}) {
  return (
    <SkeletonGroup {...(label ? { label } : {})}>
      <div className="card">
        <Skeleton width={96} height={15} />
        <Skeleton
          width={210}
          height={48}
          radius={10}
          style={{ marginTop: 12 }}
        />
        <Skeleton width={240} height={13} style={{ marginTop: 12 }} />
        {chart ? <SkeletonChartArea /> : null}
      </div>
    </SkeletonGroup>
  );
}

/** Loading a chart card: gridlines and a soft shape where the data goes. */
export function SkeletonChart({
  height = 150,
  label,
}: {
  height?: number;
  label?: string;
}) {
  return (
    <SkeletonGroup {...(label ? { label } : {})}>
      <div className="card">
        <Skeleton width={150} height={15} />
        <SkeletonChartArea height={height} />
      </div>
    </SkeletonGroup>
  );
}

function SkeletonChartArea({ height = 130 }: { height?: number }) {
  return (
    <div
      className="skeleton-chart"
      style={{ height, marginTop: 18 }}
      aria-hidden
    >
      {[0, 1, 2].map((line) => (
        <span key={line} style={{ top: `${line * 50}%` }} />
      ))}
      <Skeleton
        height="62%"
        radius={10}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
      />
    </div>
  );
}

/** Loading a pair of figures side by side. */
export function SkeletonFigures({ count = 2 }: { count?: number }) {
  return (
    <SkeletonGroup>
      <div className="card">
        <div className="figure-grid">
          {Array.from({ length: count }, (_, index) => (
            <div className="figure" key={index}>
              <Skeleton width={70} height={13} />
              <Skeleton
                width={110}
                height={24}
                radius={8}
                style={{ marginTop: 8 }}
              />
            </div>
          ))}
        </div>
      </div>
    </SkeletonGroup>
  );
}

/** A whole screen while the app first starts: title, hero and a list. */
export function SkeletonScreen({ label }: { label?: string }) {
  return (
    <main className="page">
      <SkeletonGroup {...(label ? { label } : {})}>
        <div className="page-header" aria-hidden>
          <Skeleton width={170} height={34} radius={8} />
          <Skeleton width={44} height={44} radius={22} />
        </div>
        <div className="page-stack">
          <div className="card">
            <Skeleton width={96} height={15} />
            <Skeleton
              width={210}
              height={48}
              radius={10}
              style={{ marginTop: 12 }}
            />
            <SkeletonChartArea />
          </div>
          <div className="list with-tiles">
            {[0, 1, 2].map((index) => (
              <div className="row" key={index} style={{ minHeight: 62 }}>
                <Skeleton width={30} height={30} radius={8} />
                <span className="row-main">
                  <Skeleton width={120 + index * 20} height={15} />
                </span>
                <Skeleton width={64} height={15} />
              </div>
            ))}
          </div>
        </div>
      </SkeletonGroup>
    </main>
  );
}

export function Avatar({
  name,
  src,
  size = 32,
}: {
  name: string;
  src?: string;
  size?: number;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  return (
    <span
      className="avatar"
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {src ? (
        <img src={src} alt="" referrerPolicy="no-referrer" />
      ) : (
        initials || "?"
      )}
    </span>
  );
}
