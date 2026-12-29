import { expect, test } from "vitest";
import type { SetRelease } from "../src/lib/api";
import { dayOf, drawRuler, nextOf, RULER, today, whenOut } from "../src/lib/timeline";

const set = (name: string, released_at: string): SetRelease => ({
  code: name, name, released_at, icon: null, known: 0, cards: [],
});
const NOW = dayOf("2026-12-29");
const SETS = [
  set("Reality Fracture", "2026-10-02"),
  set("Mystery Booster Commander Edition", "2026-10-19"),
  set("Star Trek", "2026-11-13"),
  set("Nauctis: The Sunken Realm", "2027-02-05"),
  set("Marvel: Darkhold Destiny", "2027-04-09"),
];

test("days are drawn to scale, with every name inside the ruler", () => {
  const { at, months, weeks } = drawRuler(SETS, NOW);
  const [a, b, c] = [at(NOW), at(NOW + 10 * 864e5), at(NOW + 20 * 864e5)];
  expect(b - a).toBeCloseTo(c - b);
  expect(at(dayOf("2026-10-02"))).toBeGreaterThan(0);
  expect(at(dayOf("2027-04-09")) * RULER + "Marvel: Darkhold Destiny".length * 7).toBeLessThan(RULER);
  expect(new Date(months[0]!).toISOString().slice(0, 10)).toBe("2026-10-01");
  expect(months.length).toBeGreaterThanOrEqual(7);
  expect(at(weeks.at(-1)!)).toBeLessThan(1);
});

test("a name that would run into a later set's line stands lower", () => {
  expect(drawRuler(SETS, NOW).levels).toEqual([2, 1, 0, 0, 0]);
  const sameDay = [set("One", "2027-01-01"), set("Two", "2027-01-01")];
  expect(drawRuler(sameDay, NOW).levels).toEqual([1, 0]);
});

test("today is always on it, even when every set is long out or far away", () => {
  for (const day of ["2024-01-01", "2026-12-29", "2028-01-01"]) {
    const at = drawRuler([set("Only One", day)], NOW).at(NOW);
    expect(at, day).toBeGreaterThan(0);
    expect(at, day).toBeLessThan(1);
  }
});

test("the next set comes first, or the newest when none is announced", () => {
  expect(nextOf(SETS, NOW).name).toBe("Nauctis: The Sunken Realm");
  expect(nextOf(SETS, dayOf("2027-02-05")).name).toBe("Marvel: Darkhold Destiny"); // that one is out today
  expect(nextOf(SETS, dayOf("2027-05-01")).name).toBe("Marvel: Darkhold Destiny");
});

test("how long until a set is out, or since it was", () => {
  const out = (day: string) => whenOut(set("S", "2027-02-05"), today(Date.parse(day)));
  expect(out("2026-12-29T23:59:00Z")).toBe("Out in 38 days");
  expect(out("2027-02-04T12:00:00Z")).toBe("Out in 1 day");
  expect(out("2027-02-05T00:01:00Z")).toBe("Out today");
  expect(out("2027-03-07T12:00:00Z")).toBe("Out for 30 days");
});
