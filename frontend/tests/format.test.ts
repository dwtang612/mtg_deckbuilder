import { describe, expect, it } from "vitest";
import { errorMessage } from "@/lib/api";
import { authMessage } from "@/lib/auth_message";
import { gain, gainColor, parsePrice, plural, usd } from "@/lib/format";

describe("money", () => {
  it("never shows an unknown price as free", () => {
    expect(usd(null)).toBe("No price");
    expect(usd(0)).toBe("$0.00");
  });
  it("signs gains and losses, and rounds before choosing a sign", () => {
    expect(gain(1234.5)).toBe("+$1,234.50");
    expect(gain(-0.42)).toBe("-$0.42");
    expect(gain(-0.001)).toBe("$0.00");
    expect(gainColor(-0.001)).toBe("text-muted");
  });
  it.each([
    ["1.29", "1.29"],
    [" $1,234.5 ", "1234.5"],
    ["0", "0"],
    ["1000000", "1000000"],
    ["1000000.01", null],
    ["1,29", null], // a decimal comma is never guessed
    ["1.234", null],
    ["-1", null],
    ["", null],
    ["free", null],
  ])("reads %j as %j", (text, expected) => expect(parsePrice(text)).toBe(expected));
});

describe("messages", () => {
  it("shows our API's own sentences", () =>
    expect(errorMessage(409, { detail: "You own only 1 of that." }, null)).toBe(
      "You own only 1 of that.",
    ));
  it("hides anything that is not a sentence", () => {
    expect(errorMessage(422, { detail: [{ loc: ["body"] }] }, null)).toMatch(/not valid/);
    expect(errorMessage(502, null, null)).toMatch(/had a problem/);
  });
  it("says how long to wait", () => expect(errorMessage(429, null, "12")).toMatch(/12 seconds/));
  it("never shows a raw sign-in error", () => {
    expect(authMessage({ code: "invalid_credentials", status: 400 })).toMatch(/do not match/);
    expect(authMessage({ code: "brand_new_code", status: 500 })).toMatch(/did not work/);
    expect(authMessage({})).toMatch(/could not be reached/);
  });
  it("counts", () => {
    expect(plural(1, "copy", "copies")).toBe("1 copy");
    expect(plural(3289, "copy", "copies")).toBe("3,289 copies");
  });
});
