import type { DeckCard, DeckChange, DeckReport, Review, Section, Upgrades } from "./api";
import { FORMATS } from "./card_search";

/** The formats whose rules the API can check, in the order players look for them. */
const CHECKED = new Set(
  ["commander", "standard", "pioneer", "modern", "legacy", "vintage", "pauper", "brawl",
    "standardbrawl", "historic", "timeless", "alchemy", "duel", "premodern", "oldschool", "penny"],
);
export const DECK_FORMATS: Record<string, string> = Object.fromEntries(
  Object.entries(FORMATS).filter(([key]) => CHECKED.has(key)),
);

// The API's own limits, checked here first so the message can say which one.
const MAX_LINES = 250;
const MAX_CHARACTERS = 20_000;

/** Why this list cannot be checked yet, or null if it can. */
export function listProblem(text: string): string | null {
  if (!text.trim()) return "Paste a decklist first, one card per line.";
  const lines = text.trimEnd().split("\n").length;
  if (lines > MAX_LINES) return `That list has ${lines} lines; the most is ${MAX_LINES}.`;
  if (text.trimEnd().length > MAX_CHARACTERS) return "That list is too long to be a deck.";
  return null;
}

export interface Answers {
  text: string;
  format: string;
  review?: Review;
  upgrades?: Upgrades;
}

export interface SavedDeck {
  id: string;
  name: string;
  format: string;
  text: string; // as typed, so a list with mistakes in it is kept too
  updated_at: string;
  /** What the last check found; null once the list has changed since. */
  checked: {
    valid: boolean;
    count: number;
    /** By oracle_id, never by name, so the deck can move to an account later. */
    cards: { oracle_id: string; section: Section; quantity: number }[];
  } | null;
  /** What Claude said, and about exactly which list. The player paid for it, so it is kept. */
  answers?: Answers;
  /** The card that stands for the deck in the list of decks. */
  cover: { name: string; image: string | null } | null;
}

export const deckTitle = (deck: Pick<SavedDeck, "name" | "cover">) =>
  deck.name.trim() || deck.cover?.name || "Untitled deck";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isDeckId = (id: string | null): id is string => id !== null && UUID.test(id);

function isDeck(value: unknown): value is SavedDeck {
  const deck = value as SavedDeck | null;
  return (
    typeof deck === "object" &&
    deck !== null &&
    isDeckId(deck.id) &&
    typeof deck.name === "string" &&
    typeof deck.text === "string" &&
    typeof deck.updated_at === "string" &&
    deck.format in DECK_FORMATS &&
    (deck.checked === null || Array.isArray(deck.checked?.cards)) &&
    (deck.answers === undefined || typeof deck.answers?.text === "string") &&
    (deck.cover === null || typeof deck.cover?.name === "string")
  );
}

/** Reads what was stored. `whole` is false if any of it could not be understood. */
export function parseDecks(raw: string): { decks: SavedDeck[]; whole: boolean } {
  if (!raw) return { decks: [], whole: true };
  try {
    const stored = JSON.parse(raw) as { version?: unknown; decks?: unknown } | null;
    if (stored?.version !== 1 || !Array.isArray(stored.decks)) return { decks: [], whole: false };
    const decks = stored.decks.filter(isDeck);
    return { decks, whole: decks.length === stored.decks.length };
  } catch {
    return { decks: [], whole: false };
  }
}

const KEY = "deckwright_decks";
const listeners = new Set<() => void>();

export function subscribeToDecks(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener); // another tab saved something
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function storedDecks(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return ""; // the browser refuses storage altogether
  }
}

/** Changes the stored decks. False if the browser would not store them. */
function change(edit: (decks: SavedDeck[]) => SavedDeck[]): boolean {
  try {
    const raw = storedDecks();
    const { decks, whole } = parseDecks(raw);
    // Never overwrite what we could not read (say, from a newer version of the site).
    if (!whole) localStorage.setItem(`${KEY}_unreadable`, raw);
    localStorage.setItem(KEY, JSON.stringify({ version: 1, decks: edit(decks) }));
  } catch {
    return false;
  }
  listeners.forEach((listener) => listener());
  return true;
}

/** Saves what the player typed, newest deck first. A changed list counts as unchecked. */
export function saveDeck(draft: Pick<SavedDeck, "id" | "name" | "format" | "text">): boolean {
  return change((decks) => {
    const old = decks.find((d) => d.id === draft.id);
    const same = old?.text === draft.text && old.format === draft.format;
    const deck: SavedDeck = {
      ...draft,
      updated_at: new Date().toISOString(),
      checked: same ? old.checked : null,
      cover: old?.cover ?? null,
      ...(old?.answers && { answers: old.answers }),
    };
    return [deck, ...decks.filter((d) => d.id !== draft.id)];
  });
}

/** Records a check, unless the deck was changed or deleted while it ran. */
export function recordCheck(id: string, text: string, report: DeckReport): void {
  change((decks) =>
    decks.map((d) =>
      d.id === id && d.text === text && d.format === report.format
        ? {
            ...d,
            checked: {
              valid: report.valid,
              count: report.stats.cards,
              cards: report.cards.map(({ oracle_id, section, quantity }) => ({
                oracle_id,
                section,
                quantity,
              })),
            },
            cover: coverOf(report.cards),
          }
        : d,
    ),
  );
}

