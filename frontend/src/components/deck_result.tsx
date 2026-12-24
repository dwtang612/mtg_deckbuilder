"use client";

import { useState, type ReactNode } from "react";
import type { Card, DeckCard, DeckReport } from "@/lib/api";
import { DECK_FORMATS, deckPrice, flaggedCards, groupDeck } from "@/lib/decks";
import { plural, usd } from "@/lib/format";
import { CardDialog } from "./card_dialog";
import { CardTile, WALL } from "./card_tile";
import { Choice } from "./choice";
import { Symbols } from "./symbols";

/** What the check found: the verdict, the numbers, any `children`, then the deck itself. */
export function DeckResult({ report, children }: { report: DeckReport; children?: ReactNode }) {
  const [view, setView] = useState<"wall" | "list">("wall");
  const [open, setOpen] = useState<Card | null>(null);
  const flags = flaggedCards(report.issues);
  return (
    <>
      <Verdict report={report} />
      {report.cards.length > 0 && (
        <>
          <Numbers report={report} />
          {children}
          <div className="flex">
            <Choice
              label="View"
              options={{ wall: "Wall", list: "List" }}
              value={view}
              onChange={setView}
            />
          </div>
          {groupDeck(report.cards).map(({ title, count, cards }) => (
            <section key={title} aria-label={title}>
              <h2 className="text-xl font-semibold">
                {title} <span className="font-sans text-base font-normal text-muted">{count}</span>
              </h2>
              {view === "wall" ? (
                <ul className={WALL}>
                  {cards.map((c, i) => (
                    <li key={i}>
                      <CardTile
                        name={c.name}
                        image={c.card.images[0]}
                        card={c.card}
                        label={describe(c, flags.get(c.name))}
                        badge={c.quantity > 1 ? `×${c.quantity}` : undefined}
                        detail={
                          flags.has(c.name) ? (
                            <span className="text-loss">{flags.get(c.name)}</span>
                          ) : (
                            <span className="whitespace-normal">
                              <Symbols text={c.card.mana_cost ?? ""} />
                            </span>
                          )
                        }
                        price={usd(c.card.price_usd)}
                        onOpen={() => setOpen(c.card)}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="mt-3 gap-x-10 text-sm sm:columns-2">
                  {cards.map((c, i) => (
                    <li key={i} className="break-inside-avoid border-b border-line">
                      <button
                        className="flex min-h-10 w-full items-center gap-3 text-left hover:text-brass"
                        aria-label={describe(c, flags.get(c.name))}
                        onClick={() => setOpen(c.card)}
                      >
                        <span className="w-6 shrink-0 text-right text-muted tabular-nums">
                          {c.quantity}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                        {flags.has(c.name) ? (
                          <span className="shrink-0 text-loss">{flags.get(c.name)}</span>
                        ) : (
                          <span className="shrink-0">
                            <Symbols text={c.card.mana_cost ?? ""} />
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}
      {open && <CardDialog key={open.oracle_id} card={open} onClose={() => setOpen(null)} />}
    </>
  );
}

const describe = (c: DeckCard, flag: string | undefined) =>
  [c.name, plural(c.quantity, "copy", "copies"), flag].filter(Boolean).join(", ");

function Verdict({ report }: { report: DeckReport }) {
  const format = DECK_FORMATS[report.format] ?? report.format;
  const problems = report.issues.filter((i) => !i.warning);
  const warnings = report.issues.filter((i) => i.warning);
  const total = problems.length + report.parse_errors.length;
  return (
    <section
      aria-label="Verdict"
      className="border-b border-line pb-6"
    >
      <p
        role="status"
        className={`font-sign text-2xl font-semibold ${report.valid ? "" : "text-loss"}`}
      >
        {report.valid ? `Ready to play in ${format}` : `${plural(total, "thing")} to fix for ${format}`}
      </p>
      {total > 0 && (
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
          {report.parse_errors.map((e) => (
            <li key={e.line_number} className="break-words">
              Line {e.line_number}, &ldquo;{e.line.trim()}&rdquo;: {e.reason}
            </li>
          ))}
          {problems.map((i) => (
            <li key={`${i.code} ${i.card_name} ${i.message}`}>{i.message}</li>
          ))}
        </ul>
      )}
      {warnings.map((i) => (
        <p key={i.message} className="mt-3 text-sm text-muted">
          {i.message}
        </p>
      ))}
    </section>
  );
}

function Numbers({ report }: { report: DeckReport }) {
  const { stats, cards } = report;
  const price = deckPrice(cards);
  return (
    <section
      aria-label="Numbers"
      className="grid items-end gap-x-10 gap-y-8 sm:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]"
    >
      <div>
        <p className="text-4xl font-medium tracking-tight tabular-nums sm:text-5xl">
          {usd(price.usd)}
        </p>
        <p className="mt-2 text-sm text-muted">
          for every card at its cheapest printing
          {price.unpriced > 0 && `; ${plural(price.unpriced, "copy has", "copies have")} no price`}
        </p>
        <p className="mt-4 text-sm">
          {plural(stats.cards, "card")}, {plural(stats.lands, "land")}{" "}
          <Symbols text={stats.color_identity.map((c) => `{${c}}`).join("")} />
        </p>
      </div>
      <Curve curve={stats.curve} average={stats.average_mana_value} />
    </section>
  );
}

/** How many nonland cards there are at each mana value. Every bar carries its own count. */
function Curve({ curve, average }: { curve: Record<string, number>; average: number }) {
  const bars = ["0", "1", "2", "3", "4", "5", "6", "7+"].map((mv) => [mv, curve[mv] ?? 0] as const);
  const most = Math.max(1, ...bars.map(([, n]) => n));
  return (
    <figure>
      <figcaption className="text-sm text-muted">
        Mana curve, average {average.toFixed(2)}
      </figcaption>
      <ol className="mt-3 flex text-center text-xs tabular-nums">
        {bars.map(([mv, n]) => (
          <li key={mv} className="flex-1" aria-label={`Mana value ${mv}: ${plural(n, "card")}`}>
            <span aria-hidden className="flex h-24 flex-col justify-end border-b border-line">
              {n > 0 && <span className="mb-1">{n}</span>}
              <span
                className="mx-auto w-full max-w-6 rounded-t bg-brass"
                style={{ height: `${(n / most) * 75}%` }}
              />
            </span>
            <span aria-hidden className="mt-1.5 block text-muted">
              {mv}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
