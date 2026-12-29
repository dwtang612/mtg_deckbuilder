import { parsePrice } from "./format";

/** Every format the API knows, in the order players look for them. */
export const FORMATS: Record<string, string> = {
  commander: "Commander", standard: "Standard", pioneer: "Pioneer", modern: "Modern",
  legacy: "Legacy", vintage: "Vintage", pauper: "Pauper", brawl: "Brawl",
  standardbrawl: "Standard Brawl", competitivebrawl: "Competitive Brawl", historic: "Historic",
  timeless: "Timeless", alchemy: "Alchemy", duel: "Duel Commander", oathbreaker: "Oathbreaker",
  paupercommander: "Pauper Commander", predh: "PreDH", premodern: "Premodern",
  oldschool: "Old School", penny: "Penny Dreadful", gladiator: "Gladiator", future: "Future",
  tlr: "Tales of Middle-earth",
};
export const RARITIES = ["common", "uncommon", "rare", "mythic", "special"];
/** The types most players look for. Any other words can be typed. */
export const TYPES = [
  "Creature", "Legendary Creature", "Instant", "Sorcery", "Artifact", "Enchantment", "Planeswalker",
  "Land", "Battle",
];
export const OWNED: Record<string, string> = { yes: "You own", no: "Not owned" };
const CARD_SORTS: Record<string, string> = {
  popular: "Most played",
  name: "Name, A to Z",
  name_desc: "Name, Z to A",
  price_asc: "Price, low to high",
  price_desc: "Price, high to low",
  cmc_asc: "Mana value, low to high",
  cmc_desc: "Mana value, high to low",
};
const PRINTING_SORTS: Record<string, string> = {
  ...CARD_SORTS,
  newest: "Newest first",
  type_asc: "Type, A to Z",
  type_desc: "Type, Z to A",
  rarity_asc: "Rarity, common first",
  rarity_desc: "Rarity, rarest first",
  set_asc: "Set, A to Z",
  set_desc: "Set, Z to A",
  code_asc: "Set code, A to Z",
  code_desc: "Set code, Z to A",
};
export const sortsFor = (view: Search["view"]) =>
  view === "printings" ? PRINTING_SORTS : CARD_SORTS;

/** The columns of the printings list, each with its two orders: up, then down. */
export const COLUMN_SORTS = {
  card: ["name", "name_desc"],
  type: ["type_asc", "type_desc"],
  rarity: ["rarity_asc", "rarity_desc"],
  price: ["price_asc", "price_desc"],
  set: ["set_asc", "set_desc"],
  code: ["code_asc", "code_desc"],
} as const;

export const COLORS: Record<string, string> = {
  W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colorless",
};
export const MANA_VALUES = Array.from({ length: 11 }, (_, n) => String(n));
export const PAGE_SIZE = 60;

/** What describes a card, as typed. Every value is text and "" means "any", so it fits form fields. */
export interface Filters {
  text: string;
  type: string;
  format: string;
  colors: string; // letters in WUBRGC order; "C" is colorless
  some: string; // "1": of several colors, a card may have only some
  manaFrom: string;
  mana: string; // at most
  priceFrom: string;
  price: string; // at most
  rarity: string;
}
export const NO_FILTERS: Filters = {
  text: "", type: "", format: "", colors: "", some: "", manaFrom: "", mana: "", priceFrom: "",
  price: "", rarity: "",
};

export interface Search extends Filters {
  q: string;
  set: string; // one set, by its code or name, or several by part of a name
  owned: string; // "yes" or "no", for a signed-in player
  sort: string;
  /** "rows" are the same cards as "cards", in the slim rows of a phone. */
  view: "cards" | "rows" | "printings";
  page: number; // from 1
}

export const EMPTY: Search = {
  q: "", set: "", owned: "", ...NO_FILTERS, sort: "popular", view: "cards", page: 1,
};

const inOrder = (colors: string) => Object.keys(COLORS).filter((c) => colors.includes(c)).join("");
export const toggleColor = (colors: string, color: string): string => {
  const next = colors.includes(color) ? colors.replace(color, "") : colors + color;
  return inOrder(next);
};

/** Whether there is a choice between all of the colors and some: colorless is not one of them. */
export const severalColors = (colors: string) => colors.replace("C", "").length > 1;

/** Reads one part of an address: text cut to a length, or one of the values allowed, else "". */
export const readWords = (params: URLSearchParams, key: string, max: number) =>
  (params.get(key) ?? "").slice(0, max);
