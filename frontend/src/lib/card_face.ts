import type { Card } from "./api";

/** What can be written on a card whose picture is missing. */
export type CardText = Pick<Card, "name"> &
  Partial<Pick<Card, "mana_cost" | "type_line" | "oracle_text">>;

/** One side's words, for a card pictured on both sides. A card with a single picture, such as a split
 *  card, keeps everything together. The mana cost we have is the front's. */
export function cardFace(card: CardText, side: number, sides: number): CardText {
  if (sides < 2) return card;
  const part = (text: string | null | undefined, between: string) => text?.split(between)[side] ?? "";
  return {
    name: part(card.name, " // ") || card.name,
    mana_cost: side === 0 ? card.mana_cost : null,
    type_line: part(card.type_line, " // "),
    oracle_text: part(card.oracle_text, "\n//\n"),
  };
}
