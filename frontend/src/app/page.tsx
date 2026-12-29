"use client";

import Link from "next/link";
import { CardFan } from "@/components/card_fan";
import { CardPicture } from "@/components/card_picture";
import { ChooseUsername } from "@/components/choose_username";
import { Dashboard } from "@/components/dashboard";
import { useSession } from "@/components/session";
import { Showcase, usePopular } from "@/components/showcase";
import { ACCOUNTS } from "@/lib/config";
import { fanOf } from "@/lib/showcase";

const FEATURES = [
  {
    title: "Collection",
    text: "Record printings, finishes, conditions and what you paid. Follow what it is worth, day by day.",
  },
  {
    title: "Card search",
    text: "Filter by rules text, format, color, rarity, mana value and price. Compare every printing in one table.",
  },
  {
    title: "Friends",
    text: "Look through each other's cards, and offer trades with both sides' prices next to each other. What you paid stays private.",
  },
  {
    title: "Deck checking",
    text: "Paste a decklist to check it against its format's rules, and see its mana curve and total price.",
  },
];

// Said to be coming until each one is live: docs/architecture.md, "Versions ahead".
const COMING = [
  { title: "Swapping", text: "once you have met and traded, both collections are updated by themselves." },
];

/** Signed in, the main page is the player's dashboard; for everyone else it is the welcome. */
export default function Home() {
  const session = useSession();
  // Keyed by player, so nothing of one account is ever left on screen for the next.
  if (session.status === "signed_in")
    return session.username === null ? (
      <ChooseUsername session={session} />
    ) : (
      <Dashboard key={session.userId} />
    );
  if (session.status !== "loading") return <Welcome />;
  // The built page holds the welcome, so visitors see it at once. A browser with a saved
  // sign-in hides it (lib/saved_sign_in.ts) instead of flashing it before the dashboard.
  return (
    <>
      <div className="visitors_only">
        <Welcome />
      </div>
      <p className="players_only text-muted">Opening your dashboard...</p>
    </>
  );
}

function Welcome() {
  const popular = usePopular();
  const fan = fanOf(popular.cards);
  return (
    <>
      <section
        aria-labelledby="promise"
        className="grid items-center gap-8 py-6 sm:py-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-12"
      >
        <div>
          <h1 id="promise" className="max-w-[13ch] text-4xl leading-[1.12] font-semibold tracking-tight sm:text-5xl">
            Know what is in your boxes, and what it is worth.
          </h1>
          <p className="mt-5 max-w-[46ch] leading-relaxed text-pretty text-muted">
            Keep your whole Magic collection in one place, down to the printing, with today&apos;s
            prices beside what you paid.
          </p>
          <div className="mt-7 flex flex-wrap gap-2.5">
            {/* While new accounts are closed, searching is what a visitor can do. */}
            {ACCOUNTS ? (
              <>
                <Link href="/sign_in/" className="button button_primary px-4.5">
                  Sign in to start
                </Link>
                <Link href="/cards/" className="button px-4.5">
                  Search cards
                </Link>
              </>
            ) : (
              <>
                <Link href="/cards/" className="button button_primary px-4.5">
                  Search cards
                </Link>
                <Link href="/decks/" className="button px-4.5">
                  Check a deck
                </Link>
              </>
            )}
          </div>
        </div>
        {fan ? (
          <ul aria-label="Five of the most played spells" className="fan">
            {fan.map((card) => (
              <li key={card.oracle_id}>
                <CardPicture src={card.images[0]} card={card} alt={card.name} className="block h-auto w-full" />
              </li>
            ))}
          </ul>
        ) : (
          // Our own drawing holds the place until the cards are here, and stays if they never come.
          <CardFan className="mx-auto h-auto w-full max-w-md lg:max-w-none" />
        )}
      </section>
      <Showcase popular={popular} />
      <section aria-label="What Deckwright does" className="pt-10">
        <h2 className="text-lg font-semibold">With a free account</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ title, text }) => (
            <div key={title} className="surface p-5">
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{text}</p>
            </div>
          ))}
        </div>
      </section>
      <section aria-labelledby="coming" className="pt-10 pb-4">
        <h2 id="coming" className="text-lg font-semibold">
          Coming soon
        </h2>
        <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted marker:text-accent">
          {COMING.map(({ title, text }) => (
            <li key={title}>
              <span className="font-medium text-ink">{title}:</span> {text}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
