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
      className="rounded px-2 py-2 text-sm text-muted transition-colors hover:text-ink aria-[current=page]:text-ink"
    >
      {label}
    </Link>
  );
  return (
    <header className="border-b border-line">
      <nav aria-label="Main" className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="font-sign text-xl font-semibold tracking-tight">
          Deck<span className="text-brass">wright</span>
        </Link>
        <div className="ml-auto flex items-center gap-2">
          {session.status === "signed_in" && item("/collection/", "Collection")}
          {session.status === "signed_in" && item("/account/", "Account")}
          {session.status === "signed_out" && item("/sign_in/", "Sign in")}
        </div>
      </nav>
    </header>
  );
}
