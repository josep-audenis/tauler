import type { Widget } from "@tauler/core";
import type { DataFrame } from "@tauler/data";
import { seriesColor } from "./chartOptions.js";
import { type ResolvedTheme, valueText } from "./format.js";

/** What a timeline shows, without drawing it. Positions are percentages of its width. */
export interface Timeline {
  items: TimelineItem[];
  groups: { name: string; color: string }[];
  ticks: { at: number; text: string }[];
  /** Where today starts; undefined without the line. */
  today: number | undefined;
  /** Rows that cannot be drawn, by what is wrong with them. */
  problems: { text: (rows: number) => string; labels: string[] }[];
  /** "1 Jan 2026 – 31 Mar 2026", in the reader's locale. */
  dates(item: TimelineItem): string;
}

export interface TimelineItem {
  /** Row in the frame. */
  row: number;
  label: string;
  group: string | undefined;
  color: string;
  left: number;
  width: number;
  /** No end date: the bar runs to the end of the axis. */
  open: boolean;
}

const DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const isDay = (text: string) => text.length === 10;

/**
 * The time a date starts and ends, or undefined when it is not one. As on time axes, dates are
 * calendar days where the reader is, and so are timestamps without a time zone.
 */
function readDate(value: unknown): { from: number; to: number } | undefined {
  const match = typeof value === "string" ? DATE.exec(value) : null;
  if (!match) return undefined;
  const [text, y, m, d] = match;
  // Date turns 30 February into 2 March.
  if (new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).getUTCDate() !== Number(d))
    return undefined;
  const iso = text.replace(" ", "T").replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const from = new Date(isDay(text) ? `${text}T00:00` : iso);
  if (Number.isNaN(from.getTime())) return undefined;
  const to = new Date(from);
  if (isDay(text)) {
    to.setDate(to.getDate() + 1);
    // Where clocks change at midnight, the day started at 01:00.
    to.setHours(0, 0, 0, 0);
  }
  return { from: from.getTime(), to: to.getTime() };
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAX_TICKS = 8;

type Unit = "minute" | "hour" | "day" | "month" | "year";
const STEPS: [Unit, number, number][] = [
  ...[1, 5, 15, 30].map((n): [Unit, number, number] => ["minute", n, n * 60_000]),
  ...[1, 3, 6, 12].map((n): [Unit, number, number] => ["hour", n, n * HOUR]),
  ...[1, 2, 7, 14].map((n): [Unit, number, number] => ["day", n, n * DAY]),
  ...[1, 3, 6].map((n): [Unit, number, number] => ["month", n, n * 30 * DAY]),
  ...[1, 2, 5, 10, 25, 100, 500, 2000].map((n): [Unit, number, number] => [
    "year",
    n,
    n * 365 * DAY,
  ]),
];
const CLOCK = { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } as const;
const TICK_FORMAT: Record<Unit, Intl.DateTimeFormatOptions> = {
  minute: CLOCK,
  hour: CLOCK,
  day: { day: "numeric", month: "short" },
  month: { month: "short", year: "numeric" },
  year: { year: "numeric" },
};

/** Round moments of the reader's calendar between two times, at most about MAX_TICKS. */
function timeTicks(from: number, to: number): { time: number; text: string }[] {
  const step = STEPS.find(([, , ms]) => (to - from) / ms <= MAX_TICKS) ?? STEPS.at(-1);
  if (!step) return [];
  const [unit, n] = step;
  const d = new Date(from);
  const [y, mo, day, h, mi] = [
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
  ];
  const floor = (value: number) => value - (value % n);
  const at = (k: number) =>
    ({
      minute: () => new Date(y, mo, day, h, floor(mi) + k),
      hour: () => new Date(y, mo, day, floor(h) + k),
      day: () => new Date(y, mo, day + k),
      month: () => new Date(y, floor(mo) + k, 1),
      year: () => new Date(floor(y) + k, 0, 1),
    })
      [unit]()
      .getTime();
  const format = new Intl.DateTimeFormat(undefined, TICK_FORMAT[unit]);
  const ticks = [];
  for (let k = 0, time = at(0); time <= to; k += n, time = at(k))
    if (time >= from) ticks.push({ time, text: format.format(time) });
  return ticks;
}

