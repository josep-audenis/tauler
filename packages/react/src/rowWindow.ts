import { useCallback, useLayoutEffect, useRef, useState } from "react";

/** Tables with more rows than this render only the rows in view (plus OVERSCAN either side). */
export const TABLE_VIRTUAL_FROM = 100;
const OVERSCAN = 10;

/**
 * Which rows of a scrolling table to render. Row height is measured from a rendered row, so
 * density and font size need no configuration; until measured it is estimated. Call `measure`
 * before scrolling to a row: rows may have grown since, and the observer reports that too late.
 */
export function useRowWindow(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const virtual = count > TABLE_VIRTUAL_FROM;
  const [view, setView] = useState({ top: 0, height: 600, row: 28 });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const row = el.querySelector<HTMLElement>("tbody tr[aria-rowindex]")?.offsetHeight;
    setView((v) => {
      const next = { top: el.scrollTop, height: el.clientHeight || v.height, row: row || v.row };
      return next.top === v.top && next.height === v.height && next.row === v.row ? v : next;
    });
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!virtual || !el) return;
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // The table grows with its font, the element around it does not.
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [virtual, measure]);
  if (!virtual)
    return { ref, measure, virtual, start: 0, end: count, before: 0, after: 0, height: view.row };
  const start = Math.max(0, Math.floor(view.top / view.row) - OVERSCAN);
  const end = Math.min(count, Math.ceil((view.top + view.height) / view.row) + OVERSCAN);
  return {
    ref,
    measure,
    virtual,
    start,
    end,
    before: start * view.row,
    after: (count - end) * view.row,
    height: view.row,
  };
}
