"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { SearchBox } from "./search_box";

/** Pages with nothing to browse from, or, like Cards, with this very search already on them. */
const WITHOUT = ["/cards/", "/sign_in/", "/confirm/"];
/** Pages with a search of their own. On a phone, where the two would stand on top of each other, theirs
 *  is the only one. */
const OWN_SEARCH = ["/collection/", "/friends/collection/", "/trades/offer/"];
const LINK =
  "rounded-md px-3 py-1.5 text-muted transition-colors duration-200 hover:bg-ink/10 hover:text-ink";

/** The bar under the header: two places to browse, and a card search that works from any page. */
export function QuickBar() {
  const path = usePathname();
  const router = useRouter();
  const [text, setText] = useState("");
  if (WITHOUT.includes(path)) return null;
  const find = (name: string) => {
    setText("");
    router.push(name.trim() ? `/cards/?${new URLSearchParams({ q: name.trim() })}` : "/cards/");
  };
  return (
    <div className={`page_width px-4 pt-3 sm:px-6 sm:pt-4 ${OWN_SEARCH.includes(path) ? "max-sm:hidden" : ""}`}>
      <div className="flex items-center gap-1 rounded-xl border border-line bg-panel p-1 text-[0.8125rem] font-medium">
        <nav aria-label="Browse" className="flex max-sm:hidden">
          <Link href="/cards/" className={LINK}>
            Most played
          </Link>
          <Link href="/cards/?view=printings&sort=newest" className={LINK}>
            New printings
          </Link>
        </nav>
        <SearchBox
          label="Find any card"
          labelHidden
          placeholder="Search cards or a set code"
          className="w-full sm:ml-auto sm:w-80"
          source="cards"
          value={text}
          onType={setText}
          onChoose={find}
          onEnter={() => find(text)}
        />
      </div>
    </div>
  );
}
