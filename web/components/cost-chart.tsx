"use client";

import { useState } from "react";

import { type Chart, type Row, niceMaximum, shown } from "../lib/costs";

export const number = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const short = new Intl.NumberFormat("en", { notation: "compact" });

const plot = { width: 560, height: 260, left: 60, right: 72, top: 14, bottom: 34 };
const text = "fill-muted-foreground text-xs max-sm:text-xl";

export function CostChart({ rows, chart, size }: { rows: Row[]; chart: Chart; size: string }) {
  const [active, setActive] = useState<Row>();
  const values = rows.flatMap((row) => chart.series.map(({ counter }) => shown(row, counter)));
  const last = rows.at(-1)!;

  // A logarithmic scale covers whole steps of a hundred.
  const low = Math.floor(Math.log10(Math.max(1, Math.min(...values))) / 2) * 2;
  const high = Math.ceil(Math.log10(Math.max(...values)) / 2) * 2;
  const maximum = niceMaximum(Math.max(...values));
  const share = (value: number) =>
    chart.logarithmic ? (Math.log10(Math.max(1, value)) - low) / (high - low) : value / maximum;
  const ticks = chart.logarithmic
    ? Array.from({ length: (high - low) / 2 + 1 }, (_, index) => 10 ** (low + index * 2))
    : [0, maximum / 2, maximum];

  const x = (row: Row) =>
    plot.left + (row.size / last.size) * (plot.width - plot.left - plot.right);
  const y = (value: number) =>
    plot.height - plot.bottom - share(value) * (plot.height - plot.top - plot.bottom);
  const nearest = (clientX: number, box: DOMRect) => {
    const position = ((clientX - box.left) / box.width) * plot.width;
    return rows.reduce((best, row) =>
      Math.abs(x(row) - position) < Math.abs(x(best) - position) ? row : best,
    );
  };

  return (
    <figure className="grid gap-2">
      {chart.series.length > 1 ? (
        <ul className="flex flex-wrap gap-4 text-sm" aria-hidden="true">
          {chart.series.map(({ counter, label }, index) => (
            <li key={counter} className="flex items-center gap-2">
              <span
                className="size-2.5 rounded-full"
                style={{ background: `var(--series-${index + 1})` }}
              />
              {label}
            </li>
          ))}
        </ul>
      ) : null}
      <svg
        role="img"
        aria-label={`${chart.title} by ${size.toLowerCase()}. The table below has every value.`}
        viewBox={`0 0 ${plot.width} ${plot.height}`}
        className="w-full"
        onPointerMove={(event) =>
          setActive(nearest(event.clientX, event.currentTarget.getBoundingClientRect()))
        }
        onPointerLeave={() => setActive(undefined)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={plot.left}
              x2={plot.width - plot.right}
              y1={y(tick)}
              y2={y(tick)}
              className="stroke-border"
            />
            <text x={plot.left - 8} y={y(tick) + 4} textAnchor="end" className={text}>
              {short.format(tick)}
            </text>
          </g>
        ))}
        {rows.slice(-3).map((row) => (
          <text key={row.size} x={x(row)} y={plot.height - 14} textAnchor="middle" className={text}>
            {row.size}
          </text>
        ))}
        {active ? (
          <line
            x1={x(active)}
            x2={x(active)}
            y1={plot.top}
            y2={plot.height - plot.bottom}
            className="stroke-muted-foreground"
          />
        ) : null}
        {chart.series.map(({ counter }, index) => (
          <g key={counter}>
            <polyline
              points={rows.map((row) => `${x(row)},${y(shown(row, counter))}`).join(" ")}
              fill="none"
              stroke={`var(--series-${index + 1})`}
              strokeWidth={2}
              strokeLinejoin="round"
            />
            {rows.map((row) => (
              <circle
                key={row.size}
                cx={x(row)}
                cy={y(shown(row, counter))}
                r={4}
                fill={`var(--series-${index + 1})`}
                className="stroke-card"
                strokeWidth={2}
              />
            ))}
            <text
              x={x(last) + 10}
              y={y(shown(last, counter)) + 4}
              className="fill-foreground text-xs max-sm:text-xl"
            >
              {short.format(shown(last, counter))}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="min-h-5 text-sm text-muted-foreground tabular-nums">
        {active
          ? `${size} ${active.size}: ${chart.series
              .map(({ counter, label }) => `${label} ${number.format(shown(active, counter))}`)
              .join(", ")}`
          : size}
      </figcaption>
    </figure>
  );
}
