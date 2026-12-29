"use client";

import { useEffect, useState } from "react";
import { getMovers, type Mover } from "@/lib/api";
import { gain, gainColor } from "@/lib/format";
import { CardPicture } from "./card_picture";

/** The player's cards that moved most this week, two up and two down. The dashboard has them all, and
 *  says what is missing; here, no answer or no change simply shows nothing. */
export function PriceShelf() {
  const [movers, setMovers] = useState<Mover[]>([]);
  useEffect(() => {
    const leaving = new AbortController();
    getMovers("7", leaving.signal).then(
      ({ gainers, losers }) => setMovers([...gainers.slice(0, 2), ...losers.slice(0, 2)]),
      () => {},
    );
    return () => leaving.abort();
  }, []);
  if (movers.length === 0) return null;
  return (
    <section aria-labelledby="this_week" className="mt-8 animate-fade">
      <h2 id="this_week" className="text-lg font-semibold">
        Price changes this week
      </h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {movers.map((m) => (
          <li key={`${m.scryfall_id} ${m.finish}`} className="surface flex items-center gap-3.5 p-2.5">
            <CardPicture src={m.image} card={{ name: m.name }} alt="" className="aspect-[488/680] h-auto w-13 shrink-0" />
            <span className="min-w-0">
              <span className="line-clamp-2 text-sm font-semibold">{m.name}</span>
              <span className={`mt-0.5 block text-sm font-semibold tabular-nums ${gainColor(m.change_usd)}`}>
                {gain(m.change_usd)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
