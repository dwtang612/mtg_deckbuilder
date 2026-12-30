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
import { FINISHES } from "./format";
import { collectionOrders } from "./sorting";

/** A search of the player's own cards, as typed: what describes the card, and the copy. */
export interface CollectionSearch extends Filters {
  q: string;
  /** A set's code, or its name or part of it. */
  set: string;
  finish: string;
  /** "1" in the player's own collection: only cards they have two or more of. */
  extras: string;
  /** "1" in a friend's: only cards the player does not own. */
  missing: string;
}
export const EVERYTHING: CollectionSearch = {
  ...NO_FILTERS, q: "", set: "", finish: "", extras: "", missing: "",
};

/** How many filters are on, not counting the words searched for. */
export const filtersOn = (s: CollectionSearch) => activeFilters(s, s.set.trim(), s.finish, s.extras, s.missing);
export const isFiltered = (s: CollectionSearch) => Boolean(s.q.trim() || filtersOn(s));

/** What a collection page shows: which cards, in which order and from where, and how. */
export interface Shown {
  search: CollectionSearch;
  sort: string;
  offset: number;
  view: "wall" | "table";
}
const AT_FIRST = { ...EVERYTHING, sort: "name_asc", view: "wall", page: 1 };

/** Reads it from the page's address. Anything not recognized is dropped, never sent on: for a
 *  `friend`, that includes the orders by what they paid or gained. `usual` is the view for an address
 *  without one. */
export function readShown(
  params: URLSearchParams,
  friend = false,
  usual: string | null = null,
): Shown {
  const sorts = Object.keys(collectionOrders(friend));
  return {
    search: {
      q: readWords(params, "q", 100),
      ...readFilters(params),
      set: readWords(params, "set", 100),
      finish: readOneOf(params, "finish", Object.keys(FINISHES)),
      extras: friend ? "" : readOneOf(params, "extras", ["1"]),
      missing: friend ? readOneOf(params, "missing", ["1"]) : "",
    },
    sort: readOneOf(params, "sort", sorts) || AT_FIRST.sort,
    offset: (readPage(params) - 1) * PAGE_SIZE,
    view: (params.get("view") ?? usual) === "table" ? "table" : "wall",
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
  if (search.set.trim()) params.set("set", search.set.trim());
  if (search.finish) params.set("finish", search.finish);
  if (search.extras) params.set("extras", "true");
  if (search.missing) params.set("missing", "true");
  return params.toString();
}
