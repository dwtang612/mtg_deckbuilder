// Stand-ins for the API and Supabase, kept in memory for one test. They answer inside the
// browser, so nothing leaves the machine and no account or secret is needed. Their answers use
// the site's own types: if those change, this file stops compiling until it matches.
import { createHash } from "node:crypto";
import {
  test as base,
  expect as playwrightExpect,
  type Locator,
  type Page,
  type Request,
  type Route,
} from "@playwright/test";
import type {
  Card,
  CollectionPage,
  DashboardData,
  DayValue,
  DeckCard,
  DeckReport,
  Entry,
  Finish,
  FriendCollection,
  FriendLists,
  ImportReport,
  LegalityChange,
  Movers,
  NewCopies,
  Printing,
  PrintingRow,
  SetRelease,
  SharedEntry,
  Totals,
  Trade,
  TradeItem,
  Username,
} from "@/lib/api";
import { awaitsYou } from "@/lib/trades";
import { API, AUTH, SITE } from "./addresses";

export const ANTHROPIC_KEY = "sk-ant-made-up-key-for-browser-tests";
/** When every test takes place, whatever the day it is run. */
export const NOW = new Date("2026-12-23T12:00:00Z");

/** `npm run test:browser:slow`: a processor six times slower, and answers that arrive late and out
 *  of step. A test that only passes on a quick machine fails here first. */
const SLOW = process.env.SLOW_MACHINE === "1";

/** The one password the stand-in list of leaked passwords holds. */
export const LEAKED_PASSWORD = "password123";
const PLAYER_ID = "20000000-0000-4000-8000-000000000001";
export const PLAYER = { email: "player@example.test", password: "made up password", username: "Card_Shark7" };

const image = (name: string) => `https://cards.scryfall.io/normal/front/${name}.jpg`;
const card = (n: number, name: string, change: Partial<Card>): Card => ({
  oracle_id: `00000000-0000-4000-8000-00000000000${n}`,
  name,
  type_line: "Artifact",
  oracle_text: "",
  mana_cost: null,
  legalities: { commander: "legal", modern: "not_legal", vintage: "restricted" },
  price_usd: null,
  images: [image(`card_${n}`)],
  scryfall_uri: null,
  ...change,
});

export const CARDS = [
  card(1, "Test Ring", { mana_cost: "{1}", oracle_text: "{T}: Add {C}{C}.", price_usd: 1.5 }),
  card(2, "Test Bolt", {
    type_line: "Instant",
    mana_cost: "{R}",
    oracle_text: "Test Bolt deals 3 damage to any target.",
    price_usd: 0.7,
  }),
  card(3, "Day Side // Night Side", {
    type_line: "Creature // Creature",
    images: [image("day"), image("night")],
  }),
];

const printing = (n: number, code: string, change: Partial<Printing>): Printing => ({
  scryfall_id: `10000000-0000-4000-8000-00000000000${n}`,
  code,
  set_name: "Test Set",
  lang: "en",
  released_at: "2026-01-02",
  rarity: "uncommon",
  finishes: ["nonfoil"],
  prices: { usd: 1.5, usd_foil: null, usd_etched: null },
  images: [image(`printing_${n}`)],
  ...change,
});

const PRINTINGS: Record<string, Printing[]> = {
  [CARDS[0]!.oracle_id]: [
    printing(1, "NEW 12", { images: CARDS[0]!.images }),
    printing(2, "OLD 7", {
      finishes: ["foil", "nonfoil"],
      prices: { usd: 2, usd_foil: 9.5, usd_etched: null },
    }),
  ],
  [CARDS[1]!.oracle_id]: [printing(3, "NEW 34", { prices: { usd: 0.7, usd_foil: null, usd_etched: null } })],
  [CARDS[2]!.oracle_id]: [printing(4, "NEW 56", { images: CARDS[2]!.images })],
};

const inSet = (p: Pick<Printing, "code" | "set_name">, query: URLSearchParams) =>
  !query.get("set") ||
  [p.code, p.code.split(" ")[0]].includes(query.get("set")!.toUpperCase()) ||
  p.set_name.toLowerCase().includes(query.get("set")!.toLowerCase());

/** A printing as the lists show it. */
export const rowOf = (cardIndex: number, printingIndex: number): PrintingRow => {
  const card = CARDS[cardIndex]!;
  const p = PRINTINGS[card.oracle_id]![printingIndex]!;
  const [set_code = "", collector_number = ""] = p.code.split(" ");
  return { ...card, ...p, price_usd: p.prices.usd, set_code, collector_number };
};

const PACK_CARD = 0.4; // what the API counts for a copy without a price of its own
const PRICE = { nonfoil: "usd", foil: "usd_foil", etched: "usd_etched" } as const;
const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

