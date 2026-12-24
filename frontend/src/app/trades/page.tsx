"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { entryId } from "@/components/collection_lists";
import { useFriendsWindow } from "@/components/friends_window";
import { Notice } from "@/components/notice";
import type { SignedIn } from "@/components/session";
import { SignedInOnly } from "@/components/signed_in_only";
import { Balance, copiesAndValue, TradeRow, unpricedNote } from "@/components/trade_parts";
import { acceptTrade, ApiError, endTrade, getTrades, type Trade, type TradeItem } from "@/lib/api";
import { longDay, usd } from "@/lib/format";
import { worth } from "@/lib/trades";

export default function TradesRoute() {
  // Keyed by player, so nothing of one account is ever left on screen for the next.
  return <SignedInOnly>{(session) => <Trades key={session.userId} session={session} />}</SignedInOnly>;
}

const said = (e: unknown) => (e instanceof ApiError ? e.message : "That did not work. Try again.");

function Trades({ session }: { session: SignedIn }) {
  const [trades, setTrades] = useState<Trade[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const { setOpen } = useFriendsWindow();
  const { onTradeOffers } = session;

  useEffect(() => {
    const leaving = new AbortController();
    getTrades(leaving.signal).then(
      (found) => {
        setTrades(found);
        setError(null);
      },
      (e) => !leaving.signal.aborted && setError(said(e)),
    );
    return () => leaving.abort();
  }, [version]);

  const forYou = trades?.filter((t) => t.your_turn).length;
  useEffect(() => {
    if (forYou !== undefined) onTradeOffers(forYou);
  }, [forYou, onTradeOffers]);

  async function act(change: () => Promise<Trade>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const now = await change();
      setTrades((old) => old && old.map((t) => (t.id === now.id ? now : t)));
    } catch (e) {
      setError(said(e));
      // Most likely it changed or ended meanwhile: show it as it is now.
      await getTrades().then(setTrades, () => {});
    } finally {
      setBusy(false);
    }
  }

  const group = (title: string, belongs: (t: Trade) => boolean, about?: string) => {
    const found = trades?.filter(belongs) ?? [];
    return (
      found.length > 0 && (
        <section aria-label={title} className="mt-12">
          <h2 className="text-2xl font-semibold">{title}</h2>
          {about && <p className="mt-1.5 max-w-[65ch] text-sm text-muted">{about}</p>}
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {found.map((t) => (
              // Keyed by its revision too, so no half-made choice is carried over to a changed offer.
              <Offer key={`${t.id} ${t.revision} ${t.status}`} trade={t} busy={busy} act={act} />
            ))}
          </ul>
        </section>
      )
    );
  };
  return (
    <>
      <h1 className="title">Trades</h1>
      <p className="mt-3 max-w-[65ch] text-muted">
        Offers between you and your friends, at the day&apos;s prices. Only the two of you see them, and the site
        never moves money.
      </p>
      <button className="button button_primary mt-6" onClick={() => setOpen(true)}>
        Choose a friend to trade with
      </button>
      {error && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Notice tone="error">{error}</Notice>
          {!trades && (
            <button className="button" onClick={() => setVersion((v) => v + 1)}>
              Try again
            </button>
          )}
        </div>
      )}
      {!trades && !error && <p className="mt-6 text-muted">Loading your trades...</p>}
      {trades?.length === 0 && <p className="mt-10 text-muted">No offers yet.</p>}
      {group("For you to answer", (t) => t.your_turn)}
      {group("Waiting for their answer", (t) => t.status === "open" && !t.your_turn)}
      {group(
        "Agreed",
        (t) => t.status === "accepted",
        "Meet and swap the cards. Neither collection has changed: for now, each of you removes and adds the cards by hand.",
      )}
      {group("Past", (t) => !["open", "accepted"].includes(t.status))}
    </>
  );
}

