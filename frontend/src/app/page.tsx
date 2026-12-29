"use client";

import Link from "next/link";
import { CardFan } from "@/components/card_fan";
import { CardPicture } from "@/components/card_picture";
import { useSession } from "@/components/session";
import { SetTimeline } from "@/components/set_timeline";
import { Showcase, usePopular, type Popular } from "@/components/showcase";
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
    text: "Look through each other's cards, and offer trades with both sides' prices next to each other. Once you have met and swapped, both collections update. What you paid stays private.",
  },
  {
    title: "Deck checking",
    text: "Paste a decklist to check it against its format's rules, and see its mana curve and total price.",
  },
];

// Said to be coming until each one is live: docs/architecture.md, "Versions ahead".
const COMING = [
  { title: "Deck upgrades", text: "suggestions that start from the cards you already own." },
];

/** The same page for everyone, but for its top: what Deckwright is, or a player's way on. */
export default function Home() {
  const session = useSession();
  const popular = usePopular();
  // The built page holds both tops, so each is there from the first paint: a browser with a saved
  // sign-in hides the visitors' (lib/saved_sign_in.ts), and every other the players'.
  const unknown = session.status === "loading";
  const player = session.status === "signed_in";
  return (
    <>
      {(unknown || !player) && (
        <div className={`in_parts ${unknown ? "visitors_only" : ""}`}>
          <Hero popular={popular} />
        </div>
      )}
      {(unknown || player) && (
        <div className={unknown ? "players_only" : undefined}>
          <WelcomeBack name={player ? session.username : null} />
        </div>
      )}
      <SetTimeline />
      <Showcase popular={popular} />
      {(unknown || !player) && (
        <div className={unknown ? "visitors_only" : undefined}>
          <Features />
        </div>
      )}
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

function WelcomeBack({ name }: { name: string | null | undefined }) {
  return (
    <section aria-label="Your pages" className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 pb-8">
      <h1 className="title max-w-full break-words">Welcome back{name && `, ${name}`}</h1>
      <div className="flex gap-2.5">
        <Link href="/dashboard/" className="button button_primary px-4.5">
          Open dashboard
        </Link>
        <Link href="/collection/" className="button px-4.5">
          Collection
        </Link>
      </div>
    </section>
  );
}

function Features() {
  return (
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
  );
}

function Hero({ popular }: { popular: Popular }) {
  const fan = fanOf(popular.cards);
  return (
    <section
      aria-labelledby="promise"
      className="grid items-center gap-8 py-6 sm:py-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-12"
    >
      <div className="parts">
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
        <ul aria-label="Five of the most played spells" className="fan parts">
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
  );
}