const AUDIT = {
  summary: "A small deck with one good ring.",
  game_plan: "Cast the ring, then the bolts.",
  strengths: ["Fast mana."],
  weaknesses: ["Runs out of cards."],
  roles: [{ role: "ramp", cards: ["Test Ring"] }, { role: "tutor", cards: [] }],
  upgrade_priorities: ["Add card draw."],
};
const REVIEW = { model: "test-model", audit: AUDIT, dropped_card_names: ["Imagined Card"] };
const change = (n: number, quantity: number, reason: string) => ({
  name: CARDS[n]!.name, oracle_id: CARDS[n]!.oracle_id, quantity, reason,
});
const UPGRADES = {
  model: "test-model",
  reason: "More rings, fewer bolts.",
  add: [{ ...change(2, 1, "It has two sides."), price_usd: 0.25, card: CARDS[2]! }],
  cut: [change(1, 1, "One bolt too many.")],
  dropped: [{ kind: "add", name: "Imagined Card", reason: "No such card." }],
  resulting_deck: { valid: true, issues: [] },
  audit: { model: "test-model", ...AUDIT },
};

/** The one rule here: every line is a card we know. The real rules have the API's own tests. */
function checkDeck(decklist: string, format: string): DeckReport {
  let section: DeckCard["section"] = "main";
  const cards: DeckCard[] = [];
  const issues: DeckReport["issues"] = [];
  for (const line of decklist.split("\n").filter(Boolean)) {
    const [, quantity, name] = /^(\d+) (.+)$/.exec(line) ?? [];
    const found = CARDS.find((c) => c.name === name);
    if (line === "Commander") section = "commander";
    else if (line === "Deck") section = "main";
    else if (!found)
      issues.push({ code: "unknown_card", message: `No card named '${name}'.`, card_name: name ?? null, warning: false });
    else {
      cards.push({ quantity: Number(quantity), section, name: found.name, oracle_id: found.oracle_id, card: { ...found, cmc: 1 } });
      if (found.legalities[format] === "not_legal")
        issues.push({ code: "not_legal", message: `${name} is not legal in ${format}.`, card_name: name!, warning: false });
    }
  }
  const count = cards.reduce((n, c) => n + c.quantity, 0);
  return {
    format, cards, issues, valid: issues.length === 0, parse_errors: [],
    stats: { cards: count, lands: 0, nonland_cards: count, average_mana_value: 1, curve: { "1": count }, color_identity: ["R"] },
  };
}

/** The API's rule: part of a name, or a set code with or without its number. */
const matches = (name: string, code: string, search: string | null) => {
  const q = (search ?? "").toLowerCase();
  return (
    name.toLowerCase().includes(q) || [code, code.split(" ")[0]!].some((c) => c.toLowerCase() === q)
  );
};

/** Every word, in any order, as the API reads them (quotes are its own to test). */
const holds = (value: string, words: string | null) =>
  (words ?? "").toLowerCase().split(/\s+/).every((word) => value.toLowerCase().includes(word));

const inPrice = (value: number | null, query: URLSearchParams) => {
  const [from, to] = [query.get("min_price"), query.get("max_price")];
  if (value === null) return from === null && to === null;
  return value >= Number(from ?? 0) && value <= Number(to ?? Infinity);
};

/** The names offered while typing. */
const named = (cards: { name: string; code?: string }[], query: URLSearchParams) => [
  ...new Set(cards.filter((c) => matches(c.name, c.code ?? "", query.get("q"))).map((c) => c.name)),
];
const EVERY_PRINTING = CARDS.flatMap((c) => PRINTINGS[c.oracle_id]!.map(({ code }) => ({ name: c.name, code })));

/** The same for the sets of owned cards. */
const offered = (owned: Entry[], query: URLSearchParams) =>
  named(query.get("of") === "sets" ? owned.map((e) => ({ name: e.set_name })) : owned, query);

/** Does what Vercel's script does with a visit: asks the site's filter, then sends the address. */
const COUNTER = `
  let filter = (event) => event;
  window.va = (kind, value) => {
    if (kind === "beforeSend") filter = value;
    if (kind !== "pageview") return;
    const event = filter({ type: "pageview", url: location.href });
    if (event) fetch("/_vercel/insights/view", { method: "POST", body: JSON.stringify({ o: event.url }) });
  };
  (window.vaq || []).forEach((call) => window.va(...call));
`;

/** Does what Turnstile's script does: opens a frame from Cloudflare (which the security policy must
 *  allow) and hands out tokens, a new one after each reset. */
const CHECK = `
  const boxes = {};
  // An error comes back every so often, as Turnstile keeps trying.
  const give = (id) => setTimeout(() => {
    if (!boxes[id]) return;
    if (!ERROR || ERRORS-- <= 0) return boxes[id].options.callback("human_" + crypto.randomUUID());
    boxes[id].options["error-callback"](ERROR);
    give(id);
  }, 50);
  window.turnstile = {
    render(box, options) {
      const id = "w" + Object.keys(boxes).length;
      const frame = document.createElement("iframe");
      frame.src = "https://challenges.cloudflare.com/frame";
      frame.hidden = true;
      box.append(frame);
      boxes[id] = { frame, options };
      give(id);
      return id;
    },
    reset: give,
    remove(id) { boxes[id].frame.remove(); delete boxes[id]; },
  };
`;

/** The color filter. Every stand-in card is red or colorless. */
const ofColors = (card: { mana_cost: string | null }, query: URLSearchParams) => {
  const [identity, all] = [query.get("identity"), query.get("identity_all") === "true"];
  if (identity === null) return true;
  if (!card.mana_cost?.includes("{R}")) return identity.includes("C");
  return identity.includes("R") && !(all && /[WUBG]/.test(identity));
};

