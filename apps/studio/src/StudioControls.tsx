import { StudioArt } from "./StudioArt.js";
import { VisualIcon } from "./VisualIcon.js";

const paths = {
  upload: "M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5",
  download: "M12 3v13m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  open: "M3 19V5a1 1 0 0 1 1-1h5l3 3h7a1 1 0 0 1 1 1v3H6l-3 8h16l3-8h-2",
  new: "M5 3h9l5 5v13H5ZM14 3v6h5M9 14h6m-3-3v6",
  sample: "M3 4h18v16H3ZM3 9h18M3 14.5h18M9 9v11",
  gateway: "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0Zm0 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
  check: "M4 12l5 5L20 6",
  close: "m6 6 12 12M6 18 18 6",
  docs: "M4 4h7l1 2 1-2h7v15h-7l-1 1-1-1H4ZM12 6v14",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

const shortNames: Record<string, string> = {
  "line-chart": "Line",
  "area-chart": "Area",
  "bar-chart": "Bar",
  "combo-chart": "Combo",
  "scatter-chart": "Scatter",
  "pie-chart": "Pie",
  "funnel-chart": "Funnel",
  "waterfall-chart": "Waterfall",
  "radar-chart": "Radar",
  "candlestick-chart": "Candles",
  kpi: "KPI",
  text: "Text",
};

export function visualLabel(type: string, name: string) {
  return (
    <>
      <VisualIcon type={type} />
      <span>{shortNames[type] ?? name}</span>
    </>
  );
}

export function EditorPanels({
  panel,
  setPanel,
}: {
  panel: string;
  setPanel: (panel: string) => void;
}) {
  return (
    <fieldset className="editor-panels" aria-label="Editor panels">
      {["Visuals", "Canvas", "Settings"].map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={name === panel}
          onClick={() => setPanel(name)}
        >
          {name}
        </button>
      ))}
    </fieldset>
  );
}

interface StartProps {
  hasData: boolean;
  onImport: () => void;
  onSample: () => void;
  add: ((type: string) => void) | undefined;
}

export function CanvasStart({ hasData, onImport, onSample, add }: StartProps) {
  return (
    <div className="studio-start">
      <StudioArt />
      {hasData ? (
        <>
          <h1>
            Choose a <em>visual.</em>
          </h1>
          <p>
            Pick a starting point or drag a visual onto the canvas. You can change its fields in the
            inspector.
          </p>
          {add && (
            <div className="studio-choices">
              {Object.entries({ "line-chart": "Line", "bar-chart": "Bar", table: "Table" }).map(
                ([type, label]) => (
                  <button
                    type="button"
                    key={type}
                    aria-label={`Add ${label} to page`}
                    onClick={() => add(type)}
                  >
                    <VisualIcon type={type} />
                    {label}
                  </button>
                ),
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <h1>
            Start with <em>data.</em>
          </h1>
          <p>Drop a CSV or JSON file here, import one, or explore Studio with sample data.</p>
          <div className="studio-choices">
            <button type="button" className="studio-primary" onClick={onImport}>
              <Icon name="upload" />
              Import a file
            </button>
            <button type="button" onClick={onSample}>
              <Icon name="sample" />
              Use sample
            </button>
          </div>
        </>
      )}
    </div>
  );
}
