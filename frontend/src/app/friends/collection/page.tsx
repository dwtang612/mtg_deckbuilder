"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CardPicture } from "@/components/card_picture";
import { Arrange, CollectionFilters, Found, useCollectionSearch } from "@/components/collection_filters";
import { CollectionTable, CollectionWall } from "@/components/collection_lists";
import { Dialog } from "@/components/dialog";
import { Notice } from "@/components/notice";
import { Pager } from "@/components/pager";
import type { SignedIn } from "@/components/session";
import { SignedInOnly } from "@/components/signed_in_only";
import { ApiError, getFriendCollection, type FriendCollection, type SharedEntry } from "@/lib/api";
import { PAGE_SIZE } from "@/lib/card_search";
import { collectionQuery } from "@/lib/collection_search";
import { conditionName, finishName, languageName, plural, usd } from "@/lib/format";


/** `?player=` names the friend. Whether they are one is the server's to say. */
export default function FriendCollectionRoute() {
  return <SignedInOnly>{(session) => <Suspense><Asked session={session} /></Suspense>}</SignedInOnly>;
}

function Asked({ session }: { session: SignedIn }) {
  const player = useSearchParams().get("player") ?? "";
  // Keyed by both, so nothing of one collection is ever left on screen for the next.
  return (
    <Collection
      key={`${session.userId} ${player}`}
      player={player}
      trades={session.tradeOffers !== undefined}
    />
  );
}

function Collection({ player, trades }: { player: string; trades: boolean }) {
  const { search, query, setQuery, type, choose, view, setView } = useCollectionSearch(
    useSearchParams(),
    player,
  );
  const [page, setPage] = useState<FriendCollection | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<SharedEntry | null>(null);

  useEffect(() => {
    const leaving = new AbortController();
    const asked = collectionQuery(query.search, { ...query, limit: PAGE_SIZE });
    getFriendCollection(player, asked, leaving.signal).then(
      (next) => {
        if (next.items.length === 0 && query.offset > 0)
          return setQuery((old) => ({ ...old, offset: 0 })); // that page is gone
        setPage(next);
        setError(null);
      },
      (e) => {
        if (leaving.signal.aborted) return;
        const failure = e instanceof ApiError ? e : new ApiError(0, "This collection could not be loaded.");
        setError(failure);
        // No longer friends, or private, perhaps since this page was opened: nothing of theirs stays.
        if (closed(failure)) {
          setPage(null);
          setOpen(null);
        }
      },
    );
    return () => leaving.abort();
  }, [player, query, setQuery, version]);

  const items = page?.items ?? [];
  const above = <p className="text-sm text-muted">Friend&apos;s collection</p>;
  const offer = (name: string) =>
    trades && (
      <Link href={`/trades/offer/?player=${encodeURIComponent(name)}`} className="button button_primary mt-3 sm:mt-6">
        Offer a trade
      </Link>
    );
  if (error && closed(error))
    return (
      <div className="max-w-md">
        {above}
        <h1 className="title mt-3">{error.status === 403 ? "Private" : "Not open to you"}</h1>
        <p className="mt-3 text-muted">
          {error.status === 403
            ? `${error.message} You are still friends.`
            : "Only friends can see each other's collections. You are not friends with this player, or no player has this username."}
        </p>
        {error.status === 403 && offer(player)}
      </div>
    );
  return (
    <>
      {above}
      <h1 className="title break-all sm:mt-3">{page?.username ?? "Collection"}</h1>
      {error && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Notice tone="error">{error.message}</Notice>
          <button className="button" onClick={() => setVersion((v) => v + 1)}>
            Try again
          </button>
        </div>
      )}
      {page && offer(page.username)}
      {!page && !error && <p className="mt-6 text-muted">Opening the collection...</p>}
      {page?.totals.entries === 0 && (
        <p className="mt-6 text-muted">{page.username} has no cards in their collection yet.</p>
      )}
      {page && page.totals.entries > 0 && (
        <>
          <p className="mt-3 text-muted">
            {plural(page.totals.copies, "copy", "copies")} of {plural(page.totals.cards, "card")}, worth{" "}
            <span className="text-ink tabular-nums">{usd(page.totals.value_usd)}</span> today
            {page.totals.unpriced_entries > 0 &&
              `; ${plural(page.totals.unpriced_entries, "entry has", "entries have")} no price today`}
          </p>
          <div className="mt-4 grid gap-x-6 border-line sm:mt-10 sm:border-t sm:pt-8 lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
            <CollectionFilters friend={player} search={search} type={type} choose={choose} />
            <div className="min-w-0 lg:col-start-2">
              <div className="mt-3 flex flex-wrap items-center gap-2 sm:mt-6 sm:gap-3">
                <Found search={search} searched={query.search} found={page.found} choose={choose} />
                <Arrange
                  friend
                  sort={query.sort}
                  onSort={(sort) => setQuery((old) => ({ ...old, sort, offset: 0 }))}
                  view={view}
                  onView={setView}
                />
              </div>
              {items.length === 0 ? (
                <p className="mt-8 text-muted">{page.username} owns no card that matches all of that.</p>
              ) : view === "wall" ? (
                <CollectionWall items={items} onOpen={setOpen} />
              ) : (
                <CollectionTable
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
                total={page.found.entries}
                onTurn={(offset) => {
                  setQuery((old) => ({ ...old, offset }));
                  window.scrollTo({ top: 0 });
                }}
              />
            </div>
          </div>
        </>
      )}
      {open && <Details entry={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** A friend who keeps it private, not a friend, or not a username at all. */
const closed = (e: ApiError) => [403, 404, 422].includes(e.status);

function Details({ entry, onClose }: { entry: SharedEntry; onClose: () => void }) {
  const facts: [string, string][] = [
    ["Printing", `${entry.set_name}, ${entry.code}`],
    ["Finish", finishName(entry.finish)],
    ["Condition", conditionName(entry.condition)],
    ["Language", languageName(entry.language)],
    ["Copies", String(entry.quantity)],
    ["Price today", usd(entry.price_usd)],
  ];
  if (entry.quantity > 1 && entry.value_usd !== null) facts.push(["All copies", usd(entry.value_usd)]);
  return (
    <Dialog wide title={entry.name} onClose={onClose}>
      <div className="mt-6 grid gap-8 sm:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] sm:gap-10">
        <CardPicture
          src={entry.image_normal}
          card={{ name: entry.name }}
          alt=""
          className="mx-auto w-64 self-start sm:w-full"
        />
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 self-start text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Dialog>
  );
}
