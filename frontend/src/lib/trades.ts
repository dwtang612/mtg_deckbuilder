import type { Trade } from "./api";

/** One side of a trade: copies, and what one of them is worth. */
interface Priced {
  quantity: number;
  price_usd: number | null;
}

const cents = (usd: number) => Math.round(usd * 100);

/** The value of the copies that have a price, and how many have none. */
export function worth(items: Priced[]): { usd: number; unpriced: number } {
  let [total, unpriced] = [0, 0];
  for (const { quantity, price_usd } of items)
    if (price_usd === null) unpriced += quantity;
    else total += cents(price_usd) * quantity;
  return { usd: total / 100, unpriced };
}

/** What the player gains by the trade in dollars, cash included; below zero, what they lose. */
export function ahead(give: number, get: number, cash: number, cashFromYou: boolean): number {
  return (cents(get) - cents(give) + (cashFromYou ? -1 : 1) * cents(cash)) / 100;
}

/** An offer to answer, or a trade the other player says took place and this one has not. */
export const awaitsYou = (t: Pick<Trade, "status" | "your_turn" | "you_confirmed" | "they_confirmed">): boolean =>
  t.your_turn || (t.status === "accepted" && t.they_confirmed === true && !t.you_confirmed);
