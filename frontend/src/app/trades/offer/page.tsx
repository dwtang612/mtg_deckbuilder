"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { Choice } from "@/components/choice";
import { useCollectionSearch } from "@/components/collection_filters";
import { entryId } from "@/components/collection_lists";
import { Notice } from "@/components/notice";
import { Pager } from "@/components/pager";
import { SearchBox } from "@/components/search_box";
import { SignedInOnly } from "@/components/signed_in_only";
import { Balance, TradeRow, unpricedNote } from "@/components/trade_parts";
import { usePhone } from "@/components/use_phone";
import {
  ApiError,
  getCollection,
  getFriendCollection,
  getFriends,
  getTrades,
  sendOffer,
  type SharedEntry,
  type Trade,
} from "@/lib/api";
import { collectionQuery } from "@/lib/collection_search";
import { count, parsePrice, plural, usd } from "@/lib/format";
import { worth } from "@/lib/trades";

const PAGE_SIZE = 20;
const MAX_CARDS = 50; // different entries on one side; the server's limit too

/** `?player=` for a new offer to a friend, `?trade=` to change an open one. */
export default function OfferRoute() {
  return <SignedInOnly>{(session) => <Suspense><Asked me={session.userId} /></Suspense>}</SignedInOnly>;
}

/** Who the offer is for, and the offer it changes. */
interface Start {
  username: string;
  private: boolean;
  trade: Trade | null;
}

function Asked({ me }: { me: string }) {
  const asked = useSearchParams();
  const [player, id] = [asked.get("player") ?? "", asked.get("trade")];
  // Keyed by all three, so nothing of one offer is ever left on screen for the next.
  return <Opening key={`${me} ${player} ${id}`} player={player} id={id} />;
}

async function find(player: string, id: string | null, signal: AbortSignal): Promise<Start | null> {
  if (id) {
    const trade = (await getTrades(signal)).find((t) => t.id === id && t.status === "open");
    return trade ? { username: trade.username, private: trade.private, trade } : null;
  }
  const { friends } = await getFriends(signal);
  const friend = friends.find((p) => p.username.toLowerCase() === player.toLowerCase());
  return friend ? { username: friend.username, private: friend.private ?? false, trade: null } : null;
}

function Opening({ player, id }: { player: string; id: string | null }) {
  const [start, setStart] = useState<Start | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const leaving = new AbortController();
    find(player, id, leaving.signal).then(setStart, (e) => {
      if (!leaving.signal.aborted) setError(e instanceof ApiError ? e.message : "This could not be loaded.");
    });
    return () => leaving.abort();
  }, [player, id]);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (start === undefined) return <p className="text-muted">Opening the offer...</p>;
  if (start) return <Editor start={start} />;
  return (
    <div className="max-w-md">
      <h1 className="title">{id ? "No longer open" : "Friends only"}</h1>
      <p className="mt-3 text-muted">
        {id ? "This offer has been answered, taken back or has expired." : "You can only trade with your friends."}
      </p>
      <Link href="/trades/" className="button mt-6">
        Your trades
      </Link>
    </div>
  );
}

/** An entry chosen for the trade, at today's price. `most`: how many copies can be asked for, if known. */
type Chosen = Omit<SharedEntry, "value_usd"> & { most?: number };
type Whose = "give" | "get";

const choose = (items: Trade["give"], limited: boolean): Chosen[] =>
  items.map((i) => ({ ...i, price_usd: i.price_today_usd, ...(limited && { most: i.quantity }) }));

