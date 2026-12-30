"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { fade } from "@/lib/fade";
import { switchTheme } from "@/lib/theme";
import { covers, useFriendsWindow } from "./friends_window";
import { useSession } from "./session";
import { SignInLink } from "./sign_in_link";
import { Wheel } from "./wheel";

const ITEM =
  "press rounded-md px-1.5 py-1.5 text-[0.8125rem] font-medium text-muted hover:text-ink sm:px-2.5 sm:text-sm sm:hover:bg-ink/6 aria-[current=page]:text-ink sm:aria-[current=page]:bg-ink/10 aria-expanded:text-ink sm:aria-expanded:bg-ink/10";

/** One drawing for each place in a phone's bar, seen only there. */
const PLACE = {
  Dashboard: "M4 20V11M10 20V4M16 20v-6M21 20H3",
  Collection: "M5.5 7h13a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM6 4h12M3.500 12h17",
  Cards: "M10 3.500h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2ZM5 7v11.500a2 2 0 0 0 2 2h8",
  Decks: "m12 3 9 5-9 5-9-5ZM3 12.500l9 5 9-5M3 17l9 5 9-5",
  Friends: "M9 4.500a3.500 3.500 0 1 0 0 7a3.500 3.500 0 0 0 0-7ZM2.500 20c0-3.600 2.900-6 6.500-6s6.500 2.400 6.500 6M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.500c2.200.8 3.500 2.700 3.500 5.500",
  Account: "M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8ZM4.500 20.500c0-4 3.300-6.500 7.500-6.500s7.500 2.500 7.500 6.500",
};
const Drawing = ({ of, className }: { of: string; className: string }) =>
  of in PLACE && (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className={`size-5.5 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PLACE[of as keyof typeof PLACE]} />
    </svg>
  );

export function Header() {
  const session = useSession();
  const path = usePathname();
  const friends = useFriendsWindow();
  const signedIn = session.status === "signed_in";
  const requests = session.status === "signed_in" ? session.friendRequests + (session.tradeOffers ?? 0) : 0;
  const item = (href: string, label: string, username?: string | null) => (
    <Link
      href={href}
      aria-label={username ? `${username}, ${label}` : undefined}
      aria-current={path === href ? "page" : undefined}
      onClick={(e) => {
        if (path === href && covers()) friends.setOpen(false); // the page is right behind it
        // "Cards" while looking at a search means a fresh page, not the same one again.
        if (path !== href || !window.location.search) return;
        e.preventDefault();
        window.location.assign(e.currentTarget.href);
      }}
      className={`${ITEM} ${label === "Account" ? "max-sm:flex max-sm:size-11 max-sm:items-center max-sm:justify-center" : ""}`}
    >
      <Drawing of={label} className={label === "Account" ? "sm:hidden" : "place_drawing"} />
      {/* A phone has no room for a name, and a small window none for the longest. */}
      {username && <span className="block max-w-44 truncate max-sm:hidden md:max-w-20 lg:max-w-none">{username}</span>}
      <span className={username ? "sr-only" : label === "Account" ? "max-sm:sr-only" : undefined}>{label}</span>
    </Link>
  );
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-top">
      <nav aria-label="Main" className={`menu page_width ${signedIn ? "menu_player" : session.status === "loading" ? "menu_unknown" : ""}`}>
        <Link href="/" className="flex items-center gap-1.5 text-lg font-bold tracking-tight sm:gap-2 sm:text-[1.1875rem]">
          <Wheel className={`shrink-0 text-brass sm:size-6.5 ${signedIn ? "size-6" : "size-7 min-[390px]:size-5"}`} />
          {/* A visitor's links leave a narrow phone room for the wheel only; the name is still read
              aloud. */}
          <span className={signedIn ? undefined : "max-[389px]:sr-only"}>
            Deck<span className="text-brass">wright</span>
          </span>
        </Link>
        <div className="flex flex-1 items-center justify-end sm:gap-1">
          {/* A player has more places to go than fit beside the logo on a phone: there they are a bar
              at the bottom of the screen, by the thumb. */}
          <div className="places">
            {/* On a narrow screen the logo is the way home. */}
            <span className="contents max-md:hidden">{item("/", "Home")}</span>
            {signedIn && item("/dashboard/", "Dashboard")}
            {signedIn && item("/collection/", "Collection")}
            {item("/cards/", "Cards")}
            {item("/decks/", "Decks")}
            {signedIn && (
              <button
                aria-label={requests ? `Friends, ${requests} waiting for your answer` : undefined}
                aria-haspopup="dialog"
                aria-expanded={friends.open}
                onClick={() => fade(() => friends.setOpen(!friends.open))}
                className={`relative ${ITEM}`}
              >
                <Drawing of="Friends" className="place_drawing" />
                <span>Friends</span>
                {requests > 0 && (
                  <span aria-hidden className="absolute top-1.5 right-0 size-1.5 rounded-full bg-accent max-md:left-[calc(50%+0.7rem)] max-md:size-2 sm:top-2 max-md:top-1.5" />
                )}
              </button>
            )}
          </div>
          <span aria-hidden className={`flex-1 ${signedIn ? "max-md:hidden" : "max-sm:hidden"}`} />
          {session.status === "signed_in" && item("/account/", "Account", session.username)}
          {session.status === "signed_out" && <SignInLink className="button button_primary min-h-8 px-3 max-sm:mx-1.5 max-sm:text-[0.8125rem]">Sign in</SignInLink>}
          <button
            aria-label="Switch between light and dark"
            title="Switch between light and dark"
            onClick={() => fade(switchTheme)}
            className="-mr-2.5 flex h-11 w-10 items-center justify-center rounded-md text-muted transition-colors duration-200 hover:text-ink sm:-mr-3 sm:h-10"
          >
            <svg aria-hidden viewBox="0 0 16 16" className="size-4">
              <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor" />
            </svg>
          </button>
        </div>
      </nav>
    </header>
  );
}
