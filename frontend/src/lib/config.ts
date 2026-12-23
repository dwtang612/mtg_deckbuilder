// Public settings, fixed when the site is built. Nothing here is a secret.
const clean = (value: string | undefined) => (value ?? "").trim().replace(/\/+$/, "");

export const API_URL = clean(process.env.NEXT_PUBLIC_API_URL) || "http://localhost:8010";
export const SUPABASE_URL = clean(process.env.NEXT_PUBLIC_SUPABASE_URL);
export const SUPABASE_KEY = (process.env.NEXT_PUBLIC_SUPABASE_KEY ?? "").trim();

/** Claude's advice on decks: built, and off until the site takes it up again. */
export const DECK_ADVICE = process.env.NEXT_PUBLIC_DECK_ADVICE === "on";

/** Accounts are closed to visitors until Phase 9: "Sign in" is grayed out and nobody can join. The
 *  sign-in page still works for whoever knows its address. The lock against new accounts is
 *  Supabase's "Allow new users to sign up" setting, not this. */
export const ACCOUNTS = process.env.NEXT_PUBLIC_ACCOUNTS === "on";

/** Counting visits: on for the published site only (vercel.json), where Vercel answers for it. */
export const ANALYTICS = process.env.NEXT_PUBLIC_ANALYTICS === "on";

/** A new issue on the project's public GitHub page, with a few questions filled in. */
export const REPORT_URL = `https://github.com/dwtang612/mtg_deckbuilder/issues/new?${new URLSearchParams({
  body: "What happened, or what would you like to see?\n\n\nWhich page were you on?\n\n\n(This is public: please leave out your email address and other private details.)",
})}`;

/** A full address on this site, for links in emails. */
export const siteUrl = (path: string) => `${window.location.origin}${path}`;
