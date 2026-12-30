import type { Period } from "./chart";
import { API_URL } from "./config";
import { supabase } from "./supabase";

export type Finish = "nonfoil" | "foil" | "etched";

/** One entry as a friend may see it. */
export interface SharedEntry {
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
  image: string | null;
  image_normal: string | null;
}

/** What tells one entry of a collection from another. */
export type EntryKey = Pick<SharedEntry, "scryfall_id" | "finish" | "condition" | "language">;

/** One entry of the player's own. */
export interface Entry extends SharedEntry {
  paid_copies: number;
  paid_usd: number | null;
  paid_each_usd: number | null;
  gain_usd: number | null;
}

export interface Card {
  oracle_id: string;
  name: string;
  type_line: string;
  oracle_text: string;
  mana_cost: string | null;
  legalities: Record<string, string>;
  price_usd: number | null;
  images: string[];
  scryfall_uri: string | null;
}

/** A row of the "every printing" list: the card, as one of its printings. */
export interface PrintingRow extends Card {
  scryfall_id: string;
  set_code: string;
  set_name: string;
  collector_number: string;
  rarity: string;
}

export interface Printing {
  scryfall_id: string;
  code: string;
  set_name: string;
  lang: string;
  released_at: string | null;
  rarity: string;
  finishes: string[];
  prices: Record<"usd" | "usd_foil" | "usd_etched", number | null>;
  images: string[];
}

export interface Holdings {
  copies: number;
  items: Entry[];
}

export interface NewCopies {
  scryfall_id: string;
  finish: Finish;
  condition: string;
  language: string;
  quantity: number;
  paid_each: string | null;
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
  /** How much of the collection matches the search and filters. */
  found: { entries: number; copies: number; value_usd: number };
  totals: Totals;
}

export interface FriendCollection {
  username: string;
  items: SharedEntry[];
  found: CollectionPage["found"];
  totals: Pick<Totals, "entries" | "copies" | "cards" | "value_usd" | "unpriced_entries">;
}

/** One recorded day. A day that was not recorded is absent. */
export interface DayValue {
  day: string;
  value_usd: number;
  paid_usd: number;
  copies: number;
}

export interface Share {
  /** Several parts added together by lib/chart.ts. */
  rest?: true;
  name: string;
  code: string | null;
  copies: number;
  value_usd: number;
}

export interface Holding {
  scryfall_id: string;
  name: string;
  code: string;
  finish: Finish;
  condition: string;
  language: string;
  copies: number;
  price_usd: number;
  value_usd: number;
  paid_each_usd: number | null;
  gain_usd: number | null;
}

export interface DashboardData {
  totals: Totals;
  history: DayValue[];
  /** About copies with a price today; null when there are none. */
  stats: {
    average_usd: number | null;
    median_usd: number | null;
    top_share: number | null;
    gain_percent: number | null;
  };
  breakdown: Record<
    "set" | "color" | "rarity" | "type" | "finish" | "condition" | "price" | "year",
    Share[]
  >;
  /** Item k is the share of the value held by the dearest k in every 50 copies. */
  concentration: number[];
  top_cards: Holding[];
  best_buys: Holding[];
  worst_buys: Holding[];
}

export interface Mover {
  scryfall_id: string;
  name: string;
  code: string;
  /** Missing from an API older than the site, for the minutes between publishing the two. */
  image?: string | null;
  finish: Finish;
  copies: number;
  since: string;
  before_usd: number;
  price_usd: number;
  change_usd: number;
}

export interface Movers {
  days: number;
  first_day: string | null;
  gainers: Mover[];
  losers: Mover[];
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
  /** Whether the file's prices were read, and how many copies it has one for. */
  prices?: "pack" | "file";
  file_prices?: number;
}

export type Section = "commander" | "companion" | "main" | "sideboard";

export interface DeckCard {
  quantity: number;
  section: Section;
  name: string;
  oracle_id: string;
  card: Card & { cmc: number };
}

export interface DeckReport {
  format: string;
  valid: boolean;
  cards: DeckCard[];
  issues: { code: string; message: string; card_name: string | null; warning: boolean }[];
  parse_errors: { line_number: number; line: string; reason: string }[];
  stats: {
    cards: number;
    lands: number;
    nonland_cards: number;
    average_mana_value: number;
    curve: Record<string, number>;
    color_identity: string[];
  };
}

