"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useSyncExternalStore } from "react";
import { CardTile, WALL } from "@/components/card_tile";
import { DeckEditor } from "@/components/deck_editor";
import {
  deckTitle,
  DECK_FORMATS,
  isDeckId,
  parseDecks,
  storedDecks,
  subscribeToDecks,
  type SavedDeck,
} from "@/lib/decks";
import { plural } from "@/lib/format";

export default function DecksRoute() {
  return (
    <Suspense>
      <Decks />
    </Suspense>
  );
}

/** `?deck=` opens a saved deck and `?new=` a blank one; anything else is the list. */
function Decks() {
  const params = useSearchParams();
  const raw = useSyncExternalStore(subscribeToDecks, storedDecks, () => null);
  const decks = useMemo(() => (raw === null ? null : parseDecks(raw).decks), [raw]);
  if (!decks) return null; // the page as built, before this browser's decks are known

  const id = params.get("deck") ?? params.get("new");
  const saved = decks.find((d) => d.id === id);
  if (isDeckId(id) && (saved || params.has("new")))
    return <DeckEditor key={id} id={id} saved={saved} />;
  return <DeckList decks={decks} />;
}

function DeckList({ decks }: { decks: SavedDeck[] }) {
  const router = useRouter();
  const start = () => router.push(`/decks/?new=${crypto.randomUUID()}`);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">Decks</h1>
        {decks.length > 0 && (
          <button className="button button_primary" onClick={start}>
            New deck
          </button>
        )}
      </div>
      {decks.length === 0 ? (
        <div className="mt-6 max-w-md">
          <p className="leading-relaxed text-muted">
            Paste a decklist and see it laid out, priced, and checked against the rules of its
            format. No account needed.
          </p>
          <button className="button button_primary mt-6" onClick={start}>
            Start a deck
          </button>
        </div>
      ) : (
        <ul className={WALL}>
          {decks.map((deck) => {
            const title = deckTitle(deck);
            const format = DECK_FORMATS[deck.format]!;
            const state = !deck.checked
              ? "Not checked"
              : deck.checked.valid
                ? plural(deck.checked.count, "card")
                : "Needs work";
            return (
              <li key={deck.id}>
                <CardTile
                  name={title}
                  image={deck.cover?.image}
                  label={`${title}, ${format}, ${state}`}
                  detail={format}
                  price={state}
                  onOpen={() => router.push(`/decks/?deck=${deck.id}`)}
                />
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-10 text-sm text-muted">
        Decks are kept in this browser only. Clearing its data removes them.
      </p>
    </>
  );
}
