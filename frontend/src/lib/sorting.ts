/** What a click on a column's name does: sort by it, then flip on the next click. */
export const nextSort = ([up, down]: readonly [string, string], current: string) =>
  current === up ? down : up;

/** The columns of the collection table, each with its two orders: up, then down. */
export const COLLECTION_SORTS = {
  name: ["name_asc", "name_desc"],
  code: ["code_asc", "code_desc"],
  finish: ["finish_asc", "finish_desc"],
  condition: ["condition_asc", "condition_desc"],
  copies: ["copies_asc", "copies_desc"],
  price: ["price_asc", "price_desc"],
  value: ["value_asc", "value_desc"],
  paid: ["paid_asc", "paid_desc"],
  gain: ["gain_asc", "gain_desc"],
} as const;

export type CollectionSort = (typeof COLLECTION_SORTS)[keyof typeof COLLECTION_SORTS][number];
