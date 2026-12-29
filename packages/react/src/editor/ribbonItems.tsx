import { mergePatch, styleJsonSchema, themeJsonSchema, type WidgetStyle } from "@tauler/core";
import { useId, useMemo } from "react";
import { addPage } from "./PageBar.js";
import {
  type RibbonButton,
  type RibbonContext,
  type RibbonControl,
  RibbonDropdown,
  type RibbonTab,
} from "./Ribbon.js";
import { Field, type JsonSchema } from "./SchemaForm.js";
import { ThemeGallery } from "./themes.js";
import { VisualIcon } from "./VisualIcon.js";
import { VisualButton, VisualGallery, visualFamilies, visualName } from "./visuals.js";
import { DatasetSelect, FieldWell, TitleInput } from "./wells.js";

const icon = (d: string) => (
  <svg aria-hidden="true" viewBox="0 0 24 24">
    <path d={d} />
  </svg>
);

const hasSelection = ({ doc, selected }: RibbonContext) =>
  selected !== null && doc.widgets[selected] !== undefined;
const canFormat = (context: RibbonContext) => context.can.editWidgets && hasSelection(context);
const canTheme = ({ can }: RibbonContext) => can.editWidgets;
const styleOf = ({ doc, selected }: RibbonContext) =>
  selected === null ? undefined : doc.widgets[selected]?.style;

/** `null` resets a value to its default. */
type StylePatch = { [K in keyof WidgetStyle]?: unknown };

function setStyle({ selected, run }: RibbonContext, style: StylePatch) {
  if (selected !== null)
    run("Formatted", { type: "widget.update", payload: { id: selected, changes: { style } } });
}

