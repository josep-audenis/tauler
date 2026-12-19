const DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const isDay = (text: string) => text.length === 10;

/**
 * The time a date starts and ends, or undefined when it is not one. As on time axes, dates are
 * calendar days where the reader is, and so are timestamps without a time zone.
 */
export function readDate(value: unknown): { from: number; to: number } | undefined {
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

/** Writes dates readDate() accepts in the reader's locale, with the time only if they have one. */
export function dateFormatter(): (value: unknown) => string {
  const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
  const moment = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  return (value) => (isDay(String(value)) ? day : moment).format(readDate(value)?.from);
}
