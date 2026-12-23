"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react";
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
import { DECK_ADVICE } from "@/lib/config";
import { plural } from "@/lib/format";
import { forgetKey } from "@/lib/provider_key";

export default function DecksRoute() {
  return (
    <Suspense>
      <Decks />
    </Suspense>
  );
}

/** `?deck=` and an ID opens a saved deck, `?deck=new` a blank one (the editor puts its ID in the
 *  address once there is something to save); anything else is the list. */
function Decks() {
  const router = useRouter();
  const params = useSearchParams();
  const [blank, setBlank] = useState(() => crypto.randomUUID()); // the next new deck's ID
  const raw = useSyncExternalStore(subscribeToDecks, storedDecks, () => null);
  const decks = useMemo(() => (raw === null ? null : parseDecks(raw).decks), [raw]);
  useEffect(() => {
    // The button that removes a saved Anthropic key is hidden, so do not go on keeping one.
    if (!DECK_ADVICE) forgetKey();
  }, []);
  if (!decks) return null; // the page as built, before this browser's decks are known

  const asked = params.get("deck");
  const id = asked === "new" ? blank : asked;
  const saved = decks.find((d) => d.id === id);
  if (isDeckId(id) && (saved || asked === "new"))
    return <DeckEditor key={id} id={id} saved={saved} />;
  return (
    <DeckList
      decks={decks}
      onStart={() => {
        setBlank(crypto.randomUUID());
        router.push("/decks/?deck=new");
      }}
    />
  );
}

function DeckList({ decks, onStart }: { decks: SavedDeck[]; onStart: () => void }) {
  const router = useRouter();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="title">Decks</h1>
        {decks.length > 0 && (
          <button className="button button_primary" onClick={onStart}>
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
          <button className="button button_primary mt-6" onClick={onStart}>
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