export class StandIns {
  owned: Entry[] = [];
  /** What every friend owns. */
  friendCards: Entry[] = [];
  /** Every search the API was asked for. */
  searches: URLSearchParams[] = [];
  /** Requests a test did not plan for. Any entry fails the test. */
  unexpected: string[] = [];
  /** The addresses sent to Vercel to count visits. */
  visits: string[] = [];
  /** Every decklist the API was asked to check. */
  decklists: string[] = [];
  aiRequests: { path: string; key: string | undefined; body: Record<string, unknown> }[] = [];
  aiFailure: { status: number; detail: string } | null = null;
  apiIsDown = false;
  accountDeleted = false;
  username: string | null = PLAYER.username;
  usernameLockedUntil: string | null = null;
  friends: FriendLists = { friends: [], received: [], sent: [], blocked: [] };
  /** Whether the player's own is closed to friends. undefined: an API from before that existed. */
  collectionPrivate: boolean | undefined = false;
  /** As the player sees them. undefined: an API from before trades existed. */
  trades: Trade[] | undefined = [];
  /** Why the API would not make a swap, if it does not. */
  swapRefused = "";
  /** Every offer sent, and what it was in answer to. */
  offers: { path: string; body: Record<string, unknown> }[] = [];
  emailCode: string | null = null; // the one unused code in an email link
  linksUsed: string[] = [];
  /** Requests that passed the check, and what else to do with it. */
  humans: string[] = [];
  checkIsBlocked = false;
  checkRefuses = false;
  checkError: string | null = null;
  checkErrors = 1000; // how many times, before it passes
  passwordChanges = 0;
  leakListIsDown = false;
  picturesAreDown = false;
  private tokensUsed = new Set<string>();
  private signedIn = false;

  /** Copies of one version, as if added before the test began. */
  own(cardIndex: number, printingIndex: number, copies: Partial<NewCopies> = {}): Entry {
    const found = CARDS[cardIndex]!;
    const chosen = PRINTINGS[found.oracle_id]![printingIndex]!;
    return this.add({
      scryfall_id: chosen.scryfall_id,
      finish: "nonfoil",
      condition: "NM",
      language: "en",
      quantity: 1,
      paid_each: null,
      ...copies,
    });
  }

  /** What the daily sync recorded, and the price changes by period. */
  history: DayValue[] = [];
  dashboard: Partial<DashboardData> = {};
  movers: Partial<Record<string, Movers>> = {};

  /** The home page's timeline. */
  sets: SetRelease[] = [];

  /** Recent changes of what is legal. */
  bans: LegalityChange[] = [];

  /** Set to make every page of the collection this short. */
  pageSize: number | null = null;

  private add(copies: NewCopies): Entry {
    const found = CARDS.find((c) =>
      PRINTINGS[c.oracle_id]!.some((p) => p.scryfall_id === copies.scryfall_id),
    )!;
    const chosen = PRINTINGS[found.oracle_id]!.find((p) => p.scryfall_id === copies.scryfall_id)!;
    let entry = this.find(copies);
    if (!entry) {
      entry = {
        ...copies,
        oracle_id: found.oracle_id,
        name: found.name,
        code: chosen.code,
        set_name: chosen.set_name,
        quantity: 0,
        price_usd: chosen.prices[PRICE[copies.finish]],
        value_usd: null,
        paid_copies: 0,
        paid_usd: null,
        paid_each_usd: null,
        gain_usd: null,
        image: chosen.images[0]!,
        image_normal: chosen.images[0]!,
      };
      this.owned.push(entry);
    }
    entry.quantity += copies.quantity;
    if (copies.paid_each !== null) entry.paid_copies += copies.quantity;
    entry.paid_usd = (entry.paid_usd ?? 0) + Number(copies.paid_each ?? PACK_CARD) * copies.quantity;
    return this.reprice(entry);
  }

  private reprice(entry: Entry): Entry {
    const { price_usd: price, paid_usd: paid, quantity: copies } = entry;
    entry.value_usd = price === null ? null : price * copies;
    entry.paid_each_usd = paid === null ? null : paid / copies;
    entry.gain_usd = price === null || paid === null ? null : price * copies - paid;
    return entry;
  }

  private find = (key: { scryfall_id: string; finish: Finish; condition: string; language: string }) =>
    this.owned.find(
      (e) =>
        e.scryfall_id === key.scryfall_id &&
        e.finish === key.finish &&
        e.condition === key.condition &&
        e.language === key.language,
    );

  /** How many of this card the player owns, in any printing. */
  private copiesOf = (e: Entry) =>
    this.owned.reduce((n, mine) => n + (mine.oracle_id === e.oracle_id ? mine.quantity : 0), 0);