export interface Audit {
  summary: string;
  game_plan: string;
  strengths: string[];
  weaknesses: string[];
  roles: { role: string; cards: string[] }[];
  upgrade_priorities: string[];
}

/** Claude's review of a deck. */
export interface Review {
  model: string;
  audit: Audit;
  dropped_card_names: string[];
}

export interface DeckChange {
  name: string;
  oracle_id: string;
  quantity: number;
  reason: string;
}

/** Changes Claude proposed that also passed our own rules check. */
export interface Upgrades {
  model: string;
  reason: string;
  add: (DeckChange & { price_usd: number | null; card: Card | null })[];
  cut: DeckChange[];
  dropped: { kind: string; name: string; reason: string }[];
  resulting_deck: { valid: boolean; issues: DeckReport["issues"] };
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
  const detail = (body as { detail?: unknown } | null)?.detail;
  const fromAnthropic = typeof detail === "string" && detail.startsWith("Anthropic");
  if (status === 429 && !fromAnthropic) {
    const seconds = Number(retryAfter);
    return seconds > 0
      ? `Too many requests. Try again in ${seconds} seconds.`
      : "Too many requests. Try again in a minute.";
  }
  if (typeof detail === "string") return detail;
  if (status === 422) return "Something in that request was not valid.";
  return "The server had a problem. Try again shortly.";
}

/** A request without the player's sign-in: for card data, which is the same for everyone. */
async function sendPublic(path: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, init);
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

/** A request as the signed-in player. */
async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const session = await supabase?.auth.getSession(); // refreshes an expired token
  const token = session?.data.session?.access_token;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return sendPublic(path, { ...init, headers });
}

const post = (path: string, body: unknown) =>
  send(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const entryKey = (e: EntryKey) => ({
  scryfall_id: e.scryfall_id,
  finish: e.finish,
  condition: e.condition,
  language: e.language,
});

/** `query` is what `collectionQuery` writes. */
export async function getCollection(query: string, signal: AbortSignal): Promise<CollectionPage> {
  return (await send(`/api/inventory?${query}`, { signal })).json();
}

export async function getDashboard(signal: AbortSignal): Promise<DashboardData> {
  return (await send("/api/inventory/dashboard", { signal })).json();
}

export async function getMovers(days: Period, signal: AbortSignal): Promise<Movers> {
  return (await send(`/api/inventory/movers?days=${days}`, { signal })).json();
}

/** Card data needs no sign-in, and is asked for without it, but for "cards I own". */
const cardSender = (query: string) => (new URLSearchParams(query).has("owned") ? send : sendPublic);

export async function searchCards(
  query: string,
  signal: AbortSignal,
): Promise<{ total: number; cards: Card[] }> {
  return (await cardSender(query)(`/api/cards?${query}`, { signal })).json();
}

export async function searchPrintings(
  query: string,
  signal: AbortSignal,
): Promise<{ total: number; printings: PrintingRow[] }> {
  return (await cardSender(query)(`/api/cards/printings?${query}`, { signal })).json();
}

export interface LegalityChange {
  oracle_id: string;
  name: string;
  format: string;
  old_status: string;
  new_status: string;
  changed_at: string;
}

/** Cards banned, restricted or freed again in the last days, newest first; rotations left out. */
export async function getLegalityChanges(days: number, signal: AbortSignal): Promise<LegalityChange[]> {
  const { changes } = await (await sendPublic(`/api/legality/changes?days=${days}`, { signal })).json();
  const strict = ["banned", "restricted"];
  return (changes as LegalityChange[]).filter(
    (c) => strict.includes(c.old_status) || strict.includes(c.new_status),
  );
}

/** A set on the home page's timeline: "known" counts its different cards, "cards" holds a few of them. */
export interface SetRelease {
  code: string;
  name: string;
  released_at: string;
  icon: string | null;
  known: number;
  cards: PrintingRow[];
}

/** The newest sets and those announced, oldest first. */
export async function getTimeline(signal: AbortSignal): Promise<SetRelease[]> {
  return (await (await sendPublic("/api/sets/timeline", { signal })).json()).sets;
}

/** Where the names offered while typing come from. */
export type NameSource = "cards" | "sets" | "mine" | "friend" | "my_sets" | "friend_sets";

export async function getNames(
  source: NameSource,
  friend: string | null,
  part: string,
  signal: AbortSignal,
): Promise<string[]> {
  const query = new URLSearchParams({ q: part });
  if (source === "friend" || source === "friend_sets") query.set("username", friend ?? "");
  if (source === "my_sets" || source === "friend_sets") query.set("of", "sets"); // of the cards there
  const path = {
    cards: "cards", sets: "sets", mine: "inventory", my_sets: "inventory",
    friend: "friends/collection", friend_sets: "friends/collection",
  }[source];
  const ask = source === "cards" || source === "sets" ? sendPublic : send; // these need no sign-in
  return (await (await ask(`/api/${path}/names?${query}`, { signal })).json()).names;
}

export async function getPrintings(oracleId: string, signal: AbortSignal): Promise<Printing[]> {
  const response = await sendPublic(`/api/cards/${oracleId}/printings`, { signal });
  return (await response.json()).printings;
}

export async function getHoldings(oracleId: string, signal?: AbortSignal): Promise<Holdings> {
  return (await send(`/api/inventory/cards/${oracleId}`, signal ? { signal } : {})).json();
}

/** Free, and the same for everyone: neither the sign-in nor any key is sent. */
export async function checkDeck(
  decklist: string,
  format: string,
  signal: AbortSignal,
): Promise<DeckReport> {
  const response = await sendPublic("/deck/validate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decklist, format }),
    signal,
  });
  return response.json();
}

