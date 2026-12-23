"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CardTile, WALL } from "@/components/card_tile";
import { Choice } from "@/components/choice";
import { EntryDialog } from "@/components/entry_dialog";
import { ImportDialog } from "@/components/import_dialog";
import { Notice } from "@/components/notice";
import { Pager } from "@/components/pager";
import { SignedInOnly } from "@/components/signed_in_only";
import { SortableHeading } from "@/components/sortable_heading";
import {
  ApiError,
  exportCollection,
  getCollection,
  getHoldings,
  type CollectionPage,
  type Entry,
  type Totals,
} from "@/lib/api";
import { conditionName, count, finishName, gain, gainColor, plural, usd } from "@/lib/format";
import { COLLECTION_SORTS, type CollectionSort } from "@/lib/sorting";

const PAGE_SIZE = 60;
type View = "wall" | "table";

const entryId = (e: Entry) => `${e.scryfall_id} ${e.finish} ${e.condition} ${e.language}`;

export default function CollectionRoute() {
  // Keyed by player, so nothing of one account is ever left on screen for the next.
  return <SignedInOnly>{(session) => <Collection key={session.userId} />}</SignedInOnly>;
}

function Collection() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState<{ q: string; sort: string; offset: number }>({
    q: "",
    sort: "name_asc" satisfies CollectionSort,
    offset: 0,
  });
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState<CollectionPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("wall");
  const [open, setOpen] = useState<Entry | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      const q = search.trim();
      setQuery((old) => (old.q === q ? old : { ...old, q, offset: 0 }));
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    getCollection({ ...query, limit: PAGE_SIZE }, controller.signal)
      .then((next) => {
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
  }, [query, version]);

  const refresh = () => setVersion((v) => v + 1);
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

  async function download() {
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
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The export did not work.");
    } finally {
      setExporting(false);
    }
  }

  const items = page?.items ?? [];
  const empty = page?.totals.entries === 0;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="title">Collection</h1>
          {page && !empty && <Summary totals={page.totals} />}
        </div>
        {page && !empty && (
          <div className="flex gap-3">
            <button className="button" onClick={() => setImporting(true)}>
              Import
            </button>
            <button className="button" onClick={download} disabled={exporting}>
              {exporting ? "Exporting..." : "Export"}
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
          <div className="mt-10 flex flex-wrap items-end gap-3 border-t border-line pt-8">
            <label className="w-full text-sm sm:max-w-xs">
              Search your collection by card name or set code
              <input
                type="search"
                className="field mt-1.5"
                placeholder="Sol Ring, MUL or MUL 33"
                maxLength={100}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <Choice
              label="View"
              options={{ wall: "Wall", table: "Table" }}
              value={view}
              onChange={setView}
            />
          </div>
          {items.length === 0 ? (
            <p className="mt-8 text-muted">You own no card with that name or set code.</p>
          ) : view === "wall" ? (
            <Wall items={items} onOpen={setOpen} />
          ) : (
            <Table
              items={items}
              sort={query.sort}
              onSort={(sort) => setQuery((old) => ({ ...old, sort, offset: 0 }))}
              onOpen={setOpen}
            />
          )}
          <Pager
            offset={query.offset}
            shown={items.length}
            pageSize={PAGE_SIZE}
            total={query.q ? undefined : page.totals.entries}
            onTurn={turn}
          />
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
          onImported={() => {
            setSearch("");
            setQuery((old) => ({ ...old, q: "", offset: 0 }));
            refresh();
          }}
        />
      )}
    </>
  );
}

function Summary({ totals }: { totals: Totals }) {
  return (
    <div className="mt-6">
      <p className="text-5xl font-medium tracking-tight tabular-nums sm:text-7xl">
        {usd(totals.value_usd)}
      </p>
      {totals.gain_usd !== null && (
        <p className="mt-3">
          <span className={`font-medium tabular-nums ${gainColor(totals.gain_usd)}`}>
            {gain(totals.gain_usd)}
          </span>{" "}
          <span className="text-muted">
            against what you paid
            {totals.gain_copies < totals.copies &&
              `, on the ${plural(totals.gain_copies, "copy", "copies")} with both prices`}
          </span>
        </p>
      )}
      <p className="mt-1 text-sm text-muted">
        {plural(totals.copies, "copy", "copies")} of {plural(totals.cards, "card")}
        {totals.unpriced_entries > 0 &&
          `; ${plural(totals.unpriced_entries, "entry has", "entries have")} no price today`}
      </p>
    </div>
  );
}

const describe = (e: Entry) =>
  `${e.name}, ${e.code}, ${finishName(e.finish)}, ${plural(e.quantity, "copy", "copies")}`;

function Wall({ items, onOpen }: { items: Entry[]; onOpen: (entry: Entry) => void }) {
  return (
    <ul className={WALL}>
      {items.map((e) => (
        <li key={entryId(e)}>
          <CardTile
            name={e.name}
            image={e.image_normal}
            label={describe(e)}
            badge={e.quantity > 1 ? `×${count(e.quantity)}` : undefined}
            detail={e.finish === "nonfoil" ? e.code : `${e.code}, ${finishName(e.finish).toLowerCase()}`}
            price={usd(e.price_usd)}
            onOpen={() => onOpen(e)}
          />
        </li>
      ))}
    </ul>
  );
}

function Table({
  items,
  sort,
  onSort,
  onOpen,
}: {
  items: Entry[];
  sort: string;
  onSort: (sort: string) => void;
  onOpen: (entry: Entry) => void;
}) {
  const heading = (column: keyof typeof COLLECTION_SORTS, label: string, className?: string) => (
    <SortableHeading
      label={label}
      orders={COLLECTION_SORTS[column]}
      sort={sort}
      onSort={onSort}
      className={className}
    />
  );
  const cell = "px-3 py-1.5 whitespace-nowrap tabular-nums";
  return (
    <div className="mt-6 overflow-x-auto border-y border-line">
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-muted">
          <tr>
            {heading("name", "Card")}
            {heading("code", "Printing")}
            {heading("finish", "Finish")}
            {heading("condition", "Condition")}
            {heading("copies", "Copies", "text-right")}
            {heading("price", "Price", "text-right")}
            {heading("value", "Value", "text-right")}
            {heading("paid", "Paid each", "text-right")}
            {heading("gain", "Gain", "text-right")}
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={entryId(e)} className="border-b border-line last:border-0 hover:bg-panel">
              <td className="min-w-44 px-3 py-1.5">
                <button className="min-h-8 text-left hover:text-brass" onClick={() => onOpen(e)}>
                  {e.name}
                </button>
              </td>
              <td className={`${cell} text-muted`}>{e.code}</td>
              <td className={`${cell} text-muted`}>{finishName(e.finish)}</td>
              <td className={`${cell} text-muted`}>{conditionName(e.condition)}</td>
              <td className={`${cell} text-right`}>{count(e.quantity)}</td>
              <td className={`${cell} text-right`}>{usd(e.price_usd)}</td>
              <td className={`${cell} text-right`}>{e.value_usd === null ? "" : usd(e.value_usd)}</td>
              <td className={`${cell} text-right`}>
                {e.paid_each_usd === null ? "" : usd(e.paid_each_usd)}
              </td>
              <td className={`${cell} text-right ${e.gain_usd === null ? "" : gainColor(e.gain_usd)}`}>
                {e.gain_usd === null ? "" : gain(e.gain_usd)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
