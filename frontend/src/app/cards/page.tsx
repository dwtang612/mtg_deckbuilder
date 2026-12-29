"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CardDialog } from "@/components/card_dialog";
import { CardFilters, Field, options } from "@/components/card_filters";
import { CardTile, WALL } from "@/components/card_tile";
import { Choice } from "@/components/choice";
import { Notice } from "@/components/notice";
import { Pager } from "@/components/pager";
import { SearchBox } from "@/components/search_box";
import { SortableHeading } from "@/components/sortable_heading";
import { Symbols } from "@/components/symbols";
import { ApiError, searchCards, searchPrintings, type Card, type PrintingRow } from "@/lib/api";
import {
  activeFilters,
  apiQuery,
  COLUMN_SORTS,
  EMPTY,
  PAGE_SIZE,
  readSearch,
  sortsFor,
  writeSearch,
  type Search,
} from "@/lib/card_search";
import { plural, usd } from "@/lib/format";

export default function CardsRoute() {
  // The address is only known in the browser, so the built page starts with the title alone.
  return (
    <Suspense fallback={<h1 className="title">Cards</h1>}>
      <Cards />
    </Suspense>
  );
}

type Found = { total: number } & (
  | { view: "cards"; cards: Card[] }
  | { view: "printings"; printings: PrintingRow[] }
);
type Open = { card: Card; printingId?: string };

