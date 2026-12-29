import { expect, test } from "vitest";
import { everyYear, longest, offered, scale, shorten, stretches, within } from "../src/lib/chart";

const day = (date: string) => ({ day: date, value_usd: 1, paid_usd: 1, copies: 1 });
const days = (...dates: string[]) => dates.map(day);

test("a missing day breaks the line", () => {
  const runs = stretches(days("2026-12-30", "2026-12-31", "2027-01-01", "2027-01-03"));
  expect(runs.map((r) => r.length)).toEqual([3, 1]);
  expect(stretches([])).toEqual([]);
});

test("a period counts back from the last recorded day", () => {
  const history = days("2025-01-01", "2026-09-23", "2026-11-22", "2026-11-23", "2026-12-23");
  const lengths = (["7", "30", "90", "365"] as const).map((r) => within(history, r).length);
  expect(lengths).toEqual([1, 2, 3, 4]);
  expect(within([], "365")).toEqual([]);
});

test("the axis holds every value in a few round steps, never below zero", () => {
  for (const values of [[0, 0], [0.05, 0.07], [3, 3], [2411.5, 2460.2], [12, 99_000], [1e6, 1e6]]) {
    const ticks = scale(values);
    expect(ticks[0], String(values)).toBeLessThanOrEqual(Math.min(...values));
    expect(ticks[0]).toBeGreaterThanOrEqual(0);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(Math.max(...values));
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks.length).toBeLessThanOrEqual(5);
  }
});

test("the page opens on the longest period the history fills", () => {
  expect(longest([])).toBe("7");
  expect(longest(days("2026-12-23"))).toBe("7");
  expect(longest(days("2026-11-24", "2026-12-23"))).toBe("7");
  expect(longest(days("2026-11-23", "2026-12-23"))).toBe("30");
  expect(longest(days("2025-01-01", "2026-12-23"))).toBe("365");
});

test("a longer period is offered once it shows more than the one before it", () => {
  const last = "2026-12-23";
  expect(offered([])).toEqual(["7"]);
  expect(offered(days("2026-12-16", last))).toEqual(["7"]); // seven days: a week holds them all
  expect(offered(days("2026-12-15", last))).toEqual(["7", "30"]);
  expect(offered(days("2026-11-22", last))).toEqual(["7", "30", "90"]);
  expect(offered(days("2026-09-24", last))).toEqual(["7", "30", "90"]); // exactly 90 days
  expect(offered(days("2026-06-06", last))).toEqual(["7", "30", "90", "365"]);
});

const share = (name: string, copies = 1) => ({ name, code: null, copies, value_usd: copies });

test("years without a card still take their place", () => {
  const names = everyYear([share("2026"), share("Unknown"), share("2023")]).map((y) => [y.name, y.copies]);
  expect(names).toEqual([["2023", 1], ["2024", 0], ["2025", 0], ["2026", 1], ["Unknown", 1]]);
  expect(everyYear([share("Unknown")])).toEqual([share("Unknown")]);
});

test("a long list ends with the rest together, and nothing is lost", () => {
  const rows = [5, 4, 3, 2].map((n) => share(`set ${n}`, n));
  expect(shorten(rows, 3)).toEqual(rows); // one left over is shown as itself
  expect(shorten(rows, 2).map((r) => [r.name, r.copies, r.value_usd])).toEqual([
    ["set 5", 5, 5], ["set 4", 4, 4], ["2 others", 5, 5],
  ]);
});
