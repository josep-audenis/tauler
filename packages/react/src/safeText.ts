/**
 * ECharts measures text through zrender 6.1.0, which caches widths in a plain object. There the
 * text "__proto__" finds `Object.prototype` and gets written to, breaking the whole page, and
 * "constructor" makes a later chart throw. An invisible character inside such names avoids it.
 * shortcut: remove once the lowest ECharts we accept brings a zrender with commit 06d2d88f2.
 */
const NAMES = [
  "__proto__",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "constructor",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toLocaleString",
  "toString",
  "valueOf",
];
/** Word joiner: no width, and no line break. */
const MARK = "\u2060";

// Anywhere in a text: ECharts also measures single lines and the start of a truncated text.
const any = (between: string) =>
  new RegExp(NAMES.map((n) => `${n.slice(0, -1)}${between}(?=${n.slice(-1)})`).join("|"), "g");
const NAME = any("");
const MARKED = any(MARK);

/** Apply `change` to every string in plain objects and arrays, and in what functions return. */
function mapText(value: unknown, change: (text: string) => string): unknown {
  if (typeof value === "string") return change(value);
  if (typeof value === "function")
    return function (this: unknown, ...args: unknown[]) {
      return mapText(value.apply(this, args), change);
    };
  if (Array.isArray(value)) return value.map((v) => mapText(v, change));
  if (value === null || typeof value !== "object") return value;
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) return value;
  // fromEntries: assigning a key "__proto__" would set the prototype.
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapText(v, change)]));
}

/** A copy of an ECharts option, or part of one, whose text zrender can measure. */
export const safeText = <T>(option: T): T =>
  mapText(option, (text) => text.replace(NAME, `$&${MARK}`)) as T;

/** The original text of something ECharts reports back. */
export const originalText = <T>(reported: T): T =>
  mapText(reported, (text) => text.replace(MARKED, (name) => name.slice(0, -1))) as T;
