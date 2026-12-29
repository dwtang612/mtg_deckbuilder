"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Arrange, CollectionFilters, Found, useCollectionSearch } from "@/components/collection_filters";
import { CollectionTable, CollectionWall, entryId } from "@/components/collection_lists";
import { DeleteCollectionDialog } from "@/components/delete_collection_dialog";
import { DeleteSelectedDialog } from "@/components/delete_selected_dialog";
import { EntryDialog } from "@/components/entry_dialog";
import { ImportDialog } from "@/components/import_dialog";
import { Notice } from "@/components/notice";
import { PackPriceDialog } from "@/components/pack_price_dialog";
import { Pager } from "@/components/pager";
import { PriceShelf } from "@/components/price_shelf";
import { SignedInOnly } from "@/components/signed_in_only";
import { usePhone } from "@/components/use_phone";
import {
  ApiError,
  exportCollection,
  getCollection,
  getHoldings,
  type CollectionPage,
  type Entry,
  type Totals,
} from "@/lib/api";
import { PAGE_SIZE } from "@/lib/card_search";
import { collectionQuery, EVERYTHING } from "@/lib/collection_search";
import { count, gain, gainColor, plural, usd } from "@/lib/format";

export default function CollectionRoute() {
  // Keyed by player, so nothing of one account is ever left on screen for the next.
  return (
    <SignedInOnly>
      {(session) => (
        <Suspense>
          <Collection key={session.userId} />
        </Suspense>
      )}
    </SignedInOnly>
  );
}

