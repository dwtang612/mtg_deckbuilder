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

const LOW_HIGH = ["low to high", "high to low"];
const A_Z = ["A to Z", "Z to A"];
const ORDER_NAMES: Record<keyof typeof COLLECTION_SORTS, [string, string[]]> = {
  name: ["Name", A_Z],
  price: ["Price", LOW_HIGH],
  value: ["Value", LOW_HIGH],
  gain: ["Gain", LOW_HIGH],
  paid: ["Paid each", LOW_HIGH],
  copies: ["Copies", ["fewest first", "most first"]],
  code: ["Set code", A_Z],
  finish: ["Finish", ["nonfoil first", "etched first"]],
  condition: ["Condition", ["best first", "worst first"]],
};

/** Every order of a collection by name. A friend's cannot be put in order by what they paid. */
export const collectionOrders = (friend: boolean): Record<string, string> =>
  Object.fromEntries(
    Object.entries(ORDER_NAMES)
      .filter(([column]) => !(friend && ["paid", "gain"].includes(column)))
      .flatMap(([column, [name, ways]]) =>
        COLLECTION_SORTS[column as keyof typeof COLLECTION_SORTS].map((key, way) => [
          key,
          `${name}, ${ways[way]}`,
        ]),
      ),
  );

export type CollectionSort = (typeof COLLECTION_SORTS)[keyof typeof COLLECTION_SORTS][number];
