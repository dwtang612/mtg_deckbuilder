import { describe, expect, it } from "vitest";
import {
  collectionQuery,
  EVERYTHING,
  isFiltered,
  readShown,
  writeShown,
  type CollectionSearch,
} from "@/lib/collection_search";

const PAGE = { sort: "name_asc", limit: 60, offset: 0 };
const ask = (change: Partial<CollectionSearch>) =>
  Object.fromEntries(new URLSearchParams(collectionQuery({ ...EVERYTHING, ...change }, PAGE)));
const page = { sort: "name_asc", limit: "60", offset: "0" };

describe("the page's address", () => {
  const read = (query: string, friend = false) => readShown(new URLSearchParams(query), friend);
  it("is empty for a page just opened", () => expect(writeShown(read("")).toString()).toBe(""));
  it("brings back the search, order, page and view", () => {
    const query = "q=ring&type=elf&priceFrom=5&finish=foil&condition=LP&sort=paid_desc&view=table&page=3";
    const shown = read(query);
    expect(shown).toMatchObject({ sort: "paid_desc", offset: 120, view: "table" });
    expect(read(writeShown(shown).toString())).toEqual(shown);
  });
  it("drops what it does not recognize", () =>
    expect(read("finish=gold&condition=zz&sort=;drop&view=x&page=-1")).toEqual(read("")));
  it("never orders a friend's cards by what they paid", () => {
    expect(read("sort=gain_desc", true).sort).toBe("name_asc");
    expect(read("sort=price_desc", true).sort).toBe("price_desc");
  });
});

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