function Collection() {
  const { search, query, setQuery, type, choose, view, setView } = useCollectionSearch(useSearchParams());
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState<CollectionPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Entry | null>(null);
  const [importing, setImporting] = useState(false);
  const [repricing, setRepricing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [managing, setManaging] = useState(false); // on a phone, whether its buttons are out
  const phone = usePhone();
  const [deleting, setDeleting] = useState<"all" | "selected" | null>(null);
  // Cards being chosen, kept across pages and searches; null when nothing is being chosen.
  const [selected, setSelected] = useState<ReadonlyMap<string, Entry> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getCollection(collectionQuery(query.search, { ...query, limit: PAGE_SIZE }), controller.signal)
      .then((next) => {
        // That page is gone, after a deletion or in an old address: back to the first.
        if (next.items.length === 0 && query.offset > 0)
          return setQuery((old) => ({ ...old, offset: 0 }));
        setPage(next);
        setError(null);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setError(e instanceof ApiError ? e.message : "Your collection could not be loaded.");
        setLoading(false);
      });
    return () => controller.abort();
  }, [query, setQuery, version]);

  const refresh = () => setVersion((v) => v + 1);
  /** After the whole collection changed: back to the first page of all of it. */
  const startOver = () => {
    choose(EVERYTHING);
    setSelected(null);
    refresh();
  };
  /** Puts these entries in the selection, or takes them out. */
  const mark = (entries: Entry[], on: boolean) =>
    setSelected((old) => {
      const next = new Map(old);
      for (const e of entries) if (on) next.set(entryId(e), e); else next.delete(entryId(e));
      return next;
    });
  const pick = (e: Entry) => (selected ? mark([e], !selected.has(entryId(e))) : setOpen(e));
  const turn = (offset: number) => {
    setQuery((old) => ({ ...old, offset }));
    window.scrollTo({ top: 0 });
  };

  /** After an edit. The entry is asked for by itself, since in the chosen order it may now
      belong on another page, and its dialog must stay open. */
  async function changed(entry: Entry) {
    refresh();
    const same = (e: Entry) => entryId(e) === entryId(entry);
    const fresh = await getHoldings(entry.oracle_id).then(
      (holdings) => holdings.items.find(same) ?? null,
      () => null, // close rather than show old numbers; the page itself says what is wrong
    );
    setOpen((old) => (old && same(old) ? fresh : old));
  }

  /** Whether the file was handed to the browser. */
  async function download(): Promise<boolean> {
    setExporting(true);
    try {
      const { blob, filename } = await exportCollection();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The export did not work.");
      return false;
    } finally {
      setExporting(false);
    }
  }

  const items = page?.items ?? [];
  const empty = page?.totals.entries === 0;
  const allChosen = items.every((e) => selected?.has(entryId(e)));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 sm:items-start sm:gap-y-6">
        <div className="min-w-0 max-sm:flex-1">
          <h1 className="title max-sm:text-sm max-sm:font-normal max-sm:tracking-normal max-sm:text-muted">
            Collection
            {page && !empty && (
              <span className="sm:hidden">, {plural(page.totals.copies, "copy", "copies")}</span>
            )}
          </h1>
          {page && !empty && <Summary totals={page.totals} />}
        </div>
        {page && !empty && (
          <button
            className="button sm:hidden"
            aria-expanded={managing}
            aria-controls="manage"
            onClick={() => setManaging(!managing)}
          >
            Manage
          </button>
        )}
        {page && !empty && (
          <div id="manage" className={`flex flex-wrap gap-2 sm:gap-3 ${managing ? "" : "max-sm:hidden"}`}>
            <button className="button" onClick={() => setImporting(true)}>
              Import
            </button>
            <button className="button" onClick={download} disabled={exporting}>
              {exporting ? "Exporting..." : "Export"}
            </button>
            {page.totals.paid_copies > 0 && (
              <button className="button" onClick={() => setRepricing(true)}>
                Set all to pack price
              </button>
            )}
            <button className="button button_danger" onClick={() => setDeleting("all")}>
              Delete all
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Notice tone="error">{error}</Notice>
          <button className="button" onClick={refresh}>
            Try again
          </button>
        </div>
      )}
      {loading && <p className="mt-8 text-muted">Opening your collection...</p>}

      {empty && (
        <div className="mt-6 max-w-md">
          <p className="leading-relaxed text-muted">
            Nothing here yet. Bring in a CSV from the app you use now, and your cards appear with
            their prices.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button className="button button_primary" onClick={() => setImporting(true)}>
              Import a collection
            </button>
            <Link href="/cards/" className="button">
              Add cards one by one
            </Link>
          </div>
        </div>
      )}

      {page && !empty && (
        <>
          {/* On a phone the cards themselves come first; the dashboard has the same. */}
          {!phone && <PriceShelf key={version} />}
          {/* As on the Cards page: filters beside the results where there is room, else above. */}
          <div className="mt-4 grid gap-x-6 sm:mt-8 lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
            <CollectionFilters search={search} type={type} choose={choose} />
            <div className="min-w-0 lg:col-start-2">
              <div className="mt-3 flex flex-wrap items-center gap-2 sm:mt-6 sm:gap-3">
                <Found search={search} searched={query.search} found={page.found} choose={choose} />
                <Arrange
                  sort={query.sort}
                  onSort={(sort) => setQuery((old) => ({ ...old, sort, offset: 0 }))}
                  view={view}
                  onView={setView}
                />
                {!selected && (
                  <button className="button" onClick={() => setSelected(new Map())}>
                    Select
                  </button>
                )}
              </div>
              {selected && (
                <div
                  role="group"
                  aria-label="Selection"
                  className="sticky top-13 z-10 mt-4 sm:mt-6 md:top-15 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-raised p-3"
                >
                  <p role="status" className="mr-auto text-sm tabular-nums">
                    {selected.size === 0 ? "Choose cards to delete" : `${count(selected.size)} selected`}
                  </p>
                  {items.length > 0 && (
                    <button className="button" onClick={() => mark(items, !allChosen)}>
                      {allChosen ? "Unselect this page" : "Select this page"}
                    </button>
                  )}
                  <button
                    className="button button_danger"
                    disabled={selected.size === 0}
                    onClick={() => setDeleting("selected")}
                  >
                    Delete selected
                  </button>
                  <button className="button" onClick={() => setSelected(null)}>
                    Cancel
                  </button>
                </div>
              )}
              {items.length === 0 ? (
                <p className="mt-8 text-muted">You own no card that matches all of that.</p>
              ) : view === "wall" ? (
                <CollectionWall items={items} selected={selected} onOpen={pick} />
              ) : (
                <CollectionTable
                  items={items}
                  selected={selected}
                  sort={query.sort}
                  onSort={(sort) => setQuery((old) => ({ ...old, sort, offset: 0 }))}
                  onOpen={pick}
                />
              )}
              <Pager
                offset={query.offset}
                shown={items.length}
                pageSize={PAGE_SIZE}
                total={page.found?.entries}
                onTurn={turn}
              />
            </div>
          </div>
        </>
      )}

      {open && (
        <EntryDialog
          key={entryId(open)}
          entry={open}
          onClose={() => setOpen(null)}
          onChanged={() => changed(open)}
        />
      )}
      {importing && (
        <ImportDialog
          hasCollection={!empty}
          onClose={() => setImporting(false)}
          onImported={startOver}
        />
      )}
      {repricing && page && (
        <PackPriceDialog
          totals={page.totals}
          exporting={exporting}
          onExport={download}
          onClose={() => setRepricing(false)}
          onDone={() => {
            setRepricing(false);
            refresh();
          }}
        />
      )}
      {deleting === "all" && page && (
        <DeleteCollectionDialog
          totals={page.totals}
          exporting={exporting}
          onExport={download}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            startOver();
          }}
        />
      )}
      {deleting === "selected" && selected && (
        <DeleteSelectedDialog
          entries={[...selected.values()]}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            setSelected(null);
            setQuery((old) => ({ ...old, offset: 0 })); // this page may be gone
            refresh();
          }}
        />
      )}
    </>
  );
}

function Summary({ totals }: { totals: Totals }) {
  return (
    <div className="sm:mt-6">
      <p className="text-4xl font-semibold tracking-tight tabular-nums sm:text-6xl">
        {usd(totals.value_usd)}
      </p>
      {totals.gain_usd !== null && (
        <p className="max-sm:text-sm sm:mt-3">
          <span className={`font-medium tabular-nums ${gainColor(totals.gain_usd)}`}>
            {gain(totals.gain_usd)}
          </span>{" "}
          <span className="text-muted">
            against what you paid
            {totals.gain_copies < totals.copies &&
              `, on the ${plural(totals.gain_copies, "copy", "copies")} with a price today`}
          </span>
        </p>
      )}
      <p className="mt-1 text-sm text-muted max-sm:hidden">
        {plural(totals.copies, "copy", "copies")} of {plural(totals.cards, "card")}
        {totals.unpriced_entries > 0 &&
          `; ${plural(totals.unpriced_entries, "entry has", "entries have")} no price today`}
      </p>
    </div>
  );
}
