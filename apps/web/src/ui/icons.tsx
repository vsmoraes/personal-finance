/**
 * Line symbols drawn on a 24-point grid with 2-point rounded strokes. They
 * take the colour of the text beside them.
 */
export const symbols = {
  // Categories
  briefcase:
    "M3.5 8.5h17v11h-17zM9 8.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v2.5M3.5 13h17",
  laptop: "M5 6.5h14v9H5zM3 18.5h18",
  chartUp: "M4 19.5h16M6 15l4-4 3 3 6-6.5M15 7.5h4v4",
  uturn: "M9 14 4.5 9.5 9 5M4.5 9.5H15a5 5 0 0 1 0 10h-3",
  plusCircle:
    "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 8.5v7M8.5 12h7",
  home: "M4 11 12 4.5 20 11v8.6a.4.4 0 0 1-.4.4H15v-6H9v6H4.4a.4.4 0 0 1-.4-.4z",
  bolt: "M13.5 3 5.5 13.5h6l-1 7.5 8-10.5h-6z",
  wifi: "M3.5 9.5a12 12 0 0 1 17 0M6.8 13a7.5 7.5 0 0 1 10.4 0M10 16.5a3 3 0 0 1 4 0M12 20h.01",
  cart: "M3 4.5h2.2l2.2 10.2h10.4L20 7.5H6.2M9.5 19.5h.01M16.5 19.5h.01",
  car: "M4.5 16.5v-4l2-5.2a1.5 1.5 0 0 1 1.4-.9h8.2a1.5 1.5 0 0 1 1.4.9l2 5.2v4zM4.5 12.5h15M5 16.5v2.5M19 16.5v2.5M8 14.5h.01M16 14.5h.01",
  shield: "M12 3.5 19 6v5.5c0 4.3-3 7.6-7 9-4-1.4-7-4.7-7-9V6z",
  cross: "M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z",
  card: "M3.5 6.5h17v11h-17zM3.5 10h17M7 14.5h3",
  fork: "M6.5 3.5v5.5a2.5 2.5 0 0 0 5 0V3.5M9 3.5v17M17 20.5V3.5c-2 1.2-3 3.6-3 6.5v3.5h3",
  bag: "M5 8h14l-1 12.5H6zM9 10.5V7a3 3 0 0 1 6 0v3.5",
  ticket:
    "M3.5 8.5V6h17v2.5a3.5 3.5 0 0 0 0 7V18h-17v-2.5a3.5 3.5 0 0 0 0-7zM14 6v2M14 11v2M14 16v2",
  plane:
    "M12 3.5c.8 0 1.5.7 1.5 1.5v5l7 4v2l-7-2v4l2 1.5v1.5l-3.5-1-3.5 1v-1.5l2-1.5v-4l-7 2v-2l7-4V5c0-.8.7-1.5 1.5-1.5z",
  book: "M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13",
  gift: "M4 9h16v4H4zM5.5 13h13v7h-13zM12 9v11M12 9c-1-3-5.5-4-5.5-1.5C6.5 9 9 9 12 9zm0 0c1-3 5.5-4 5.5-1.5C17.5 9 15 9 12 9",
  paw: "M12 13.5c-2.6 0-5 2.2-5 4.4 0 1.5 1.2 2.6 2.7 2.6.9 0 1.5-.4 2.3-.4s1.4.4 2.3.4c1.5 0 2.7-1.1 2.7-2.6 0-2.2-2.4-4.4-5-4.4zM5.2 12a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM18.8 12a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6zM9 7.8a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8zM15 7.8a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8z",
  percent:
    "M18.5 5.5l-13 13M7.5 9.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM16.5 18.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  tag: "M3.5 12.2V4.5h7.7l9.3 9.3-7.7 7.7zM8 8.5h.01",
  heart:
    "M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z",
  coffee:
    "M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8.5 4.5v2M12 3.5v3",
  bank: "M3.5 9.5 12 4.5l8.5 5zM5.5 10v7M10 10v7M14 10v7M18.5 10v7M3.5 19.5h17",
  wrench:
    "M14.5 6.5a4 4 0 0 0 4.9 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.4a4 4 0 0 0-2-2.1z",
  // Interface
  plus: "M12 5v14M5 12h14",
  transfer: "M5 8.5h13M14.5 5l3.5 3.5-3.5 3.5M19 15.5H6M9.5 12 6 15.5 9.5 19",
  arrowUpRight: "M7 17 17 7M9 7h8v8",
  arrowDownLeft: "M17 7 7 17M15 17H7V9",
  minus: "M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  close: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  chevronRight: "M9.5 6l6 6-6 6",
  chevronLeft: "M14.5 6l-6 6 6 6",
  chevronDown: "M7 9.5l5 5 5-5",
  chevronUpDown: "M8 9.5l4-4 4 4M8 14.5l4 4 4-4",
  filter: "M4 7h16M7 12h10M10 17h4",
  search: "M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM15.5 15.5 20.5 20.5",
  clear:
    "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6",
  calendar: "M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4",
  clock: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 7.5V12l3 2",
  repeat:
    "M17 3.5l3 3-3 3M20 6.5H8.5A4.5 4.5 0 0 0 4 11v1M7 20.5l-3-3 3-3M4 17.5h11.5A4.5 4.5 0 0 0 20 13v-1",
  tray: "M4 14.5h4.5l1.5 2.5h4l1.5-2.5H20M4 14.5V19h16v-4.5L17.5 5h-11zM12 4v8M9 9.5l3 3 3-3",
  doc: "M6.5 3.5h7l4 4v13h-11zM13.5 3.5v4h4M9 12.5h6M9 16h6",
  upload: "M12 15V4M7.5 8.5 12 4l4.5 4.5M4.5 14.5v5h15v-5",
  download: "M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 14.5v5h15v-5",
  pencil: "M14.5 5.5l4 4L8 20H4v-4zM12.5 7.5l4 4",
  duplicate: "M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4",
  trash: "M5 7h14M10 7V4.5h4V7M6.5 7l1 13h9l1-13",
  ellipsis: "M6 12h.01M12 12h.01M18 12h.01",
  warning: "M12 4 21 19.5H3zM12 10v4.5M12 17h.01",
  info: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 11v5.5M12 7.8h.01",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0",
  people:
    "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14c2 .8 3.5 2.8 3.5 6",
  sliders: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4",
  link: "M10 14a4 4 0 0 0 5.7 0l3.3-3.3a4 4 0 0 0-5.7-5.7L12 6.3M14 10a4 4 0 0 0-5.7 0L5 13.3a4 4 0 0 0 5.7 5.7l1.3-1.3",
  lock: "M6.5 10.5h11v10h-11zM8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3",
  sort: "M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5",
  signOut: "M14 4.5H5.5v15H14M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5",
  rules: "M4 6h9M4 12h6M4 18h9M16 9l3 3-3 3M11 12h8",
  copy: "M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4",
  summary: "M4 4.5h7v8H4zM13 4.5h7v4.5h-7zM13 11h7v8.5h-7zM4 14.5h7v5H4z",
  transactions:
    "M8.5 6.5h11.5M8.5 12h11.5M8.5 17.5h11.5M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01",
  budgets: "M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12z M14.5 2.5a7 7 0 0 1 7 7h-7z",
  plan: "M4 19.5h16M6 16l4.5-5 3.5 3 5.5-7M15.5 7h4v4",
  reports: "M4 20h16M6.5 20v-6M11 20V9M15.5 20v-8.5M20 20V5",
  whatIf:
    "M6 20V9.5M6 9.5C6 6.5 8 4.5 11 4.5h7.5M15 1.5l3.5 3-3.5 3M6 14c4 0 7-2 8-6",
} as const;

export type SymbolName = keyof typeof symbols;

export function Icon({
  name,
  size = 22,
  weight = 2,
  className = "",
  label,
}: {
  name: SymbolName;
  size?: number;
  weight?: number;
  className?: string;
  /** Give a label only when the symbol is the only thing saying what something is. */
  label?: string;
}) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ strokeWidth: weight }}
      {...(label
        ? { role: "img", "aria-label": label }
        : { "aria-hidden": true })}
    >
      <path d={symbols[name]} />
    </svg>
  );
}