function Editor({ start }: { start: Start }) {
  const { username, trade } = start;
  const router = useRouter();
  const [sides, setSides] = useState<Record<Whose, Chosen[]>>({
    give: choose(trade?.give ?? [], false),
    // From a private collection, no more than its owner has put in.
    get: choose(trade?.get ?? [], start.private),
  });
  const [cash, setCash] = useState(trade?.cash_usd ? trade.cash_usd.toFixed(2) : "");
  const [payer, setPayer] = useState<"you" | "them">(trade && !trade.cash_from_you ? "them" : "you");
  const [whose, setWhose] = useState<Whose>("give");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phone = usePhone();

  const amount = cash.trim() === "" ? "0" : parsePrice(cash);
  const [give, get] = [worth(sides.give), worth(sides.get)];

  /** Sets how many copies of one entry are in the trade; none takes it out. */
  function set(side: Whose, item: Chosen, quantity: number) {
    setError(null);
    setSides((old) => {
      const id = entryId(item);
      const there = old[side].some((i) => entryId(i) === id);
      const next = there
        ? old[side].map((i) => (entryId(i) === id ? { ...i, quantity } : i)).filter((i) => i.quantity > 0)
        : [...old[side], { ...item, quantity }];
      return { ...old, [side]: next };
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (amount === null || Number(amount) > 100_000)
      return setError("Write the cash as dollars, such as 5 or 2.50, up to 100,000.");
    setBusy(true);
    setError(null);
    try {
      await sendOffer(trade ?? username, { ...sides, cash_usd: amount, cash_from_you: payer === "you" });
      router.push("/trades/");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The offer could not be sent. Try again.");
      setBusy(false);
    }
  }

  // On a phone one side is shown at a time, and the switch above it says what each is worth.
  const side = (which: Whose, title: string, total: ReturnType<typeof worth>) => (
    <section aria-label={title} className={which === whose ? undefined : "max-sm:hidden"}>
      <h2 className="max-sm:sr-only flex justify-between gap-4 border-b border-line pb-2 font-sans text-sm font-semibold">
        {title}
        <span className="tabular-nums">{usd(total.usd)}</span>
      </h2>
      {sides[which].length === 0 && <p className="py-3 text-sm text-muted">No cards yet</p>}
      <ul className="divide-y divide-line">
        {sides[which].map((item) => (
          <TradeRow
            key={entryId(item)}
            item={item}
            note={<p className="text-xs text-muted tabular-nums">{usd(item.price_usd)} each</p>}
          >
            <Copies item={item} onChange={(quantity) => set(which, item, quantity)} />
          </TradeRow>
        ))}
      </ul>
      {unpricedNote(total.unpriced)}
    </section>
  );

  const sendButton = (
    <button
      form="offer"
      className="button button_primary max-sm:min-h-11"
      disabled={busy || sides.give.length + sides.get.length === 0}
    >
      {trade ? "Send the change" : "Send offer"}
    </button>
  );
  const balance = (
    <Balance
      username={username}
      give={give.usd}
      get={get.usd}
      cash={Number(amount ?? 0)}
      cashFromYou={payer === "you"}
    />
  );
  const money = (
    <>
      <input
        form="offer"
        className="field max-w-28 max-sm:max-w-22"
        aria-label="Cash in dollars"
        inputMode="decimal"
        placeholder={phone ? "Cash" : "0.00"}
        value={cash}
        onChange={(e) => setCash(e.target.value)}
      />
      <select
        className="field min-w-0"
        aria-label="Who pays the cash"
        value={payer}
        onChange={(e) => setPayer(e.target.value as typeof payer)}
      >
        <option value="you">from you</option>
        <option value="them">from {username}</option>
      </select>
    </>
  );
  const settle = (
    <>
      <fieldset className="flex items-end gap-3">
        <legend className="mb-1.5 text-sm">Cash to even it out</legend>
        {money}
      </fieldset>
      <p className="text-xs text-muted">Only noted here. You settle it when you meet.</p>
      {balance}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {sendButton}
        <Link href="/trades/" className="button">
          Cancel
        </Link>
      </div>
    </>
  );

  return (
    <>
      <p className="text-sm text-muted">{trade ? "Change an offer" : "Offer a trade"}</p>
      <h1 className="title break-all sm:mt-3">{username}</h1>
      <div role="group" aria-label="Side of the trade" className="mt-4 grid grid-cols-2 rounded-xl bg-ink/7 p-1 sm:hidden">
        {([["give", "You give", give.usd], ["get", "You get", get.usd]] as const).map(([which, title, total]) => (
          <button
            key={which}
            aria-pressed={whose === which}
            onClick={() => setWhose(which)}
            className="press rounded-lg px-3 py-1.5 text-left text-muted aria-pressed:bg-ink/12 aria-pressed:text-ink"
          >
            <span className="block text-sm">{title}</span>
            <span className="block text-lg leading-tight font-semibold tabular-nums">{usd(total)}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 grid gap-x-12 gap-y-2 border-line sm:mt-8 sm:gap-y-10 sm:border-t sm:pt-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <form
          id="offer"
          onSubmit={submit}
          aria-label="The offer"
          className="space-y-6 self-start lg:sticky lg:top-20 lg:order-2 lg:max-h-[calc(100dvh-6.25rem)] lg:overflow-y-auto lg:pr-1"
        >
          {side("give", "You give", give)}
          {side("get", "You get", get)}
          {!phone && settle}
        </form>
        <section aria-label="Choose cards" className="min-w-0">
          <h2 className="text-sm font-semibold sm:hidden">
            Add from {whose === "give" ? "your" : "their"} cards
          </h2>
          <div className="flex max-sm:hidden">
            <Choice
              label="Whose cards"
              options={{ give: "Your cards", get: "Their cards" }}
              value={whose}
              onChange={setWhose}
            />
          </div>
          {whose === "get" && start.private ? (
            <p className="mt-6 text-muted">
              {username} keeps their collection private, so only they can add cards from it. Send your
              side, and they can add theirs when they answer.
            </p>
          ) : (
            <Picker
              key={whose}
              username={whose === "get" ? username : null}
              chosen={sides[whose]}
              onAdd={(item, quantity) => set(whose, item, quantity)}
            />
          )}
        </section>
      </div>
      {phone && (
        <>
          <p className="mt-6 text-xs text-muted">
            Cash is only noted here. You settle it when you meet.{" "}
            <Link href="/trades/" className="link">
              Leave without sending
            </Link>
          </p>
          <div
            role="group"
            aria-label="Balance and cash"
            className="sticky bottom-(--bar) z-10 -mx-4 mt-4 space-y-2 border-t border-line bg-raised px-4 py-3"
          >
            {error && <Notice tone="error">{error}</Notice>}
            {balance}
            <div className="flex gap-2">
              {money}
              <span className="flex shrink-0 *:whitespace-nowrap">{sendButton}</span>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function Copies({ item, onChange }: { item: Chosen; onChange: (quantity: number) => void }) {
  const step = "size-9 max-sm:size-11 rounded-md text-lg leading-none text-muted transition-colors duration-200 hover:text-ink disabled:opacity-40";
  return (
    <div className="flex shrink-0 items-center rounded-md border-line max-sm:border" role="group" aria-label={`Copies of ${item.name}`}>
      <button
        type="button"
        className={step}
        aria-label={item.quantity === 1 ? `Take out ${item.name}` : `One ${item.name} fewer`}
        onClick={() => onChange(item.quantity - 1)}
      >
        −
      </button>
      <span className="min-w-6 text-center text-sm tabular-nums" aria-live="polite">
        {count(item.quantity)}
      </span>
      <button
        type="button"
        className={step}
        aria-label={`One more ${item.name}`}
        disabled={item.most !== undefined && item.quantity >= item.most}
        onClick={() => onChange(item.quantity + 1)}
      >
        +
      </button>
    </div>
  );
}

/** The player's own cards, or a friend's, dearest first. */
function Picker({
  username,
  chosen,
  onAdd,
}: {
  username: string | null;
  chosen: Chosen[];
  onAdd: (item: Chosen, quantity: number) => void;
}) {
  const { search, query, setQuery, type, choose } = useCollectionSearch();
  const [page, setPage] = useState<{ items: SharedEntry[]; found: { entries: number } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const phone = usePhone();

  useEffect(() => {
    const leaving = new AbortController();
    const asked = collectionQuery(query.search, { sort: "value_desc", limit: PAGE_SIZE, offset: query.offset });
    (username
      ? getFriendCollection(username, asked, leaving.signal)
      : getCollection(asked, leaving.signal)
    ).then(
      (next) => {
        setPage(next);
        setError(null);
      },
      (e) => {
        if (leaving.signal.aborted) return;
        setPage(null); // it may have closed to this player: nothing of it stays
        setError(e instanceof ApiError ? e.message : "These cards could not be loaded.");
      },
    );
    return () => leaving.abort();
  }, [username, query, version]);

  const inTrade = new Map(chosen.map((i) => [entryId(i), i.quantity]));
  return (
    <>
      <SearchBox
        label={`Search ${username ? "their" : "your"} cards by name or set code`}
        labelHidden="phone"
        placeholder={phone ? `Search ${username ? "their" : "your"} cards` : undefined}
        className="mt-3 sm:mt-6"
        source={username ? "friend" : "mine"}
        friend={username}
        value={search.q}
        onType={(q) => type({ q })}
        onChoose={(q) => choose({ q })}
      />
      {error && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Notice tone="error">{error}</Notice>
          <button className="button" onClick={() => setVersion((v) => v + 1)}>
            Try again
          </button>
        </div>
      )}
      {!page && !error && <p className="mt-6 text-muted">Loading the cards...</p>}
      {page?.items.length === 0 && (
        <p className="mt-6 text-muted">{query.search.q.trim() ? "No card matches that." : "No cards here yet."}</p>
      )}
      {page && (
        <ul className="mt-4 divide-y divide-line">
          {page.items.map((item) => {
            const already = inTrade.get(entryId(item)) ?? 0;
            const full = already >= item.quantity || (already === 0 && chosen.length >= MAX_CARDS);
            return (
              <TradeRow
                key={entryId(item)}
                item={item}
                note={
                  <p className="text-xs text-muted tabular-nums">
                    {usd(item.price_usd)}, {plural(item.quantity, "copy", "copies")}
                    {already > 0 && <span className="text-accent">, {count(already)} in the offer</span>}
                  </p>
                }
              >
                <button
                  className="button min-h-9 shrink-0 px-3 max-sm:min-h-11 max-sm:px-4"
                  aria-label={`Add ${item.name}, ${item.code}`}
                  disabled={full}
                  onClick={() => onAdd({ ...item, most: item.quantity }, already + 1)}
                >
                  Add
                </button>
              </TradeRow>
            );
          })}
        </ul>
      )}
      <Pager
        offset={query.offset}
        shown={page?.items.length ?? 0}
        pageSize={PAGE_SIZE}
        total={page?.found.entries ?? 0}
        onTurn={(offset) => setQuery((old) => ({ ...old, offset }))}
      />
    </>
  );
}