function Cards() {
  const params = useSearchParams();
  const [search, setSearch] = useState<Search>(() => readSearch(params)); // as typed
  const [applied, setApplied] = useState(search); // as searched for
  const [retry, setRetry] = useState(0);
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const request = `${applied.view} ${apiQuery(applied)} ${retry}`;
  const loading = settled !== request;

  /** Typing waits for a pause; a choice applies at once. Either goes back to page 1. */
  const type = (change: Partial<Search>) => setSearch({ ...search, page: 1, ...change });
  const choose = (change: Partial<Search>) => {
    const next = { ...search, page: 1, ...change };
    setSearch(next);
    setApplied(next);
  };

  useEffect(() => {
    if (search === applied) return;
    const timer = setTimeout(() => setApplied(search), 300);
    return () => clearTimeout(timer);
  }, [search, applied]);

  // Kept in the address, so a search can be bookmarked and survives leaving and coming back.
  useEffect(() => {
    const query = writeSearch(applied);
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }, [applied]);

  useEffect(() => {
    const controller = new AbortController();
    const query = apiQuery(applied);
    const answer: Promise<Found> =
      applied.view === "cards"
        ? searchCards(query, controller.signal).then((r) => ({ view: "cards", ...r }))
        : searchPrintings(query, controller.signal).then((r) => ({ view: "printings", ...r }));
    answer
      .then((next) => {
        setFound(next);
        setError(null);
        setSettled(request);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setFound(null);
        setError(e instanceof ApiError ? e.message : "The search did not work.");
        setSettled(request);
      });
    return () => controller.abort();
  }, [applied, request]);

  const shown = found ? (found.view === "cards" ? found.cards : found.printings).length : 0;

  return (
    <>
      <h1 className="title">Cards</h1>
      {/* The filters stand beside the results where there is room, else above them. */}
      <div className="mt-6 grid gap-x-6 lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
        <SearchBox
          label="Card name or set code"
          className="lg:col-start-2"
          source="cards"
          value={search.q}
          onType={(q) => type({ q })}
          onChoose={(q) => choose({ q })}
        />
        <CardFilters filters={search} type={type} choose={choose}>
          <Field label="Set code">
            <input
              className="field"
              maxLength={10}
              placeholder="MUL"
              value={search.set}
              onChange={(e) => type({ set: e.target.value })}
            />
          </Field>
        </CardFilters>
        <div className="min-w-0 lg:col-start-2">
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
            <p role="status" className="text-sm text-muted tabular-nums">
              {loading
                ? "Searching..."
                : found && plural(found.total, found.view === "cards" ? "card" : "printing")}
            </p>
            {(activeFilters(search) > 0 || search.q || search.set) && (
              <button
                className="link min-h-10 text-sm"
                onClick={() => choose({ ...EMPTY, view: search.view, sort: search.sort })}
              >
                Clear all
              </button>
            )}
            <label className="ml-auto flex items-center gap-2 text-sm text-muted">
              Order
              <select
                className="field w-auto text-ink"
                value={search.sort}
                onChange={(e) => choose({ sort: e.target.value })}
              >
                {options(sortsFor(search.view))}
              </select>
            </label>
            <div>
              <Choice
                label="Show"
                options={{ cards: "Cards", printings: "Every printing" }}
                value={search.view}
                onChange={(view) =>
                  // A wall of cards has no set or rarity to sort by.
                  choose({ view, sort: search.sort in sortsFor(view) ? search.sort : EMPTY.sort })
                }
              />
            </div>
          </div>

          {error && !loading && (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Notice tone="error">{error}</Notice>
              <button className="button" onClick={() => setRetry(retry + 1)}>
                Try again
              </button>
            </div>
          )}

          {found && (
            <div aria-busy={loading} key={found.view}
              className={`animate-fade ${loading ? "*:opacity-60" : ""}`}>
              {shown === 0 && !loading && (
                <p className="mt-8 text-muted">
                  No card matches all of that. Try fewer filters, part of the name, or a set code such as MUL.
                </p>
              )}
              {found.view === "cards" ? (
                <ul className={WALL}>
                  {found.cards.map((card) => (
                    <li key={card.oracle_id}>
                      <CardTile
                        name={card.name}
                        image={card.images[0]}
                        card={card}
                        label={`${card.name}, ${card.type_line}, ${usd(card.price_usd)}`}
                        detail={card.type_line}
                        price={usd(card.price_usd)}
                        onOpen={() => setOpen({ card })}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                shown > 0 && (
                  <Printings
                    rows={found.printings}
                    sort={search.sort}
                    onSort={(sort) => choose({ sort })}
                    onOpen={setOpen}
                  />
                )
              )}
              <Pager
                offset={(applied.page - 1) * PAGE_SIZE}
                shown={shown}
                pageSize={PAGE_SIZE}
                total={found.total}
                onTurn={(offset) => {
                  choose({ page: offset / PAGE_SIZE + 1 });
                  window.scrollTo({ top: 0 });
                }}
              />
            </div>
          )}
        </div>
      </div>
      {open && <CardDialog card={open.card} printingId={open.printingId} onClose={() => setOpen(null)} />}
    </>
  );
}

function Printings({
  rows,
  sort,
  onSort,
  onOpen,
}: {
  rows: PrintingRow[];
  sort: string;
  onSort: (sort: string) => void;
  onOpen: (open: Open) => void;
}) {
  const heading = (column: keyof typeof COLUMN_SORTS, label: string, className = "") => (
    <SortableHeading
      label={label}
      orders={COLUMN_SORTS[column]}
      sort={sort}
      onSort={onSort}
      className={className}
    />
  );
  const cell = "px-2 py-1.5 whitespace-nowrap tabular-nums";
  return (
    <div className="mt-6 surface overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-muted">
          <tr>
            {heading("card", "Card")}
            {heading("type", "Type", "hidden md:table-cell")}
            {heading("rarity", "Rarity", "hidden sm:table-cell")}
            <th className="hidden px-2 font-normal whitespace-nowrap sm:table-cell">Mana cost</th>
            {heading("price", "Price", "text-right")}
            {heading("set", "Set", "hidden xl:table-cell")}
            {heading("code", "Set code", "pr-2")}
          </tr>
        </thead>
        <tbody className="cascade">
          {rows.map((row) => (
            <tr key={row.scryfall_id} className="border-b border-line transition-colors duration-200 last:border-0 hover:bg-raised">
              <td className="min-w-36 px-2 py-1.5">
                <button
                  className="min-h-8 text-left hover:text-accent"
                  onClick={() => onOpen({ card: row, printingId: row.scryfall_id })}
                >
                  {row.name}
                </button>
              </td>
              <td className={`${cell} hidden max-w-36 truncate text-muted md:table-cell`}>
                {row.type_line}
              </td>
              <td className={`${cell} hidden text-muted capitalize sm:table-cell`}>{row.rarity}</td>
              <td className={`${cell} hidden sm:table-cell`}>
                <Symbols text={row.mana_cost ?? ""} />
              </td>
              <td className={`${cell} text-right`}>{usd(row.price_usd)}</td>
              <td className={`${cell} hidden max-w-36 truncate text-muted xl:table-cell`}>
                {row.set_name}
              </td>
              <td className={cell}>
                {row.set_code} {row.collector_number}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
