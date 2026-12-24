import { describe, expect, it } from "vitest";
import {
  activeFilters,
  apiQuery,
  EMPTY,
  COLUMN_SORTS,
  finishesOf,
  priceOf,
  readSearch,
  sortsFor,
  toggleColor,
  writeSearch,
  type Search,
} from "@/lib/card_search";
import { nextSort } from "@/lib/sorting";

const read = (query: string) => readSearch(new URLSearchParams(query));
const api = (change: Partial<Search>) => new URLSearchParams(apiQuery({ ...EMPTY, ...change }));

describe("the page's address", () => {
  it("is empty for an empty search", () => expect(writeSearch(EMPTY)).toBe(""));
  it("brings back every part of a search", () => {
    const search: Search = {
      q: "Fire // Ice & 100%", text: "draw a card", type: "Instant", format: "modern",
      colors: "UR", some: "1", mana: "0", price: "1.5", rarity: "rare", sort: "price_asc",
      view: "printings", page: 3,
    };
    expect(read(writeSearch(search))).toEqual(search);
  });
  it("drops anything it does not recognize", () =>
    expect(
      read("format=chess&rarity=shiny&sort=;drop&mana=99&price=free&view=x&page=-2&colors=XYZ"),
    ).toEqual(EMPTY));
  it("cuts text to what the API accepts", () => expect(read(`q=${"a".repeat(500)}`).q).toHaveLength(100));
  it.each(["0", "1.5", "abc", "99999999"])("reads page=%s as the first page", (page) =>
    expect(read(`page=${page}`).page).toBe(1));
});

describe("sorting by column", () => {
  it("sorts up first, then flips with each click", () => {
    expect(nextSort(COLUMN_SORTS.code, "popular")).toBe("code_asc");
    expect(nextSort(COLUMN_SORTS.code, "code_asc")).toBe("code_desc");
    expect(nextSort(COLUMN_SORTS.code, "code_desc")).toBe("code_asc");
  });
  it("names every order in the list beside it, so the two always agree", () => {
    for (const order of Object.values(COLUMN_SORTS).flat())
      expect(sortsFor("printings")).toHaveProperty(order);
  });
  it("offers a printing's columns only where printings are listed", () => {
    expect(read("sort=code_desc&view=printings").sort).toBe("code_desc");
    expect(read("sort=code_desc").sort).toBe("popular");
  });
});

describe("what is asked of the API", () => {
  it("sends only the filters in use", () =>
    expect(Object.fromEntries(api({ q: "  sol ring " }))).toEqual({
      q: "sol ring", sort: "popular", limit: "60", offset: "0",
    }));
  it("turns pages into offsets", () => expect(api({ page: 3 }).get("offset")).toBe("120"));
  it("keeps a mana value of zero", () => expect(api({ mana: "0" }).get("max_cmc")).toBe("0"));
  it("asks for the colors chosen, colorless among them, and for any with none", () => {
    expect(api({ colors: "C" }).get("identity")).toBe("C");
    expect(api({ colors: "WB" }).get("identity")).toBe("WB");
    expect(api({}).has("identity")).toBe(false);
  });
  it("wants all of several colors, unless some will do", () => {
    expect(api({ colors: "UR" }).get("identity_all")).toBe("true");
    expect(api({ colors: "UR", some: "1" }).has("identity_all")).toBe(false);
    expect(api({ colors: "RC" }).has("identity_all")).toBe(false); // one color
  });
  it("leaves out a price that is not one", () => {
    expect(api({ price: "$1,000" }).get("max_price")).toBe("1000");
    expect(api({ price: "cheap" }).has("max_price")).toBe(false);
  });
});

describe("colors", () => {
  it("stay in order, whatever the order of clicks", () =>
    expect(["G", "W", "U"].reduce(toggleColor, "")).toBe("WUG"));
  it("switch off again", () => expect(toggleColor("WUG", "U")).toBe("WG"));
  it("treat colorless like any other", () => {
    expect(toggleColor("WU", "C")).toBe("WUC");
    expect(toggleColor("C", "R")).toBe("RC");
    expect(toggleColor("RC", "C")).toBe("R");
  });
});

it("counts filters, not the name, order or view", () => {
  const search: Search = { ...EMPTY, q: "x", sort: "name", format: "modern", mana: "0" };
  expect(activeFilters(search)).toBe(2);
});

it("offers only finishes the printing has, each at its own price", () => {
  const printing = {
    finishes: ["etched", "nonfoil", "glossy"],
    prices: { usd: 1, usd_foil: 2, usd_etched: null },
  };
  expect(finishesOf(printing)).toEqual(["nonfoil", "etched"]);
  expect(priceOf(printing, "nonfoil")).toBe(1);
  expect(priceOf(printing, "etched")).toBeNull();
});
