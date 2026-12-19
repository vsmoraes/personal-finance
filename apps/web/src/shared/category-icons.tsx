import {
  type Category,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";
import {
  builtinAppearance,
  type CategoryColor,
  categoryPalette,
  categorySymbols as domainSymbols,
} from "../../../../packages/domain/src/appearance.ts";
import { Icon, type SymbolName } from "../ui/icons.tsx";

export {
  type CategoryColor,
  categoryPalette,
  paletteHex,
} from "../../../../packages/domain/src/appearance.ts";
export const categorySymbols: SymbolName[] = [...domainSymbols];

/** Older categories stored symbol names from a previous icon set. */
const legacySymbols: Record<string, SymbolName> = {
  TagOutlined: "tag",
  HomeOutlined: "home",
  ThunderboltOutlined: "bolt",
  WifiOutlined: "wifi",
  ShoppingCartOutlined: "cart",
  CarOutlined: "car",
  SafetyOutlined: "shield",
  MedicineBoxOutlined: "cross",
  CreditCardOutlined: "card",
  CoffeeOutlined: "coffee",
  ShoppingOutlined: "bag",
  PlayCircleOutlined: "ticket",
  GlobalOutlined: "plane",
  BookOutlined: "book",
  GiftOutlined: "gift",
  HeartOutlined: "heart",
  AuditOutlined: "percent",
  ToolOutlined: "wrench",
  DollarOutlined: "briefcase",
  LaptopOutlined: "laptop",
  StockOutlined: "chartUp",
  RollbackOutlined: "uturn",
  PlusCircleOutlined: "plusCircle",
  BankOutlined: "bank",
};

/** Colours every built-in category was seeded with before the palette. */
const seededColors = new Set(["#176b52", "#3959a8"]);

function rgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((offset) =>
    parseInt(value.slice(offset, offset + 2), 16),
  ) as [number, number, number];
}

/** The closest of the ten category colours to any stored hex colour. */
export function nearestCategoryColor(hex: string): CategoryColor {
  if (!/^#[\da-f]{6}$/i.test(hex)) return "gray";
  const [r, g, b] = rgb(hex);
  let best: CategoryColor = "gray";
  let distance = Infinity;
  for (const entry of categoryPalette) {
    const [pr, pg, pb] = rgb(entry.hex);
    const d = (r - pr) ** 2 * 0.3 + (g - pg) ** 2 * 0.59 + (b - pb) ** 2 * 0.11;
    if (d < distance) {
      distance = d;
      best = entry.name;
    }
  }
  return best;
}

/** The symbol and colour that identify a category everywhere in the app. */
export function categoryAppearance(category: Category | undefined): {
  icon: SymbolName;
  color: CategoryColor;
} {
  if (!category) return { icon: "tag", color: "gray" };
  const fallback = builtinAppearance[category.slug] ?? {
    icon: category.type === TransactionType.INCOME ? "briefcase" : "tag",
    color: category.type === TransactionType.INCOME ? "mint" : "gray",
  };
  const stored = category.icon as SymbolName;
  const icon = categorySymbols.includes(stored)
    ? stored
    : (legacySymbols[category.icon] ?? fallback.icon);
  const hex = /^#[\da-f]{6}$/i.test(category.color) ? category.color : "";
  const color =
    !hex || (category.builtin && seededColors.has(hex.toLowerCase()))
      ? fallback.color
      : nearestCategoryColor(hex);
  return { icon, color };
}

/** The CSS colour for a category, which follows light and dark appearance. */
export function categoryColor(category: Category | undefined): string {
  return `var(--cat-${categoryAppearance(category).color})`;
}

/** A category's symbol in white on a rounded tile of its colour (dark on yellow). */
export function CategoryTile({
  category,
  size = 30,
  color,
  icon,
}: {
  category?: Category | undefined;
  size?: 24 | 30 | 44 | 60;
  color?: CategoryColor;
  icon?: SymbolName;
}) {
  const look = categoryAppearance(category);
  const shown = color ?? look.color;
  return (
    <span
      className={`tile ${size === 30 ? "" : `is-${size}`}`}
      aria-hidden
      style={{
        background: `var(--cat-${shown})`,
        color: shown === "yellow" ? "#3a2e00" : "#ffffff",
      }}
    >
      <Icon
        name={icon ?? look.icon}
        size={size === 24 ? 15 : size === 30 ? 18 : size === 44 ? 24 : 32}
      />
    </span>
  );
}
