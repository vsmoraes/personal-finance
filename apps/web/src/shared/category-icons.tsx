import {
  AuditOutlined,
  BankOutlined,
  BookOutlined,
  CarOutlined,
  CoffeeOutlined,
  CreditCardOutlined,
  DollarOutlined,
  GiftOutlined,
  GlobalOutlined,
  HeartOutlined,
  HomeOutlined,
  LaptopOutlined,
  MedicineBoxOutlined,
  PlayCircleOutlined,
  PlusCircleOutlined,
  RollbackOutlined,
  SafetyOutlined,
  ShoppingCartOutlined,
  ShoppingOutlined,
  StockOutlined,
  TagOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  WifiOutlined,
} from "@ant-design/icons";
import type { ReactNode } from "react";

import {
  type Category,
  TransactionType,
} from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";

/** Persist a stable icon key, never markup or a Unicode substitute. */
export const categoryIcons: {
  value: string;
  label: string;
  icon: ReactNode;
}[] = [
  { value: "TagOutlined", label: "icons.tag", icon: <TagOutlined /> },
  { value: "HomeOutlined", label: "icons.home", icon: <HomeOutlined /> },
  {
    value: "ThunderboltOutlined",
    label: "icons.energy",
    icon: <ThunderboltOutlined />,
  },
  { value: "WifiOutlined", label: "icons.internet", icon: <WifiOutlined /> },
  {
    value: "ShoppingCartOutlined",
    label: "icons.cart",
    icon: <ShoppingCartOutlined />,
  },
  { value: "CarOutlined", label: "icons.car", icon: <CarOutlined /> },
  {
    value: "SafetyOutlined",
    label: "icons.shield",
    icon: <SafetyOutlined />,
  },
  {
    value: "MedicineBoxOutlined",
    label: "icons.health",
    icon: <MedicineBoxOutlined />,
  },
  {
    value: "CreditCardOutlined",
    label: "icons.card",
    icon: <CreditCardOutlined />,
  },
  { value: "CoffeeOutlined", label: "icons.coffee", icon: <CoffeeOutlined /> },
  {
    value: "ShoppingOutlined",
    label: "icons.bag",
    icon: <ShoppingOutlined />,
  },
  {
    value: "PlayCircleOutlined",
    label: "icons.play",
    icon: <PlayCircleOutlined />,
  },
  { value: "GlobalOutlined", label: "icons.globe", icon: <GlobalOutlined /> },
  { value: "BookOutlined", label: "icons.book", icon: <BookOutlined /> },
  { value: "GiftOutlined", label: "icons.gift", icon: <GiftOutlined /> },
  { value: "HeartOutlined", label: "icons.heart", icon: <HeartOutlined /> },
  { value: "AuditOutlined", label: "icons.document", icon: <AuditOutlined /> },
  { value: "ToolOutlined", label: "icons.tool", icon: <ToolOutlined /> },
  { value: "DollarOutlined", label: "icons.money", icon: <DollarOutlined /> },
  { value: "LaptopOutlined", label: "icons.laptop", icon: <LaptopOutlined /> },
  { value: "StockOutlined", label: "icons.chart", icon: <StockOutlined /> },
  {
    value: "RollbackOutlined",
    label: "icons.refund",
    icon: <RollbackOutlined />,
  },
  {
    value: "PlusCircleOutlined",
    label: "icons.plus",
    icon: <PlusCircleOutlined />,
  },
  { value: "BankOutlined", label: "icons.bank", icon: <BankOutlined /> },
];

/** Built-in categories are seeded with a placeholder icon and two shared colours. */
const builtinAppearance: Record<string, { icon: string; color: string }> = {
  salary: { icon: "DollarOutlined", color: "#1d7658" },
  freelance: { icon: "LaptopOutlined", color: "#2f8f6b" },
  investment: { icon: "StockOutlined", color: "#3f7d4e" },
  refunds: { icon: "RollbackOutlined", color: "#4f8a8b" },
  "other-income": { icon: "PlusCircleOutlined", color: "#5b8c5a" },
  housing: { icon: "HomeOutlined", color: "#5b5fc7" },
  utilities: { icon: "ThunderboltOutlined", color: "#c28a12" },
  "phone-internet": { icon: "WifiOutlined", color: "#3a7bd5" },
  groceries: { icon: "ShoppingCartOutlined", color: "#2e9b6a" },
  transportation: { icon: "CarOutlined", color: "#d0672f" },
  insurance: { icon: "SafetyOutlined", color: "#64748b" },
  healthcare: { icon: "MedicineBoxOutlined", color: "#d64561" },
  debt: { icon: "CreditCardOutlined", color: "#8b5cf6" },
  dining: { icon: "CoffeeOutlined", color: "#b45f3c" },
  shopping: { icon: "ShoppingOutlined", color: "#c2459a" },
  entertainment: { icon: "PlayCircleOutlined", color: "#7c4dce" },
  travel: { icon: "GlobalOutlined", color: "#1f8fb3" },
  education: { icon: "BookOutlined", color: "#4766c4" },
  gifts: { icon: "GiftOutlined", color: "#d9485f" },
  pets: { icon: "HeartOutlined", color: "#b7791f" },
  taxes: { icon: "AuditOutlined", color: "#6b7280" },
  "other-expenses": { icon: "TagOutlined", color: "#6b7280" },
};
const seededColors = new Set(["#176b52", "#3959a8"]);

/** The icon and colour that identify a category everywhere in the app. */
export function categoryAppearance(category: Category | undefined): {
  icon: string;
  color: string;
} {
  if (!category) return { icon: "TagOutlined", color: "#6b7280" };
  const fallback = builtinAppearance[category.slug] ?? {
    icon:
      category.type === TransactionType.INCOME
        ? "DollarOutlined"
        : "TagOutlined",
    color: category.type === TransactionType.INCOME ? "#1d7658" : "#5b5fc7",
  };
  const known = categoryIcons.some((icon) => icon.value === category.icon);
  const color = /^#[\da-f]{6}$/i.test(category.color) ? category.color : "";
  return {
    icon: known ? category.icon : fallback.icon,
    color:
      !color || (category.builtin && seededColors.has(color.toLowerCase()))
        ? fallback.color
        : color,
  };
}

export function CategoryIcon({ name }: { name: string }) {
  return (
    categoryIcons.find((icon) => icon.value === name)?.icon ?? <TagOutlined />
  );
}

/** Category icon in white on a rounded square of the category colour. */
export function CategoryBadge({
  category,
  size = 36,
}: {
  category: Category | undefined;
  size?: number;
}) {
  const { icon, color } = categoryAppearance(category);
  return (
    <span
      className="finance-category-badge"
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.3),
        fontSize: Math.round(size * 0.47),
        color: "#ffffff",
        background: `linear-gradient(160deg, color-mix(in srgb, ${color} 82%, white), ${color})`,
      }}
    >
      <CategoryIcon name={icon} />
    </span>
  );
}
