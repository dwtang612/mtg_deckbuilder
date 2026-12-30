import { useEffect, useState } from "react";
import type { CollectionPage } from "@/lib/api";
import {
  EVERYTHING,
  filtersOn,
  isFiltered,
  readShown,
  writeShown,
  type CollectionSearch,
  type Shown,
} from "@/lib/collection_search";
import { clearLabel } from "@/lib/card_search";
import { FINISHES, plural, usd } from "@/lib/format";
import { saveView, savedView } from "@/lib/saved_view";
import { collectionOrders } from "@/lib/sorting";
import { CardFilters, Field, options, Toggle, useAny } from "./card_filters";
import { Choice } from "./choice";
import { SearchBox } from "./search_box";
import { usePhone } from "./use_phone";

type Change = (change: Partial<CollectionSearch>) => void;

const NOTHING = new URLSearchParams();

const PAGE = "collection"; // the name its view is remembered under

/** The search of a collection: `search` as typed, `query` as asked of the server. With the page's
 *  `address`, it starts from what is written there and is kept there, so it survives a refresh and
 *  coming back. `player` is the friend whose collection it is. It opens in the view the player last chose,
 *  at first in rows on a phone and as a wall elsewhere. */
export function useCollectionSearch(address?: URLSearchParams, player?: string) {
  const phone = usePhone();
  const [start] = useState(() =>
    readShown(address ?? NOTHING, player !== undefined, savedView(PAGE) ?? (phone ? "table" : null)),
  );
  const [search, setSearch] = useState(start.search);
  const [query, setQuery] = useState<Omit<Shown, "view">>(start);
  const [view, showView] = useState(start.view);
  const setView = (next: Shown["view"]) => {
    showView(next);
    saveView(PAGE, next);
  };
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
  const phone = usePhone();
  const any = useAny();
  return (
    <>
      <SearchBox
        label={`Search ${friend ? "this" : "your"} collection by card name or set code`}
        labelHidden="phone"
        placeholder={phone ? `Search ${friend ? "their" : "your"} cards` : undefined}
        className="lg:col-start-2"
        source={friend ? "friend" : "mine"}
        friend={friend}
        value={search.q}
        onType={(q) => type({ q })}
        onChoose={(q) => choose({ q })}
      />
      <CardFilters
        filters={search}
        type={type}
        choose={choose}
        first={
          <SearchBox
            label="Set"
            labelHidden="phone"
            placeholder="Set name or code"
            className="min-w-0 max-sm:col-span-6"
            source={friend ? "friend_sets" : "my_sets"}
            friend={friend}
            value={search.set}
            onType={(set) => type({ set })}
            onChoose={(set) => choose({ set })}
          />
        }
        second={
          <>
            <Field label="Finish" className="max-sm:col-span-6">
              <select
                className="field"
                data-on={search.finish !== ""}
                value={search.finish}
                onChange={(e) => choose({ finish: e.target.value })}
              >
                <option value="">{any("Finish")}</option>
                {options(FINISHES)}
              </select>
            </Field>
            {friend ? (
              <Toggle
                label="I don't own"
                title="Only cards you do not own yourself"
                className="max-sm:col-span-6"
                on={search.missing === "1"}
                onChange={(on) => choose({ missing: on ? "1" : "" })}
              />
            ) : (
              <Toggle
                label="Extras: 2 or more"
                title="Only cards you own two or more copies of, in any printing"
                className="max-sm:col-span-6"
                on={search.extras === "1"}
                onChange={(on) => choose({ extras: on ? "1" : "" })}
              />
            )}
          </>
        }
      />
    </>
  );
}

/** How it is shown, and on a phone the order too: a table has that in its headings, but there the table
 *  is rows, which have none. */
export function Arrange({
  friend = false,
  sort,
  onSort,
  view,
  onView,
}: {
  friend?: boolean;
  sort: string;
  onSort: (sort: string) => void;
  view: Shown["view"];
  onView: (view: Shown["view"]) => void;
}) {
  const phone = usePhone();
  return (
    <>
      {phone && (
        <select
          aria-label="Order"
          className="field w-auto min-w-0 max-sm:flex-1"
          value={sort}
          onChange={(e) => onSort(e.target.value)}
        >
          {options(collectionOrders(friend))}
        </select>
      )}
      <Choice
        label="View"
        options={phone ? { table: "Rows", wall: "Wall" } : { wall: "Wall", table: "Table" }}
        value={view}
        onChange={onView}
      />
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
    <p className="mr-auto text-sm text-muted tabular-nums empty:hidden max-sm:w-full" aria-live="polite">
      {isFiltered(searched) && found && (
        <>
          {plural(found.copies, "copy", "copies")} found, worth {usd(found.value_usd)}
        </>
      )}
      {isFiltered(search) && (
        <button className="link ml-4 min-h-10" onClick={() => choose(EVERYTHING)}>
          {clearLabel(filtersOn(search))}
        </button>
      )}
    </p>
  );
}
