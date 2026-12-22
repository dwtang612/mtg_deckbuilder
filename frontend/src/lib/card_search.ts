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

/** What a click on a column's name does: sort by it, then flip on the next click. */
export const nextSort = ([up, down]: readonly [string, string], current: string) =>
  current === up ? down : up;

export const COLORS: Record<string, string> = {
  W: "White", U: "Blue", B: "Black", R: "Red", G: "Green", C: "Colorless",
};
export const MANA_VALUES = Array.from({ length: 11 }, (_, n) => String(n));
export const PAGE_SIZE = 60;

/** A search as typed. Every value is text and "" means "any", so it fits form fields. */
export interface Search {
  q: string;
  text: string;
  type: string;
  format: string;
  colors: string; // letters in WUBRG order, or "C" alone for colorless
  mana: string;
  price: string;
  rarity: string;
  sort: string;
  view: "cards" | "printings";
  page: number; // from 1
}

export const EMPTY: Search = {
  q: "", text: "", type: "", format: "", colors: "", mana: "", price: "", rarity: "",
  sort: "popular", view: "cards", page: 1,
};

export const toggleColor = (colors: string, color: string): string => {
  if (color === "C") return colors === "C" ? "" : "C";
  const next = colors.includes(color) ? colors.replace(color, "") : colors + color;
  return [..."WUBRG"].filter((c) => next.includes(c)).join("");
};

/** Reads the page's address. Anything it does not recognize is dropped, never sent on. */
export function readSearch(params: URLSearchParams): Search {
  const words = (key: string, max: number) => (params.get(key) ?? "").slice(0, max);
  const oneOf = (key: string, allowed: string[]) => {
    const value = params.get(key) ?? "";
    return allowed.includes(value) ? value : "";
  };
  const colors = params.get("colors") ?? "";
  const page = Number(params.get("page"));
  const view = params.get("view") === "printings" ? "printings" : "cards";
  return {
    q: words("q", 100),
    text: words("text", 100),
    type: words("type", 50),
    format: oneOf("format", Object.keys(FORMATS)),
    colors: colors === "C" ? "C" : [..."WUBRG"].filter((c) => colors.includes(c)).join(""),
    mana: oneOf("mana", MANA_VALUES),
    price: parsePrice(params.get("price") ?? "") ?? "",
    rarity: oneOf("rarity", RARITIES),
    sort: oneOf("sort", Object.keys(sortsFor(view))) || EMPTY.sort,
    view,
    page: Number.isInteger(page) && page >= 1 && page <= 5000 ? page : 1,
  };
}

/** The address for a search: only what differs from an empty one. */
export function writeSearch(search: Search): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(EMPTY) as (keyof Search)[]) {
    const value = String(search[key]).trim();
    if (value && value !== String(EMPTY[key])) params.set(key, value);
  }
  return params.toString();
}

/** The same search in the API's terms. */
export function apiQuery(search: Search): string {
  const params = new URLSearchParams({
    sort: search.sort,
    limit: String(PAGE_SIZE),
    offset: String((search.page - 1) * PAGE_SIZE),
  });
  const set = (key: string, value: string | null) => value && params.set(key, value);
  set("q", search.q.trim());
  set("text", search.text.trim());
  set("type", search.type.trim());
  set("format", search.format);
  set("max_cmc", search.mana);
  set("max_price", parsePrice(search.price));
  set("rarity", search.rarity);
  // An empty identity is a real filter: only cards with no color fit it.
  if (search.colors) params.set("identity", search.colors === "C" ? "" : search.colors);
  return params.toString();
}

/** How many filters are on, not counting the name, the order or the view. */
export const activeFilters = (s: Search) =>
  [s.text, s.type, s.format, s.colors, s.mana, s.price, s.rarity].filter((v) => v.trim()).length;

const FINISH_ORDER = ["nonfoil", "foil", "etched"] as const;
const FINISH_PRICE = { nonfoil: "usd", foil: "usd_foil", etched: "usd_etched" } as const;

export const finishesOf = (printing: { finishes: string[] }) =>
  FINISH_ORDER.filter((f) => printing.finishes.includes(f));

export const priceOf = (
  printing: { prices: Record<"usd" | "usd_foil" | "usd_etched", number | null> },
  finish: keyof typeof FINISH_PRICE,
) => printing.prices[FINISH_PRICE[finish]];
