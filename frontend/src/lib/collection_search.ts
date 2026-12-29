import {
  activeFilters,
  addFilters,
  NO_FILTERS,
  PAGE_SIZE,
  readFilters,
  readOneOf,
  readPage,
  readWords,
  writeDifferent,
  type Filters,
} from "./card_search";
import { CONDITIONS, FINISHES } from "./format";
import { COLLECTION_SORTS } from "./sorting";

/** A search of the player's own cards, as typed: what describes the card, and the copy. */
export interface CollectionSearch extends Filters {
  q: string;
  finish: string;
  condition: string;
}
export const EVERYTHING: CollectionSearch = { ...NO_FILTERS, q: "", finish: "", condition: "" };

export const isFiltered = (s: CollectionSearch) =>
  Boolean(s.q.trim() || s.finish || s.condition || activeFilters(s));

/** What a collection page shows: which cards, in which order and from where, and how. */
export interface Shown {
  search: CollectionSearch;
  sort: string;
  offset: number;
  view: "wall" | "table";
}
const AT_FIRST = { ...EVERYTHING, sort: "name_asc", view: "wall", page: 1 };

/** Reads it from the page's address. Anything not recognized is dropped, never sent on: for a
 *  `friend`, that includes the orders by what they paid or gained. */
export function readShown(params: URLSearchParams, friend = false): Shown {
  const sorts = Object.entries(COLLECTION_SORTS)
    .filter(([column]) => !(friend && ["paid", "gain"].includes(column)))
    .flatMap(([, orders]): string[] => [...orders]);
  return {
    search: {
      q: readWords(params, "q", 100),
      ...readFilters(params),
      finish: readOneOf(params, "finish", Object.keys(FINISHES)),
      condition: readOneOf(params, "condition", Object.keys(CONDITIONS)),
    },
    sort: readOneOf(params, "sort", sorts) || AT_FIRST.sort,
    offset: (readPage(params) - 1) * PAGE_SIZE,
    view: params.get("view") === "table" ? "table" : "wall",
  };
}

/** The address for it: only what differs from a page just opened. */
export const writeShown = ({ search, sort, offset, view }: Shown): URLSearchParams =>
  writeDifferent({ ...search, sort, view, page: offset / PAGE_SIZE + 1 }, AT_FIRST);

/** One page of it, in the API's terms. */
export function collectionQuery(
  search: CollectionSearch,
  page: { sort: string; limit: number; offset: number },
): string {
  const params = new URLSearchParams({
    limit: String(page.limit),
    offset: String(page.offset),
    sort: page.sort,
  });
  addFilters(params, search);
  if (search.q.trim()) params.set("q", search.q.trim());
  if (search.finish) params.set("finish", search.finish);
  if (search.condition) params.set("condition", search.condition);
  return params.toString();
}