const STATUS = {
  open: "",
  accepted: "Agreed",
  declined: "Declined",
  canceled: "Called off",
  expired: "Expired",
} as const;

function Offer({
  trade,
  busy,
  act,
}: {
  trade: Trade;
  busy: boolean;
  act: (change: () => Promise<Trade>) => Promise<void>;
}) {
  const [ending, setEnding] = useState(false); // "are you sure?"
  const { username, status } = trade;
  const live = status === "open" || status === "accepted";
  const end = trade.your_turn ? "Decline" : status === "open" ? "Take back" : "Call off";
  const sides = (
    <>
      <div className="mt-4 grid gap-x-12 gap-y-6 md:grid-cols-2">
        <Side title="You give" items={trade.give} total={trade.give_usd} today={live ? trade.give_today_usd : null} />
        <Side title="You get" items={trade.get} total={trade.get_usd} today={live ? trade.get_today_usd : null} />
      </div>
      <div className="mt-5">
        <Balance
          username={username}
          give={trade.give_usd}
          get={trade.get_usd}
          cash={trade.cash_usd}
          cashFromYou={trade.cash_from_you}
        />
      </div>
    </>
  );
  if (!live)
    return (
      <li>
        <details className="py-4">
          <summary className="text-sm">
            <span className="font-semibold break-all">{username}</span>
            <span className="text-muted">
              {" "}
              · {STATUS[status]} {longDay(status === "expired" ? trade.expires_on : trade.updated_on)}
            </span>
          </summary>
          {sides}
        </details>
      </li>
    );
  return (
    <li className="py-6">
      <article aria-label={`Trade with ${username}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h3 className="font-semibold break-all">{username}</h3>
          <p className="text-xs text-muted">
            {status === "open"
              ? `Offered ${longDay(trade.updated_on)}, open until ${longDay(trade.expires_on)}`
              : `Agreed ${longDay(trade.updated_on)}`}
          </p>
        </div>
        {sides}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {ending ? (
            <>
              <button
                className="button button_danger"
                autoFocus
                disabled={busy}
                onClick={() => act(() => endTrade(trade)).then(() => setEnding(false))}
              >
                {end} for good
              </button>
              <button className="button" onClick={() => setEnding(false)}>
                Keep
              </button>
            </>
          ) : (
            <>
              {trade.your_turn && (
                <button
                  className="button button_primary"
                  disabled={busy}
                  onClick={() => act(() => acceptTrade(trade))}
                >
                  Accept
                </button>
              )}
              {status === "open" && (
                <Link className="button" href={`/trades/offer/?trade=${trade.id}`}>
                  {trade.your_turn ? "Suggest a change" : "Change"}
                </Link>
              )}
              <button className="button" disabled={busy} onClick={() => setEnding(true)}>
                {end}
              </button>
            </>
          )}
        </div>
      </article>
    </li>
  );
}

function Side({
  title,
  items,
  total,
  today,
}: {
  title: string;
  items: TradeItem[];
  total: number;
  /** null: over, so today's prices no longer matter. */
  today: number | null;
}) {
  const gone: ReactNode = <p className="text-xs text-loss">Not enough copies there any more</p>;
  return (
    <section aria-label={title}>
      <h4 className="flex justify-between gap-4 border-b border-line pb-2 text-sm font-semibold">
        {title}
        <span className="tabular-nums">{usd(total)}</span>
      </h4>
      {items.length === 0 && <p className="py-3 text-sm text-muted">No cards</p>}
      <ul className="divide-y divide-line">
        {items.map((item) => (
          <TradeRow key={entryId(item)} item={item} note={!item.available && gone}>
            {copiesAndValue(item)}
          </TradeRow>
        ))}
      </ul>
      {unpricedNote(worth(items).unpriced)}
      {today !== null && today !== total && (
        <p className="mt-1 text-xs text-muted tabular-nums">{usd(today)} at today&apos;s prices</p>
      )}
    </section>
  );
}
