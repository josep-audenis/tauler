import type { Widget } from "@tauler/core";
import { type CSSProperties, useMemo, useRef, useState } from "react";
import { DIMMED } from "./chartOptions.js";
import { useRowWindow } from "./rowWindow.js";
import type { Timeline, TimelineItem } from "./timeline.js";

/** Rows listed per problem before "N more". */
const PROBLEMS_SHOWN = 50;

interface Tip {
  item: TimelineItem;
  /** Kept, because the next data may have other rows. */
  dates: string;
  row: HTMLElement;
  style: CSSProperties;
}

/** A timeline as a table: one row per item, under an axis that stays in view. */
export function TimelineView({
  widget,
  timeline,
  isSelected,
  onSelect,
}: {
  widget: Widget;
  timeline: Timeline;
  /** Present while something is selected; other rows are dimmed. */
  isSelected: ((row: number) => boolean) | undefined;
  onSelect: ((row: number) => void) | undefined;
}) {
  const options = (widget.options ?? {}) as {
    legend?: { show?: boolean; position?: string };
    tooltip?: boolean;
  };
  const { items, groups, ticks, today, problems, dates } = timeline;
  const rows = useRowWindow(items.length);
  const root = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const showTip = (item: TimelineItem, row: HTMLElement) => {
    const box = root.current?.getBoundingClientRect();
    if (!box || options.tooltip === false) return;
    const at = row.getBoundingClientRect();
    const track = row.lastElementChild?.getBoundingClientRect() ?? at;
    const below = at.bottom < box.top + box.height / 2;
    setTip({
      item,
      dates: dates(item),
      row,
      style: {
        left: track.left - box.left,
        ...(below ? { top: at.bottom - box.top } : { bottom: box.bottom - at.top }),
      },
    });
  };
  const hideTip = () => setTip(null);

  const spacer = (height: number) =>
    height > 0 && (
      // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a layout-only row, never focusable; hidden so it is not read as an empty row.
      <tr aria-hidden="true">
        <td colSpan={2} style={{ height, padding: 0, border: 0 }} />
      </tr>
    );
  const showLegend = groups.length > 0 && (options.legend?.show ?? groups.length > 1);
  // Not drawn again on every scroll and hover: there may be many groups.
  const legend = useMemo(
    () =>
      showLegend && (
        <ul className="tauler-timeline-legend">
          {groups.map(({ name, color }) => (
            <li key={name}>
              <i style={{ background: color }} />
              {name}
            </li>
          ))}
        </ul>
      ),
    [showLegend, groups],
  );
  return (
    <div ref={root} className="tauler-timeline" data-legend={options.legend?.position ?? "top"}>
      {legend}
      <div className="tauler-timeline-main">
        {items.length === 0 ? (
          <p className="tauler-empty">No row has dates to show</p>
        ) : (
          <div
            className="tauler-table-wrap"
            ref={rows.ref}
            onScroll={() => tip && (tip.row.isConnected ? showTip(tip.item, tip.row) : hideTip())}
          >
            <table
              className="tauler-table tauler-timeline-rows"
              aria-rowcount={rows.virtual ? items.length + 1 : undefined}
              style={
                {
                  "--tauler-today": `${today}%`,
                  "--tauler-ticks-image": ticks.map(() => "var(--tauler-tick)").join() || "none",
                  "--tauler-ticks-at": ticks.map(({ at }) => `${at}% 0`).join() || "0 0",
                } as CSSProperties
              }
            >
              <thead>
                <tr>
                  <th scope="col" className="tauler-timeline-head">
                    {widget.encoding?.label?.title ?? widget.encoding?.label?.field}
                  </th>
                  <th scope="col" className="tauler-timeline-head">
                    <span className="tauler-hidden">Dates</span>
                    <div className="tauler-timeline-axis" aria-hidden="true">
                      {today !== undefined && <b>Today</b>}
                      {ticks.map(
                        ({ at, text }) =>
                          // No room for the text at the end of the axis.
                          at < 90 && (
                            <span
                              key={at}
                              className="tauler-timeline-tick"
                              style={{ left: `${at}%` }}
                            >
                              {text}
                            </span>
                          ),
                      )}
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {spacer(rows.before)}
                {items.slice(rows.start, rows.end).map((item, i) => {
                  const selected = isSelected?.(item.row);
                  return (
                    <tr
                      key={item.row}
                      aria-rowindex={rows.virtual ? rows.start + i + 2 : undefined}
                      className={onSelect && "tauler-clickable"}
                      onClick={onSelect && (() => onSelect(item.row))}
                      onMouseEnter={(e) => showTip(item, e.currentTarget)}
                      onMouseLeave={hideTip}
                      onFocus={(e) => showTip(item, e.currentTarget)}
                      onBlur={hideTip}
                      onKeyDown={(e) => e.key === "Escape" && hideTip()}
                    >
                      <th scope="row" className="tauler-timeline-label">
                        {onSelect ? (
                          <button
                            type="button"
                            className="tauler-timeline-button"
                            aria-pressed={selected ?? false}
                          >
                            {item.label}
                          </button>
                        ) : (
                          item.label
                        )}
                      </th>
                      <td
                        className="tauler-timeline-track"
                        data-today={today === undefined ? undefined : ""}
                      >
                        <div
                          className="tauler-timeline-bar"
                          data-open={item.open ? "" : undefined}
                          style={{
                            left: `${item.left}%`,
                            width: `${item.width}%`,
                            backgroundColor: item.color,
                            opacity: selected === false ? DIMMED : undefined,
                          }}
                        />
                        <span className="tauler-hidden">
                          {dates(item)}
                          {item.group !== undefined && `, ${item.group}`}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {spacer(rows.after)}
              </tbody>
            </table>
          </div>
        )}
        <div className="tauler-map-notes">
          {options.legend?.show !== false && items.some((item) => item.open) && (
            <span>
              <i className="tauler-timeline-bar tauler-timeline-key" data-open="" /> No end date
            </span>
          )}
          {problems.map(({ text, labels }) => (
            <details key={text(2)}>
              <summary>{text(labels.length)}</summary>
              <ul>
                {labels.slice(0, PROBLEMS_SHOWN).map((label, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: labels repeat, and the list never reorders.
                  <li key={i}>{label}</li>
                ))}
                {labels.length > PROBLEMS_SHOWN && <li>{labels.length - PROBLEMS_SHOWN} more</li>}
              </ul>
            </details>
          ))}
        </div>
      </div>
      {tip && (
        // The row itself says the same to screen readers.
        <div className="tauler-timeline-tip" aria-hidden="true" style={tip.style}>
          <strong>{tip.item.label}</strong>
          {tip.item.group !== undefined && (
            <span>
              <i style={{ background: tip.item.color }} />
              {tip.item.group}
            </span>
          )}
          <span>{tip.dates}</span>
        </div>
      )}
    </div>
  );
}
