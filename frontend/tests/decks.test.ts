import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeckCard, DeckReport } from "@/lib/api";
import {
  coverOf,
  DECK_FORMATS,
  deckPrice,
  deckTitle,
  deleteDeck,
  flaggedCards,
  groupDeck,
  listProblem,
  listWith,
  parseDecks,
  recordAnswer,
  recordCheck,
  saveDeck,
  storedDecks,
} from "@/lib/decks";

const card = (name: string, type_line: string, change: Partial<DeckCard> = {}, cmc = 1): DeckCard => ({
  quantity: 1,
  section: "main",
  name,
  oracle_id: name,
  card: {
    oracle_id: name, name, type_line, oracle_text: "", mana_cost: null, legalities: {},
    price_usd: 2, images: [`${name}.jpg`], scryfall_uri: null, cmc,
  },
  ...change,
});
const report = (cards: DeckCard[], change: Partial<DeckReport> = {}): DeckReport => ({
  format: "modern", valid: true, cards, issues: [], parse_errors: [],
  stats: { cards: 60, lands: 0, nonland_cards: 60, average_mana_value: 1, curve: {}, color_identity: [] },
  ...change,
});

let stored: Map<string, string>;
let full: boolean;
beforeEach(() => {
  stored = new Map();
  full = false;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error("full");
      stored.set(key, value);
    },
  });
});
const [A, B] = ["a", "b"].map((c) => `${c.repeat(8)}-0000-4000-8000-000000000000`) as [string, string];
const deck = (id: string, text = "1 Opt") => ({ id, name: "", format: "modern", text });
const decks = () => parseDecks(storedDecks()).decks;

describe("saved decks", () => {
  it("come back as they were, last touched first", () => {
    saveDeck(deck(A));
    saveDeck({ ...deck(B), name: "Second" });
    expect(decks().map((d) => d.id)).toEqual([B, A]);
    saveDeck(deck(A, "2 Opt"));
    expect(decks().map((d) => [d.id, d.text])).toEqual([[A, "2 Opt"], [B, "1 Opt"]]);
    deleteDeck(A);
    expect(decks().map((d) => d.name)).toEqual(["Second"]);
  });
  it("remember a check by oracle_id, until the list or format changes", () => {
    saveDeck(deck(A));
    recordCheck(A, "1 Opt", report([card("Opt", "Instant")]));
    expect(decks()[0]!.checked).toEqual({
      valid: true, count: 60, cards: [{ oracle_id: "Opt", section: "main", quantity: 1 }],
    });
    saveDeck({ ...deck(A), name: "Renamed" });
    expect(decks()[0]!.checked).not.toBeNull();
    saveDeck({ ...deck(A), format: "legacy" });
    expect(decks()[0]!.checked).toBeNull();
    expect(deckTitle(decks()[0]!)).toBe("Opt");
  });
  it("ignore a check of a list that has since changed, or a deck since deleted", () => {
    saveDeck(deck(A, "2 Opt"));
    recordCheck(A, "1 Opt", report([]));
    recordCheck(B, "1 Opt", report([]));
    expect(decks().map((d) => [d.id, d.checked])).toEqual([[A, null]]);
  });
  it("say so when the browser will not store them", () => {
    full = true;
    expect(saveDeck(deck(A))).toBe(false);
  });
  it.each(["{", "null", "[]", '{"version":2,"decks":[]}', '{"version":1,"decks":[{"id":"x"}]}'])(
    "never overwrite what cannot be read: %s",
    (raw) => {
      stored.set("deckwright_decks", raw);
      expect(decks()).toEqual([]);
      saveDeck(deck(A));
      expect(stored.get("deckwright_decks_unreadable")).toBe(raw);
      expect(decks()).toHaveLength(1);
    },
  );
});