/** One value of a JSON Schema, with the format pane's control, limits and reset button. */
function SchemaValue({
  source,
  path,
  label,
  value,
  onChange,
}: {
  source: () => Record<string, unknown>;
  path: readonly string[];
  label: string;
  value: unknown;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const { schema, required } = useMemo(() => {
    const parents = path.slice(0, -1);
    const parent = parents.reduce<JsonSchema | undefined>(
      (s, key) => s?.properties?.[key],
      source() as JsonSchema,
    );
    const name = path.at(-1) ?? "";
    return {
      schema: parent?.properties?.[name],
      required: parent?.required?.includes(name) ?? false,
    };
  }, [source, path]);
  if (!schema) return null;
  return (
    <Field
      name={label}
      schema={{ ...schema, title: label }}
      value={path.reduce<unknown>((v, key) => (v as Record<string, unknown>)?.[key], value)}
      fields={[]}
      required={required}
      onChange={(next) =>
        onChange(
          path.reduceRight<unknown>((v, key) => ({ [key]: v }), next) as Record<string, unknown>,
        )
      }
    />
  );
}

const styleField = (label: string, ...path: string[]): RibbonControl => ({
  key: path.join("."),
  render: (context) => (
    // Keyed by visual, so text being typed for one never lands on the next one selected.
    <SchemaValue
      key={context.selected}
      source={styleJsonSchema}
      path={path}
      label={label}
      value={styleOf(context)}
      onChange={(patch) => setStyle(context, patch)}
    />
  ),
});

const themeField = (label: string, ...path: string[]): RibbonControl => ({
  key: path.join("."),
  render: ({ doc, run }) => (
    <SchemaValue
      source={themeJsonSchema}
      path={path}
      label={label}
      value={mergePatch({ mode: "light" }, doc.theme ?? {})}
      onChange={(patch) => run("Theme changed", { type: "theme.update", payload: patch })}
    />
  ),
});

/** The selected visual's title or description. */
function VisualText({
  label,
  name,
  id,
  doc,
  run,
}: Pick<RibbonContext, "doc" | "run"> & {
  label: string;
  name: "title" | "description";
  id: string;
}) {
  const uid = useId();
  return (
    <div className="tauler-row tauler-ribbon-text">
      <label htmlFor={uid}>{label}</label>
      <TitleInput
        id={uid}
        value={doc.widgets[id]?.[name] ?? ""}
        onCommit={(text) =>
          run(`Changed ${name}`, {
            type: "widget.update",
            payload: { id, changes: { [name]: text === "" ? null : text } },
          })
        }
      />
    </div>
  );
}

const textField = (label: string, name: "title" | "description"): RibbonControl => ({
  key: `text-${name}`,
  render: ({ doc, selected, run }) =>
    // Keyed by visual, as the values above.
    selected !== null && (
      <VisualText key={selected} id={selected} label={label} name={name} doc={doc} run={run} />
    ),
});

const align = (value: "left" | "center" | "right", d: string): RibbonButton => ({
  key: `align-${value}`,
  label: `Align title ${value}`,
  icon: icon(d),
  pressed: (context) => styleOf(context)?.title?.align === value,
  onClick: (context) =>
    setStyle(context, {
      title: { align: styleOf(context)?.title?.align === value ? null : value },
    }),
});

/** Every built-in ribbon item, to arrange in tabs of your own. */
export const ribbonItems = {
  duplicate: {
    key: "duplicate",
    label: "Duplicate",
    icon: icon("M9 9h11v11H9ZM5 15H4V4h11v1"),
    large: true,
    enabled: (context) => context.can.addWidgets && hasSelection(context),
    onClick({ dashboard, selected, run, onSelect }) {
      const before = new Set(Object.keys(dashboard.document.widgets));
      if (run("Duplicated", { type: "widget.duplicate", payload: { id: selected } }))
        onSelect(Object.keys(dashboard.document.widgets).find((id) => !before.has(id)) ?? selected);
    },
  },
  delete: {
    key: "delete",
    label: "Delete",
    icon: icon("M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"),
    large: true,
    enabled: (context) => context.can.deleteWidgets && hasSelection(context),
    onClick({ selected, run, onSelect }) {
      if (run("Deleted", { type: "widget.remove", payload: { id: selected } })) onSelect(null);
    },
  },
  showTitle: {
    key: "show-title",
    label: "Show title",
    icon: icon("M5 7V4h14v3M12 4v16M9 20h6"),
    pressed: (context) => hasSelection(context) && styleOf(context)?.title?.show !== false,
    onClick: (context) =>
      setStyle(context, {
        title: { show: styleOf(context)?.title?.show === false ? null : false },
      }),
  },
  boldTitle: {
    key: "bold-title",
    label: "Bold title",
    icon: icon("M7 4h6a4 4 0 0 1 0 8H7ZM7 12h7a4 4 0 0 1 0 8H7Z"),
    pressed: (context) => styleOf(context)?.title?.fontWeight === "bold",
    onClick: (context) =>
      setStyle(context, {
        title: { fontWeight: styleOf(context)?.title?.fontWeight === "bold" ? null : "bold" },
      }),
  },
  alignLeft: align("left", "M4 6h16M4 12h10M4 18h13"),
  alignCenter: align("center", "M4 6h16M7 12h10M5.5 18h13"),
  alignRight: align("right", "M4 6h16M10 12h10M7 18h13"),
  titleSize: styleField("Size", "title", "fontSize"),
  titleColor: styleField("Color", "title", "color"),
  border: {
    key: "show-border",
    label: "Show border",
    icon: icon("M4 4h16v16H4Z"),
    pressed: (context) => hasSelection(context) && styleOf(context)?.border?.show !== false,
    onClick: (context) =>
      setStyle(context, {
        border: { show: styleOf(context)?.border?.show === false ? null : false },
      }),
  },
  shadow: {
    key: "shadow",
    label: "Shadow",
    icon: icon("M4 4h13v13H4ZM8 20.5h12.5V8"),
    pressed: (context) => styleOf(context)?.shadow === true,
    onClick: (context) => setStyle(context, { shadow: styleOf(context)?.shadow ? null : true }),
  },
  background: styleField("Fill", "background"),
  borderColor: styleField("Border", "border", "color"),
  cornerRadius: styleField("Corners", "border", "radius"),
  padding: styleField("Padding", "padding"),
  visuals: {
    key: "visuals",
    render: ({ widgets, addVisual, renderVisualLabel }) => (
      <div className="tauler-ribbon-visuals">
        <div className="tauler-ribbon-strip">
          {visualFamilies(widgets).map(([name, defs]) => (
            // biome-ignore lint/a11y/useSemanticElements: a fieldset here would be a second group in the ribbon's own.
            <div key={name} role="group" aria-label={name} className="tauler-ribbon-family">
              <div className="tauler-ribbon-row">
                {defs.map((def) => (
                  <VisualButton
                    key={def.type}
                    def={def}
                    renderVisualLabel={renderVisualLabel}
                    onPick={addVisual}
                    draggable
                  />
                ))}
              </div>
              <span className="tauler-ribbon-caption" aria-hidden="true">
                {name}
              </span>
            </div>
          ))}
        </div>
        <RibbonDropdown
          label="All visuals"
          icon={icon("M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z")}
        >
          {(close) => (
            <VisualGallery
              widgets={widgets}
              renderVisualLabel={renderVisualLabel}
              draggable
              onPick={(type) => {
                close();
                addVisual(type);
              }}
            />
          )}
        </RibbonDropdown>
      </div>
    ),
  },
  changeType: {
    key: "change-type",
    render: ({ doc, selected, widgets, renderVisualLabel, run }) => {
      const current = selected === null ? undefined : doc.widgets[selected]?.type;
      if (current === undefined) return null;
      const def = widgets.get(current);
      return (
        <RibbonDropdown
          label={def ? visualName(def) : current}
          icon={<VisualIcon type={current} />}
        >
          {(close) => (
            <VisualGallery
              widgets={widgets}
              current={current}
              renderVisualLabel={renderVisualLabel}
              onPick={(type) => {
                close();
                if (type !== current)
                  run("Changed visual", {
                    type: "widget.changeType",
                    payload: { id: selected, type },
                  });
              }}
            />
          )}
        </RibbonDropdown>
      );
    },
  },
  titleText: textField("Title", "title"),
  description: textField("Description", "description"),
  fields: {
    key: "fields",
    render: ({ doc, selected, widgets, datasets, run, can }) => {
      const def = selected === null ? undefined : widgets.get(doc.widgets[selected]?.type ?? "");
      if (selected === null || !def) return null;
      const channels = Object.entries(def.channels);
      if (channels.length === 0 && !def.requiresDataset)
        return <span className="tauler-muted">This visual shows no data.</span>;
      return (
        <div className="tauler-ribbon-fields">
          <DatasetSelect doc={doc} id={selected} run={run} />
          {channels.map(([channel, spec]) => (
            <FieldWell
              key={channel}
              doc={doc}
              id={selected}
              channel={channel}
              spec={spec}
              datasets={datasets}
              run={run}
              canEdit={can.editWidgets}
            />
          ))}
        </div>
      );
    },
  },
  settings: {
    key: "settings",
    label: "All settings",
    icon: icon("M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5"),
    large: true,
    pressed: ({ panels }) => panels.inspector,
    onClick: ({ togglePanel }) => togglePanel("inspector"),
  },
  themes: { key: "themes", render: (context) => <ThemeGallery {...context} /> },
  newPage: {
    key: "new-page",
    label: "Blank page",
    icon: icon("M6 3h8l5 5v13H6ZM14 3v5h5M12.5 12v6M9.5 15h6"),
    large: true,
    enabled: ({ can }) => can.editLayout,
    onClick: ({ doc, run, onPage }) => addPage(doc, run, onPage),
  },
  themeMode: themeField("Mode", "mode"),
  fontFamily: themeField("Font", "fontFamily"),
  fontSize: themeField("Size", "fontSize"),
  pageColor: themeField("Page", "background"),
  widgetColor: themeField("Visuals", "surface"),
  textColor: themeField("Text", "text"),
  widgetBorderColor: themeField("Borders", "border"),
  widgetGap: themeField("Spacing", "gap"),
  widgetRadius: themeField("Corners", "radius"),
} satisfies Record<string, RibbonButton | RibbonControl>;

const t = ribbonItems;

/** The editor's ribbon unless the host passes its own tabs. */
export const defaultRibbonTabs: readonly RibbonTab[] = [
  {
    key: "home",
    label: "Home",
    groups: [
      { label: "Visual", enabled: hasSelection, rows: [[t.duplicate, t.delete]] },
      {
        label: "Title",
        enabled: canFormat,
        rows: [
          [t.showTitle, t.boldTitle, t.alignLeft, t.alignCenter, t.alignRight],
          [t.titleSize, t.titleColor],
        ],
      },
      {
        label: "Frame",
        enabled: canFormat,
        rows: [
          [t.border, t.shadow, t.background, t.borderColor],
          [t.cornerRadius, t.padding],
        ],
      },
    ],
  },
  {
    key: "insert",
    label: "Insert",
    groups: [
      { label: "Page", rows: [[t.newPage]] },
      { label: "Visuals", enabled: ({ can }) => can.addWidgets, rows: [[t.visuals]] },
    ],
  },
  {
    key: "design",
    label: "Design",
    groups: [
      { label: "Themes", enabled: canTheme, rows: [[t.themes]] },
      { label: "Text", enabled: canTheme, rows: [[t.fontFamily], [t.fontSize, t.themeMode]] },
      {
        label: "Colors",
        enabled: canTheme,
        rows: [
          [t.pageColor, t.textColor],
          [t.widgetColor, t.widgetBorderColor],
        ],
      },
      { label: "Layout", enabled: canTheme, rows: [[t.widgetGap], [t.widgetRadius]] },
    ],
  },
  {
    key: "visual",
    label: "Visual",
    when: hasSelection,
    groups: [
      { label: "Type", enabled: canFormat, rows: [[t.changeType]] },
      { label: "Text", enabled: canFormat, rows: [[t.titleText], [t.description]] },
      { label: "Fields", enabled: canFormat, rows: [[t.fields]] },
      { label: "More", rows: [[t.settings]] },
    ],
  },
];