/** A request on the player's own Anthropic key: the only ones that carry it. */
async function sendWithKey(path: string, key: string, body: unknown): Promise<Response> {
  return sendPublic(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Provider-Key": key },
    body: JSON.stringify(body),
  });
}

export async function reviewDeck(key: string, decklist: string, format: string): Promise<Review> {
  const { model, audit, dropped_card_names } = await (
    await sendWithKey("/deck/analyze", key, { decklist, format })
  ).json();
  return { model, audit, dropped_card_names };
}

/** Upgrades start from a review, so one request brings both. */
export async function suggestUpgrades(
  key: string,
  request: { decklist: string; format: string; goal: string; max_price_per_card: number | null },
): Promise<{ upgrades: Upgrades; review: Review }> {
  const { model, reason, add, cut, dropped, resulting_deck, audit } = await (
    await sendWithKey("/deck/suggest", key, request)
  ).json();
  return {
    upgrades: { model, reason, add, cut, dropped, resulting_deck },
    review: { model: audit.model, audit, dropped_card_names: [] },
  };
}

/** Returns how many copies of exactly this version the player now owns. */
export async function addCopies(copies: NewCopies): Promise<number> {
  return (await (await post("/api/inventory/add", copies)).json()).quantity;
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

/** "auto" leaves it to the server, which believes the prices of our own exports only. */
export type ImportPrices = "auto" | "pack" | "file";

export async function importCollection(
  file: File,
  mode: ImportMode,
  prices: ImportPrices,
  dryRun: boolean,
): Promise<ImportReport> {
  const query = `mode=${mode}&prices=${prices}&dry_run=${dryRun}`;
  const response = await send(`/api/inventory/import?${query}`, {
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

/** Every copy of these entries. The API takes 1,000 at a time. */
export async function deleteEntries(entries: Entry[]): Promise<void> {
  for (let i = 0; i < entries.length; i += 1000)
    await post("/api/inventory/delete", { entries: entries.slice(i, i + 1000).map(entryKey) });
}

/** Forgets every price, so that all cards count as from packs. */
export async function clearPrices(): Promise<void> {
  await send("/api/inventory/price/clear?confirm=all-prices", { method: "POST" });
}

/** Every card in the collection. The account stays. */
export async function deleteCollection(): Promise<void> {
  await send("/api/inventory?confirm=everything", { method: "DELETE" });
}

/** The signed-in player's own username: null if they have not chosen one. Locked until a day
 *  if they changed it within the past year. */
export interface Username {
  username: string | null;
  username_locked_until: string | null;
}

/** How much awaits the player's answer. No `trade_offers`: the server cannot do trades yet. */
export type Me = Username & { friend_requests: number; trade_offers?: number };

export async function getMe(signal: AbortSignal): Promise<Me> {
  return (await send("/api/me", { signal })).json();
}

export interface Person {
  username: string;
  since: string;
}
export interface FriendLists {
  /** `private`: they keep their collection closed to friends. */
  friends: (Person & { private?: boolean })[];
  received: Person[];
  sent: Person[];
  blocked: Person[];
  /** Whether the player's own collection is closed. Absent: the server cannot do that yet. */
  collection_private?: boolean;
}
/** "remove" also declines a request, and takes back one's own. */
export type FriendChange = "request" | "accept" | "remove" | "block" | "unblock";

export async function getFriends(signal: AbortSignal): Promise<FriendLists> {
  return (await send("/api/friends", { signal })).json();
}

/** `query` is what `collectionQuery` writes. */
export async function getFriendCollection(
  username: string,
  query: string,
  signal: AbortSignal,
): Promise<FriendCollection> {
  const who = new URLSearchParams({ username });
  return (await send(`/api/friends/collection?${who}&${query}`, { signal })).json();
}

export async function changeFriends(what: FriendChange, username: string): Promise<FriendLists> {
  return (await post(`/api/friends/${what}`, { username })).json();
}

/** Closes the player's own collection to friends, or opens it again. */
export async function setCollectionPrivate(closed: boolean): Promise<FriendLists> {
  return (await post("/api/friends/privacy", { private: closed })).json();
}

export interface TradeItem extends Omit<SharedEntry, "value_usd"> {
  /** `price_usd` is the price when the offer was made. */
  price_today_usd: number | null;
  /** Whether its owner still has that many, not set aside for another trade. */
  available: boolean;
}

/** An offer as the signed-in player sees it: `give` is always theirs. */
export interface Trade {
  id: string;
  username: string;
  private: boolean;
  status: "open" | "accepted" | "done" | "declined" | "canceled" | "expired";
  your_turn: boolean;
  /** Who has said that an agreed trade took place. Missing from an API older than version 1.5. */
  you_confirmed?: boolean;
  they_confirmed?: boolean;
  revision: number;
  updated_on: string;
  expires_on: string;
  cash_usd: number;
  cash_from_you: boolean;
  give: TradeItem[];
  get: TradeItem[];
  give_usd: number;
  get_usd: number;
  give_today_usd: number;
  get_today_usd: number;
}

type Copies = EntryKey & { quantity: number };
export interface Offer {
  give: Copies[];
  get: Copies[];
  cash_usd: string;
  cash_from_you: boolean;
}

export async function getTrades(signal?: AbortSignal): Promise<Trade[]> {
  const response = await send("/api/trades", signal ? { signal } : {});
  return (await response.json()).trades;
}

/** A new offer to a friend, or a change of the one the player is looking at. */
export async function sendOffer(to: string | Trade, offer: Offer): Promise<Trade> {
  const copies = (side: Copies[]) => side.map((i) => ({ ...entryKey(i), quantity: i.quantity }));
  const body = { ...offer, give: copies(offer.give), get: copies(offer.get) };
  const response =
    typeof to === "string"
      ? await post("/api/trades", { ...body, username: to })
      : await post(`/api/trades/${to.id}/change`, { ...body, revision: to.revision });
  return response.json();
}

export async function acceptTrade(trade: Trade): Promise<Trade> {
  return (await post(`/api/trades/${trade.id}/accept`, { revision: trade.revision })).json();
}

/** Says that the two have met and traded. Once both have, the cards change collections. */
export async function confirmTrade(trade: Trade): Promise<Trade> {
  return (await post(`/api/trades/${trade.id}/confirm`, { revision: trade.revision })).json();
}

/** Declines their offer, takes back the player's own, or calls off an agreed trade. */
export async function endTrade(trade: Trade): Promise<Trade> {
  return (await post(`/api/trades/${trade.id}/end`, {})).json();
}

/** The first one, or a change. */
export async function setUsername(username: string): Promise<Username> {
  return (await post("/api/me/username", { username })).json();
}

export async function deleteAccount(): Promise<void> {
  await send("/api/me?confirm=delete-my-account", { method: "DELETE" });
}
