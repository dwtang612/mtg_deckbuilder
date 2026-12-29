import { expect, it } from "vitest";
import { stillFitting } from "@/lib/suggestions";

const NAMES = ["Sol Ring", "Sol Talisman", "Consol"];

it("narrows the names as more is typed", () => {
  expect(stillFitting(NAMES, " SOL")).toEqual(NAMES);
  expect(stillFitting(NAMES, "sol r")).toEqual(["Sol Ring"]);
  expect(stillFitting(NAMES, "bolt")).toEqual([]);
});
it("offers nothing for a single letter, or once the name is complete", () => {
  expect(stillFitting(NAMES, "s")).toEqual([]);
  expect(stillFitting(NAMES, "sol ring")).toEqual([]);
  expect(stillFitting(["Fire", "Fire // Ice"], "fire")).toHaveLength(2);
});
