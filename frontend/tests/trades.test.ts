import { expect, test } from "vitest";
import { ahead, awaitsYou, worth } from "@/lib/trades";

test("a side is worth its priced copies, and says how many have no price", () => {
  expect(worth([])).toEqual({ usd: 0, unpriced: 0 });
  expect(worth([{ quantity: 3, price_usd: 0.1 }, { quantity: 1, price_usd: 0.2 }])).toEqual({ usd: 0.5, unpriced: 0 });
  expect(worth([{ quantity: 2, price_usd: null }, { quantity: 1, price_usd: 4 }])).toEqual({ usd: 4, unpriced: 2 });
});

test("cash counts for whoever receives it, to the cent", () => {
  expect(ahead(3, 5, 0, true)).toBe(2);
  expect(ahead(3, 5, 2, true)).toBe(0); // the player pays the difference
  expect(ahead(3, 5, 2, false)).toBe(4);
  expect(ahead(0.3, 0.1, 0.2, false)).toBe(0); // 0.1 + 0.2 is not 0.3 in floating point
});

test("a trade waits for the player's word only while it is agreed and only the other has given theirs", () => {
  const agreed = { status: "accepted", your_turn: false, you_confirmed: false, they_confirmed: true } as const;
  expect(awaitsYou(agreed)).toBe(true);
  expect(awaitsYou({ ...agreed, you_confirmed: true })).toBe(false);
  expect(awaitsYou({ ...agreed, they_confirmed: false })).toBe(false);
  expect(awaitsYou({ ...agreed, status: "done", you_confirmed: true })).toBe(false);
  expect(awaitsYou({ status: "accepted", your_turn: false })).toBe(false); // an API from before version 1.5
  expect(awaitsYou({ status: "open", your_turn: true })).toBe(true);
});
