import { API_URL } from "./config";
import { supabase } from "./supabase";

export type Finish = "nonfoil" | "foil" | "etched";

export interface Entry {
  scryfall_id: string;
  oracle_id: string;
  name: string;
  code: string;
  set_name: string;
  finish: Finish;
  condition: string;
  language: string;
  quantity: number;
  price_usd: number | null;
  value_usd: number | null;
  paid_copies: number;
  paid_usd: number | null;
  paid_each_usd: number | null;
  gain_usd: number | null;
  image: string | null;
  image_normal: string | null;
}

export interface Totals {
  entries: number;
  copies: number;
  cards: number;
  value_usd: number;
  unpriced_entries: number;
  paid_usd: number;
  paid_copies: number;
  gain_usd: number | null;
  gain_copies: number;
}

export interface CollectionPage {
  items: Entry[];
  totals: Totals;
}

interface RowReport {
  rows: number;
  items: { line: number; name: string | null; code: string; message: string }[];
  truncated: boolean;
}

export type ImportMode = "replace" | "add";

export interface ImportReport {
  importing: { rows: number; entries: number; copies: number; copies_with_price: number };
  skipped: RowReport;
  unused_prices: RowReport;
  changes: { added: number; changed: number; unchanged: number; removed: number };
  collection_after: { entries: number; copies: number };
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A sentence we can show. Our API's own messages are plain text; anything else is not. */
export function errorMessage(status: number, body: unknown, retryAfter: string | null): string {
  if (status === 429) {
    const seconds = Number(retryAfter);
    return seconds > 0
      ? `Too many requests. Try again in ${seconds} seconds.`
      : "Too many requests. Try again in a minute.";
  }
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  if (status === 422) return "Something in that request was not valid.";
  return "The server had a problem. Try again shortly.";
}

async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const session = await supabase?.auth.getSession(); // refreshes an expired token
  const token = session?.data.session?.access_token;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "The server could not be reached. Check your connection and try again.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      errorMessage(response.status, body, response.headers.get("Retry-After")),
    );
  }
  return response;
}

const post = (path: string, body: unknown) =>
  send(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const entryKey = (e: Entry) => ({
  scryfall_id: e.scryfall_id,
  finish: e.finish,
  condition: e.condition,
  language: e.language,
});

export async function getCollection(
  options: { q: string; limit: number; offset: number },
  signal: AbortSignal,
): Promise<CollectionPage> {
  const params = new URLSearchParams({
    limit: String(options.limit),
    offset: String(options.offset),
  });
  if (options.q) params.set("q", options.q);
  return (await send(`/api/inventory?${params}`, { signal })).json();
}

export async function addCopy(entry: Entry): Promise<number> {
  return (await (await post("/api/inventory/add", entryKey(entry))).json()).quantity;
}

export async function removeCopy(entry: Entry): Promise<number> {
  return (await (await post("/api/inventory/remove", entryKey(entry))).json()).quantity;
}

export async function setPrice(entry: Entry, paidEach: string | null): Promise<void> {
  await post("/api/inventory/price", { ...entryKey(entry), paid_each: paidEach });
}

export async function importCollection(
  file: File,
  mode: ImportMode,
  dryRun: boolean,
): Promise<ImportReport> {
  const response = await send(`/api/inventory/import?mode=${mode}&dry_run=${dryRun}`, {
    method: "POST",
    headers: { "Content-Type": "text/csv" },
    body: file,
  });
  return response.json();
}

export async function exportCollection(): Promise<{ blob: Blob; filename: string }> {
  const response = await send("/api/inventory/export");
  const name = /filename="([\w.]+)"/.exec(response.headers.get("Content-Disposition") ?? "");
  return { blob: await response.blob(), filename: name?.[1] ?? "mtg_collection.csv" };
}

export async function deleteAccount(): Promise<void> {
  await send("/api/me?confirm=delete-my-account", { method: "DELETE" });
}
