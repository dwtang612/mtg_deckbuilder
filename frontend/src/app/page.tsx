"use client";

import Link from "next/link";
import { CardFan } from "@/components/card_fan";
import { ChooseUsername } from "@/components/choose_username";
import { Dashboard } from "@/components/dashboard";
import { useSession } from "@/components/session";
import { Wheel } from "@/components/wheel";
import { ACCOUNTS } from "@/lib/config";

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
  return (
    <>
      {/* The shadow carries the color to both edges of the window, and the clip keeps it from
          reaching above or below. */}
      <section
        aria-labelledby="name"
        className="relative -mt-8 grid items-center gap-10 bg-(--fan-ground) py-14 shadow-[0_0_0_100vmax_var(--fan-ground)] [clip-path:inset(0_-100vmax)] sm:-mt-12 sm:py-20 lg:grid-cols-2 lg:gap-14 lg:py-28"
      >
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-1/2 bg-[radial-gradient(closest-side,var(--fan-glow),transparent)] lg:inset-y-0 lg:left-auto lg:h-auto lg:w-3/5"
        />
        <div className="relative">
          <Wheel className="-ml-1 size-16 text-brass lg:size-24" />
          <h1 id="name" className="mt-5 text-[3.25rem] leading-none font-semibold tracking-tight sm:text-7xl lg:mt-6 lg:text-[5.5rem]">
            Deck<span className="text-brass">wright</span>
          </h1>
          <p className="mt-5 max-w-[24ch] text-[1.375rem] leading-snug sm:text-[1.75rem] lg:text-[2rem]">
            Know what is in your boxes, and what it is worth.
          </p>
          <div aria-hidden className="mt-7 h-[3px] w-14 rounded-full bg-brass" />
          <p className="mt-7 max-w-[44ch] leading-relaxed text-pretty text-muted">
            Keep your whole Magic collection in one place, down to the printing, with today&apos;s
            prices beside what you paid.
          </p>
          <div className="mt-9 flex flex-col gap-3.5 sm:flex-row">
            {/* While new accounts are closed, searching is what a visitor can do. */}
            {ACCOUNTS ? (
              <>
                <Link href="/sign_in/" className="button button_primary min-h-11 px-6 text-base">
                  Sign in to start
                </Link>
                <Link href="/cards/" className="button min-h-11 px-6 text-base">
                  Search cards
                </Link>
              </>
            ) : (
              <>
                <Link href="/cards/" className="button button_primary min-h-11 px-6 text-base">
                  Search cards
                </Link>
                <Link href="/decks/" className="button min-h-11 px-6 text-base">
                  Check a deck
                </Link>
              </>
            )}
          </div>
        </div>
        <CardFan className="relative mx-auto h-auto w-full max-w-md lg:max-w-none" />
      </section>
      <section
        aria-label="What Deckwright does"
        className="grid gap-10 pt-12 pb-6 sm:grid-cols-2 md:gap-12 lg:grid-cols-4 lg:gap-10 lg:pt-16 lg:pb-12"
      >
        {FEATURES.map(({ title, text }) => (
          <div key={title}>
            <h2 className="text-[1.375rem] leading-tight font-semibold">{title}</h2>
            <p className="mt-2.5 text-[0.9375rem] leading-relaxed text-muted">{text}</p>
          </div>
        ))}
      </section>
      <section aria-labelledby="coming" className="border-t border-line pt-10 pb-4">
        <h2 id="coming" className="text-xl font-semibold">
          Coming soon
        </h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted marker:text-brass">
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
