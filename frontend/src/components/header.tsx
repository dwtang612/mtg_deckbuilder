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
  "rounded px-1 py-2.5 text-[0.8125rem] font-medium text-muted transition-colors duration-350 hover:text-ink sm:px-2 sm:text-[0.9375rem] aria-[current=page]:text-ink aria-expanded:text-ink";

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
      className={ITEM}
    >
      {/* A phone has no room for a name, and a small window none for the longest. */}
      {username && <span className="block max-w-22 truncate max-sm:hidden md:max-w-none">{username}</span>}
      <span className={username ? "sm:hidden" : undefined}>{label}</span>
    </Link>
  );
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bench">
      <nav aria-label="Main" className="page_width flex h-15 items-center px-3 sm:h-18 sm:gap-4 sm:px-6">
        <Link href="/" className="flex items-center gap-1.5 font-sign text-lg font-semibold tracking-tight sm:gap-2 sm:text-[1.375rem]">
          <Wheel
            className={`size-7 shrink-0 text-brass sm:size-7 ${signedIn ? "min-[480px]:size-5" : "min-[390px]:size-5"}`}
          />
          {/* Narrow phones have room for the wheel only, more of them beside a player's links; the
              name is still read aloud. */}
          <span className={signedIn ? "max-[480px]:sr-only" : "max-[389px]:sr-only"}>
            Deck<span className="text-brass">wright</span>
          </span>
        </Link>
        <div className="ml-auto flex items-center sm:gap-2">
          {item("/cards/", "Cards")}
          {item("/decks/", "Decks")}
          {signedIn && item("/collection/", "Collection")}
          {signedIn && (
            <button
              aria-label={requests ? `Friends, ${requests} waiting for your answer` : undefined}
              aria-haspopup="dialog"
              aria-expanded={friends.open}
              onClick={() => fade(() => friends.setOpen(!friends.open))}
              className={`relative ${ITEM}`}
            >
              Friends
              {requests > 0 && (
                <span aria-hidden className="absolute top-1.5 right-0 size-1.5 rounded-full bg-brass sm:top-2" />
              )}
            </button>
          )}
          {session.status === "signed_in" && item("/account/", "Account", session.username)}
          {session.status === "signed_out" && <SignInLink className={ITEM}>Sign in</SignInLink>}
          <button
            aria-label="Switch between light and dark"
            title="Switch between light and dark"
            onClick={() => fade(switchTheme)}
            className="-mr-1.5 flex h-10 w-7 items-center justify-center rounded text-muted transition-colors duration-350 hover:text-ink sm:-mr-3 sm:w-10"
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
