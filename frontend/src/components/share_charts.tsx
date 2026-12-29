"use client";

import type { ReactNode } from "react";
import type { Share } from "@/lib/api";
import { count, percent, plural, usd, usdRound } from "@/lib/format";
import { useReader } from "./use_reader";

const whole = (amount: number) => usdRound(Math.round(amount));
const Bar = ({ share, tone = "bg-accent" }: { share: number; tone?: string }) => (
  <div aria-hidden className="h-2 rounded-r-sm bg-panel">
    <div className={`h-full rounded-r-sm ${tone}`} style={{ width: `${share * 100}%` }} />
  </div>
);
const HEAD = "pb-1.5 font-normal text-muted";
const CELL = "py-1";

/** A bar for each part of the collection, with its value and its share of the whole. */
export function BarTable({
  label,
  rows,
  total,
  icon,
}: {
  label: string;
  rows: Share[];
  total: number;
  icon?: (row: Share) => ReactNode;
}) {
  // "31 others" gets no bar: next to single sets it would be the longest and mean nothing.
  const most = Math.max(...rows.map((r) => (r.rest ? 0 : r.value_usd)), 0.01);
  return (
    <table aria-label={`Value by ${label.toLowerCase()}`} className="w-full table-fixed text-left">
      <thead>
        <tr>
          <th className={`${HEAD} w-[38%]`}>{label}</th>
          <th className={HEAD}>
            <span className="sr-only">Bar</span>
          </th>
          <th className={`${HEAD} w-16 text-right`}>Value</th>
          <th className={`${HEAD} w-10 text-right`}>%</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.code ?? r.name} title={`${r.name}: ${plural(r.copies, "copy", "copies")}, ${usd(r.value_usd)}`}>
            <td className={`${CELL} truncate pr-3`}>
              {icon?.(r)}
              {r.code && <span className="mr-1.5 text-muted">{r.code}</span>}
              {r.name}
            </td>
            <td className={CELL}>
              {!r.rest && <Bar share={r.value_usd / most} />}
            </td>
            <td className={`${CELL} text-right`}>{whole(r.value_usd)}</td>
            <td className={`${CELL} text-right text-muted`}>{percent(total && r.value_usd / total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** For each price band, its share of the copies beside its share of the value. */
export function PriceBands({ rows, copies, total }: { rows: Share[]; copies: number; total: number }) {
  return (
    <table aria-label="Copies and value by price" className="w-full table-fixed text-left">
      <thead>
        <tr>
          <th className={`${HEAD} w-22`}>Price each</th>
          <th className={HEAD}>Copies</th>
          <th className={`${HEAD} w-11`} aria-label="Number of copies" />
          <th className={`${HEAD} pl-4`}>Value</th>
          <th className={`${HEAD} w-10`} aria-label="Share of the value" />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} title={`${r.name}: ${plural(r.copies, "copy", "copies")}, ${usd(r.value_usd)}`}>
            <td className={CELL}>{r.name}</td>
            <td className={CELL}>
              <Bar share={r.copies / copies} tone="bg-muted" />
            </td>
            <td className={`${CELL} text-right`}>{count(r.copies)}</td>
            <td className={`${CELL} pl-4`}>
              <Bar share={total && r.value_usd / total} />
            </td>
            <td className={`${CELL} text-right`}>{percent(total && r.value_usd / total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A column for each release year; the line above reads one out. */
export function YearColumns({ years }: { years: Share[] }) {
  const { at, props } = useReader(years.length, (i) => ((i + 0.5) / years.length) * 100);
  const most = Math.max(...years.map((y) => y.value_usd), 0.01);
  const peak = years.find((y) => y.value_usd === most) ?? years[0]!;
  const read = at === null ? peak : years[at]!;
  const text = `${read.name}: ${plural(read.copies, "copy", "copies")}, ${usd(read.value_usd)}`;
  return (
    <>
      <p className="text-muted">{text}</p>
      <div
        {...props}
        aria-label="Value by release year. Use the arrow keys to read it."
        aria-valuetext={text}
        className="mt-3 flex h-44 touch-pan-y items-end gap-0.5 border-b border-line"
      >
        {years.map((y) => (
          <div
            key={y.name}
            className={`flex-1 rounded-t-sm ${y === read ? "bg-accent-bright" : "bg-accent opacity-70"}`}
            style={{ height: `${(y.value_usd / most) * 100}%`, minHeight: y.value_usd ? 2 : 0 }}
          />
        ))}
      </div>
      <div aria-hidden className="mt-1.5 flex justify-between text-muted">
        <span>{years[0]!.name}</span>
        {years.length > 1 && <span>{years.at(-1)!.name}</span>}
      </div>
    </>
  );
}

/** How much of the value the dearest copies hold. The dashed line is a collection where every
 *  copy is worth the same. */
export function Concentration({ shares }: { shares: number[] }) {
  const steps = shares.length - 1;
  const { at, props } = useReader(shares.length, (i) => (i / steps) * 100);
  const read = at ?? Math.round(steps / 10);
  const text = `The dearest ${percent(read / steps)} of your copies hold ${percent(shares[read]!)} of the value.`;
  const [x, y] = [(read / steps) * 100, 100 - shares[read]! * 100];
  return (
    <>
      <p className="text-muted">{text}</p>
      <div className="mt-3 flex">
        <div
          {...props}
          aria-label="How concentrated the value is. Use the arrow keys to read it."
          aria-valuenow={read}
          aria-valuetext={text}
          className="relative h-44 flex-1 touch-pan-y"
        >
          {[0, 50, 100].map((t) => (
            <div key={t} className="absolute inset-x-0 border-t border-line" style={{ top: `${t}%` }} />
          ))}
          <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            <path d="M0 100L100 0" stroke="var(--color-muted)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            <path
              d={shares.map((s, i) => `${i ? "L" : "M"}${(i / steps) * 100} ${100 - s * 100}`).join("")}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth="2"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <span
            aria-hidden
            className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-bench bg-accent"
            style={{ left: `${x}%`, top: `${y}%` }}
          />
        </div>
        <div aria-hidden className="relative ml-2 w-9 text-right text-muted">
          {[0, 50, 100].map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${t}%` }}>
              {100 - t}%
            </span>
          ))}
        </div>
      </div>
      <div aria-hidden className="mt-1.5 mr-11 flex justify-between text-muted">
        <span>Dearest copies</span>
        <span>All copies</span>
      </div>
    </>
  );
}
