import type { ReactNode } from "react";

/**
 * What a visual type looks like, in small. Drawn in the report's first two data colours, which the
 * editor sets as `--te-visual` and `--te-visual-2`; unknown types get a generic chart.
 */
export function VisualIcon({ type }: { type: string }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.35,
  };
  const accent = "var(--te-visual, currentColor)";
  const second = "var(--te-visual-2, currentColor)";
  let drawing: ReactNode;

  switch (type) {
    case "line-chart":
      drawing = (
        <path {...common} d="M3 19h24M4 16l5-5 5 3 5-7 7 4" stroke={accent} strokeWidth={1.8} />
      );
      break;
    case "area-chart":
      drawing = (
        <>
          <path {...common} d="M3 19h24M4 16l5-5 5 3 5-7 7 4v8H4Z" fill={accent} opacity={0.18} />
          <path {...common} d="M4 16l5-5 5 3 5-7 7 4" stroke={accent} strokeWidth={1.8} />
        </>
      );
      break;
    case "bar-chart":
      drawing = (
        <>
          <path {...common} d="M3 19h24" />
          <path d="M6 18v-6h4v6Zm7 0V7h4v11Zm7 0v-9h4v9Z" fill={accent} />
        </>
      );
      break;
    case "combo-chart":
      drawing = (
        <>
          <path {...common} d="M3 19h24" />
          <path d="M6 18v-5h4v5Zm7 0V8h4v10Zm7 0v-7h4v7Z" fill={second} opacity={0.75} />
          <path {...common} d="M5 12l5-3 5 3 4-6 5 3" stroke={accent} strokeWidth={1.7} />
        </>
      );
      break;
    case "scatter-chart":
      drawing = (
        <>
          <path {...common} d="M4 4v15h22" />
          <g fill={accent}>
            <circle cx="8" cy="15" r="1.8" />
            <circle cx="13" cy="9" r="1.8" />
            <circle cx="18" cy="13" r="1.8" />
            <circle cx="23" cy="6" r="1.8" />
          </g>
        </>
      );
      break;
    case "pie-chart":
      drawing = (
        <>
          <path d="M15 4a10 10 0 1 1-9.5 13.1L15 14Z" fill={second} opacity={0.75} />
          <path d="M15 4v10h10A10 10 0 0 0 15 4" fill={accent} />
          <path {...common} d="M15 4a10 10 0 1 1-9.5 13.1L15 14V4Z" />
        </>
      );
      break;
    case "histogram":
      drawing = (
        <>
          <path {...common} d="M3 19h24" />
          <path d="M5 18v-4h4v4Zm5 0V9h4v9Zm5 0V5h4v13Zm5 0v-7h4v7Z" fill={accent} />
        </>
      );
      break;
    case "box-plot":
      drawing = (
        <>
          <path {...common} d="M9 4v4m0 6v5M6 4h6M6 19h6M21 6v4m0 6v3M18 6h6M18 19h6" />
          <path {...common} d="M5 8h8v6H5Zm12 2h8v6h-8Z" stroke={accent} strokeWidth={1.8} />
          <path {...common} d="M5 11h8m4 2h8" stroke={accent} />
        </>
      );
      break;
    case "funnel-chart":
      drawing = (
        <>
          <path d="M3 4h24l-4 5H7Z" fill={accent} />
          <path d="M8 10.5h14L19.5 15h-9Z" fill={accent} opacity={0.55} />
          <path d="M11 16.5h8L17.5 20h-5Z" fill={second} opacity={0.75} />
        </>
      );
      break;
    case "waterfall-chart":
      drawing = (
        <>
          <path {...common} d="M3 20h24" />
          <path {...common} d="M5 19V6h4v13" stroke={accent} strokeWidth={1.6} />
          <path d="M11 5h4v6h-4Zm6 6h4v4h-4Z" fill={accent} />
          <path d="M23 15h4v4h-4Z" fill={second} opacity={0.75} />
        </>
      );
      break;
    case "treemap":
      drawing = (
        <>
          <path d="M4 4h12v16H4Z" fill={accent} />
          <path d="M17.5 4H26v9h-8.5Z" fill={accent} opacity={0.5} />
          <path d="M17.5 14.5H26V20h-8.5Z" fill={second} opacity={0.75} />
        </>
      );
      break;
    case "sunburst":
      drawing = (
        <>
          <circle cx="15" cy="12" r="4" fill="none" stroke={accent} strokeWidth={3} />
          <path {...common} d="M15 3a9 9 0 0 1 8.5 12" stroke={accent} strokeWidth={2.4} />
          <path {...common} d="M20.5 19A9 9 0 1 1 11 4" strokeWidth={2.4} opacity={0.3} />
        </>
      );
      break;
    case "sankey":
      drawing = (
        <>
          <path {...common} d="M5 7c10 0 10 9 20 9" stroke={accent} strokeWidth={5} opacity={0.5} />
          <path {...common} d="M5 17c10 0 10-10 20-10" strokeWidth={3} opacity={0.25} />
          <path {...common} d="M4 4v6m0 4v6M26 4v6m0 3v7" strokeWidth={2} />
        </>
      );
      break;
    case "heatmap":
      drawing = (
        <>
          <path d="M4 4h6v7H4Zm14 0h6v7h-6ZM11 13h6v7h-6Z" fill={accent} opacity={0.35} />
          <path d="M11 4h6v7h-6Zm7 9h6v7h-6Z" fill={accent} />
          <path d="M4 13h6v7H4Z" fill={second} opacity={0.75} />
        </>
      );
      break;
    case "radar-chart":
      drawing = (
        <>
          <path {...common} d="m15 2 10 7.5L21 21H9L5 9.5Z" />
          <path d="m15 6 6 5-3 7h-6l-3.5-7Z" fill={accent} opacity={0.25} />
          <path {...common} d="m15 6 6 5-3 7h-6l-3.5-7Z" stroke={accent} strokeWidth={1.7} />
        </>
      );
      break;
    case "candlestick-chart":
      drawing = (
        <>
          <path {...common} d="M7 5v3m0 8v4M15 3v4m0 7v4M23 4v3m0 7v3" />
          <path {...common} d="M5 8h4v8H5Zm16-1h4v7h-4Z" stroke={accent} strokeWidth={1.6} />
          <path d="M13 7h4v7h-4Z" fill={accent} />
        </>
      );
      break;
    case "timeline":
      drawing = (
        <>
          <path {...common} d="M20 3v18" />
          <path d="M4 5h12v3.5H4Zm5 6h15v3.5H9Z" fill={accent} />
          <path d="M6 17h10v3.5H6Z" fill={second} opacity={0.75} />
        </>
      );
      break;
    case "region-map":
      drawing = (
        <>
          <path d="m11 4 8 3v13l-8-3Z" fill={accent} opacity={0.35} />
          <path {...common} d="m4 7 7-3 8 3 7-3v13l-7 3-8-3-7 3ZM11 4v13M19 7v13" />
        </>
      );
      break;
    case "pin-map":
      drawing = (
        <>
          <path {...common} d="M9 16H6l-3 5h24l-3-5h-3" />
          <path
            {...common}
            d="M15 18s5-5.5 5-10a5 5 0 0 0-10 0c0 4.5 5 10 5 10Z"
            stroke={accent}
            strokeWidth={1.8}
          />
          <circle cx="15" cy="8" r="1.8" fill={accent} />
        </>
      );
      break;
    case "gauge":
      drawing = (
        <>
          <path {...common} d="M5 18a10 10 0 0 1 20 0" strokeWidth={3.5} opacity={0.22} />
          <path {...common} d="M5 18a10 10 0 0 1 15.5-8.3" stroke={accent} strokeWidth={3.5} />
          <path {...common} d="m15 18 5-6" strokeWidth={1.8} />
          <circle cx="15" cy="18" r="1.6" fill="currentColor" />
        </>
      );
      break;
    case "kpi":
      drawing = (
        <>
          <rect {...common} x="3" y="4" width="24" height="16" rx="2.5" />
          <path d="M7 14h8" stroke={accent} strokeWidth={2.3} strokeLinecap="round" />
          <path {...common} d="m18 15 3-3 3 2" stroke={accent} strokeWidth={1.7} />
        </>
      );
      break;
    case "table":
      drawing = (
        <>
          <rect {...common} x="3" y="4" width="24" height="16" rx="1.5" />
          <path {...common} d="M3 9h24M3 14h24M11 4v16M20 4v16" />
          <path d="M4 5h22v3H4Z" fill={accent} opacity={0.25} />
        </>
      );
      break;
    case "matrix":
      drawing = (
        <>
          <rect {...common} x="4" y="4" width="22" height="16" rx="1.5" />
          <path
            d="M5 5h6v4H5Zm7 0h6v4h-6Zm7 0h6v4h-6ZM5 10h6v4H5Zm7 0h6v4h-6Zm7 0h6v4h-6ZM5 15h6v4H5Z"
            fill={accent}
            opacity={0.36}
          />
          <path d="M12 15h6v4h-6Z" fill={second} opacity={0.75} />
        </>
      );
      break;
    case "text":
      drawing = (
        <>
          <rect {...common} x="4" y="4" width="22" height="16" rx="2" />
          <path {...common} d="M8 9h14M8 13h10M8 17h7" />
          <path d="M8 9h8" stroke={accent} strokeWidth={1.8} strokeLinecap="round" />
        </>
      );
      break;
    case "slicer":
      drawing = (
        <>
          <rect {...common} x="3" y="4" width="24" height="16" rx="2.5" />
          <rect x="6" y="7" width="8" height="3" rx="1.5" fill={accent} />
          <path {...common} d="M17 8.5h6M6 14h17M6 17h12" />
        </>
      );
      break;
    default:
      drawing = (
        <>
          <rect {...common} x="4" y="4" width="22" height="16" rx="2" />
          <path {...common} d="M8 16 12 12l4 2 5-6" stroke={accent} strokeWidth={1.8} />
        </>
      );
  }

  return (
    <svg className="tauler-visual-icon" aria-hidden="true" viewBox="0 0 30 24">
      {drawing}
    </svg>
  );
}
