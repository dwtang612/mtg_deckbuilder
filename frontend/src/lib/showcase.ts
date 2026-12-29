import type { Card } from "./api";

/** The most played cards that are cast. Lands would fill half of the list. */
export const spells = (cards: Card[]) => cards.filter((c) => c.mana_cost && c.images[0]);

/** Five cards for the fan on the home page: the most played of each color, so it is never all of one,
 *  then whatever is most played. Null when there are not five. */
export function fanOf(cards: Card[]): Card[] | null {
  const pool = spells(cards);
  const only = (letter: string) =>
    pool.find((c) => [..."WUBRG"].every((l) => c.mana_cost!.includes(l) === (l === letter)));
  const five = new Set([..."GBWRU"].flatMap((letter) => only(letter) ?? []));
  for (const card of pool) if (five.size < 5) five.add(card);
  return five.size === 5 ? [...five] : null;
}

/** One printing of each card: a new set brings the same card in several versions. */
export function oneEach<C extends Card>(cards: C[]): C[] {
  const seen = new Set<string>();
  return cards.filter((c) => !seen.has(c.oracle_id) && seen.add(c.oracle_id));
}
