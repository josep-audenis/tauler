import {
  type Dashboard,
  type DashboardDocument,
  isUnset,
  type JsonValue,
  pageOf,
  type VariableValues,
  variableDefault,
  variableValueProblem,
} from "@tauler/core";
import type { DatasetProvider } from "@tauler/data";
import {
  type CSSProperties,
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type ResolvedTheme, resolveTheme, themeVariables } from "./format.js";
import { builtinRenderers, type WidgetRenderers } from "./renderers.js";
import { useDatasets, widgetDataKey } from "./useDatasets.js";
import { WidgetFrame } from "./widgetFrame.js";

export interface DashboardViewerProps {
  document: DashboardDocument;
  provider: DatasetProvider;
  /** Renderers by widget type. Defaults to the built-ins; spread them to add your own. */
  renderers?: WidgetRenderers;
  /** Overrides the document's theme mode. */
  theme?: "light" | "dark" | "system";
  className?: string;
  /** Offer a larger view of individual charts and tables. Defaults to true. */
  enableFocus?: boolean;
  /** Current page id (controlled). Default: the first page, then user-chosen. */
  page?: string;
  onPageChange?: (page: string) => void;
  /** Variable values (controlled), e.g. from the URL. Unset ones use the document defaults. */
  variables?: Record<string, JsonValue>;
  /** Initial variable values when uncontrolled. */
  defaultVariables?: Record<string, JsonValue>;
  /** Called with all runtime values whenever a slicer or click changes one. */
  onVariablesChange?: (values: Record<string, JsonValue>) => void;
}

/**
 * Current value of every variable: valid runtime values over document defaults. Unset
 * multi-value variables become [] so widgets can tell them apart. Invalid runtime values (from a
 * URL, say) are ignored rather than breaking the report.
 */
export function currentVariables(
  doc: DashboardDocument,
  runtime: Record<string, JsonValue> = {},
): VariableValues {
  const values: VariableValues = {};
  for (const [id, def] of Object.entries(doc.variables ?? {})) {
    const own = runtime[id];
    const value = own !== undefined && !variableValueProblem(def, own) ? own : variableDefault(def);
    values[id] = def.multiple && isUnset(value) ? [] : value;
  }
  return values;
}

/** Controlled-or-uncontrolled state, the usual React pattern. */
function useControllable<T>(
  value: T | undefined,
  initial: T,
  onChange?: (next: T) => void,
): [T, (next: T) => void] {
  const [own, setOwn] = useState(initial);
  const current = value === undefined ? own : value;
  const set = useCallback(
    (next: T) => {
      if (value === undefined) setOwn(next);
      onChange?.(next);
    },
    [value, onChange],
  );
  return [current, set];
}

/** Variable state for a report: values, plus a setter for slicers and click interactions. */
export function useReportVariables(
  doc: DashboardDocument,
  props: Pick<DashboardViewerProps, "variables" | "defaultVariables" | "onVariablesChange"> = {},
) {
  const [runtime, setRuntime] = useControllable(
    props.variables,
    props.defaultVariables ?? {},
    props.onVariablesChange,
  );
  const values = useMemo(() => currentVariables(doc, runtime), [doc, runtime]);
  // Builds on the latest value, so two calls in one event (a range's start and end) both apply.
  const latest = useRef(runtime);
  latest.current = runtime;
  const setVariable = useCallback(
    (id: string, value: JsonValue) => {
      latest.current = { ...latest.current, [id]: value };
      setRuntime(latest.current);
    },
    [setRuntime],
  );
  return { values, setVariable, runtime, setRuntime };
}

/** Page tabs; renders nothing for single-page reports. */
export function PageTabs({
  doc,
  page,
  onSelect,
}: {
  doc: DashboardDocument;
  page: string | undefined;
  onSelect: (page: string) => void;
}) {
  if (!doc.pages || doc.pages.length < 2) return null;
  return (
    <div className="tauler-pages" role="tablist" aria-label="Pages">
      {doc.pages.map((p) => (
        <button
          key={p.id}
          type="button"
          role="tab"
          aria-selected={p.id === page}
          className="tauler-page-tab"
          onClick={() => onSelect(p.id)}
        >
          {p.title}
        </button>
      ))}
    </div>
  );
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
  enableFocus = true,
  page: pageProp,
  onPageChange,
  ...variableProps
}: DashboardViewerProps) {
  const [chosenPage, setPage] = useControllable(pageProp, doc.pages?.[0]?.id ?? "", onPageChange);
  // A page that no longer exists (document edited) falls back to the first one.
  const page = doc.pages?.some((p) => p.id === chosenPage) ? chosenPage : doc.pages?.[0]?.id;
  const { values, setVariable } = useReportVariables(doc, variableProps);
  const datasets = useDatasets(doc, provider, "used", { variables: values, page });
  const theme = useResolvedTheme(doc, themeOverride);
  const rootProps = dashboardRootProps(doc, theme, doc.pages ? undefined : className);
  const grid = (
    <div {...rootProps}>
      {doc.layout.items
        .filter((item) => pageOf(doc, item) === page)
        .map((item) => {
          const widget = doc.widgets[item.widgetId];
          if (!widget) return null;
          return (
            <WidgetFrame
              key={item.widgetId}
              enableFocus={enableFocus}
              item={item}
              content={{
                id: item.widgetId,
                widget,
                state: datasets[widgetDataKey(doc, widget) ?? ""],
                fieldInfo: doc.datasets[widget.dataset ?? ""]?.fieldInfo,
                renderers,
                theme,
                variables: values,
                setVariable,
              }}
            />
          );
        })}
    </div>
  );
  if (!doc.pages) return grid;
  return (
    <div {...rootProps} className={`tauler-report${className ? ` ${className}` : ""}`}>
      <PageTabs doc={doc} page={page} onSelect={setPage} />
      {grid}
    </div>
  );
}
