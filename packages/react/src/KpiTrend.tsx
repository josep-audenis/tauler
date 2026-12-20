import type { AggregateOperation, NumberFormat } from "@tauler/core";
import { aggregateValues } from "@tauler/data";
import { useMemo, useState } from "react";
import { formatNumber } from "./format.js";

interface TrendData {
  dates: readonly unknown[];
  values: readonly unknown[];
  aggregate: AggregateOperation;
  start?: string | undefined;
  end?: string | undefined;
}

// Use daily buckets when possible, coarsening long histories to months or years.
// Re-aggregate the raw values for each bucket (averages and distinct counts aren't additive).
function series({ dates, values, aggregate, start, end }: TrendData) {
  const groups = new Map<string, unknown[]>();
  for (const precision of [10, 7, 4]) {
    groups.clear();
    for (let i = 0; i < dates.length; i++) {
      const date = dates[i];
      if (
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}/.test(date) ||
        (start && date < start) ||
        (end && date >= end)
      )
        continue;
      const key = date.slice(0, precision);
      let bucket = groups.get(key);
      if (!bucket) {
        bucket = [];
        groups.set(key, bucket);
        if (groups.size > 120) break;
      }
      bucket.push(values[i]);
    }
    if (groups.size <= 120) break;
  }
  if (groups.size > 120) return [];
  const points = [...groups.keys()].sort().flatMap((date) => {
    const value = aggregateValues(groups.get(date) ?? [], aggregate);
    return typeof value === "number" && Number.isFinite(value) ? [{ date, value }] : [];
  });
  const min = Math.min(...points.map((p) => p.value));
  const span = Math.max(...points.map((p) => p.value)) - min;
  return points.map((point, i) => ({
    ...point,
    x: (i * 100) / Math.max(1, points.length - 1),
    y: span ? 38 - ((point.value - min) * 32) / span : 22,
  }));
}

export function KpiTrend({
  dates,
  values,
  aggregate,
  start,
  end,
  format,
  label,
}: TrendData & {
  format: NumberFormat | undefined;
  label: string;
}) {
  const points = useMemo(
    () => series({ dates, values, aggregate, start, end }),
    [dates, values, aggregate, start, end],
  );
  const [selected, setSelected] = useState<number | null>(null);
  const last = points.length - 1;
  const index = Math.min(selected ?? last, last);
  const point = points[index];
  if (!point || last < 1) return null;
  const line = points.map((p) => `${p.x},${p.y}`).join(" ");
  const detail = `${point.date} · ${formatNumber(point.value, format)}`;
  return (
    <div className="tauler-trend">
      <svg key={line} className="tauler-spark" viewBox="-4 0 108 46" aria-hidden="true">
        <polygon points={`0,45 ${line} 100,45`} fill="currentColor" opacity=".1" />
        <polyline
          points={line}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.25"
          strokeLinejoin="round"
        />
        {selected !== null && (
          <path d={`M${point.x} 1V45`} stroke="currentColor" strokeDasharray="2 2" />
        )}
        <circle cx={point.x} cy={point.y} r="3.5" fill="currentColor" />
      </svg>
      <input
        type="range"
        min={0}
        max={last}
        value={index}
        aria-label={`${label} trend by date`}
        aria-valuetext={detail}
        onFocus={() => setSelected(index)}
        onChange={(event) => setSelected(event.currentTarget.valueAsNumber)}
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse") return;
          const bounds = event.currentTarget.getBoundingClientRect();
          setSelected(
            Math.round(
              last * Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)),
            ),
          );
        }}
        onPointerLeave={(event) => {
          if (!event.currentTarget.matches(":focus-visible")) setSelected(null);
        }}
        onBlur={() => setSelected(null)}
      />
      {selected !== null && (
        <span className="tauler-trend-tip" aria-hidden="true">
          {detail}
        </span>
      )}
    </div>
  );
}
