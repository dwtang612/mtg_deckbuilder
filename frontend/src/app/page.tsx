"use client";

import Link from "next/link";
import { useSession } from "@/components/session";

const image = (path: string) => `https://cards.scryfall.io/normal/front/${path}`;
const CARDS = [
  {
    name: "Gilded Goose",
    src: image("3/0/30377bf0-d9b1-4c14-8dde-f74b1e02d604.jpg"),
    place: "-rotate-6 translate-y-3",
  },
  {
    name: "The One Ring",
    src: image("d/5/d5806e68-1054-458e-866d-1f2470f682b2.jpg"),
    place: "z-10 -mx-14 -translate-y-2",
  },
  {
    name: "Ragavan, Nimble Pilferer",
    src: image("a/9/a9738cda-adb1-47fb-9f4c-ecd930228c4d.jpg"),
    place: "rotate-6 translate-y-3",
  },
];

export default function Home() {
  const session = useSession();
  const signedIn = session.status === "signed_in";
  return (
    <div className="grid items-center gap-14 py-6 lg:grid-cols-[1fr_auto] lg:py-14">
      <div className="max-w-xl">
        <h1 className="text-4xl leading-tight font-semibold sm:text-5xl">
          Know what is in your boxes, and what it is worth.
        </h1>
        <p className="mt-5 text-lg leading-relaxed text-muted">
          Bring your Magic collection over from ManaBox, Moxfield, Deckbox or Archidekt. See every
          printing you own at today&apos;s prices, next to what you paid.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href={signedIn ? "/collection/" : "/sign_in/"}
            className="button button_primary px-5 text-base"
          >
            {signedIn ? "Open your collection" : "Sign in to start"}
          </Link>
          <Link href="/cards/" className="button px-5 text-base">
            Search cards
          </Link>
        </div>
      </div>
      <div className="flex justify-center px-2">
        {CARDS.map((card) => (
          <img
            key={card.name}
            src={card.src}
            alt={card.name}
            width={488}
            height={680}
            className={`relative w-36 rounded-[4.5%] shadow-xl shadow-black/50 sm:w-52 ${card.place}`}
          />
        ))}
      </div>
    </div>
  );
}
