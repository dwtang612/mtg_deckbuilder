import { describe, expect, it } from "vitest";
import type { Card } from "@/lib/api";
import { fanOf, oneEach, spells } from "@/lib/showcase";

const card = (name: string, mana_cost: string | null, images = [`${name}.jpg`]) =>
  ({ oracle_id: name, name, mana_cost, images }) as Card;
const names = (cards: Card[] | null) => cards?.map((c) => c.name);

describe("the cards on the home page", () => {
  const popular = [
    card("Ring", "{1}"), card("Tower", ""), card("Swords", "{W}"), card("Path", "{W}"),
    card("Charm", "{U}{B}"), card("Counter", "{U}{U}"), card("Ritual", "{B}"), card("Bolt", "{R}"), card("Birds", "{G}"),
  ];

  it("fans out the most played card of each color", () =>
    expect(names(fanOf(popular))).toEqual(["Birds", "Ritual", "Swords", "Bolt", "Counter"]));

  it("fills up with whatever is most played when a color has none", () =>
    expect(names(fanOf(popular.slice(0, 6)))).toEqual(["Swords", "Counter", "Ring", "Path", "Charm"]));

  it("shows no fan with fewer than five", () => expect(fanOf(popular.slice(0, 5))).toBeNull());

  it("leaves out lands and cards without a picture", () =>
    expect(names(spells([card("Tower", ""), card("Blank", "{1}", []), card("Ring", "{1}")]))).toEqual(["Ring"]));

  it("keeps one printing of each card", () => {
    const [ring, bolt] = [card("Ring", "{1}"), card("Bolt", "{R}")];
    expect(oneEach([ring, { ...ring }, bolt])).toEqual([ring, bolt]);
  });
});
