import { describe, expect, it } from "vitest";
import {
  collectionQuery,
  EVERYTHING,
  isFiltered,
  type CollectionSearch,
} from "@/lib/collection_search";

const PAGE = { sort: "name_asc", limit: 60, offset: 0 };
const ask = (change: Partial<CollectionSearch>) =>
  Object.fromEntries(new URLSearchParams(collectionQuery({ ...EVERYTHING, ...change }, PAGE)));
const page = { sort: "name_asc", limit: "60", offset: "0" };

describe("a search of the collection", () => {
  it("asks for everything at first", () => expect(ask({})).toEqual(page));
  it("sends every filter in the API's terms", () =>
    expect(
      ask({
        q: " ring ", text: "draw", type: "Artifact", format: "modern", colors: "C", mana: "0",
        price: "1.5", rarity: "rare", finish: "foil", condition: "LP",
      }),
    ).toEqual({
      ...page, q: "ring", text: "draw", type: "Artifact", format: "modern", identity: "C",
      max_cmc: "0", max_price: "1.5", rarity: "rare", finish: "foil", condition: "LP",
    }));
  it("leaves out a price it cannot read", () => expect(ask({ price: "cheap" })).toEqual(page));
  it("knows when anything is filtered", () => {
    expect(isFiltered({ ...EVERYTHING, q: "  " })).toBe(false);
    for (const change of [{ q: "a" }, { finish: "foil" }, { condition: "LP" }, { colors: "C" }])
      expect(isFiltered({ ...EVERYTHING, ...change })).toBe(true);
  });
});
