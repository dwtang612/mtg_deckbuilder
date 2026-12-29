"use client";

import { useEffect, useState, type ReactNode } from "react";

let moved = false;
let wentBack = -Infinity; // when the visitor last went back or forward

/** How a page arrives when the visitor moves to it: part by part, downwards. Going back may land in
 *  the middle of a long page, so that one only fades. The first page shows at once. */
const arrival = () => (!moved ? undefined : performance.now() - wentBack < 1000 ? "animate-fade" : "cascade");

export default function Template({ children }: { children: ReactNode }) {
  const [arrives] = useState(arrival);
  useEffect(() => {
    if (moved) return;
    moved = true;
    addEventListener("popstate", () => (wentBack = performance.now())); // for as long as the site is open
  }, []);
  return <div className={arrives}>{children}</div>;
}
