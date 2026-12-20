import type { NumberFormat, Theme } from "@tauler/core";
import type { CSSProperties } from "react";

export type ValueLabels = NonNullable<Theme["labels"]>;

/** Text for a category, series, header or slicer value: empty and true/false use the report's labels. */
export function valueText(value: unknown, labels: ValueLabels = {}, empty = "(Blank)"): string {
  if (value === null || value === undefined) return labels.empty ?? empty;
  if (typeof value === "boolean") return (value ? labels.true : labels.false) ?? String(value);
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** Making a formatter takes far longer than using it, and a chart formats every value. */
const formatters = new Map<string, Intl.NumberFormat>();

function numberFormatter(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = JSON.stringify(options);
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, options);
    formatters.set(key, formatter);
  }
  return formatter;
}

/** Format a number per a document NumberFormat. Non-numbers fall back to cell text ("—" if empty). */
export function formatNumber(
  value: unknown,
  format: NumberFormat | undefined = {},
  labels?: ValueLabels,
): string {
  if (format.style === "date" && typeof value === "string") {
    // Date-only strings are calendar dates: format them as such, not as UTC midnight.
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00`) : new Date(value);
    if (!Number.isNaN(date.getTime()))
      return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
  }
  if (typeof value !== "number" || Number.isNaN(value)) return valueText(value, labels, "—");
  const digits =
    format.decimals !== undefined
      ? { minimumFractionDigits: format.decimals, maximumFractionDigits: format.decimals }
      : { maximumFractionDigits: 2 };
  const options: Intl.NumberFormatOptions =
    format.style === "percent"
      ? { style: "percent", ...digits }
      : format.style === "currency"
        ? { style: "currency", currency: format.currency ?? "USD", ...digits }
        : format.style === "compact"
          ? { notation: "compact", ...digits }
          : digits;
  if (format.compact) options.notation = "compact";
  return `${format.prefix ?? ""}${numberFormatter(options).format(value)}${format.suffix ?? ""}`;
}

/** Categorical palette: distinct in hue and lightness, readable on light and dark surfaces. */
export const CATEGORICAL = [
  "#bf452a",
  "#28675e",
  "#d9933e",
  "#7564a0",
  "#427fa7",
  "#a9416c",
  "#7b903e",
  "#72635c",
];

const darkPalette = [
  "#ff976f",
  "#69cbba",
  "#f0bb68",
  "#c5afff",
  "#83bdea",
  "#ef91b5",
  "#b3c97a",
  "#cdb4a7",
];

/** Expand shorthand hex before reading the RGB channels. */
export function rgbHex(color: string) {
  return color.length === 4 ? color.replace(/[^#]/g, "$&$&") : color.slice(0, 7);
}

/** Text colour readable on a #rgb or #rrggbb background: whichever of white or dark text has more WCAG contrast (crossover near luminance 0.2). */
export function textOn(background: string): string {
  const hex = rgbHex(background);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0) < 0.2 ? "#ffffff" : "#1d2026";
}

export interface ResolvedTheme {
  dark: boolean;
  palette: string[];
  /** Opaque widget background, for outlines that keep text and marks apart. */
  surface: string;
  text: string;
  mutedText: string;
  gridline: string;
  fontFamily: string | undefined;
  labels: ValueLabels;
}

export function resolveTheme(theme: Theme | undefined, dark: boolean): ResolvedTheme {
  return {
    dark,
    palette: theme?.palette ?? (dark ? darkPalette : CATEGORICAL),
    text: theme?.text ?? (dark ? "#f5f2ec" : "#17211f"),
    mutedText: theme?.mutedText ?? (dark ? "#b1beb9" : "#5c6762"),
    gridline: dark ? "#394a44" : "#dedfd8",
    surface:
      theme?.surface && theme.surface !== "transparent"
        ? theme.surface
        : dark
          ? "#1d2b27"
          : "#fffefa",
    fontFamily: theme?.fontFamily,
    labels: theme?.labels ?? {},
  };
}

/** Theme values become CSS custom properties on the dashboard root; unset ones keep CSS defaults. */
export function themeVariables(theme: Theme | undefined): CSSProperties {
  const vars: Record<string, string> = {};
  const set = (name: string, value: string | number | undefined, unit = "") => {
    if (value !== undefined) vars[name] = `${value}${unit}`;
  };
  set("--tauler-bg", theme?.background);
  set("--tauler-surface", theme?.surface);
  set("--tauler-text", theme?.text);
  set("--tauler-muted", theme?.mutedText);
  set("--tauler-border", theme?.border);
  set("--tauler-radius", theme?.radius, "px");
  set("--tauler-gap", theme?.gap, "px");
  set("--tauler-font", theme?.fontFamily);
  set("--tauler-font-size", theme?.fontSize, "px");
  return vars as CSSProperties;
}
