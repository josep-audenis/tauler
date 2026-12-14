import type { Dashboard, DashboardDocument } from "@tauler/core";
import type { DatasetProvider } from "@tauler/data";
import { type CSSProperties, useMemo, useSyncExternalStore } from "react";
import { type ResolvedTheme, resolveTheme, themeVariables } from "./format.js";
import { builtinRenderers, type WidgetRenderers } from "./renderers.js";
import { useDatasets } from "./useDatasets.js";
import { WidgetFrame } from "./widgetFrame.js";

export interface DashboardViewerProps {
  document: DashboardDocument;
  provider: DatasetProvider;
  /** Renderers by widget type. Defaults to the built-ins; spread them to add your own. */
  renderers?: WidgetRenderers;
  /** Overrides the document's theme mode. */
  theme?: "light" | "dark" | "system";
  className?: string;
}

const darkQuery = "(prefers-color-scheme: dark)";
const subscribeScheme = (cb: () => void) => {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mql = window.matchMedia(darkQuery);
  mql.addEventListener("change", cb);
  return () => mql.removeEventListener("change", cb);
};
const systemDark = () => typeof window !== "undefined" && !!window.matchMedia?.(darkQuery).matches;

/** Re-render whenever a Dashboard engine instance changes (SDK, agent or editor commands). */
export function useDashboardDocument(dashboard: Dashboard): DashboardDocument {
  return useSyncExternalStore(
    dashboard.subscribe,
    () => dashboard.document,
    () => dashboard.document,
  );
}

/** The document's theme resolved against an optional mode override and the OS preference. */
export function useResolvedTheme(
  doc: DashboardDocument,
  override?: "light" | "dark" | "system",
): ResolvedTheme {
  const prefersDark = useSyncExternalStore(subscribeScheme, systemDark, () => false);
  const mode = override ?? doc.theme?.mode ?? "light";
  const dark = mode === "dark" || (mode === "system" && prefersDark);
  return useMemo(() => resolveTheme(doc.theme, dark), [doc.theme, dark]);
}

/** Props for the grid root shared by viewer and editor canvas. */
export function dashboardRootProps(
  doc: DashboardDocument,
  theme: ResolvedTheme,
  className?: string,
) {
  return {
    className: `tauler-dashboard${className ? ` ${className}` : ""}`,
    "data-theme": theme.dark ? "dark" : "light",
    style: {
      "--tauler-columns": doc.layout.columns,
      "--tauler-row-height": `${doc.layout.rowHeight}px`,
      ...themeVariables(doc.theme),
    } as CSSProperties,
  };
}

/**
 * Read-only dashboard: renders the document's grid layout, runs each dataset once through the
 * provider, isolates failures per widget. No editor code is imported.
 */
export function DashboardViewer({
  document: doc,
  provider,
  renderers = builtinRenderers,
  theme: themeOverride,
  className,
}: DashboardViewerProps) {
  const datasets = useDatasets(doc, provider);
  const theme = useResolvedTheme(doc, themeOverride);
  return (
    <div {...dashboardRootProps(doc, theme, className)}>
      {doc.layout.items.map((item) => {
        const widget = doc.widgets[item.widgetId];
        if (!widget) return null;
        return (
          <WidgetFrame
            key={item.widgetId}
            item={item}
            content={{
              id: item.widgetId,
              widget,
              state: widget.dataset ? datasets[widget.dataset] : undefined,
              renderers,
              theme,
            }}
          />
        );
      })}
    </div>
  );
}
