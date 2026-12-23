import { activeFilters, addFilters, NO_FILTERS, type Filters } from "./card_search";

/** A search of the player's own cards, as typed: what describes the card, and the copy. */
export interface CollectionSearch extends Filters {
  q: string;
  finish: string;
  condition: string;
}
export const EVERYTHING: CollectionSearch = { ...NO_FILTERS, q: "", finish: "", condition: "" };

export const isFiltered = (s: CollectionSearch) =>
  Boolean(s.q.trim() || s.finish || s.condition || activeFilters(s));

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
