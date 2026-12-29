import type { DayValue, Share } from "./api";

export const PERIODS = { "7": "1W", "30": "1M", "90": "3M", "365": "1Y" } as const;
export type Period = keyof typeof PERIODS;

const DAY = 86_400_000;
export const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY;

const LENGTHS = ["7", "30", "90", "365"] as const;

/** How many days lie between the first recorded one and the last. */
function span(history: DayValue[]): number {
  const [first, last] = [history[0], history.at(-1)];
  return first && last ? dayNumber(last.day) - dayNumber(first.day) : 0;
}

/** The longest period the recorded days already fill; a week while there are fewer. */
export const longest = (history: DayValue[]): Period =>
  LENGTHS.findLast((p) => span(history) >= Number(p)) ?? "7";

/** The periods worth choosing between: a longer one only once there are days the one before it leaves
 *  out, since until then both show the same. */
export const offered = (history: DayValue[]): Period[] =>
  LENGTHS.filter((_, i) => i === 0 || span(history) > Number(LENGTHS[i - 1]));

const STORED = "deckwright_period";

/** The period last chosen in this browser, if any. */
export function savedPeriod(): Period | null {
  try {
    const saved = localStorage.getItem(STORED);
    return LENGTHS.find((p) => p === saved) ?? null;
  } catch {
    return null; // storage is blocked
  }
}

export function savePeriod(period: Period) {
  try {
    localStorage.setItem(STORED, period);
  } catch {
    // Storage is blocked: the choice lasts until the page is left.
  }
}

/** The recorded days within a period, counted back from the last one. */
export function within(history: DayValue[], period: Period): DayValue[] {
  const last = history.at(-1);
  if (!last) return [];
  const from = dayNumber(last.day) - Number(period);
  return history.filter((d) => dayNumber(d.day) >= from);
}

/** Stretches of days recorded one after another. A line is never drawn across a missing day. */
export function stretches(days: DayValue[]): DayValue[][] {
  const found: DayValue[][] = [];
  for (const day of days) {
    const before = found.at(-1)?.at(-1);
    if (before && dayNumber(day.day) - dayNumber(before.day) === 1) found.at(-1)!.push(day);
    else found.push([day]);
  }
  return found;
}

/** A few round amounts that hold every value, and never go below zero. */
export function scale(values: number[]): number[] {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const room = Math.max(high - low, high * 0.02, 0.03);
  const rough = room / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough)!;
  const ticks: number[] = [];
  for (let n = Math.floor(low / step); ; n++) {
    ticks.push(Number((n * step).toFixed(6)));
    if (n * step >= high && ticks.length > 1) return ticks;
  }
}

/** Release years in order, with the years between them that hold nothing. */
export function everyYear(rows: Share[]): Share[] {
  const known = new Map(rows.map((r) => [r.name, r]));
  const years = rows.map((r) => Number(r.name)).filter(Number.isInteger);
  if (years.length === 0) return rows;
  const [first, last] = [Math.min(...years), Math.max(...years)];
  const filled = Array.from({ length: last - first + 1 }, (_, i) => {
    const name = String(first + i);
    return known.get(name) ?? { name, code: null, copies: 0, value_usd: 0 };
  });
  return [...filled, ...rows.filter((r) => !Number.isInteger(Number(r.name)))];
}

/** The largest few, and the rest together. */
export function shorten(rows: Share[], most: number): Share[] {
  if (rows.length <= most + 1) return rows;
  const rest = rows.slice(most);
  return [
    ...rows.slice(0, most),
    {
      name: `${rest.length} others`,
      rest: true,
      code: null,
      copies: rest.reduce((n, r) => n + r.copies, 0),
      value_usd: rest.reduce((n, r) => n + r.value_usd, 0),
    },
  ];
}
