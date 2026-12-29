import type { SetRelease } from "./api";

const DAY = 864e5;
export const dayOf = (iso: string) => Date.parse(iso); // midnight UTC
/** Today, as a day like those the API gives. */
export const today = (now: number) => Math.floor(now / DAY) * DAY;

/** The narrowest the ruler is drawn, in pixels; on a smaller screen it slides sideways. */
export const RULER = 1056;
/** About how far a set's name reaches from its line, symbol included. */
const reach = (name: string) => 48 + name.length * 7.4;

export interface Ruler {
  /** How far along the ruler a day is, from 0 to 1. */
  at: (time: number) => number;
  weeks: number[];
  months: number[];
  /** For each set, how many lines down its name stands: 0 is right under the ruler. */
  levels: number[];
}

/** A ruler from just before the first set to where the last one's name ends. `sets` in order. */
export function drawRuler(sets: SetRelease[], now: number): Ruler {
  const days = sets.map((s) => dayOf(s.released_at));
  const start = Math.min(days[0]!, now) - 9 * DAY;
  // Long enough for each name to end before the ruler does.
  const end = Math.max(
    now + 21 * DAY,
    ...sets.map((s, i) => start + ((days[i]! - start) * RULER) / Math.max(RULER - reach(s.name), 1)),
  );
  const at = (time: number) => (time - start) / (end - start);

  const weeks: number[] = [];
  for (let t = start; t < end; t += 7 * DAY) weeks.push(t);
  const months: number[] = [];
  const first = new Date(start);
  for (let n = 1; ; n++) {
    const t = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1);
    if (t > end - 14 * DAY) break; // no room left for its name
    months.push(t);
  }

  // A name that would run into a later set's line goes below that set's own name: from the last back.
  const levels: number[] = [];
  for (let i = sets.length - 1; i >= 0; i--) {
    const ends = at(days[i]!) * RULER + reach(sets[i]!.name);
    levels[i] = 0;
    for (let j = i + 1; j < sets.length; j++)
      if (at(days[j]!) * RULER < ends) levels[i] = Math.max(levels[i]!, levels[j]! + 1);
  }
  return { at, weeks, months, levels };
}

/** The set shown first: the next to come, or else the newest. */
export const nextOf = (sets: SetRelease[], now: number) =>
  sets.find((s) => dayOf(s.released_at) > now) ?? sets.at(-1)!;

export function whenOut(set: SetRelease, now: number): string {
  const left = Math.round((dayOf(set.released_at) - now) / DAY);
  const days = `${Math.abs(left)} ${Math.abs(left) === 1 ? "day" : "days"}`;
  return left > 0 ? `Out in ${days}` : left < 0 ? `Out for ${days}` : "Out today";
}
