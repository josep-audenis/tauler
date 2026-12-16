import {
  builtinWidgets,
  type JsonValue,
  type LayoutItem,
  missingChannels,
  type TaulerIssue,
  type VariableValues,
  validateWidgetFields,
  type Widget,
  type WidgetRegistry,
  type WidgetStyle,
} from "@tauler/core";
import { Component, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import type { ResolvedTheme } from "./format.js";
import type { WidgetRenderers } from "./renderers.js";
import type { DatasetState } from "./useDatasets.js";

class WidgetBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    return this.state.error ? (
      <Problem
        title="Widget crashed"
        issues={[
          { code: "RENDER_ERROR", message: this.state.error.message, path: "", severity: "error" },
        ]}
      />
    ) : (
      this.props.children
    );
  }
}

export function Problem({ title, issues }: { title: string; issues: TaulerIssue[] }) {
  return (
    <div className="tauler-problem" role="alert">
      <strong>{title}</strong>
      <ul>
        {issues.map((i) => (
          <li key={`${i.code}${i.path}`}>
            <code>{i.code}</code> {i.message}
            {Array.isArray(i.details?.availableFields) && (
              <span className="tauler-hint">
                {" "}
                Available: {(i.details.availableFields as string[]).join(", ")}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface WidgetContentProps {
  id: string;
  widget: Widget;
  state: DatasetState | undefined;
  renderers: WidgetRenderers;
  theme: ResolvedTheme;
  /** Widget definitions, to tell incomplete visuals apart. Default: built-ins. */
  widgets?: WidgetRegistry;
  variables?: VariableValues;
  setVariable?: ((id: string, value: JsonValue) => void) | undefined;
}

/** Loading, data errors, missing fields, unknown types, renderer crashes: all contained here. */
export function WidgetContent({
  id,
  widget,
  state,
  renderers,
  theme,
  widgets = builtinWidgets,
  variables,
  setVariable,
}: WidgetContentProps) {
  const shared = {
    id,
    widget,
    theme,
    ...(variables ? { variables } : {}),
    ...(setVariable ? { setVariable } : {}),
  };
  const Renderer = renderers[widget.type];
  const def = widgets.get(widget.type);
  const missing = missingChannels(widget, widgets);
  let body: ReactNode;
  if (Renderer && ((def?.requiresDataset && !widget.dataset) || missing.length > 0)) {
    body = (
      <p className="tauler-empty tauler-incomplete">
        {def?.requiresDataset && !widget.dataset
          ? "Choose a dataset"
          : `Choose fields: ${missing.join(", ")}`}
      </p>
    );
  } else if (!Renderer) {
    body = (
      <Problem
        title="Unsupported widget"
        issues={[
          {
            code: "UNKNOWN_WIDGET_TYPE",
            message: `No renderer for "${widget.type}".`,
            path: `/widgets/${id}/type`,
            severity: "error",
          },
        ]}
      />
    );
  } else if (!widget.dataset) {
    body = <Renderer {...shared} frame={undefined} />;
  } else if (!state || state.status === "loading") {
    body = (
      <div className="tauler-loading" aria-busy="true">
        Loading…
      </div>
    );
  } else if (state.status === "error") {
    body = <Problem title="Data unavailable" issues={state.errors} />;
  } else {
    const fieldIssues = validateWidgetFields(
      id,
      widget,
      state.frame.fields.map((f) => f.name),
    );
    body =
      fieldIssues.length > 0 ? (
        <Problem title="Invalid field" issues={fieldIssues} />
      ) : (
        <Renderer {...shared} frame={state.frame} />
      );
  }
  return <WidgetBoundary key={JSON.stringify(widget)}>{body}</WidgetBoundary>;
}

/** Grid placement plus the widget's container formatting, as inline CSS custom properties and styles. */
export function widgetFrameStyle(item: LayoutItem, style: WidgetStyle | undefined): CSSProperties {
  const css: Record<string, string | number> = {
    "--x": item.x + 1,
    "--y": item.y + 1,
    "--w": item.w,
    "--h": item.h,
  };
  if (style?.background) css.background = style.background;
  if (style?.padding !== undefined) css["--tauler-widget-padding"] = `${style.padding}px`;
  const border = style?.border;
  if (border?.show === false) css.borderColor = "transparent";
  else {
    if (border?.color) css.borderColor = border.color;
    if (border?.width !== undefined) css.borderWidth = border.width;
  }
  if (border?.radius !== undefined) css.borderRadius = border.radius;
  if (style?.shadow) css.boxShadow = "0 1px 2px rgb(0 0 0 / 0.06), 0 4px 12px rgb(0 0 0 / 0.08)";
  return css as CSSProperties;
}

function titleStyle(style: WidgetStyle | undefined): CSSProperties | undefined {
  const t = style?.title;
  if (!t) return undefined;
  return {
    ...(t.color ? { color: t.color } : {}),
    ...(t.fontSize ? { fontSize: t.fontSize } : {}),
    ...(t.fontWeight ? { fontWeight: { normal: 400, medium: 500, bold: 700 }[t.fontWeight] } : {}),
    ...(t.align ? { textAlign: t.align } : {}),
  };
}

export interface WidgetFrameProps
  extends Omit<HTMLAttributes<HTMLElement>, "children" | "content"> {
  item: LayoutItem;
  content: WidgetContentProps;
  /** Extra overlay content (editor handles). */
  children?: ReactNode;
}

/** One placed, styled widget: shared by the viewer and the editor canvas. */
export function WidgetFrame({
  item,
  content,
  children,
  className,
  style,
  ...rest
}: WidgetFrameProps) {
  const { widget } = content;
  const showTitle =
    widget.title !== undefined && widget.title !== "" && widget.style?.title?.show !== false;
  return (
    <section
      {...rest}
      className={`tauler-widget${className ? ` ${className}` : ""}`}
      style={{ ...widgetFrameStyle(item, widget.style), ...style }}
      aria-label={widget.title || item.widgetId}
      data-widget-id={item.widgetId}
    >
      {showTitle && (
        <h2 className="tauler-widget-title" style={titleStyle(widget.style)}>
          {widget.title}
        </h2>
      )}
      {widget.description && <p className="tauler-widget-description">{widget.description}</p>}
      <div className="tauler-widget-body">
        <WidgetContent {...content} />
      </div>
      {children}
    </section>
  );
}
