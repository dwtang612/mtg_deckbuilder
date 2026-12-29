"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

let moved = false;
let wentBack = -Infinity; // when the visitor last went back or forward

/** How a page arrives when the visitor moves to it: part by part, downwards. Going back may land in
 *  the middle of a long page, so that one only fades. The first page shows at once, but for the
 *  home page, which is where most visits begin. */
const arrival = (path: string) =>
  !moved ? (path === "/" ? "cascade" : undefined) : performance.now() - wentBack < 1000 ? "animate-fade" : "cascade";

export default function Template({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [arrives] = useState(() => arrival(path));
  useEffect(() => {
    if (moved) return;
    moved = true;
    addEventListener("popstate", () => (wentBack = performance.now())); // for as long as the site is open
  }, []);
  return <div className={arrives}>{children}</div>;
}
