import { describe, expect, it } from "vitest";
import { splitSymbols, symbolUrl } from "@/lib/symbols";

const icon = (name: string) => `https://svgs.scryfall.io/card-symbols/${name}.svg`;

describe("symbols", () => {
  it.each([
    ["{T}", "T"], ["{10}", "10"], ["{1000000}", "1000000"], ["{W/U}", "WU"], ["{2/B}", "2B"],
    ["{R/G/P}", "RGP"], ["{TK}", "TK"], ["{½}", "HALF"], ["{∞}", "INFINITY"],
  ])("finds the icon for %s", (symbol, name) => expect(symbolUrl(symbol)).toBe(icon(name)));
  it.each(["{}", "{../x}", "{a b}", "T", "{constructor}", "{T}{T}"])("leaves %j as text", (text) =>
    expect(symbolUrl(text)).toBeNull());
  it("splits text without losing any of it", () => {
    const text = "{2}{R/G}, {T}: Add {C}{C}.\n//\nDraw a card.";
    expect(splitSymbols(text)).toEqual([
      "{2}", "{R/G}", ", ", "{T}", ": Add ", "{C}", "{C}", ".\n//\nDraw a card.",
    ]);
    expect(splitSymbols(text).join("")).toBe(text);
    expect(splitSymbols("")).toEqual([]);
  });
});
