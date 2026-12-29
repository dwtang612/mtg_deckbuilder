import { useEffect, useState } from "react";
import type { CollectionPage } from "@/lib/api";
import {
  EVERYTHING,
  isFiltered,
  readShown,
  writeShown,
  type CollectionSearch,
  type Shown,
} from "@/lib/collection_search";
import { CONDITIONS, FINISHES, plural, usd } from "@/lib/format";
import { CardFilters, Field, options } from "./card_filters";
import { SearchBox } from "./search_box";

type Change = (change: Partial<CollectionSearch>) => void;

const NOTHING = new URLSearchParams();

/** The search of a collection: `search` as typed, `query` as asked of the server. With the page's
 *  `address`, it starts from what is written there and is kept there, so it survives a refresh and
 *  coming back. `player` is the friend whose collection it is. */
export function useCollectionSearch(address?: URLSearchParams, player?: string) {
  const [start] = useState(() => readShown(address ?? NOTHING, player !== undefined));
  const [search, setSearch] = useState(start.search);
  const [query, setQuery] = useState<Omit<Shown, "view">>(start);
  const [view, setView] = useState(start.view);
  const written = address?.toString(); // changes when the page's own link in the menu is used
  useEffect(() => {
    if (written === undefined) return;
    const params = writeShown({ ...query, view });
    if (player !== undefined) params.set("player", player);
    const next = params.toString();
    if (next !== written)
      window.history.replaceState(null, "", next ? `?${next}` : window.location.pathname);
  }, [query, view, written, player]);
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
  return { search, query, setQuery, type, choose, view, setView };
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