interface TimelineOptions {
  today?: boolean;
  seriesColors?: Record<string, string>;
}

export function buildTimeline(
  widget: Widget,
  frame: DataFrame,
  theme: ResolvedTheme,
  /** The start of today. */
  today: number,
): Timeline {
  const options = (widget.options ?? {}) as TimelineOptions;
  const column = (channel: string) => {
    const field = widget.encoding?.[channel]?.field;
    return field === undefined ? undefined : (frame.columns[field] ?? []);
  };
  const labels = column("label") ?? [];
  const starts = column("start") ?? [];
  const ends = column("end") ?? [];
  const series = column("series");

  const text = (value: unknown) => valueText(value === "" ? null : value, theme.labels);
  const colors = new Map<string, string>();
  for (const value of series ?? []) {
    const name = text(value);
    if (!colors.has(name)) colors.set(name, seriesColor(name, colors.size, options, theme));
  }
  const plain = seriesColor("", 0, options, theme);

  const missing: string[] = [];
  const unreadable: string[] = [];
  const reversed: string[] = [];
  const read: { row: number; label: string; from: number; to: number | undefined }[] = [];
  const showToday = options.today !== false;
  let first = showToday ? today : Number.POSITIVE_INFINITY;
  let last = showToday ? today : Number.NEGATIVE_INFINITY;
  const isEmpty = (value: unknown) => value === null || value === undefined || value === "";
  for (let row = 0; row < frame.rowCount; row++) {
    const label = text(labels[row]);
    const start = readDate(starts[row]);
    const end = readDate(ends[row]);
    if (isEmpty(starts[row])) missing.push(label);
    else if (!start || (!end && !isEmpty(ends[row]))) unreadable.push(label);
    // A day is over when the next one starts, so it cannot end there.
    else if (end && (end.to < start.from || (end.to === start.from && end.from !== end.to)))
      reversed.push(label);
    else {
      read.push({ row, label, from: start.from, to: end?.to });
      first = Math.min(first, start.from);
      last = Math.max(last, end?.to ?? start.from);
    }
  }
  if (last <= first) last = first + DAY;
  // Room for items that start last and have no end.
  if (read.some((item) => item.to === undefined)) last += (last - first) / 20;
  const position = (time: number) => ((time - first) / (last - first)) * 100;

  const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
  const moment = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  const dateText = (value: unknown) =>
    (isDay(String(value)) ? day : moment).format(readDate(value)?.from);
  const rows = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;

  return {
    items: read.map(({ row, label, from, to }) => {
      const group = series && text(series[row]);
      const left = position(from);
      return {
        row,
        label,
        group,
        color: (group === undefined ? undefined : colors.get(group)) ?? plain,
        left,
        width: position(to ?? last) - left,
        open: to === undefined,
      };
    }),
    groups: [...colors].map(([name, color]) => ({ name, color })),
    ticks:
      read.length === 0
        ? []
        : timeTicks(first, last).map(({ time, text }) => ({ at: position(time), text })),
    today: showToday ? position(today) : undefined,
    problems: [
      { text: (n: number) => `${rows(n)} without a start date`, labels: missing },
      { text: (n: number) => `${rows(n)} with a date that cannot be read`, labels: unreadable },
      {
        text: (n: number) =>
          `${rows(n)} ${n === 1 ? "ends before it starts" : "end before they start"}`,
        labels: reversed,
      },
    ].filter((problem) => problem.labels.length > 0),
    dates: ({ row, open }) =>
      open
        ? `${dateText(starts[row])} – no end date`
        : `${dateText(starts[row])} – ${dateText(ends[row])}`,
  };
}
