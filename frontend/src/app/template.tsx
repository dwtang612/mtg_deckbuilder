"use client";

import { useEffect, useState, type ReactNode } from "react";

let moved = false;

/** Fades each page in when the visitor moves to it. The first page shows at once. */
export default function Template({ children }: { children: ReactNode }) {
  const [fades] = useState(() => moved);
  useEffect(() => {
    moved = true;
  }, []);
  return <div className={fades ? "animate-fade" : undefined}>{children}</div>;
}
