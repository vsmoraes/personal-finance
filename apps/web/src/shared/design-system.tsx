import { theme, type ThemeConfig } from "antd";

import type { Settings } from "../../../../packages/contracts/src/finance/v1/finance_pb.ts";

/** The single component entry point for application UI. */
export * from "antd";

export type DesignMode = "light" | "dark" | "custom";

/** Semantic money colours shared by text, progress bars and charts. */
export function semanticColors(dark: boolean) {
  return dark
    ? {
        income: "#5fcf9a",
        expense: "#9aa6b2",
        over: "#ff8a8a",
        under: "#5fcf9a",
        forecast: "#56616c",
        grid: "rgba(255, 255, 255, 0.08)",
        axis: "#9aa5b1",
      }
    : {
        income: "#1b7a55",
        expense: "#5b6675",
        over: "#c43d3d",
        under: "#1b7a55",
        forecast: "#c3cad2",
        grid: "rgba(17, 19, 24, 0.07)",
        axis: "#5d6570",
      };
}

/** A single accent hue with distinct, readable shades for chart items. */
export function chartAccentColors(
  accent: string,
  background: string,
): string[] {
  const raw = accent.replace("#", "");
  const hex = /^[\da-f]{6}$/i.test(raw) ? raw : "1d7658";
  const [red, green, blue] = [0, 2, 4].map(
    (offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255,
  ) as [number, number, number];
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const difference = maximum - minimum;
  const lightness = (maximum + minimum) / 2;
  const saturation =
    difference < 0.08
      ? 0
      : Math.min(
          78,
          Math.max(
            45,
            Math.round((difference / (1 - Math.abs(2 * lightness - 1))) * 100),
          ),
        );
  let hue = 0;
  if (difference) {
    if (maximum === red) hue = ((green - blue) / difference) % 6;
    else if (maximum === green) hue = (blue - red) / difference + 2;
    else hue = (red - green) / difference + 4;
  }
  hue = Math.round((hue * 60 + 360) % 360);
  const shades =
    onAccent(background) === "#ffffff"
      ? [66, 48, 75, 57, 69, 52, 79, 61, 72, 46, 64, 54]
      : [36, 59, 43, 66, 31, 53, 39, 63, 34, 57, 46, 69];
  return shades.map((shade) => `hsl(${hue}, ${saturation}%, ${shade}%)`);
}

function onAccent(hex: string) {
  const value = hex.replace("#", "");
  if (!/^[\da-f]{6}$/i.test(value)) return "#ffffff";
  const rgb = [0, 2, 4].map(
    (offset) => parseInt(value.slice(offset, offset + 2), 16) / 255,
  );
  const luminance = rgb.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return luminance[0]! * 0.2126 +
    luminance[1]! * 0.7152 +
    luminance[2]! * 0.0722 >
    0.18
    ? "#092018"
    : "#ffffff";
}

export function designSystemTheme(
  settings: Settings | undefined,
  dark: boolean,
): ThemeConfig {
  const custom = settings?.theme === "custom";
  const accent = custom
    ? settings.customAccent || "#1d7658"
    : dark
      ? "#67d6a5"
      : "#1d7658";
  const canvas = custom
    ? settings.customBackground || (dark ? "#0b0d10" : "#f2f4f6")
    : dark
      ? "#0b0d10"
      : "#f2f4f6";
  const surface = custom
    ? settings.customSurface || (dark ? "#15181c" : "#ffffff")
    : dark
      ? "#15181c"
      : "#ffffff";
  const ink = dark ? "#f2f4f6" : "#111318";
  return {
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      fontFamily:
        '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, "Segoe UI", sans-serif',
      fontSize: 15,
      controlHeight: 42,
      controlHeightSM: 32,
      controlHeightLG: 50,
      borderRadius: 12,
      borderRadiusSM: 10,
      borderRadiusLG: 24,
      motionEaseOut: "cubic-bezier(0.32, 0.72, 0, 1)",
      colorPrimary: accent,
      colorTextLightSolid: onAccent(accent),
      colorInfo: accent,
      colorSuccess: semanticColors(dark).income,
      colorError: semanticColors(dark).over,
      colorLink: accent,
      colorBgLayout: canvas,
      colorBgContainer: surface,
      colorBgElevated: surface,
      colorTextBase: ink,
      colorTextSecondary: dark ? "#a7b1bb" : "#5d6570",
      colorBorder: dark ? "#353c43" : "#d9dee3",
      colorBorderSecondary: dark ? "#272d33" : "#e8ecef",
    },
    components: {
      Button: {
        fontWeight: 600,
        primaryShadow: "none",
        defaultShadow: "none",
        dangerShadow: "none",
      },
      Card: { borderRadiusLG: 24 },
      Modal: { borderRadiusLG: 22 },
      Segmented: { itemSelectedColor: ink },
      Progress: { remainingColor: dark ? "#272d33" : "#eceff2" },
      Input: { activeShadow: `0 0 0 3px ${accent}24` },
      InputNumber: { activeShadow: `0 0 0 3px ${accent}24` },
      Select: { activeOutlineColor: `${accent}35` },
      ...(custom
        ? {
            Menu: {
              itemSelectedBg:
                settings.customSidebarAccentSecondary || "#e6f4ed",
              itemSelectedColor: settings.customSidebarAccent || accent,
              itemHoverBg: settings.customSidebarAccentSecondary || "#e6f4ed",
            },
          }
        : {}),
    },
  };
}

/** CSS variables also theme native surfaces, charts, and Ant Design portals. */
export function applyDesignSystemTheme(
  settings: Settings | undefined,
  dark: boolean,
) {
  const root = document.documentElement;
  const custom = settings?.theme === "custom";
  root.dataset["dsTheme"] = custom ? "custom" : dark ? "dark" : "light";
  root.dataset["dsTone"] = dark ? "dark" : "light";
  const values: Record<string, string> = custom
    ? {
        "--ds-canvas":
          settings.customBackground || (dark ? "#080a0d" : "#f3f5f7"),
        "--ds-surface-base":
          settings.customSurface || (dark ? "#181b20" : "#ffffff"),
        "--ds-accent": settings.customAccent || "#1d7658",
        "--ds-accent-soft": settings.customAccentSecondary || "#e6f4ed",
        "--ds-nav-accent":
          settings.customSidebarAccent || settings.customAccent || "#1d7658",
        "--ds-nav-accent-soft":
          settings.customSidebarAccentSecondary ||
          settings.customAccentSecondary ||
          "#e6f4ed",
        "--ds-on-accent": onAccent(settings.customAccent || "#1d7658"),
      }
    : {};
  for (const name of [
    "--ds-canvas",
    "--ds-surface-base",
    "--ds-accent",
    "--ds-accent-soft",
    "--ds-nav-accent",
    "--ds-nav-accent-soft",
    "--ds-on-accent",
  ]) {
    if (values[name]) root.style.setProperty(name, values[name]);
    else root.style.removeProperty(name);
  }
}