  /** One page of a collection, or null for an order these stand-ins do not know. */
  private listing(owned: Entry[], query: URLSearchParams): CollectionPage | null {
    const items = owned.filter((e) => {
      const card = CARDS.find((c) => c.oracle_id === e.oracle_id)!;
      return (
        matches(e.name, e.code, query.get("q")) &&
        holds(card.oracle_text ?? "", query.get("text")) &&
        holds(card.type_line, query.get("type")) &&
        inPrice(e.price_usd, query) &&
        ofColors(card, query) &&
        inSet(e, query) &&
        (query.get("finish") ?? e.finish) === e.finish &&
        (!query.has("extras") || this.copiesOf(e) > 1) &&
        (!query.has("missing") || this.copiesOf(e) === 0)
      );
    });
    const sum = (of: (e: Entry) => number) => items.reduce((n, e) => n + of(e), 0);
    const found = {
      entries: items.length,
      copies: sum((e) => e.quantity),
      value_usd: sum((e) => e.value_usd ?? 0),
    };
    const [, column, way] = /^(\w+)_(asc|desc)$/.exec(query.get("sort") ?? "") ?? [];
    if (column === "paid") {
      const flip = way === "desc" ? -1 : 1; // an unknown price is last either way
      const by = (e: Entry) => (e.paid_each_usd === null ? Infinity : flip * e.paid_each_usd);
      items.sort((a, b) => by(a) - by(b));
    } else if (column === "value") {
      items.sort((a, b) => (b.value_usd ?? -1) - (a.value_usd ?? -1));
    } else if (column !== "name") return null;
    const from = Number(query.get("offset"));
    const page = items.slice(from, from + (this.pageSize ?? Number(query.get("limit"))));
    return { items: page, found, totals: this.totals(owned) };
  }

  private totals(owned = this.owned): Totals {
    const sum = (of: (e: Entry) => number) => owned.reduce((n, e) => n + of(e), 0);
    const gains = owned.filter((e) => e.gain_usd !== null);
    return {
      entries: owned.length,
      copies: sum((e) => e.quantity),
      cards: new Set(owned.map((e) => e.oracle_id)).size,
      value_usd: sum((e) => e.value_usd ?? 0),
      unpriced_entries: owned.filter((e) => e.price_usd === null).length,
      paid_usd: sum((e) => e.paid_usd ?? 0),
      paid_copies: sum((e) => e.paid_copies),
      gain_usd: gains.length ? sum((e) => e.gain_usd ?? 0) : null,
      gain_copies: gains.reduce((n, e) => n + e.quantity, 0),
    };
  }

