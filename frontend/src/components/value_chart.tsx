"use client";

import type { DayValue } from "@/lib/api";
import { dayNumber, scale, stretches } from "@/lib/chart";
import { longDay, shortDay, usd, usdRound } from "@/lib/format";
import { useReader } from "./use_reader";

const LINES = [
  { key: "value_usd", name: "Value", stroke: "var(--color-accent)", dash: undefined },
  { key: "paid_usd", name: "Paid", stroke: "var(--color-muted)", dash: "5 4" },
] as const;

/** What the collection was worth on every recorded day, beside what was paid for it: buying
 *  cards lifts both lines, a real gain only the first. */
export function ValueChart({ days }: { days: DayValue[] }) {
  const first = days[0]!;
  const last = days.at(-1)!;
  const lines = LINES.filter(({ key }) => key === "value_usd" || days.some((d) => d.paid_usd > 0));
  const ticks = scale(days.flatMap((d) => lines.map(({ key }) => d[key])));
  const [bottom, top] = [ticks[0]!, ticks.at(-1)!];
  const span = dayNumber(last.day) - dayNumber(first.day);
  const x = (d: DayValue) => (span === 0 ? 50 : ((dayNumber(d.day) - dayNumber(first.day)) / span) * 100);
  const y = (amount: number) => 100 - ((amount - bottom) / (top - bottom)) * 100;
  const { at, props } = useReader(days.length, (i) => x(days[i]!));
  const shown = at === null ? null : days[at]!;

  return (
    <figure>
        <figcaption className="flex gap-5 text-xs text-muted">
          {lines.map(({ key, name, stroke, dash }) => (
            <span key={key} className="flex items-center gap-2">
              <svg aria-hidden viewBox="0 0 20 2" className="h-0.5 w-5 overflow-visible">
                <line x2="20" y1="1" y2="1" stroke={stroke} strokeWidth="2" strokeDasharray={dash} />
              </svg>
              {name}
            </span>
          ))}
        </figcaption>
      <div className="mt-4 flex">
        <div
          {...props}
          aria-label="Value by day. Use the arrow keys to read it."
          aria-valuetext={summary(shown ?? last)}
          className="relative h-56 flex-1 touch-pan-y sm:h-64"
        >
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 border-t border-line" style={{ top: `${y(t)}%` }} />
          ))}
          <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {lines.toReversed().map(({ key, stroke, dash }) =>
              stretches(days).map((run) => (
                // A day with no neighbor is a dot: a line of no length with round ends.
                <path
                  key={run[0]!.day}
                  d={run.map((d, i) => `${i ? "L" : "M"}${x(d)} ${y(d[key])}`).join("") + (run.length === 1 ? "h0" : "")}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={run.length === 1 ? 6 : 2}
                  strokeDasharray={run.length === 1 ? undefined : dash}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )),
            )}
          </svg>
          {shown && (
            <>
              <div aria-hidden className="absolute inset-y-0 w-px bg-muted" style={{ left: `${x(shown)}%` }} />
              {lines.map(({ key, stroke }) => (
                <span
                  key={key}
                  aria-hidden
                  className="absolute size-2.5 -translate-1/2 rounded-full border-2 border-bench"
                  style={{ left: `${x(shown)}%`, top: `${y(shown[key])}%`, background: stroke }}
                />
              ))}
              <div
                aria-hidden
                data-testid="day"
                className="pointer-events-none absolute top-0 z-10 rounded-md border border-line bg-bench px-3 py-2 text-sm whitespace-nowrap tabular-nums"
                style={x(shown) > 50 ? { right: `calc(${100 - x(shown)}% + 12px)` } : { left: `calc(${x(shown)}% + 12px)` }}
              >
                <p className="text-muted">{longDay(shown.day)}</p>
                {lines.map(({ key, name }) => (
                  <p key={key} className="mt-1 flex justify-between gap-6">
                    <span className="text-muted">{name}</span>
                    <span className="font-medium">{usd(shown[key])}</span>
                  </p>
                ))}
              </div>
            </>
          )}
        </div>
        <div aria-hidden className="relative ml-3 w-14 text-right text-xs text-muted tabular-nums">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(t)}%` }}>
              {usdRound(t)}
            </span>
          ))}
        </div>
      </div>
      <div aria-hidden className="mt-2 mr-17 flex justify-between text-xs text-muted">
        <span>{shortDay(first.day)}</span>
        {span > 0 && <span>{shortDay(last.day)}</span>}
      </div>
      <details className="mt-3 text-xs">
        <summary className="text-muted hover:text-ink">Show as a table</summary>
        <div className="mt-3 max-h-80 overflow-y-auto">
          <table className="w-full max-w-md tabular-nums">
            <thead className="sticky top-0 bg-panel text-left text-muted">
              <tr>
                <th className="py-2 font-medium">Day</th>
                <th className="py-2 text-right font-medium">Value</th>
                <th className="py-2 text-right font-medium">Paid</th>
              </tr>
            </thead>
            <tbody>
              {days.toReversed().map((d) => (
                <tr key={d.day} className="border-t border-line">
                  <td className="py-2">{longDay(d.day)}</td>
                  <td className="py-2 text-right">{usd(d.value_usd)}</td>
                  <td className="py-2 text-right">{usd(d.paid_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

const summary = (d: DayValue) => `${longDay(d.day)}: worth ${usd(d.value_usd)}, paid ${usd(d.paid_usd)}`;
