import { describe, expect, it } from "vitest";
import { splitSymbols, symbolParts } from "@/lib/symbols";

describe("symbols", () => {
  it.each([
    ["{T}", ["T"]], ["{10}", ["10"]], ["{W/U}", ["W", "U"]], ["{2/B}", ["2", "B"]],
    ["{R/G/P}", ["R", "G", "P"]], ["{TK}", ["TK"]], ["{½}", ["½"]], ["{∞}", ["∞"]],
  ])("reads %s", (symbol, parts) => expect(symbolParts(symbol)).toEqual(parts));
  it.each(["{}", "{../x}", "{a b}", "T", "{constructor}", "{T}{T}", "{W/}"])("leaves %j as text", (text) =>
    expect(symbolParts(text)).toBeNull());
  it("splits text without losing any of it", () => {
    const text = "{2}{R/G}, {T}: Add {C}{C}.\n//\nDraw a card.";
    expect(splitSymbols(text)).toEqual([
      "{2}", "{R/G}", ", ", "{T}", ": Add ", "{C}", "{C}", ".\n//\nDraw a card.",
    ]);
    expect(splitSymbols(text).join("")).toBe(text);
    expect(splitSymbols("")).toEqual([]);
  });
});
