"use client";

import Link from "next/link";
import { useSession } from "@/components/session";

const image = (path: string) => `https://cards.scryfall.io/normal/front/${path}`;
// Two columns, the second set lower.
const PLATES = [
  [
    { name: "Atraxa, Praetors' Voice", src: image("d/0/d0d33d52-3d28-4635-b985-51e126289259.jpg") },
    { name: "Sol Ring", src: image("f/c/fc817e07-c1f3-469f-9cf7-0945dea7400f.jpg") },
  ],
  [
    { name: "Rhystic Study", src: image("9/f/9f37c5b6-a59c-45cd-9a99-e9357fe9ea1b.jpg") },
    { name: "Birds of Paradise", src: image("4/9/492c2f9a-51e7-4e0f-9899-23bf43ea988b.jpg") },
  ],
];

const FEATURES = [
  {
    title: "Collection",
    text: "Record printings, finishes, conditions and what you paid. See your total value and gain at a glance.",
  },
  {
    title: "Card search",
    text: "Filter by rules text, format, color, rarity, mana value and price. Compare every printing in one table.",
  },
  {
    title: "Deck checking",
    text: "Paste a decklist to check it against its format's rules, and see its mana curve and total price.",
  },
];

// Said to be coming until each one is live: docs/architecture.md, Phases 8, 10 and 11.
const COMING = [
  { title: "Value over time", text: "A dashboard of what your collection is worth, day by day." },
  { title: "Friends", text: "See what your friends own, and show them yours." },
  { title: "Trades", text: "Offer a trade, compare both sides' prices, and settle it in person." },
];

export default function Home() {
  const session = useSession();
  const signedIn = session.status === "signed_in";
  return (
    <>
      <div className="grid items-center gap-10 pb-14 sm:gap-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-18 lg:pb-20">
        <div>
          <h1 className="text-[2.5rem] leading-[1.05] font-semibold tracking-tight lg:text-[3.5rem]">
            Know what is in your boxes, and what it is worth.
          </h1>
          <p className="mt-6 max-w-[42ch] text-lg leading-relaxed text-pretty text-muted">
            Keep your whole Magic collection in one place, down to the printing, with today&apos;s
            prices beside what you paid.
          </p>
          <div className="mt-9 flex flex-col gap-3.5 sm:flex-row">
            <Link
              href={signedIn ? "/collection/" : "/sign_in/"}
              className="button button_primary min-h-11 px-6 text-base"
            >
              {signedIn ? "Open your collection" : "Sign in to start"}
            </Link>
            <Link
              href="/cards/"
              className="button min-h-11 px-6 text-base font-semibold"
            >
              Search cards
            </Link>
          </div>
        </div>
        <div className="mx-auto grid w-full max-w-md grid-cols-2 items-start gap-3.5 sm:gap-7 lg:mr-0">
          {PLATES.map((cards, column) => (
            <div key={column} className={`grid gap-3.5 sm:gap-7 ${column ? "pt-7 sm:pt-14" : ""}`}>
              {cards.map((card) => (
                <img
                  key={card.name}
                  src={card.src}
                  alt={card.name}
                  width={488}
                  height={680}
                  className="h-auto w-full rounded-[4.5%] bg-panel"
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <section
        aria-label="What Deckwright does"
        className="grid gap-10 border-t border-line pt-12 pb-6 md:grid-cols-3 md:gap-12 lg:pt-16 lg:pb-12"
      >
        {FEATURES.map(({ title, text }) => (
          <div key={title}>
            <h2 className="text-[1.375rem] leading-tight font-semibold">{title}</h2>
            <p className="mt-2.5 text-[0.9375rem] leading-relaxed text-muted">{text}</p>
          </div>
        ))}
      </section>
      <section aria-labelledby="coming" className="border-t border-line pt-12 pb-6 lg:pt-16">
        <h2 id="coming" className="text-3xl font-semibold tracking-tight">
          Coming next
        </h2>
        <dl className="mt-8 grid gap-8 md:grid-cols-3 md:gap-12">
          {COMING.map(({ title, text }) => (
            <div key={title}>
              <dt className="font-semibold">{title}</dt>
              <dd className="mt-1.5 text-[0.9375rem] leading-relaxed text-muted">{text}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
