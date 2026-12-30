import { expect, it } from "vitest";
import { restOf, stillFitting } from "@/lib/suggestions";

const NAMES = ["Sol Ring", "Sol Talisman", "Consol"];

it("narrows the names as more is typed", () => {
  expect(stillFitting(NAMES, " SOL")).toEqual(NAMES);
  expect(stillFitting(NAMES, "sol r")).toEqual(["Sol Ring"]);
  expect(stillFitting(NAMES, "bolt")).toEqual([]);
});
it("offers nothing for a single letter, or once the name is complete", () => {
  expect(stillFitting(NAMES, "s")).toEqual([]);
  expect(stillFitting(NAMES, "sol ring")).toEqual([]);
  expect(stillFitting(["Fire", "Fire // Ice"], "fire")).toEqual(["Fire // Ice"]);
});
it("puts names that start with the text first", () =>
  expect(stillFitting(["Consol", "Sol Ring"], "sol")).toEqual(["Sol Ring", "Consol"]));
it("keeps every name that answers exactly this text: a code is in no name", () => {
  expect(stillFitting(["Lightning Bolt"], " MUL 33", "MUL 33")).toEqual(["Lightning Bolt"]);
  expect(stillFitting(["Lightning Bolt"], "MUL 334", "MUL 33")).toEqual([]);
  expect(stillFitting(["Sol Ring"], "sol ring", "sol ring")).toEqual([]);
});
it("writes the rest of the name, or the whole one when it starts differently", () => {
  expect(restOf("Sol Ring", "sol r")).toBe("ing");
  expect(restOf("Sol Ring", "sol ")).toBe("Ring");
  expect(restOf("Lightning Bolt", "bolt")).toBe("  →  Lightning Bolt");
});
it("does not ask for accents", () => {
  expect(stillFitting(["Nazgûl", "Jötun Grunt"], "nazg")).toEqual(["Nazgûl"]);
  expect(restOf("Nazgûl", "nazg")).toBe("ûl");
  expect(restOf("Urza's Saga", "Urza’s ")).toBe("Saga"); // a phone's apostrophe
  expect(stillFitting(["Nazgûl"], "nazgul")).toEqual([]);
});
