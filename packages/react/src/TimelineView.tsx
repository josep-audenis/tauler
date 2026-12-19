import type { Widget } from "@tauler/core";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  /** Under or over a row, at its dates. */
  const place = (row: HTMLElement): CSSProperties => {
    const box = (root.current ?? row).getBoundingClientRect();
    const at = row.getBoundingClientRect();
    const track = row.lastElementChild?.getBoundingClientRect() ?? at;
    return {
      left: track.left - box.left,
      ...(at.bottom < box.top + box.height / 2
        ? { top: at.bottom - box.top }
        : { bottom: box.bottom - at.top }),
    };
  };
  const showTip = (item: TimelineItem, row: HTMLElement) =>
    options.tooltip !== false && setTip({ item, dates: dates(item), row, style: place(row) });
  const hideTip = () => setTip(null);

  // One row takes the Tab key and the arrow keys move it, so that a long list is one stop.
  const [chosen, setActive] = useState({ index: 0 });
  const active = Math.min(chosen.index, items.length - 1);
  const moved = useRef(false);
  // The active row is rendered even out of view, so it can take the focus right away.
  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    const row = rows.ref.current?.querySelector<HTMLElement>('tbody tr[tabindex="0"]');
    row?.focus({ preventScroll: true });
    // Unlike the scrolling of focus(), this moves no further than needed. jsdom has none.
    row?.scrollIntoView?.({ block: "nearest" });
  });
  const onKeyDown = (e: KeyboardEvent<HTMLElement>, index: number) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const visible = (rows.ref.current?.clientHeight ?? 0) / rows.height;
    const page = Math.max(1, Math.floor(visible) - 2);
    const to = new Map([
      ["ArrowDown", index + 1],
      ["ArrowUp", index - 1],
      ["PageDown", index + page],
      ["PageUp", index - page],
      ["Home", 0],
      ["End", items.length - 1],
    ]).get(e.key);
    if (e.key === "Escape") hideTip();
    else if (to !== undefined) {
      e.preventDefault();
      const row = Math.min(items.length - 1, Math.max(0, to));
      if (row === index) e.currentTarget.scrollIntoView?.({ block: "nearest" });
      else {
        moved.current = true;
        // A new object renders even when data that changed put the focus on another row.
        setActive({ index: row });
      }
    } else if (onSelect && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      const item = items[index];
      if (item) onSelect(item.row);
    }
  };

  const renderRow = (item: TimelineItem, index: number) => {
    const selected = isSelected?.(item.row);
    return (
      <tr
        key={item.row}
        aria-rowindex={index + 2}
        aria-selected={onSelect && (selected ?? false)}
        tabIndex={index === active ? 0 : -1}
        className={onSelect && "tauler-clickable"}
        onClick={onSelect && (() => onSelect(item.row))}
        onKeyDown={(e) => onKeyDown(e, index)}
        onMouseEnter={(e) => showTip(item, e.currentTarget)}
        onMouseLeave={hideTip}
        onFocus={(e) => {
          setActive((now) => (now.index === index ? now : { index }));
          showTip(item, e.currentTarget);
        }}
        onBlur={hideTip}
      >
        <th scope="row" className="tauler-timeline-label">
          {item.label}
        </th>
        <td className="tauler-timeline-track" data-today={today === undefined ? undefined : ""}>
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
  };
  // The rows in view, and the active one wherever it is: scrolling must not drop the focus.
  const body: ReactNode[] = [];
  let next = 0;
  const skipTo = (index: number) => {
    if (index > next)
      body.push(
        // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a layout-only row, never focusable; hidden so it is not read as an empty row.
        <tr key={`to-${index}`} aria-hidden="true">
          <td colSpan={2} style={{ height: (index - next) * rows.height, padding: 0, border: 0 }} />
        </tr>,
      );
    next = index;
  };
  const add = (index: number) => {
    const item = items[index];
    if (!item) return;
    skipTo(index);
    body.push(renderRow(item, index));
    next = index + 1;
  };
  if (active < rows.start) add(active);
  for (let i = rows.start; i < rows.end; i++) add(i);
  if (active >= rows.end) add(active);
  skipTo(items.length);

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
            onScroll={() => tip && setTip({ ...tip, style: place(tip.row) })}
          >
            <table
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: rows take the focus and the arrow keys, as in a grid.
              role="grid"
              aria-label={widget.title || "Timeline"}
              aria-multiselectable={onSelect && true}
              aria-rowcount={items.length + 1}
              className="tauler-table tauler-timeline-rows"
              style={
                {
                  "--tauler-today": `${today}%`,
                  "--tauler-ticks-image": ticks.map(() => "var(--tauler-tick)").join() || "none",
                  "--tauler-ticks-at": ticks.map(({ at }) => `${at}% 0`).join() || "0 0",
                } as CSSProperties
              }
            >
              <thead>
                <tr aria-rowindex={1}>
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
              <tbody>{body}</tbody>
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
