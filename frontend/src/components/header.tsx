"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "./session";

export function Header() {
  const session = useSession();
  const path = usePathname();
  const item = (href: string, label: string) => (
    <Link
      href={href}
      aria-current={path === href ? "page" : undefined}
      onClick={(e) => {
        // "Cards" while looking at a search means a fresh page, not the same one again.
        if (path !== href || !window.location.search) return;
        e.preventDefault();
        window.location.assign(e.currentTarget.href);
      }}
      className="rounded px-1.5 py-2 text-sm sm:px-2 text-muted transition-colors hover:text-ink aria-[current=page]:text-ink"
    >
      {label}
    </Link>
  );
  return (
    <header className="border-b border-line">
      <nav aria-label="Main" className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-3 sm:gap-4 sm:px-6">
        <Link href="/" className="font-sign text-xl font-semibold tracking-tight">
          Deck<span className="text-brass">wright</span>
        </Link>
        <div className="ml-auto flex items-center sm:gap-2">
          {item("/cards/", "Cards")}
          {item("/decks/", "Decks")}
          {session.status === "signed_in" && item("/collection/", "Collection")}
          {session.status === "signed_in" && item("/account/", "Account")}
          {session.status === "signed_out" && item("/sign_in/", "Sign in")}
        </div>
      </nav>
    </header>
  );
}
