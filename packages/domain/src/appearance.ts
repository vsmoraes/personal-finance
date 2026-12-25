/**
 * How categories look, shared by the app, the seed and the assistant tools.
 *
 * Ten category colours. Green, red and pink are left out on purpose, so a
 * category never looks like a button or a warning. The stored value is the
 * light-appearance hex; the app shows the matching dark value in dark mode.
 */
export const categoryPalette = [
  { name: "brown", hex: "#AC7F5E" },
  { name: "orange", hex: "#FF8D28" },
  { name: "purple", hex: "#CB30E0" },
  { name: "blue", hex: "#0088FF" },
  { name: "yellow", hex: "#FFCC00" },
  { name: "indigo", hex: "#6155F5" },
  { name: "teal", hex: "#00C3D0" },
  { name: "cyan", hex: "#00C0E8" },
  { name: "mint", hex: "#00C8B3" },
  { name: "gray", hex: "#8E8E93" },
] as const;
export type CategoryColor = (typeof categoryPalette)[number]["name"];

/** Symbols a category can use, in picker order. */
export const categorySymbols = [
  "tag",
  "home",
  "cart",
  "fork",
  "coffee",
  "car",
  "plane",
  "bolt",
  "wifi",
  "cross",
  "heart",
  "shield",
  "card",
  "bag",
  "ticket",
  "book",
  "gift",
  "paw",
  "percent",
  "wrench",
  "bank",
  "briefcase",
  "laptop",
  "chartUp",
  "uturn",
  "plusCircle",
] as const;
export type CategorySymbol = (typeof categorySymbols)[number];

/** What every built-in category looks like; new accounts are seeded with these. */
export const builtinAppearance: Record<
  string,
  { icon: CategorySymbol; color: CategoryColor }
> = {
  salary: { icon: "briefcase", color: "mint" },
  freelance: { icon: "laptop", color: "teal" },
  investment: { icon: "chartUp", color: "indigo" },
  refunds: { icon: "uturn", color: "cyan" },
  "other-income": { icon: "plusCircle", color: "gray" },
  housing: { icon: "home", color: "brown" },
  utilities: { icon: "bolt", color: "yellow" },
  "phone-internet": { icon: "wifi", color: "teal" },
  groceries: { icon: "cart", color: "orange" },
  transportation: { icon: "car", color: "blue" },
  insurance: { icon: "shield", color: "indigo" },
  healthcare: { icon: "cross", color: "indigo" },
  debt: { icon: "card", color: "brown" },
  dining: { icon: "fork", color: "purple" },
  shopping: { icon: "bag", color: "cyan" },
  entertainment: { icon: "ticket", color: "teal" },
  travel: { icon: "plane", color: "blue" },
  education: { icon: "book", color: "yellow" },
  gifts: { icon: "gift", color: "purple" },
  pets: { icon: "paw", color: "orange" },
  taxes: { icon: "percent", color: "gray" },
  "other-expenses": { icon: "tag", color: "gray" },
};

export function paletteHex(color: CategoryColor): string {
  return (
    categoryPalette.find((entry) => entry.name === color)?.hex ?? "#8E8E93"
  );
}

/** The palette colour named, or the palette hex given in any case. */
export function paletteColor(value: string): CategoryColor | undefined {
  const text = value.trim().toLowerCase();
  return categoryPalette.find(
    (entry) => entry.name === text || entry.hex.toLowerCase() === text,
  )?.name;
}

/**
 * Colour schemes. Each is a neutral family plus one accent; the app works
 * out every colour from these in light and dark. A custom scheme is written
 * custom:<neutral>:<hue>:<vibrancy>, with the accent hue in degrees.
 */
export const colorSchemes = [
  "zinc-purple",
  "slate-indigo",
  "navy-blurple",
  "navy-gold",
  "slate-pink",
  "stone-teal",
] as const;
export type ColorSchemeId = (typeof colorSchemes)[number];
export const schemeNeutrals = ["zinc", "slate", "stone", "navy"] as const;
export const schemeVibrancies = ["soft", "standard", "vivid"] as const;
/** What a person gets until they choose, and what a household starts with. */
export const defaultScheme: ColorSchemeId = "zinc-purple";
export const defaultHouseholdScheme: ColorSchemeId = "slate-pink";

/** True for an empty value, a scheme ID or a well-formed custom scheme. */
export function isColorScheme(value: string): boolean {
  if (value === "" || (colorSchemes as readonly string[]).includes(value))
    return true;
  const [kind, neutral, hue, vibrancy, ...rest] = value.split(":");
  return (
    kind === "custom" &&
    rest.length === 0 &&
    (schemeNeutrals as readonly string[]).includes(neutral ?? "") &&
    /^\d{1,3}$/.test(hue ?? "") &&
    Number(hue) < 360 &&
    (schemeVibrancies as readonly string[]).includes(vibrancy ?? "")
  );
}