  async answer(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === SITE && url.pathname === "/_vercel/insights/script.js")
      return route.fulfill({ contentType: "text/javascript", body: COUNTER });
    if (url.origin === SITE && url.pathname === "/_vercel/insights/view") {
      this.visits.push(request.postDataJSON().o);
      return route.fulfill({ status: 200 });
    }
    if (url.origin === SITE || url.protocol === "data:") return route.fallback();
    if (["https://cards.scryfall.io", "https://svgs.scryfall.io"].includes(url.origin))
      if (this.picturesAreDown) return route.abort("connectionrefused");
      else return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="488" height="680"/>',
      });
    if (url.origin === "https://api.pwnedpasswords.com") {
      if (this.leakListIsDown) return route.abort("connectionrefused");
      const hash = createHash("sha1").update(LEAKED_PASSWORD).digest("hex").toUpperCase();
      const found = url.pathname === `/range/${hash.slice(0, 5)}` ? `${hash.slice(5)}:9` : "";
      return route.fulfill({
        headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Add-Padding" },
        body: `${"0".repeat(35)}:0\r\n${found}`,
      });
    }
    if (url.origin === "https://challenges.cloudflare.com") {
      if (this.checkIsBlocked) return route.abort("blockedbyclient");
      return url.pathname === "/frame"
        ? route.fulfill({ contentType: "text/html", body: "" })
        : route.fulfill({ contentType: "text/javascript", body: `const ERROR = ${JSON.stringify(this.checkError)}; let ERRORS = ${this.checkErrors};${CHECK}` });
    }
    const reply = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
      route.fulfill({
        status,
        headers: { "Access-Control-Allow-Origin": SITE, ...headers },
        ...(typeof body === "string" ? { body } : body === undefined ? {} : { json: body }),
      });
    const handled =
      url.origin === AUTH
        ? this.auth(request, url, reply)
        : url.origin === API && this.apiIsDown
          ? route.abort("connectionrefused")
          : url.origin === API
            ? this.api(request, url, reply)
            : null;
    if (handled) return handled;
    this.unexpected.push(`${request.method()} ${request.url()}`);
    return route.abort();
  }

  private friendsAnswer(): FriendLists {
    return { ...this.friends, collection_private: this.collectionPrivate };
  }

  private changeFriends(what: string, username: string): void {
    const asked = this.friends.received.some((p) => p.username === username);
    for (const key of ["friends", "received", "sent", "blocked"] as const)
      this.friends[key] = this.friends[key].filter((p) => p.username !== username);
    const to = { request: asked ? "friends" : "sent", accept: "friends", block: "blocked" }[what];
    if (to) this.friends[to as "sent"].push({ username, since: "2026-12-23" });
  }

  /** An offer from Ann or to her, as if made before the test began. */
  trade(give: Entry[], get: Entry[], change: Partial<Trade> = {}): Trade {
    const items = (side: Entry[]): TradeItem[] =>
      side.map(({ scryfall_id, oracle_id, name, code, set_name, finish, condition, language, quantity,
        price_usd, image, image_normal }) => ({ scryfall_id, oracle_id, name, code, set_name, finish,
        condition, language, quantity, price_usd, image, image_normal, price_today_usd: price_usd,
        available: true }));
    const usd = (side: Entry[]) => side.reduce((n, e) => n + (e.price_usd ?? 0) * e.quantity, 0);
    const trade: Trade = {
      id: `30000000-0000-4000-8000-00000000000${this.trades!.length + 1}`,
      username: "Ann", private: false, status: "open", your_turn: true, revision: 1,
      you_confirmed: false, they_confirmed: false,
      updated_on: "2026-12-22", expires_on: "2027-01-05", cash_usd: 0, cash_from_you: true,
      give: items(give), get: items(get), give_usd: usd(give), get_usd: usd(get),
      give_today_usd: usd(give), get_today_usd: usd(get), ...change,
    };
    this.trades!.push(trade);
    return trade;
  }

  private answerTrade(path: string, body: Partial<Trade> & { username: string }, reply: Reply): Promise<void> | null {
    const [, id, what] = /^\/api\/trades(?:\/([0-9a-f-]{36})\/(change|accept|confirm|end))?$/.exec(path) ?? [];
    if (!what && path !== "/api/trades") return null;
    this.offers.push({ path: what ?? "new", body });
    const sides = () =>
      [this.owned, this.friendCards].map((from, i) =>
        (body[i ? "get" : "give"] ?? []).map((key) => ({
          ...from.find((e) => e.scryfall_id === key.scryfall_id && e.finish === key.finish)!,
          quantity: key.quantity,
        })),
      ) as [Entry[], Entry[]];
    const said = () => ({
      your_turn: false, updated_on: "2026-12-23", expires_on: "2027-01-06",
      cash_usd: Number(body.cash_usd), cash_from_you: body.cash_from_you!,
    });
    if (!what) return reply(200, this.trade(...sides(), { username: body.username, ...said() }));
    const trade = this.trades!.find((t) => t.id === id);
    if (!trade) return reply(404, { detail: "That offer is not there any more." });
    if (what !== "end" && body.revision !== trade.revision)
      return reply(409, { detail: "This offer has changed since you opened it. Look at it again." });
    if (what === "accept") Object.assign(trade, { status: "accepted", your_turn: false });
    if (what === "confirm") {
      if (this.swapRefused) return reply(409, { detail: this.swapRefused });
      trade.you_confirmed = true;
      if (trade.they_confirmed) trade.status = "done";
    }
    if (what === "end")
      Object.assign(trade, { status: trade.your_turn ? "declined" : "canceled", your_turn: false });
    if (what === "change") {
      const now = this.trade(...sides(), { ...said(), id: trade.id, username: trade.username, revision: trade.revision + 1 });
      this.trades = this.trades!.filter((t) => t !== trade && t !== now).concat(now);
      return reply(200, now);
    }
    return reply(200, trade);
  }

  private ownName(): Username {
    return { username: this.username, username_locked_until: this.usernameLockedUntil };
  }

  private auth(request: Request, url: URL, reply: Reply): Promise<void> | null {
    const path = `${request.method()} ${url.pathname}`;
    if (path === "POST /auth/v1/logout") {
      this.signedIn = false;
      return reply(204);
    }
    if (path === "POST /auth/v1/verify") {
      const { token_hash: token, type } = request.postDataJSON();
      this.linksUsed.push(type);
      if (token !== this.emailCode)
        return reply(403, { error_code: "otp_expired", msg: "raw provider text" });
      this.emailCode = null; // works once
      return this.startSession(PLAYER.email, reply);
    }
    if (path === "PUT /auth/v1/user") {
      this.passwordChanges++;
      return reply(200, { id: PLAYER.email, email: PLAYER.email });
    }
    const signingIn =
      path === "POST /auth/v1/token" && url.searchParams.get("grant_type") === "password";
    if (!signingIn && !["POST /auth/v1/signup", "POST /auth/v1/recover"].includes(path)) return null;
    // As Supabase does for these three once the check is on. A token works once.
    const { email, password, gotrue_meta_security: security } = request.postDataJSON();
    const token = security?.captcha_token ?? "";
    if (this.checkRefuses || !token.startsWith("human_") || this.tokensUsed.has(token))
      return reply(400, { error_code: "captcha_failed", msg: "raw provider text" });
    this.tokensUsed.add(token);
    this.humans.push(path);
    if (!signingIn) return reply(200, path.endsWith("recover") ? {} : { id: email, email });
    if (email !== PLAYER.email || password !== PLAYER.password)
      return reply(400, { error_code: "invalid_credentials", msg: "raw provider text" });
    return this.startSession(email, reply);
  }

  private startSession(email: string, reply: Reply): Promise<void> {
    this.signedIn = true;
    const now = NOW.getTime() / 1000;
    const claims = { sub: PLAYER_ID, email, iat: now, exp: now + 3600 };
    return reply(200, {
      access_token: `${base64({ alg: "ES256", typ: "JWT" })}.${base64(claims)}.${base64({})}`,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: "stand_in",
      user: { id: claims.sub, aud: "authenticated", role: "authenticated", email,
        app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
    });
  }

  private api(request: Request, url: URL, reply: Reply): Promise<void> | null {
    const path = `${request.method()} ${url.pathname}`;
    const query = url.searchParams;
    const token = request.headers()["authorization"];

    const key = request.headers()["x-provider-key"];
    if (path === "POST /deck/analyze" || path === "POST /deck/suggest") {
      if (token) return null; // Claude's routes need the key, not the sign-in
      this.aiRequests.push({ path: url.pathname, key, body: request.postDataJSON() });
      if (this.aiFailure) return reply(this.aiFailure.status, { detail: this.aiFailure.detail });
      return reply(200, path.endsWith("analyze") ? REVIEW : UPGRADES);
    }
    if (key) return null; // the player's key goes to those two routes and nowhere else
    if (path === "POST /deck/validate") {
      if (token) return null; // free, and the same for everyone
      const { decklist, format } = request.postDataJSON();
      this.decklists.push(decklist);
      return reply(200, checkDeck(decklist, format));
    }
    if (path === "GET /api/sets/timeline") return reply(200, { sets: this.sets });
    if (path === "GET /api/sets/names")
      return token ? null : reply(200, { names: named([{ name: "Test Set", code: "NEW" }], query) });
    if (path === "GET /api/legality/changes") return reply(200, { changes: this.bans });
    if (url.pathname.startsWith("/api/cards")) {
      const owned = query.get("owned");
      // Card data is public: the sign-in is sent along to ask about owned cards, and for nothing else.
      if (owned === null ? token : !token || !this.signedIn) return null;
      const id = /^\/api\/cards\/([0-9a-f-]{36})\/printings$/.exec(url.pathname)?.[1];
      if (id) return reply(200, { printings: PRINTINGS[id] ?? [] });
      if (path === "GET /api/cards/names") return reply(200, { names: named(EVERY_PRINTING, query) });
      this.searches.push(query);
      const found = CARDS.filter(
        (c) =>
          (matches(c.name, "", query.get("q")) ||
            PRINTINGS[c.oracle_id]!.some((p) => matches("", p.code, query.get("q")))) &&
          PRINTINGS[c.oracle_id]!.some((p) => inSet(p, query)) &&
          holds(c.type_line, query.get("type")) &&
          (owned === null || String(this.owned.some((e) => e.oracle_id === c.oracle_id)) === owned) &&
          ofColors(c, query),
      );
      if (path === "GET /api/cards") return reply(200, { total: found.length, cards: found });
      if (path !== "GET /api/cards/printings") return null;
      const rows: PrintingRow[] = found.flatMap((c) =>
        PRINTINGS[c.oracle_id]!.filter((p) => matches(c.name, p.code, query.get("q")) && inSet(p, query)).map((p) => {
          const [set_code = "", collector_number = ""] = p.code.split(" ");
          return { ...c, ...p, images: p.images, price_usd: p.prices.usd, set_code, collector_number };
        }),
      );
      const sort = query.get("sort");
      if (sort?.startsWith("price_")) {
        rows.sort((a, b) => (a.price_usd ?? Infinity) - (b.price_usd ?? Infinity));
        if (sort === "price_desc") rows.reverse();
      }
      return reply(200, { total: rows.length, printings: rows });
    }

    if (!token || !this.signedIn) return reply(401, { detail: "Sign in required." });
    const holdings = /^\/api\/inventory\/cards\/(.+)$/.exec(url.pathname)?.[1];
    if (holdings) {
      const items = this.owned.filter((e) => e.oracle_id === holdings);
      return reply(200, { copies: items.reduce((n, e) => n + e.quantity, 0), items });
    }
    if (this.trades && request.method() === "POST" && url.pathname.startsWith("/api/trades"))
      return this.answerTrade(url.pathname, request.postDataJSON(), reply);
    switch (path) {
      case "GET /api/trades":
        return this.trades ? reply(200, { trades: this.trades }) : null;
      case "GET /api/inventory": {
        const page = this.listing(this.owned, query);
        return page && reply(200, page);
      }
      case "GET /api/inventory/names":
        return reply(200, { names: offered(this.owned, query) });
      case "GET /api/friends/collection/names":
        return reply(200, { names: offered(this.friendCards, query) });
      case "GET /api/friends/collection": {
        const name = query.get("username")!.toLowerCase();
        const friend = this.friends.friends.find((p) => p.username.toLowerCase() === name);
        if (!friend) return reply(404, { detail: "You are not friends with this player." });
        if (friend.private)
          return reply(403, { detail: `${friend.username} keeps their collection private.` });
        const page = this.listing(this.friendCards, query);
        if (!page || /^(paid|gain)/.test(query.get("sort")!)) return null;
        const { entries, copies, cards, value_usd, unpriced_entries } = page.totals;
        const shared: FriendCollection = {
          username: friend.username,
          items: page.items.map((e) => {
            const seen: Partial<Entry> = { ...e };
            for (const key of ["paid_copies", "paid_usd", "paid_each_usd", "gain_usd"] as const)
              delete seen[key];
            return seen as SharedEntry;
          }),
          found: page.found,
          totals: { entries, copies, cards, value_usd, unpriced_entries },
        };
        return reply(200, shared);
      }
      case "GET /api/inventory/dashboard": {
        const totals = this.totals();
        const all = (name: string, code: string | null = null) => [
          { name, code, copies: totals.copies, value_usd: totals.value_usd },
        ];
        const body: DashboardData = {
          totals,
          history: this.history,
          stats: { average_usd: 1.5, median_usd: 1.5, top_share: 1, gain_percent: null },
          breakdown: {
            set: all("Test Set", "NEW"), color: all("Colorless"), rarity: all("uncommon"),
            type: all("Artifact"), finish: all("nonfoil"), condition: all("NM"),
            price: all("$1 to $5"), year: all("2026"),
          },
          concentration: Array.from({ length: 51 }, (_, i) => i / 50),
          top_cards: [], best_buys: [], worst_buys: [],
          ...this.dashboard,
        };
        return reply(200, body);
      }
      case "GET /api/inventory/movers": {
        const days = query.get("days")!;
        const none: Movers = { days: Number(days), first_day: null, gainers: [], losers: [] };
        return reply(200, this.movers[days] ?? none);
      }
      case "POST /api/inventory/add": {
        const body = { quantity: 1, paid_each: null, ...request.postDataJSON() };
        return reply(200, { quantity: this.add(body).quantity });
      }
      case "POST /api/inventory/remove": {
        const entry = this.find(request.postDataJSON());
        if (!entry) return reply(409, { detail: "You own only 0 of that." });
        entry.paid_usd! -= entry.paid_each_usd!;
        entry.quantity -= 1;
        entry.paid_copies = Math.min(entry.paid_copies, entry.quantity);
        if (entry.quantity === 0) this.owned = this.owned.filter((e) => e !== entry);
        else this.reprice(entry);
        return reply(200, { quantity: entry.quantity });
      }
      case "POST /api/inventory/price": {
        const { paid_each: each, ...key } = request.postDataJSON();
        const entry = this.find(key);
        if (!entry) return reply(404, { detail: "You do not own that." });
        entry.paid_copies = each === null ? 0 : entry.quantity;
        entry.paid_usd = Number(each ?? PACK_CARD) * entry.quantity;
        this.reprice(entry);
        return reply(200, {});
      }
      case "POST /api/inventory/import":
        return reply(200, this.import(query.get("dry_run") !== "false", query.get("prices")));
      case "GET /api/inventory/export":
        return reply(200, "Name\nTest Ring\n", {
          "Content-Type": "text/csv",
          "Content-Disposition": 'attachment; filename="mtg_collection_2026_01_02.csv"',
          "Access-Control-Expose-Headers": "Content-Disposition",
        });
      case "POST /api/inventory/delete": {
        const { entries } = request.postDataJSON();
        const gone = entries.map((key: Parameters<StandIns["find"]>[0]) => this.find(key));
        this.owned = this.owned.filter((e) => !gone.includes(e));
        return reply(200, { deleted_entries: gone.length });
      }
      case "POST /api/inventory/price/clear": {
        if (query.get("confirm") !== "all-prices") return null;
        const priced = this.owned.filter((e) => e.paid_copies > 0);
        for (const entry of priced) {
          entry.paid_copies = 0;
          entry.paid_usd = PACK_CARD * entry.quantity;
          this.reprice(entry);
        }
        return reply(200, { changed_entries: priced.length });
      }
      case "DELETE /api/inventory": {
        if (query.get("confirm") !== "everything") return null;
        const deleted_entries = this.owned.length;
        this.owned = [];
        return reply(200, { deleted_entries });
      }
      case "GET /api/me":
        return reply(200, { user_id: PLAYER_ID, email: PLAYER.email, ...this.ownName(),
          friend_requests: this.friends.received.length,
          trade_offers: this.trades?.filter(awaitsYou).length });
      case "POST /api/me/username": {
        const { username } = request.postDataJSON();
        if (username.toLowerCase() === "taken_name")
          return reply(409, { detail: "That username is not available. Try another." });
        if (this.usernameLockedUntil) return null; // the page must not offer it
        if (this.username) this.usernameLockedUntil = "2027-12-23";
        this.username = username;
        return reply(200, this.ownName());
      }
      case "GET /api/friends":
        return reply(200, this.friendsAnswer());
      case "POST /api/friends/privacy":
        this.collectionPrivate = request.postDataJSON().private;
        return reply(200, this.friendsAnswer());
      case "POST /api/friends/request":
      case "POST /api/friends/accept":
      case "POST /api/friends/remove":
      case "POST /api/friends/block":
      case "POST /api/friends/unblock": {
        const { username } = request.postDataJSON();
        if (username === "Nobody_Here")
          return reply(404, { detail: "No player has that username. Check the spelling." });
        this.changeFriends(path.split("/").pop()!, username);
        return reply(200, this.friendsAnswer());
      }
      case "DELETE /api/me":
        if (query.get("confirm") !== "delete-my-account") return null;
        this.accountDeleted = true;
        this.owned = [];
        return reply(200, { account_deleted: true });
    }
    return null;
  }

  /** Any file means "three Test Rings, and one row nobody can place". */
  private import(dryRun: boolean, asked: string | null): ImportReport {
    const prices = asked === "file" ? "file" : "pack";
    if (!dryRun) {
      this.owned = [];
      this.own(0, 0, { quantity: 3, paid_each: prices === "file" ? "1.00" : null });
    }
    return {
      prices,
      file_prices: 3,
      importing: { rows: 1, entries: 1, copies: 3, copies_with_price: prices === "file" ? 3 : 0 },
      skipped: {
        rows: 1,
        items: [{ line: 3, name: "Goblin Token", code: "unknown_printing", message: "We do not know this printing." }],
        truncated: false,
      },
      unused_prices: { rows: 0, items: [], truncated: false },
      changes: { added: 1, changed: 0, unchanged: 0, removed: 0 },
      collection_after: { entries: 1, copies: 3 },
    };
  }
}

