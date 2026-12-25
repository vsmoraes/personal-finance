/**
 * Colour schemes, worked out in the browser from a few numbers.
 *
 * Every screen follows a 60:30:10 split: calm tinted neutrals for the page
 * and glass (60), one deep structure colour for headers, text, bars and
 * chart lines (30), and one vivid accent kept for what you act on (10). A
 * scheme is a neutral family plus an accent; each role below is computed for
 * light and dark from those, and every text pairing is pushed until it
 * reaches at least 5:1 contrast.
 */
import {
  type ColorSchemeId,
  colorSchemes,
  defaultHouseholdScheme,
  defaultScheme,
  isColorScheme,
  schemeNeutrals,
  schemeVibrancies,
} from "../../../../packages/domain/src/appearance.ts";

export type SchemeSeed = {
  /** Hue and chroma of the neutrals. */
  nh: number;
  nc: number;
  /** Lightness and chroma of the structure colour. */
  deepL?: number;
  deepC?: number;
  /** Accent hue and chroma. */
  accent: number;
  accentC: number;
  /** A light accent that needs dark text on it, such as gold. */
  inkOnAccent?: boolean;
};

export type Neutral = (typeof schemeNeutrals)[number];
export type Vibrancy = (typeof schemeVibrancies)[number];

export const neutralSeeds: Record<
  Neutral,
  Pick<SchemeSeed, "nh" | "nc" | "deepL" | "deepC">
> = {
  zinc: { nh: 285, nc: 0.006 },
  slate: { nh: 257, nc: 0.02 },
  stone: { nh: 60, nc: 0.006 },
  navy: { nh: 250, nc: 0.012, deepL: 0.26, deepC: 0.07 },
};
export const vibrancyChroma: Record<Vibrancy, number> = {
  soft: 0.12,
  standard: 0.19,
  vivid: 0.25,
};

export const presetSeeds: Record<ColorSchemeId, SchemeSeed> = {
  "zinc-purple": { nh: 285, nc: 0.006, accent: 305, accentC: 0.25 },
  "slate-indigo": {
    nh: 257,
    nc: 0.02,
    deepL: 0.23,
    accent: 277,
    accentC: 0.21,
  },
  "navy-blurple": {
    nh: 250,
    nc: 0.012,
    deepL: 0.26,
    deepC: 0.07,
    accent: 280,
    accentC: 0.22,
  },
  "navy-gold": {
    nh: 250,
    nc: 0.012,
    deepL: 0.26,
    deepC: 0.07,
    accent: 85,
    accentC: 0.11,
    inkOnAccent: true,
  },
  "slate-pink": { nh: 257, nc: 0.02, accent: 355, accentC: 0.21 },
  "stone-teal": { nh: 60, nc: 0.006, accent: 190, accentC: 0.12 },
};
export const presetIds = colorSchemes;

export type CustomScheme = {
  neutral: Neutral;
  hue: number;
  vibrancy: Vibrancy;
};

export function parseCustom(value: string): CustomScheme | undefined {
  if (!value.startsWith("custom:") || !isColorScheme(value)) return undefined;
  const [, neutral, hue, vibrancy] = value.split(":");
  return {
    neutral: neutral as Neutral,
    hue: Number(hue),
    vibrancy: vibrancy as Vibrancy,
  };
}
export function customValue({ neutral, hue, vibrancy }: CustomScheme) {
  return `custom:${neutral}:${Math.round(hue) % 360}:${vibrancy}`;
}

/** The seed for a stored value; anything unknown falls back to the default. */
export function seedOf(value: string, fallback = defaultScheme): SchemeSeed {
  const custom = parseCustom(value);
  if (custom)
    return {
      ...neutralSeeds[custom.neutral],
      accent: custom.hue,
      accentC: vibrancyChroma[custom.vibrancy],
    };
  return presetSeeds[value as ColorSchemeId] ?? presetSeeds[fallback];
}

