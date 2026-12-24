import { expect, it } from "vitest";
import { cardFace } from "@/lib/card_face";

const card = {
  name: "Day // Night", mana_cost: "{1}{W}", type_line: "Creature // Land",
  oracle_text: "Flying\n//\n{T}: Add {C}.",
};

it("gives each side of a two-sided card its own words", () => {
  expect(cardFace(card, 0, 2)).toEqual({
    name: "Day", mana_cost: "{1}{W}", type_line: "Creature", oracle_text: "Flying",
  });
  expect(cardFace(card, 1, 2)).toEqual({
    name: "Night", mana_cost: null, type_line: "Land", oracle_text: "{T}: Add {C}.",
  });
});
it("keeps a card with one picture whole", () => expect(cardFace(card, 0, 1)).toEqual(card));
it("copes with a side we have few words for", () =>
  expect(cardFace({ name: "Alone" }, 1, 2)).toEqual({
    name: "Alone", mana_cost: null, type_line: "", oracle_text: "",
  }));