export const readOneOf = (params: URLSearchParams, key: string, allowed: string[]) => {
  const value = params.get(key) ?? "";
  return allowed.includes(value) ? value : "";
};
export function readPage(params: URLSearchParams): number {
  const page = Number(params.get("page"));
  return Number.isInteger(page) && page >= 1 && page <= 5000 ? page : 1;
}

/** Reads the filters in an address. Anything not recognized is dropped, never sent on. */
export function readFilters(params: URLSearchParams): Filters {
  const words = (key: string, max: number) => readWords(params, key, max);
  const oneOf = (key: string, allowed: string[]) => readOneOf(params, key, allowed);
  return {
    text: words("text", 100),
    type: words("type", 50),
    format: oneOf("format", Object.keys(FORMATS)),
    colors: inOrder(params.get("colors") ?? ""),
    some: oneOf("some", ["1"]),
    manaFrom: oneOf("manaFrom", MANA_VALUES),
    mana: oneOf("mana", MANA_VALUES),
    priceFrom: parsePrice(params.get("priceFrom") ?? "") ?? "",
    price: parsePrice(params.get("price") ?? "") ?? "",
    rarity: oneOf("rarity", RARITIES),
  };
}

const VIEWS = ["cards", "rows", "printings"] as const;

/** Reads the page's address. `usual` is the view the player last chose, for an address without one. */
export function readSearch(params: URLSearchParams, usual: string | null = null): Search {
  const asked = params.get("view") ?? (usual === "rows" ? usual : null);
  const view = VIEWS.find((v) => v === asked) ?? "cards";
  return {
    q: readWords(params, "q", 100),
    set: readWords(params, "set", 100),
    owned: readOneOf(params, "owned", Object.keys(OWNED)),
    ...readFilters(params),
    sort: readOneOf(params, "sort", Object.keys(sortsFor(view))) || EMPTY.sort,
    view,
    page: readPage(params),
  };
}

/** The address for a search: only what differs from an empty one. */
export const writeSearch = (search: Search): string => writeDifferent(search, EMPTY).toString();

export function writeDifferent<T extends object>(search: T, empty: T): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of Object.keys(empty) as (keyof T & string)[]) {
    const value = String(search[key]).trim();
    if (value && value !== String(empty[key])) params.set(key, value);
  }
  return params;
}

/** The same search in the API's terms. */
export function apiQuery(search: Search): string {
  const params = new URLSearchParams({
    sort: search.sort,
    limit: String(PAGE_SIZE),
    offset: String((search.page - 1) * PAGE_SIZE),
  });
  if (search.q.trim()) params.set("q", search.q.trim());
  if (search.set.trim()) params.set("set", search.set.trim());
  if (search.owned) params.set("owned", String(search.owned === "yes"));
  addFilters(params, search);
  return params.toString();
}

/** Adds the filters that are on, in the API's terms. */
export function addFilters(params: URLSearchParams, filters: Filters): void {
  const set = (key: string, value: string | null) => value && params.set(key, value);
  set("text", filters.text.trim());
  set("type", filters.type.trim());
  set("format", filters.format);
  set("min_cmc", filters.manaFrom);
  set("max_cmc", filters.mana);
  set("min_price", parsePrice(filters.priceFrom));
  set("max_price", parsePrice(filters.price));
  set("rarity", filters.rarity);
  set("identity", filters.colors);
  if (severalColors(filters.colors) && !filters.some) params.set("identity_all", "true");
}

/** How many of these filters are on, with a page's own beside them. */
export const activeFilters = (s: Filters, ...own: string[]) =>
  [s.text, s.type, s.format, s.colors, s.manaFrom || s.mana, s.priceFrom || s.price, s.rarity, ...own]
    .filter((v) => v.trim()).length;

/** What the button that undoes all of it says. */
export const clearLabel = (filters: number) =>
  filters === 0 ? "Clear search" : `Clear ${filters === 1 ? "filter" : `${filters} filters`}`;

/** Whether a range is the wrong way round, so nothing can be in it. */
export const isBackwards = (from: string | null, to: string | null) =>
  Boolean(from && to && Number(from) > Number(to));

const FINISH_ORDER = ["nonfoil", "foil", "etched"] as const;
const FINISH_PRICE = { nonfoil: "usd", foil: "usd_foil", etched: "usd_etched" } as const;

export const finishesOf = (printing: { finishes: string[] }) =>
  FINISH_ORDER.filter((f) => printing.finishes.includes(f));

export const priceOf = (
  printing: { prices: Record<"usd" | "usd_foil" | "usd_etched", number | null> },
  finish: keyof typeof FINISH_PRICE,
) => printing.prices[FINISH_PRICE[finish]];