describe("Claude's answers", () => {
  const review = { model: "m", audit: {} as never, dropped_card_names: [] };
  const upgrades = { model: "m" } as never;
  const list = { text: "1 Opt", format: "modern" };
  it("outlive edits, since they were paid for, and gather while the list is the same", () => {
    saveDeck(deck(A));
    recordAnswer(A, list, { review });
    saveDeck(deck(A, "2 Opt"));
    expect(decks()[0]!.answers).toEqual({ ...list, review });
    recordAnswer(A, list, { upgrades });
    expect(decks()[0]!.answers).toEqual({ ...list, review, upgrades });
  });
  it("never mix answers about two different lists", () => {
    saveDeck(deck(A));
    recordAnswer(A, list, { review });
    recordAnswer(A, { ...list, text: "2 Opt" }, { upgrades });
    expect(decks()[0]!.answers).toEqual({ text: "2 Opt", format: "modern", upgrades });
  });
  it("become a list: main deck changed, other sections untouched", () => {
    const change = (name: string, quantity: number) => ({ name, oracle_id: name, quantity, reason: "" });
    const cards = [
      card("Boss", "Creature", { section: "commander" }),
      card("Opt", "Instant", { quantity: 4 }),
      card("Shock", "Instant"),
      card("Shock", "Instant", { section: "sideboard", quantity: 2 }),
    ];
    expect(listWith(cards, [change("Opt", 1), change("Shock", 1)], [change("Fire // Ice", 2), change("Opt", 1)]))
      .toBe("Commander\n1 Boss\n\nDeck\n4 Opt\n2 Fire // Ice\n\nSideboard\n2 Shock");
  });
});

describe("a decklist", () => {
  it("is refused with a reason before it is sent", () => {
    expect(listProblem(" \n ")).toContain("Paste a decklist");
    expect(listProblem("1 Opt\n".repeat(250))).toBeNull();
    expect(listProblem("1 Opt\n".repeat(251))).toContain("251 lines");
    expect(listProblem("x".repeat(20_001))).toContain("too long");
  });
  it("is offered only formats that can be checked", () => {
    expect(Object.keys(DECK_FORMATS)).toHaveLength(17 - 1);
    expect(DECK_FORMATS).not.toHaveProperty("oathbreaker");
  });
});

describe("a deck laid out", () => {
  const cards = [
    card("Forest Dryad", "Land Creature \u2014 Forest Dryad", {}, 0),
    card("Big Golem", "Artifact Creature \u2014 Golem", { quantity: 2 }, 5),
    card("Elf", "Creature \u2014 Elf"),
    card("Spell Land", "Instant // Land"),
    card("Boss", "Legendary Creature", { section: "commander" }),
    card("Spare", "Instant", { section: "sideboard", quantity: 3 }),
  ];
  it("groups by type, cheapest first, and counts copies", () => {
    expect(groupDeck(cards).map((g) => [g.title, g.count, g.cards.map((c) => c.name)])).toEqual([
      ["Commander", 1, ["Boss"]],
      ["Creatures", 3, ["Elf", "Big Golem"]],
      ["Instants", 1, ["Spell Land"]],
      ["Lands", 1, ["Forest Dryad"]],
      ["Sideboard", 3, ["Spare"]],
    ]);
  });
  it("is shown by its commander, or its first card that is not a land", () => {
    expect(coverOf(cards)?.name).toBe("Boss");
    expect(coverOf(cards.slice(0, 2))?.name).toBe("Big Golem");
    expect(coverOf([])).toBeNull();
  });
  it("adds up every copy, and never counts a missing price as free", () => {
    const unpriced = card("Lotus", "Artifact", { quantity: 2 });
    unpriced.card.price_usd = null;
    expect(deckPrice([...cards, unpriced])).toEqual({ usd: 18, unpriced: 2 });
  });
  it("labels the cards that break a rule", () => {
    const issue = (code: string, card_name: string | null) => ({ code, card_name, message: "", warning: false });
    const flags = flaggedCards([issue("deck_size", null), issue("banned", "Elf"), issue("too_many_copies", "Elf"), issue("unknown_card", "Efl")]);
    expect([...flags]).toEqual([["Elf", "Banned"]]);
  });
});
