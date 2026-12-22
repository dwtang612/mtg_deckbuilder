"use client";

import { useEffect, useState } from "react";
import { EntryDialog } from "@/components/entry_dialog";
import { ImportDialog } from "@/components/import_dialog";
import { Notice } from "@/components/notice";
import { SignedInOnly } from "@/components/signed_in_only";
import {
  ApiError,
  exportCollection,
  getCollection,
  type CollectionPage,
  type Entry,
  type Totals,
} from "@/lib/api";
import { conditionName, count, finishName, gain, gainColor, plural, usd } from "@/lib/format";

const PAGE_SIZE = 60;
type View = "wall" | "table";

const entryId = (e: Entry) => `${e.scryfall_id} ${e.finish} ${e.condition} ${e.language}`;

export default function CollectionRoute() {
  // Keyed by player, so nothing of one account is ever left on screen for the next.
  return <SignedInOnly>{(session) => <Collection key={session.userId} />}</SignedInOnly>;
}

function Collection() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ q: "", offset: 0 });
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState<CollectionPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("wall");
  const [openId, setOpenId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      const q = search.trim();
      setQuery((old) => (old.q === q ? old : { q, offset: 0 }));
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
  const open = items.find((e) => entryId(e) === openId);
  const empty = page?.totals.entries === 0;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="text-3xl font-semibold">Collection</h1>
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
          <button className="button button_primary mt-6" onClick={() => setImporting(true)}>
            Import a collection
          </button>
        </div>
      )}

      {page && !empty && (
        <>
          <div className="mt-10 flex flex-wrap items-center gap-3">
            <input
              type="search"
              aria-label="Search your collection by card name"
              placeholder="Card name"
              className="field max-w-xs flex-1"
              maxLength={100}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div role="group" aria-label="View" className="ml-auto flex rounded-md border border-line p-0.5">
              {(["wall", "table"] as const).map((v) => (
                <button
                  key={v}
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                  className="min-h-9 rounded px-3 text-sm text-muted capitalize aria-pressed:bg-raised aria-pressed:text-ink"
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
          {items.length === 0 ? (
            <p className="mt-8 text-muted">You do not own a card with that name.</p>
          ) : view === "wall" ? (
            <Wall items={items} onOpen={setOpenId} />
          ) : (
            <Table items={items} onOpen={setOpenId} />
          )}
          <nav aria-label="Pages" className="mt-8 flex items-center justify-between gap-4 text-sm">
            <button
              className="button"
              disabled={query.offset === 0}
              onClick={() => turn(Math.max(0, query.offset - PAGE_SIZE))}
            >
              Previous
            </button>
            {items.length > 0 && (
              <span className="text-muted tabular-nums">
                {count(query.offset + 1)} to {count(query.offset + items.length)}
                {!query.q && ` of ${count(page.totals.entries)}`}
              </span>
            )}
            <button
              className="button"
              disabled={
                items.length < PAGE_SIZE ||
                (!query.q && query.offset + PAGE_SIZE >= page.totals.entries)
              }
              onClick={() => turn(query.offset + PAGE_SIZE)}
            >
              Next
            </button>
          </nav>
        </>
      )}

      {open && (
        <EntryDialog key={openId} entry={open} onClose={() => setOpenId(null)} onChanged={refresh} />
      )}
      {importing && (
        <ImportDialog
          hasCollection={!empty}
          onClose={() => setImporting(false)}
          onImported={() => {
            setSearch("");
            setQuery({ q: "", offset: 0 });
            refresh();
          }}
        />
      )}
    </>
  );
}

function Summary({ totals }: { totals: Totals }) {
  return (
    <div className="mt-3">
      <p className="text-5xl font-medium tracking-tight tabular-nums sm:text-6xl">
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

function Wall({ items, onOpen }: { items: Entry[]; onOpen: (id: string) => void }) {
  return (
    <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]">
      {items.map((e) => (
        <li key={entryId(e)}>
          <button
            onClick={() => onOpen(entryId(e))}
            aria-label={describe(e)}
            className="group block w-full text-left"
          >
            <span className="relative block aspect-[488/680] overflow-hidden rounded-[4.5%] bg-raised">
              {e.image_normal ? (
                <img
                  src={e.image_normal}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover transition-[filter] group-hover:brightness-110"
                />
              ) : (
                <span className="flex h-full items-center justify-center p-4 text-center text-sm">
                  {e.name}
                </span>
              )}
              {e.quantity > 1 && (
                <span className="absolute right-2 bottom-2 rounded bg-bench px-2 py-0.5 text-sm font-medium tabular-nums">
                  ×{count(e.quantity)}
                </span>
              )}
            </span>
            <span className="mt-2 block truncate text-sm">{e.name}</span>
            <span className="flex justify-between gap-2 text-sm text-muted tabular-nums">
              <span className="truncate">
                {e.code}
                {e.finish !== "nonfoil" && `, ${finishName(e.finish).toLowerCase()}`}
              </span>
              <span>{usd(e.price_usd)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Table({ items, onOpen }: { items: Entry[]; onOpen: (id: string) => void }) {
  const head = "px-3 py-2 font-normal whitespace-nowrap";
  const cell = "px-3 py-1.5 whitespace-nowrap tabular-nums";
  return (
    <div className="mt-6 overflow-x-auto rounded-md border border-line">
      <table className="w-full text-sm">
        <thead className="border-b border-line text-left text-muted">
          <tr>
            <th className={head}>Card</th>
            <th className={head}>Printing</th>
            <th className={head}>Finish</th>
            <th className={head}>Condition</th>
            <th className={`${head} text-right`}>Copies</th>
            <th className={`${head} text-right`}>Price</th>
            <th className={`${head} text-right`}>Value</th>
            <th className={`${head} text-right`}>Paid each</th>
            <th className={`${head} text-right`}>Gain</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={entryId(e)} className="border-b border-line last:border-0 hover:bg-panel">
              <td className="min-w-44 px-3 py-1.5">
                <button className="min-h-8 text-left hover:text-brass" onClick={() => onOpen(entryId(e))}>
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
