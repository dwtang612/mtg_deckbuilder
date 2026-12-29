"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { getTimeline, type PrintingRow, type SetRelease } from "@/lib/api";
import { fade } from "@/lib/fade";
import { longDay, plural, shortDay } from "@/lib/format";
import { dayOf, drawRuler, nextOf, RULER, today, whenOut } from "@/lib/timeline";
import { CardDialog } from "./card_dialog";
import { CardPicture } from "./card_picture";
import { usePicture } from "./picture";

/** New and coming sets on a ruler drawn to scale, each under its own date. Without an answer from the
 *  server the page simply goes on without it. */
export function SetTimeline() {
  const [sets, setSets] = useState<SetRelease[] | null>(null);
  useEffect(() => {
    const leaving = new AbortController();
    getTimeline(leaving.signal).then(
      (found) => fade(() => setSets(found)),
      () => !leaving.signal.aborted && setSets([]),
    );
    return () => leaving.abort();
  }, []);
  if (sets === null) return <div aria-hidden className="h-[42rem] lg:h-[34rem]" />; // so nothing jumps
  return sets.length > 0 && <Timeline sets={sets} />;
}

const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const along = (part: number) => ({ left: `${part * 100}%` });

/** How far below the ruler a name at this level ends, in rem. */
const depth = (level: number) => 3 + level * 2.25;

