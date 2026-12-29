import type { Theme } from "@tauler/core";
import { CATEGORICAL } from "../format.js";
import type { RibbonContext } from "./Ribbon.js";

type Colors = Pick<Theme, "mode"> & { palette: string[] } & Record<
    "background" | "surface" | "text" | "mutedText" | "border",
    string
  >;

/** Ready-made colours. Fonts, spacing and corners stay as the report has them. */
export const themePresets: Readonly<Record<string, Colors>> = {
  Paper: {
    mode: "light",
    palette: ["#bf452a", "#234641", "#b87420", "#7564a0", "#457b9d"],
    background: "#f9f8f4",
    surface: "#fffefa",
    text: "#17211f",
    mutedText: "#545b57",
    border: "#d7d8d1",
  },
  Ocean: {
    mode: "light",
    palette: ["#1f6fb2", "#0b8576", "#c26a12", "#6b5bc4", "#c2476b", "#5f7d95"],
    background: "#f2f6fa",
    surface: "#ffffff",
    text: "#12263a",
    mutedText: "#51657a",
    border: "#d3dee8",
  },
  Forest: {
    mode: "light",
    palette: ["#2f7d4f", "#a8691f", "#3c6e8f", "#94532f", "#6f7f22", "#7d5a8c"],
    background: "#f3f6f1",
    surface: "#ffffff",
    text: "#1c2a20",
    mutedText: "#55645a",
    border: "#d5ddd3",
  },
  Slate: {
    mode: "light",
    palette: ["#2c3e63", "#5577b3", "#9a6a3a", "#3f7f78", "#a04f6b", "#717b8e"],
    background: "#f4f5f7",
    surface: "#ffffff",
    text: "#1d2433",
    mutedText: "#5a6375",
    border: "#d9dde4",
  },
  Night: {
    mode: "dark",
    palette: ["#6ea8fe", "#5fd0b3", "#f5b866", "#c59bf4", "#f28ba0", "#9fb4c7"],
    background: "#101418",
    surface: "#191f26",
    text: "#edf1f5",
    mutedText: "#a3afbb",
    border: "#2d3640",
  },
  Ember: {
    mode: "dark",
    palette: ["#ff976f", "#69cbba", "#f0bb68", "#c5afff", "#83bdea", "#ef91b5"],
    background: "#1a1614",
    surface: "#241e1b",
    text: "#f7efe9",
    mutedText: "#c0aea2",
    border: "#3b322d",
  },
};

/** What a report without a theme looks like (as in styles.css), and the patch back to it. */
const DEFAULT: Colors = {
  mode: "light",
  palette: CATEGORICAL,
  background: "#f6f5f0",
  surface: "#fffefa",
  text: "#17211f",
  mutedText: "#5c6762",
  border: "#dbdcd4",
};
const RESET = Object.fromEntries(
  Object.keys(DEFAULT).map((key) => [key, key === "mode" ? "light" : null]),
);

const isCurrent = (theme: Theme | undefined, patch: Record<string, unknown>) =>
  Object.entries(patch).every(
    ([key, value]) =>
      JSON.stringify({ mode: "light", ...theme }[key as keyof Theme] ?? null) ===
      JSON.stringify(value),
  );

/** Tops of the bars in the picture. */
const BARS = [14, 9, 18, 12];

/** Themes as small reports in their own colours. */
export function ThemeGallery({ doc, run }: RibbonContext) {
  const options: [string, Colors, Record<string, unknown>][] = [
    ["Default", DEFAULT, RESET],
    ...Object.entries(themePresets).map(
      ([name, colors]): [string, Colors, Record<string, unknown>] => [name, colors, colors],
    ),
  ];
  return (
    <div className="tauler-ribbon-strip">
      {options.map(([name, colors, patch]) => (
        <button
          key={name}
          type="button"
          className="tauler-visual"
          aria-label={`${name} theme`}
          aria-pressed={isCurrent(doc.theme, patch)}
          onClick={() => run(`${name} theme`, { type: "theme.update", payload: patch })}
        >
          <ThemeArt colors={colors} />
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}

function ThemeArt({
  colors: { background, surface, border, text, mutedText, palette },
}: {
  colors: Colors;
}) {
  return (
    <svg className="tauler-theme-art" aria-hidden="true" viewBox="0 0 60 38">
      <rect x=".5" y=".5" width="59" height="37" rx="4" fill={background} stroke={border} />
      <rect x="5.5" y="5.5" width="49" height="27" rx="2.5" fill={surface} stroke={border} />
      <path d="M10 11.5h15" stroke={text} strokeWidth="2.4" />
      <path d="M10 16h10" stroke={mutedText} strokeWidth="1.6" />
      {BARS.map((y, i) => (
        <rect key={y} x={28 + i * 6} y={y} width="4.4" height={29 - y} rx="1" fill={palette[i]} />
      ))}
    </svg>
  );
}