/** Keeps an answer with its deck, beside the other one if that was about the same list. */
export function recordAnswer(
  id: string,
  list: Pick<Answers, "text" | "format">,
  answer: Pick<Answers, "review" | "upgrades">,
): void {
  change((decks) =>
    decks.map((d) => {
      if (d.id !== id) return d;
      const same = d.answers?.text === list.text && d.answers.format === list.format;
      return { ...d, answers: { ...(same ? d.answers : null), ...list, ...answer } };
    }),
  );
}

/** The deck as a list, with changes made to its main deck. */
export function listWith(cards: DeckCard[], cut: DeckChange[], add: DeckChange[]): string {
  const main = new Map<string, { name: string; quantity: number }>();
  const put = (c: { oracle_id: string; name: string }, by: number) =>
    main.set(c.oracle_id, { name: c.name, quantity: (main.get(c.oracle_id)?.quantity ?? 0) + by });
  const inSection = (section: Section) => cards.filter((c) => c.section === section);
  inSection("main").forEach((c) => put(c, c.quantity));
  cut.forEach((c) => put(c, -c.quantity));
  add.forEach((c) => put(c, c.quantity));
  const block = (title: string, rows: { name: string; quantity: number }[]) => {
    const lines = rows.filter((c) => c.quantity > 0).map((c) => `${c.quantity} ${c.name}`);
    return lines.length ? [[title, ...lines].join("\n")] : [];
  };
  return [
    ...block("Commander", inSection("commander")),
    ...block("Companion", inSection("companion")),
    ...block("Deck", [...main.values()]),
    ...block("Sideboard", inSection("sideboard")),
  ].join("\n\n");
}

export const deleteDeck = (id: string) => change((decks) => decks.filter((d) => d.id !== id));

const frontType = (c: DeckCard) => c.card.type_line.split(" // ")[0]!;
const isLand = (c: DeckCard) => /\bLand\b/.test(frontType(c));

/** The commander, or the first card that is not a land. */
export function coverOf(cards: DeckCard[]): SavedDeck["cover"] {
  const card =
    cards.find((c) => c.section === "commander") ?? cards.find((c) => !isLand(c)) ?? cards[0];
  return card ? { name: card.name, image: card.card.images[0] ?? null } : null;
}

const TYPES: [string, RegExp][] = [
  ["Creatures", /\bCreature\b/],
  ["Planeswalkers", /\bPlaneswalker\b/],
  ["Battles", /\bBattle\b/],
  ["Instants", /\bInstant\b/],
  ["Sorceries", /\bSorcery\b/],
  ["Artifacts", /\bArtifact\b/],
  ["Enchantments", /\bEnchantment\b/],
];
const SECTIONS: Partial<Record<Section, string>> = {
  commander: "Commander",
  companion: "Companion",
  sideboard: "Sideboard",
};

function groupOf(c: DeckCard): string {
  // A land first, whatever else it is: that is how the API counts lands too.
  if (SECTIONS[c.section]) return SECTIONS[c.section]!;
  if (isLand(c)) return "Lands";
  return TYPES.find(([, type]) => type.test(frontType(c)))?.[0] ?? "Other cards";
}

export interface Group {
  title: string;
  count: number;
  cards: DeckCard[];
}

/** The deck as players lay it out: by card type, cheapest first, sideboard last. */
export function groupDeck(cards: DeckCard[]): Group[] {
  const titles = ["Commander", "Companion", ...TYPES.map(([t]) => t), "Other cards", "Lands", "Sideboard"];
  return titles.flatMap((title) => {
    const group = cards
      .filter((c) => groupOf(c) === title)
      .sort((a, b) => a.card.cmc - b.card.cmc || a.name.localeCompare(b.name));
    return group.length
      ? [{ title, cards: group, count: group.reduce((n, c) => n + c.quantity, 0) }]
      : [];
  });
}

/** What every copy costs at today's cheapest printing, and how many copies have no price. */
export function deckPrice(cards: DeckCard[]): { usd: number; unpriced: number } {
  let usd = 0;
  let unpriced = 0;
  for (const { card, quantity } of cards)
    if (card.price_usd === null) unpriced += quantity;
    else usd += card.price_usd * quantity;
  return { usd, unpriced };
}

const FLAGS: Record<string, string> = {
  banned: "Banned",
  not_legal: "Not legal",
  restricted: "Too many",
  too_many_copies: "Too many",
  color_identity: "Wrong colors",
  commander_not_eligible: "Not a commander",
  meld_result: "Not playable",
};

/** A short label for each card that breaks a rule, by card name. */
export function flaggedCards(issues: DeckReport["issues"]): Map<string, string> {
  const flags = new Map<string, string>();
  for (const { card_name: name, code } of issues)
    if (name && FLAGS[code] && !flags.has(name)) flags.set(name, FLAGS[code]);
  return flags;
}