type Reply = (status: number, body?: unknown, headers?: Record<string, string>) => Promise<void>;

export async function signIn(page: Page): Promise<void> {
  await page.goto("/sign_in/?next=%2Fcollection%2F");
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill(PLAYER.password);
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Collection" })).toBeVisible();
}

export async function signOut(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await signedOut(page);
}

/** Signed out, and arrived on the home page. */
export async function signedOut(page: Page): Promise<void> {
  await expect(page).toHaveURL("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible();
}

/** Playwright's own checks, and `toBeAbsent`: waits until nothing on the page matches, however many
 *  did. It says so in words, where a count of 0 would leave the reader to work out what that means. */
export const expect = playwrightExpect.extend({
  async toBeAbsent(locator: Locator) {
    const found = await playwrightExpect(locator)
      .toHaveCount(0)
      .then(
        () => 0,
        () => locator.count(),
      );
    return {
      name: "toBeAbsent",
      pass: found === 0,
      message: () => `Expected nothing on the page to match ${locator}, but ${found} did.`,
    };
  },
});

/** Nothing sticks out sideways, once the lettering that decides the widths has loaded. */
export async function expectFits(page: Page, what?: string): Promise<void> {
  await page.evaluate(async () => void (await document.fonts.ready));
  const spill = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await expect.poll(spill, what).toBeLessThanOrEqual(0);
}

/** Every test gets fresh stand-ins, and fails on any browser error, security policy
 *  violation, or request nobody planned for, whatever else it checks. */
/** Waits until our script runs the page: React has marked every button, link and field as its own. One
 *  pressed before that does nothing, which a slow machine turned into failures at random. */
async function started(page: Page): Promise<void> {
  const running = () =>
    page
      .evaluate(() => {
        const parts = [...document.querySelectorAll("button, a[href], input, select, textarea")];
        return parts.length > 0 && parts.every((e) => Object.keys(e).some((key) => key.startsWith("__react")));
      })
      .catch(() => false); // the page is just moving on to another
  await expect.poll(running, { message: "the page has started", intervals: [10, 20, 50], timeout: 10_000 }).toBe(true);
}

export const test = base.extend<{ site: StandIns; allowErrors: boolean }>({
  allowErrors: [false, { option: true }],
  site: [
    async ({ page, allowErrors }, run) => {
      const site = new StandIns();
      const errors: string[] = [];
      page.on("pageerror", (e) => {
        // Safari, about once in 400 tests, on leaving a page while it loads: a cancelled request, whose
        // sender could not be found (ours all catch it). One lost on a page that stays is reported below,
        // and by the same test in Chrome, which words it differently.
        if (!e.message.endsWith("Load failed")) errors.push(e.message);
      });
      page.on("console", (m) => {
        // A refused request logs this line too; the page's own message is what we check.
        if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text());
      });
      page.on("requestfailed", (r) => {
        // Leaving a page cancels what it was still loading, which is fine. Safari's engine words it its
        // own way on each system: "cancelled" on a Mac, "Load request cancelled" on Linux, as on GitHub.
        const why = r.failure()?.errorText;
        if (r.url().startsWith(SITE) && !/ERR_ABORTED$|cancelled$/.test(why ?? "")) errors.push(`${r.url()} ${why}`);
      });
      page.on("response", (r) => {
        if (r.url().startsWith(SITE) && r.status() >= 400) errors.push(`${r.url()} ${r.status()}`);
      });
      await page.clock.install({ time: NOW });
      let answered = 0;
      if (SLOW) {
        const chrome = await page.context().newCDPSession(page);
        await chrome.send("Emulation.setCPUThrottlingRate", { rate: 6 });
      }
      await page.route("**/*", async (route) => {
        if (SLOW && !route.request().url().startsWith(SITE)) {
          await new Promise((done) => setTimeout(done, (++answered * 137) % 350));
          if (page.isClosed()) return;
        }
        await site.answer(route);
      });
      // A test about the time before that says when it wants to go on, with `waitUntil`.
      const [goto, reload] = [page.goto.bind(page), page.reload.bind(page)];
      page.goto = async (url, options) => {
        const response = await goto(url, options);
        if (!options?.waitUntil) await started(page);
        return response;
      };
      page.reload = async (options) => {
        const response = await reload(options);
        if (!options?.waitUntil) await started(page);
        return response;
      };
      await run(site);
      if (allowErrors) return;
      expect(errors, "errors in the browser").toEqual([]);
      expect(site.unexpected, "requests nobody planned for").toEqual([]);
    },
    { auto: true },
  ],
});
