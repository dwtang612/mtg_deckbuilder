// Public settings, fixed when the site is built. Nothing here is a secret.
const clean = (value: string | undefined) => (value ?? "").trim().replace(/\/+$/, "");

export const API_URL = clean(process.env.NEXT_PUBLIC_API_URL) || "http://localhost:8010";
export const SUPABASE_URL = clean(process.env.NEXT_PUBLIC_SUPABASE_URL);
export const SUPABASE_KEY = (process.env.NEXT_PUBLIC_SUPABASE_KEY ?? "").trim();
export const BASE_PATH = clean(process.env.NEXT_PUBLIC_BASE_PATH);

/** A full address on this site, for links in emails. */
export const siteUrl = (path: string) => `${window.location.origin}${BASE_PATH}${path}`;
