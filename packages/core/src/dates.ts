/** Units dates can be grouped by. */
export const TIME_UNITS = ["year", "quarter", "month", "week", "day"] as const;
export type TimeUnit = (typeof TIME_UNITS)[number];

const pad = (n: number, length = 2) => String(n).padStart(length, "0");

/**
 * The first day of the date's year, quarter, month or week, or the day itself ("2026-04-01").
 * Null for anything that is not an ISO date or timestamp.
 */
export function truncateDate(unit: unknown, value: unknown): string | null {
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  if (unit === "week" || unit === "day") {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    // A day that does not exist, such as February 31, would roll over into the next month.
    if (date.getUTCMonth() !== month - 1) return null;
    // Weeks start on Monday, as in ISO 8601 and PostgreSQL's date_trunc.
    if (unit === "week") date.setUTCDate(day - ((date.getUTCDay() + 6) % 7));
    return date.toISOString().slice(0, 10);
  }
  const first =
    unit === "year"
      ? 1
      : unit === "quarter"
        ? month - ((month - 1) % 3)
        : unit === "month"
          ? month
          : 0;
  return first ? `${pad(year, 4)}-${pad(first)}-01` : null;
}

/** `days` after an ISO day, as an ISO day. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** How the period a date falls in reads as a category: "2026", "2026-Q2", "2026-04", "2026-04-06". */
export function periodName(unit: TimeUnit, value: unknown): string | null {
  const start = truncateDate(unit, value);
  if (!start || unit === "day" || unit === "week") return start;
  if (unit === "quarter")
    return `${start.slice(0, 4)}-Q${Math.ceil(Number(start.slice(5, 7)) / 3)}`;
  return start.slice(0, unit === "year" ? 4 : 7);
}

/** First and last day of the period that a name from `periodName`, or a date in it, stands for. */
export function periodRange(unit: TimeUnit, value: unknown): [string, string] | undefined {
  const text = String(value);
  const quarter = /^(\d{4})-Q([1-4])$/.exec(text);
  const day = quarter
    ? `${quarter[1]}-${pad(Number(quarter[2]) * 3 - 2)}-01`
    : `${text}${"-01-01".slice(Math.max(0, text.length - 4))}`;
  const start = truncateDate(unit, day);
  if (!start) return undefined;
  if (unit === "day") return [start, start];
  if (unit === "week") return [start, addDays(start, 6)];
  const months = { month: 1, quarter: 3, year: 12 }[unit];
  const next = Number(start.slice(5, 7)) + months;
  const year = Number(start.slice(0, 4)) + (next > 12 ? 1 : 0);
  return [start, addDays(`${pad(year, 4)}-${pad(next > 12 ? next - 12 : next)}-01`, -1)];
}

/** Periods relative to today, by id, with their names. */
export const DATE_PRESETS = {
  "last-7-days": "Last 7 days",
  "last-30-days": "Last 30 days",
  "month-to-date": "Month to date",
  "quarter-to-date": "Quarter to date",
  "year-to-date": "Year to date",
  "last-12-months": "Last 12 months",
  "last-month": "Last month",
  "last-quarter": "Last quarter",
  "last-year": "Last year",
  "this-quarter": "This quarter",
  "next-30-days": "Next 30 days",
  "next-90-days": "Next 90 days",
} as const;

export type DatePreset = keyof typeof DATE_PRESETS;

/** Local calendar date as YYYY-MM-DD (Date normalizes day/month overflow). */
export function isoDate(y: number, m: number, d: number): string {
  const date = new Date(y, m, d);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** [from, to], both inclusive, for a relative period in the local time of where this runs. */
export function relativeRange(preset: DatePreset, today = new Date()): [string, string] {
  const y = today.getFullYear();
  const m = today.getMonth();
  const d = today.getDate();
  const q = m - (m % 3);
  const now = isoDate(y, m, d);
  // Day 0 of a month is the last day of the month before it.
  const ranges: Record<DatePreset, [string, string]> = {
    "last-7-days": [isoDate(y, m, d - 6), now],
    "last-30-days": [isoDate(y, m, d - 29), now],
    "month-to-date": [isoDate(y, m, 1), now],
    "quarter-to-date": [isoDate(y, q, 1), now],
    "year-to-date": [isoDate(y, 0, 1), now],
    "last-12-months": [isoDate(y - 1, m, d + 1), now],
    "last-month": [isoDate(y, m - 1, 1), isoDate(y, m, 0)],
    "last-quarter": [isoDate(y, q - 3, 1), isoDate(y, q, 0)],
    "last-year": [isoDate(y - 1, 0, 1), isoDate(y - 1, 11, 31)],
    "this-quarter": [isoDate(y, q, 1), isoDate(y, q + 3, 0)],
    "next-30-days": [now, isoDate(y, m, d + 29)],
    "next-90-days": [now, isoDate(y, m, d + 89)],
  };
  return ranges[preset];
}
