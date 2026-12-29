"use client";

import { useEffect, useState } from "react";
import {
  getLegalityChanges,
  searchCards,
  searchPrintings,
  type Card,
  type LegalityChange,
  type PrintingRow,
} from "@/lib/api";
import { FORMATS } from "@/lib/card_search";
import { fade } from "@/lib/fade";
import { longDay, usd } from "@/lib/format";
import { oneEach, spells } from "@/lib/showcase";
import { CardDialog } from "./card_dialog";
import { CardPicture } from "./card_picture";
import { Choice } from "./choice";

const FEATURED = 6;
const ROWS = 7;

export interface Popular {
  cards: Card[];
  failed: boolean;
}

/** The cards most people play, asked for once for the whole home page. */
export function usePopular(): Popular {
  const [popular, setPopular] = useState<Popular>({ cards: [], failed: false });
  useEffect(() => {
    const leaving = new AbortController();
    searchCards("sort=popular&limit=60&offset=0", leaving.signal).then(
      ({ cards }) => fade(() => setPopular({ cards, failed: false })),
      () => !leaving.signal.aborted && setPopular({ cards: [], failed: true }),
    );
    return () => leaving.abort();
  }, []);
  return popular;
}

type Open = (card: Card, printingId?: string) => void;

/** One card at a time, large, then short lists. Without an answer from the server the page simply
 *  goes on without it. */
export function Showcase({ popular }: { popular: Popular }) {
  const [open, setOpen] = useState<{ card: Card; printingId?: string } | null>(null);
  const cards = spells(popular.cards);
  if (popular.failed) return null;
  const show: Open = (card, printingId) => setOpen({ card, printingId });
  return (
    <>
      <section aria-labelledby="featured" className="pt-4">
        <h2 id="featured" className="text-lg font-semibold">
          Most played spells
        </h2>
        {cards.length > 0 ? (
          <Featured cards={cards.slice(0, FEATURED)} onOpen={show} />
        ) : (
          <div aria-hidden className="surface mt-3 h-[36rem] sm:h-[25rem]" />
        )}
      </section>
      {cards.length > 0 && <Lists popular={popular.cards.slice(0, ROWS)} onOpen={show} />}
      {open && <CardDialog card={open.card} printingId={open.printingId} onClose={() => setOpen(null)} />}
    </>
  );
}

const ARROW =
  "press flex size-9 shrink-0 items-center justify-center rounded-full text-xl leading-none text-muted hover:bg-ink/10 hover:text-ink";

function Featured({ cards, onOpen }: { cards: Card[]; onOpen: Open }) {
  const [at, setAt] = useState(0);
  const card = cards[at % cards.length]!;
  const turn = (to: number) => fade(() => setAt((to + cards.length) % cards.length));
  return (
    <div role="group" aria-roledescription="carousel" aria-labelledby="featured">
      <div className="surface mt-3 grid gap-6 p-5 sm:grid-cols-[15rem_minmax(0,1fr)] sm:gap-10 sm:p-7">
        <CardPicture
          key={card.oracle_id}
          src={card.images[0]}
          card={card}
          alt=""
          className="mx-auto aspect-[488/680] h-auto w-full max-w-60"
        />
        <div className="flex min-w-0 flex-col">
          <h3 aria-live="polite" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {card.name}
          </h3>
          <p className="mt-1.5 text-muted">{card.type_line}</p>
          <ul className="mt-6 flex gap-3">
            {cards.map(
              (other, i) =>
                other !== card && (
                  <li key={other.oracle_id} className="w-20 min-w-0">
                    <button
                      aria-label={`Show ${other.name}`}
                      className="press block w-full opacity-75 hover:opacity-100"
                      onClick={() => turn(i)}
                    >
                      <CardPicture src={other.images[0]} card={other} alt="" className="aspect-[488/680] h-auto w-full" />
                    </button>
                  </li>
                ),
            )}
          </ul>
          <div className="mt-6 flex items-center justify-between gap-4 sm:mt-auto sm:justify-end">
            <span className="font-semibold tabular-nums">
              {card.price_usd === null ? "No price today" : `from ${usd(card.price_usd)}`}
            </span>
            <button className="button button_primary" onClick={() => onOpen(card)}>
              See card
            </button>
          </div>
        </div>
      </div>
      {cards.length > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3">
          <button aria-label="Previous card" className={ARROW} onClick={() => turn(at - 1)}>
            ‹
          </button>
          <span aria-hidden className="flex items-center gap-1.5">
            {cards.map((c, i) => (
              <span
                key={c.oracle_id}
                className={`h-1.5 rounded-full transition-[width,background-color] duration-300 ${i === at ? "w-5 bg-accent" : "w-1.5 bg-line"}`}
              />
            ))}
          </span>
          <button aria-label="Next card" className={ARROW} onClick={() => turn(at + 1)}>
            ›
          </button>
        </div>
      )}
    </div>
  );
}

