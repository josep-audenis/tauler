import type { ReactNode } from "react";

/** Tiny chart glyphs for Studio's palette. They inherit editor colours, including the active accent. */
export function VisualIcon({ type }: { type: string }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.35,
  };
  const accent = "var(--te-accent)";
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
          <path d="M6 18v-5h4v5Zm7 0V8h4v10Zm7 0v-7h4v7Z" fill="currentColor" opacity={0.24} />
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
          <path d="M15 4a10 10 0 1 1-9.5 13.1L15 14Z" fill="currentColor" opacity={0.16} />
          <path d="M15 4v10h10A10 10 0 0 0 15 4" fill={accent} />
          <path {...common} d="M15 4a10 10 0 1 1-9.5 13.1L15 14V4Z" />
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
          <path d="M12 15h6v4h-6Z" fill="currentColor" opacity={0.23} />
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
    <svg aria-hidden="true" width="30" height="24" viewBox="0 0 30 24">
      {drawing}
    </svg>
  );
}
