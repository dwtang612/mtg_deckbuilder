import { useEffect, useState } from "react";
import type { CollectionPage } from "@/lib/api";
import { EVERYTHING, isFiltered, type CollectionSearch } from "@/lib/collection_search";
import { CONDITIONS, FINISHES, plural, usd } from "@/lib/format";
import type { CollectionSort } from "@/lib/sorting";
import { CardFilters, Field, options } from "./card_filters";
import { SearchBox } from "./search_box";

type Change = (change: Partial<CollectionSearch>) => void;

/** The search of a collection: `search` as typed, `query` as asked of the server. */
export function useCollectionSearch() {
  const [search, setSearch] = useState(EVERYTHING);
  const [query, setQuery] = useState<{ search: CollectionSearch; sort: string; offset: number }>({
    search: EVERYTHING,
    sort: "name_asc" satisfies CollectionSort,
    offset: 0,
  });
  useEffect(() => {
    const timer = setTimeout(
      () => setQuery((old) => (old.search === search ? old : { ...old, search, offset: 0 })),
      300,
    );
    return () => clearTimeout(timer);
  }, [search]);

  /** Typing waits for a pause; a choice applies at once. Either goes back to the first page. */
  const type: Change = (change) => setSearch({ ...search, ...change });
  const choose: Change = (change) => {
    const next = { ...search, ...change };
    setSearch(next);
    setQuery((old) => ({ ...old, search: next, offset: 0 }));
  };
  return { search, query, setQuery, type, choose };
}

export function CollectionFilters({
  friend = null,
  search,
  type,
  choose,
}: {
  /** The friend whose collection it is, or null for the player's own. */
  friend?: string | null;
  search: CollectionSearch;
  type: Change;
  choose: Change;
}) {
  return (
    <>
      <SearchBox
        label={`Search ${friend ? "this" : "your"} collection by card name or set code`}
        className="lg:col-start-2"
        source={friend ? "friend" : "mine"}
        friend={friend}
        value={search.q}
        onType={(q) => type({ q })}
        onChoose={(q) => choose({ q })}
      />
      <CardFilters filters={search} type={type} choose={choose}>
        <Field label="Finish">
          <select
            className="field"
            value={search.finish}
            onChange={(e) => choose({ finish: e.target.value })}
          >
            <option value="">Any</option>
            {options(FINISHES)}
          </select>
        </Field>
        <Field label="Condition">
          <select
            className="field"
            value={search.condition}
            onChange={(e) => choose({ condition: e.target.value })}
          >
            <option value="">Any</option>
            {options(CONDITIONS)}
          </select>
        </Field>
      </CardFilters>
    </>
  );
}

/** How much of the collection matches, and a way back to all of it. */
export function Found({
  search,
  searched,
  found,
  choose,
}: {
  search: CollectionSearch;
  searched: CollectionSearch;
  found: CollectionPage["found"] | undefined;
  choose: Change;
}) {
  return (
    <p className="mr-auto text-sm text-muted tabular-nums" aria-live="polite">
      {isFiltered(searched) && found && (
        <>
          {plural(found.copies, "copy", "copies")} found, worth {usd(found.value_usd)}
        </>
      )}
      {isFiltered(search) && (
        <button className="link ml-4 min-h-10" onClick={() => choose(EVERYTHING)}>
          Clear all
        </button>
      )}
    </p>
  );
}