type List = "popular" | "newest" | "bans";

function Lists({ popular, onOpen }: { popular: Card[]; onOpen: Open }) {
  const [newest, setNewest] = useState<PrintingRow[]>([]);
  const [changes, setChanges] = useState<LegalityChange[]>([]);
  const [list, setList] = useState<List>("popular");
  const [marked, setMarked] = useState(0);

  // Each list has a tab only once there is something in it.
  useEffect(() => {
    const leaving = new AbortController();
    const nothing = () => {};
    searchPrintings("sort=newest&limit=60&offset=0", leaving.signal).then(
      ({ printings }) => setNewest(oneEach(printings).slice(0, ROWS)),
      nothing,
    );
    getLegalityChanges(90, leaving.signal).then((found) => setChanges(found.slice(0, ROWS)), nothing);
    return () => leaving.abort();
  }, []);

  const options = {
    popular: "Most played",
    ...(newest.length > 0 && { newest: "New printings" }),
    ...(changes.length > 0 && { bans: "Bans and unbans" }),
  } as Record<List, string>;
  const cards: (Card | PrintingRow)[] = list === "newest" ? newest : popular;
  const peek = cards[marked] ?? cards[0]!;

  return (
    <section aria-label="Lists of cards" className="pt-10">
      <div className="flex">
        <Choice
          label="List"
          start
          options={options}
          value={list}
          onChange={(next) => {
            setList(next);
            setMarked(0);
          }}
        />
      </div>
      {list === "bans" ? (
        <ul className="surface mt-3 divide-y divide-line overflow-hidden">
          {changes.map((c) => (
            <li key={`${c.oracle_id} ${c.format} ${c.changed_at}`} className="flex items-baseline justify-between gap-4 px-4 py-3">
              <span>
                <span className="block font-semibold">{c.name}</span>
                <span className="block text-sm text-muted">
                  {STATUS[c.new_status] ?? c.new_status} in {FORMATS[c.format] ?? c.format}
                </span>
              </span>
              <span className="shrink-0 text-sm text-muted">{longDay(c.changed_at.slice(0, 10))}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <ul key={list} className="surface animate-fade divide-y divide-line overflow-hidden">
            {cards.map((card, i) => {
              const printing = "scryfall_id" in card ? card : null;
              return (
                <li key={card.oracle_id}>
                  <button
                    className={`press flex w-full items-center gap-4 px-3 py-2 text-left hover:bg-raised ${i === marked ? "lg:bg-raised" : ""}`}
                    onPointerEnter={() => setMarked(i)}
                    onFocus={() => setMarked(i)}
                    onClick={() => onOpen(card, printing?.scryfall_id)}
                  >
                    <CardPicture lazy src={card.images[0]} card={{ name: card.name }} alt="" className="aspect-[488/680] h-auto w-10 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.9375rem] font-semibold">{card.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {printing ? printing.set_name : card.type_line}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{usd(card.price_usd)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div aria-hidden className="surface hidden self-start p-5 lg:block">
            <div key={peek.oracle_id} className="animate-fade">
              <p className="truncate font-semibold">{peek.name}</p>
              <p className="mt-0.5 mb-4 truncate text-sm text-muted">{peek.type_line}</p>
              <CardPicture src={peek.images[0]} card={peek} alt="" className="aspect-[488/680] h-auto w-full" />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

const STATUS: Record<string, string> = {
  banned: "Banned",
  legal: "Legal again",
  not_legal: "No longer legal",
  restricted: "Restricted to one copy",
};
