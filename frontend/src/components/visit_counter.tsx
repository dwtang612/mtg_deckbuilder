"use client";

import { Analytics } from "@vercel/analytics/next";

/** Counts page visits with Vercel's own analytics. Only the page's address is sent, never what
 *  follows it: that part holds card searches, deck ids and one-time sign-in codes. */
export function VisitCounter() {
  return (
    <Analytics
      beforeSend={(event) => {
        const { origin, pathname } = new URL(event.url);
        return { ...event, url: origin + pathname };
      }}
    />
  );
}
