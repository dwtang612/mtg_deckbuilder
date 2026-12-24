import { usd } from "./format";

/** What a card counts as having cost unless it was bought single: one card of a 15-card pack at
 *  $6. The API does the sums (`PACK_USD` in services/inventory.py); this is for the words. */
export const PACK_USD = 6;
export const CARDS_PER_PACK = 15;
export const PACK_CARD = usd(PACK_USD / CARDS_PER_PACK);

export type Source = "pack" | "single";