function Timeline({ sets }: { sets: SetRelease[] }) {
  const [now] = useState(() => today(Date.now()));
  const [code, setCode] = useState(() => nextOf(sets, now).code);
  const [open, setOpen] = useState<PrintingRow | null>(null);
  const slider = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLUListElement>(null);
  const { at, weeks, months, levels } = drawRuler(sets, now);
  const set = sets.find((s) => s.code === code)!;
  const upcoming = dayOf(set.released_at) > now;

  // A phone shows a part of the ruler: begin with the part the first choice is in.
  useEffect(() => {
    const [box, line] = [slider.current!, slider.current!.querySelector<HTMLElement>("[aria-pressed=true]")!];
    box.scrollLeft = line.offsetLeft - box.clientWidth / 4;
  }, []);

  return (
    <section aria-label="Set releases" className="pt-4 pb-10">
      <div className="grid gap-x-10 gap-y-7 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <div className="flex flex-col">
          <div aria-live="polite">
            <p className="text-[4.5rem] leading-[0.9] font-semibold tracking-[-0.055em] tabular-nums sm:text-[5.5rem]">
              <time dateTime={set.released_at}>{shortDay(set.released_at)}</time>
            </p>
            <h2 className="mt-5 text-2xl leading-tight font-semibold tracking-tight text-balance">{set.name}</h2>
            <p className="mt-2 text-muted">
              {whenOut(set, now)},{" "}
              {set.known === 0 ? "no cards shown yet" : `${plural(set.known, "card")}${upcoming ? " shown so far" : ""}`}
            </p>
          </div>
          {set.known > 0 && (
            <div className="mt-5 flex h-8 items-center justify-between lg:mt-auto">
              <Link
                href={`/cards/?${new URLSearchParams({ set: set.code, view: "printings" })}`}
                className="link font-medium"
              >
                All cards of this set
              </Link>
              <RowArrows key={set.code} row={row} />
            </div>
          )}
        </div>
        {/* Four whole cards, ending level with the page (Dennis, 2026-12-29); the rest slide into view. A phone
            shows them to the edge of its screen. */}
        {set.cards.length > 0 && (
          <ul
            ref={row}
            key={set.code}
            aria-label={`Cards of ${set.name}`}
            className="slides -mr-4 flex snap-x gap-3 pr-4 sm:mr-0 sm:pr-0"
          >
            {set.cards.map((card) => (
              <li key={card.scryfall_id} className="w-40 shrink-0 snap-start sm:w-[calc((100%-2.25rem)/4)]">
                <button className="press block w-full" onClick={() => setOpen(card)}>
                  <CardPicture src={card.images[0]} card={card} alt={card.name} className="aspect-[488/680] h-auto w-full" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div ref={slider} className="slides relative -mx-4 mt-9 px-4 sm:mx-0 sm:px-0">
        <div
          className="relative"
          style={{ minWidth: RULER, height: `${2.5 + depth(Math.max(...levels))}rem` }}
        >
          {months.map((t) => (
            <span key={t} className="absolute top-0 h-9 border-l border-line pl-2 text-xs text-muted" style={along(at(t))}>
              {month.format(t)}
              {new Date(t).getUTCMonth() === 0 && <span className="text-ink"> {new Date(t).getUTCFullYear()}</span>}
            </span>
          ))}
          {weeks.map((t) => (
            <span key={t} aria-hidden className="absolute top-7 h-2 w-px bg-line" style={along(at(t))} />
          ))}
          <span aria-hidden className="absolute inset-x-0 top-9 h-px bg-line" />
          <span aria-hidden className="absolute top-9 left-0 h-px bg-muted" style={{ width: `${at(now) * 100}%` }} />
          <span
            className="absolute top-[2.0625rem] flex -translate-x-1/2 flex-col items-center gap-1.5 text-xs font-medium text-accent"
            style={along(at(now))}
          >
            <span aria-hidden className="h-1.5 w-1.5 rotate-45 bg-accent" />
            Today
          </span>
          {sets.map((s, i) => (
            <button
              key={s.code}
              aria-pressed={s.code === code}
              onClick={() => fade(() => setCode(s.code))}
              className="group absolute flex h-6 items-center gap-2 pl-3 text-left text-sm whitespace-nowrap text-muted transition-colors duration-200 hover:text-ink aria-pressed:text-ink"
              style={{ ...along(at(dayOf(s.released_at))), top: `${2.25 + depth(levels[i]!) - 1.5}rem` }}
            >
              {/* From the ruler down to the name. */}
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-0 left-0 w-px bg-line group-hover:bg-muted group-aria-pressed:w-0.5 group-aria-pressed:bg-accent"
                style={{ height: `${depth(levels[i]!)}rem` }}
              />
              <SetSymbol src={s.icon} />
              <span>
                {s.name}
                <span className="sr-only">({longDay(s.released_at)})</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      {open && <CardDialog card={open} printingId={open.scryfall_id} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Slides a row of cards by as many as it shows. Not there when all of them fit, nor on a phone, where the
 *  row is swiped. They stand beside the cards, since no card may be covered. */
function RowArrows({ row }: { row: RefObject<HTMLUListElement | null> }) {
  const [more, setMore] = useState({ back: false, on: false });
  useEffect(() => {
    const cards = row.current;
    if (!cards) return;
    const look = () =>
      setMore({
        back: cards.scrollLeft > 1,
        on: cards.scrollLeft + cards.clientWidth < cards.scrollWidth - 1,
      });
    const resized = new ResizeObserver(look); // also looks once at the start
    resized.observe(cards);
    cards.addEventListener("scroll", look, { passive: true });
    return () => {
      resized.disconnect();
      cards.removeEventListener("scroll", look);
    };
  }, [row]);

  if (!more.back && !more.on) return null;
  const slide = (way: number) =>
    row.current!.scrollBy({
      left: way * row.current!.clientWidth,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  // Kept focusable at either end, so the keyboard does not lose its place.
  const arrow = (label: string, way: number, possible: boolean, path: string) => (
    <button
      aria-label={label}
      aria-disabled={!possible}
      onClick={() => possible && slide(way)}
      className="flex size-8 items-center justify-center rounded-full text-muted transition-colors duration-200 hover:bg-raised hover:text-ink aria-disabled:cursor-default aria-disabled:bg-transparent aria-disabled:text-line"
    >
      <svg aria-hidden viewBox="0 0 16 16" className="size-4">
        <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
  return (
    <div className="flex gap-1 max-sm:hidden">
      {arrow("Previous cards", -1, more.back, "M10 3 5 8l5 5")}
      {arrow("More cards", 1, more.on, "m6 3 5 5-5 5")}
    </div>
  );
}

/** The symbol printed on the set's cards. Its place is kept if it cannot be loaded. */
function SetSymbol({ src }: { src: string | null }) {
  const { missing, ref, onError } = usePicture(src);
  return (
    <span className="flex size-5.5 shrink-0 items-center justify-center opacity-70 group-hover:opacity-100 group-aria-pressed:opacity-100">
      {!missing && <img ref={ref} src={src!} alt="" onError={onError} className="set_symbol size-full object-contain" />}
    </span>
  );
}