/**
 * The scheme a screen shows: the account's own colours when the person lets
 * accounts have them, otherwise the person's. Households start in Slate Pink.
 */
export function effectiveScheme({
  personal,
  account,
  accountKind,
  sameEverywhere,
}: {
  personal: string;
  account: string;
  accountKind: "personal" | "household";
  sameEverywhere: boolean;
}): string {
  if (accountKind === "household" && !sameEverywhere)
    return account || defaultHouseholdScheme;
  return personal || defaultScheme;
}

function oklch(L: number, C: number, h: number) {
  const hr = (h * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const b = C * Math.sin(hr);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const inGamut = rgb.every((v) => v >= -0.0005 && v <= 1.0005);
  const encode = (v: number) => {
    const c = Math.min(1, Math.max(0, v));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  };
  const hex = `#${rgb
    .map((v) =>
      Math.round(encode(v) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase()}`;
  return { hex, inGamut };
}

/** The colour at this lightness and hue, with chroma reduced until it fits sRGB. */
export function col(L: number, C: number, h: number): string {
  let chroma = C;
  for (let i = 0; i < 40; i++) {
    const out = oklch(L, chroma, h);
    if (out.inGamut) return out.hex;
    chroma *= 0.93;
  }
  return oklch(L, 0, h).hex;
}
function luminance(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Moves lightness (dir −1 darker, +1 lighter) until text on bg reaches the target. */
function fit(
  L: number,
  C: number,
  h: number,
  bg: string,
  target: number,
  dir: 1 | -1,
) {
  let lightness = L;
  for (let i = 0; i < 90; i++) {
    const c = col(lightness, C, h);
    if (contrast(c, bg) >= target) return c;
    lightness += dir * 0.01;
  }
  return col(lightness, C, h);
}
const alpha = (hex: string, value: number) =>
  hex +
  Math.round(value * 255)
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();

export type Roles = Record<
  | "canvas"
  | "canvasTint"
  | "surface"
  | "surface2"
  | "line"
  | "ink"
  | "ink2"
  | "glass"
  | "glassStrong"
  | "glassBorder"
  | "glassEdge"
  | "sheen"
  | "shadow"
  | "heroFrom"
  | "heroTo"
  | "onHero"
  | "brand"
  | "onBrand"
  | "brandSoft"
  | "accent"
  | "onAccent"
  | "brandText"
  | "accentSoft"
  | "accentSoftInk"
  | "orb1"
  | "orb2",
  string
>;

/** Every role for one scheme, in light and in dark. */
export function schemeRoles(seed: SchemeSeed): { light: Roles; dark: Roles } {
  const { nh, nc, accent, accentC } = seed;
  const deepL = seed.deepL ?? 0.21;
  const dc = seed.deepC ?? nc * 1.6;
  const lSurface2 = col(0.967, nc, nh);
  const lInk = col(deepL, dc, nh);
  const lAccent = seed.inkOnAccent
    ? col(0.8, accentC, accent)
    : fit(0.56, accentC, accent, "#FFFFFF", 5, -1);
  const lAccentSoft = col(0.935, 0.05, accent);
  const light: Roles = {
    canvas: col(0.985, nc * 0.6, nh),
    canvasTint: col(0.955, 0.025, accent),
    surface: "#FFFFFF",
    surface2: lSurface2,
    line: col(0.92, nc, nh),
    ink: lInk,
    ink2: fit(0.46, nc * 1.4, nh, lSurface2, 5, -1),
    glass: alpha("#FFFFFF", 0.5),
    glassStrong: alpha("#FFFFFF", 0.7),
    glassBorder: alpha("#FFFFFF", 0.95),
    glassEdge: alpha(col(0.3, dc, nh), 0.08),
    sheen: alpha("#FFFFFF", 0.55),
    shadow: alpha(col(0.2, dc, nh), 0.1),
    heroFrom: lInk,
    heroTo: col(deepL + 0.06, dc, nh),
    onHero: "#FFFFFF",
    brand: lInk,
    onBrand: "#FFFFFF",
    brandSoft: lSurface2,
    accent: lAccent,
    onAccent: seed.inkOnAccent ? lInk : "#FFFFFF",
    brandText: fit(0.52, accentC, accent, lSurface2, 5, -1),
    accentSoft: lAccentSoft,
    accentSoftInk: fit(0.48, accentC, accent, lAccentSoft, 5, -1),
    orb1: alpha(col(0.6, accentC, accent), 0.45),
    orb2: alpha(col(0.7, accentC * 0.8, accent - 25), 0.35),
  };
  const dSurface2 = col(0.274, dc, nh);
  const dAccent = col(0.66, accentC * 0.95, accent);
  const dAccentSoft = col(0.32, 0.08, accent);
  const dark: Roles = {
    canvas: col(0.14, nc * 1.2, nh),
    canvasTint: col(0.2, 0.04, accent),
    surface: col(0.21, dc, nh),
    surface2: dSurface2,
    line: col(0.32, dc, nh),
    ink: col(0.97, nc * 0.6, nh),
    ink2: fit(0.7, nc * 1.4, nh, dSurface2, 5, 1),
    glass: alpha(col(0.26, dc, nh), 0.45),
    glassStrong: alpha(col(0.22, dc, nh), 0.7),
    glassBorder: alpha("#FFFFFF", 0.18),
    glassEdge: alpha("#FFFFFF", 0.06),
    sheen: alpha("#FFFFFF", 0.07),
    shadow: alpha("#000000", 0.45),
    heroFrom: col(deepL, dc, nh),
    heroTo: col(deepL + 0.04, dc, nh),
    onHero: "#FFFFFF",
    brand: col(0.92, nc, nh),
    onBrand: col(deepL, dc, nh),
    brandSoft: dSurface2,
    accent: dAccent,
    onAccent: fit(0.16, 0.03, accent, dAccent, 5, -1),
    brandText: fit(0.74, accentC * 0.8, accent, dSurface2, 5, 1),
    accentSoft: dAccentSoft,
    accentSoftInk: fit(0.82, accentC * 0.7, accent, dAccentSoft, 5, 1),
    orb1: alpha(col(0.45, accentC, accent), 0.4),
    orb2: alpha(col(0.5, accentC * 0.8, accent - 25), 0.28),
  };
  return { light, dark };
}

const cache = new Map<string, { light: Roles; dark: Roles }>();
export function rolesFor(value: string) {
  const key =
    parseCustom(value) || presetSeeds[value as ColorSchemeId]
      ? value
      : defaultScheme;
  let roles = cache.get(key);
  if (!roles) {
    roles = schemeRoles(seedOf(key));
    cache.set(key, roles);
  }
  return roles;
}

/** CSS custom properties, such as --brand-text, for one scheme and mode. */
export function schemeStyle(roles: Roles): Record<string, string> {
  return Object.fromEntries(
    Object.entries(roles).map(([key, value]) => [
      `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`,
      value,
    ]),
  );
}

/** The lowest text contrast a scheme has, so Appearance can say it reads well. */
export function lowestContrast(roles: { light: Roles; dark: Roles }): number {
  return Math.min(
    ...(["light", "dark"] as const).flatMap((mode) => {
      const t = roles[mode];
      return [
        contrast(t.ink, t.canvas),
        contrast(t.ink2, t.surface2),
        contrast(t.onBrand, t.brand),
        contrast(t.brandText, t.surface2),
        contrast(t.onAccent, t.accent),
        contrast(t.accentSoftInk, t.accentSoft),
        contrast(t.onHero, t.heroTo),
      ];
    }),
  );
}

/** Applies a scheme to the whole page. */
export function applyScheme(value: string, dark: boolean) {
  const roles = rolesFor(value)[dark ? "dark" : "light"];
  const root = document.documentElement;
  for (const [name, color] of Object.entries(schemeStyle(roles)))
    root.style.setProperty(name, color);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", roles.heroFrom);
}
