import type { Locator, Page } from "@playwright/test";
import type { PrintingRow, SetRelease } from "@/lib/api";
import { RELEASES, VERSION } from "@/lib/releases";
import { SITE } from "./addresses";
import { expect, expectFits, rowOf, signIn, test } from "./stand_ins";

/** How far each heading's words are from the edge its column lines up on, and what sticks out. */
const columns = (page: Page) =>
  page.getByRole("table").evaluate(async (table: HTMLTableElement) => {
    await document.fonts.ready;
    const words = (cell: Element) => {
      const range = document.createRange();
      range.selectNodeContents(document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode()!);
      return range.getBoundingClientRect();
    };
    const cells = [...table.tBodies[0]!.rows[0]!.cells].filter((cell) => cell.innerText.trim());
    const off = cells.map((cell) => {
      const [head, body] = [words(table.tHead!.rows[0]!.cells[cell.cellIndex]!), words(cell)];
      return getComputedStyle(cell).textAlign === "right" ? head.right - body.right : head.left - body.left;
    });
    const box = table.parentElement!;
    return { off: Math.max(...off.map(Math.abs)), spill: box.scrollWidth - box.clientWidth };
  });

const DARK = "rgb(24, 24, 29)";
const LIGHT = "rgb(248, 247, 251)";

test("headings stand over their columns, and a wide screen shows every column", async ({ page, site }) => {
  site.own(0, 1, { quantity: 1000, finish: "foil", condition: "MP", paid_each: "1.00" });
  await signIn(page);
  await page.getByRole("button", { name: "Table" }).click();
  for (const sort of ["Paid each", "Card"]) {
    await page.getByRole("columnheader", { name: sort }).getByRole("button").click();
    await expect.poll(async () => (await columns(page)).off, sort).toBeLessThanOrEqual(1);
    expect((await columns(page)).spill, sort).toBe(0);
  }
  await page.goto("/cards/?view=printings");
  await expect(page.getByRole("table")).toBeVisible();
  await expect.poll(async () => (await columns(page)).off, "printings").toBeLessThanOrEqual(1);
  expect((await columns(page)).spill, "printings").toBe(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("every page fits the screen", async ({ page, site }) => {
    test.slow(); // over twenty pages, one after another
    site.own(0, 1, { quantity: 1000, finish: "foil", paid_each: "1.00" });
    // Each page with what it loads last, so an empty page never counts as one that fits.
    for (const [path, last] of [
      ["/", "Coming soon"], ["/dashboard/", "Sign in first"], ["/cards/?view=printings", "OLD 7"], ["/decks/", "Start a deck"],
      ["/sign_in/", "Forgot your password?"], ["/collection/", "Sign in first"],
      ["/confirm/", "This link does not work"], ["/updates/", "The first published site"], ["/trades/", "Sign in first"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("main").getByText(last).first()).toBeVisible();
      await expectFits(page, path);
    }
    await page.goto("/decks/?deck=new");
    await page.getByLabel("Decklist").fill("1 Test Ring\n12 Day Side // Night Side\n1 A name nobody knows");
    await page.getByRole("button", { name: "Check deck" }).click();
    const verdict = page.getByRole("region", { name: "Verdict" });
    await expect(verdict).toBeInViewport();
    const below = async () => {
      const [header, box] = [await page.getByRole("banner").boundingBox(), await verdict.boundingBox()];
      return box!.y - (header!.y + header!.height);
    };
    await expect.poll(below).toBeGreaterThanOrEqual(0);
    for (const view of ["Wall", "List"]) {
      await page.getByRole("button", { name: view, exact: true }).click();
      await expect(page.getByRole("button", { name: view, exact: true })).toHaveAttribute("aria-pressed", "true");
      await expectFits(page, `deck, ${view}`);
    }
    site.username = "W".repeat(20);
    const long = { username: "M".repeat(20), since: "2026-12-23" };
    site.friendCards = site.owned;
    site.trade(site.owned, site.owned, { username: long.username, cash_usd: 1234.5 });
    site.trade(site.owned, [], { username: long.username, status: "accepted", your_turn: false });
    site.friends = { friends: [long], received: [long], sent: [long], blocked: [long] };
    await signIn(page);
    for (const [path, last] of [
      ["/", "Coming soon"], ["/dashboard/", "Release years"], ["/cards/", "Test Ring"], ["/decks/", "Test Ring"],
      ["/collection/", "Test Ring"], ["/account/", "Set a new password"],
      [`/friends/collection/?player=${long.username}`, "Test Ring"],
      ["/trades/", "Test Ring"], [`/trades/offer/?trade=${site.trades![0]!.id}`, "1,000 copies"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
      await expect(page.getByRole("main").getByText(last).first()).toBeVisible();
      await expectFits(page, `${path} signed in`);
    }
    await page.goto("/friends/");
    const friends = page.getByRole("dialog", { name: "Friends" });
    await expect(friends.getByRole("button", { name: /^Unblock/ })).toBeAttached();
    await expectFits(page, "friends");
    await friends.getByRole("button", { name: /^More for/ }).click();
    const spill = () =>
      friends.evaluate((e) =>
        Math.max(...[e, ...e.querySelectorAll("div")].map((part) => part.scrollWidth - part.clientWidth)),
      );
    await expect.poll(spill, "inside the friends window").toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 640, height: 740 }); // the narrowest that shows the name
    await expect(page.getByRole("navigation").getByText(site.username)).toBeVisible();
    await expectFits(page, "a long username");
    // The narrowest with the menu on one line, then the narrowest that shows the whole name.
    for (const width of [768, 1024]) {
      await page.setViewportSize({ width, height: 740 });
      await expectFits(page, `a long username at ${width}`);
    }
  });

  test("cards stand one to a row, under filters that need no button", async ({ page }) => {
    await page.goto("/cards/?format=vintage");
    await expect(page.getByLabel("Playable in")).toHaveValue("vintage");
    const cards = page.getByRole("main").getByRole("listitem");
    await expect(cards.nth(1)).toBeVisible();
    await expect
      .poll(async () => {
        const [first, second] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];
        return second.y > first.y + first.height && second.x === first.x;
      })
      .toBe(true);
  });
});

test("dark at first; a choice of light is kept, from the first paint", async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  await page.goto("/");
  await expect.poll(background).toBe(DARK);
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect.poll(background).toBe(LIGHT);

  // With the site's own files made empty, only the page itself runs: what is painted first.
  await page.route("**/*.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: "" }),
  );
  await page.goto("/decks/", { waitUntil: "load" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.unroute("**/*.js");

  await page.goto("/cards/");
  await page.getByRole("button", { name: "Switch between light and dark" }).click();
  await expect.poll(background).toBe(DARK);
  await page.reload();
  await expect.poll(background).toBe(DARK);
});

test.describe("the security policy", () => {
  test.use({ allowErrors: true }); // breaking the rules is the point here

  test("comes with headers that keep other sites from framing this one", async ({ page }) => {
    const headers = (await page.goto("/sign_in/"))!.headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    await expect(page.getByLabel("Email")).toBeVisible(); // and the site still works with them
  });

  test("stops added scripts and requests to other sites", async ({ page, site }) => {
    await page.goto("/");
    await expect(page.getByRole("heading").first()).toBeVisible();
    const result = await page.evaluate(async () => {
      const script = document.createElement("script");
      script.textContent = "document.title = 'broken into'";
      document.body.append(script);
      const sent = await fetch("https://elsewhere.test/").then(
        () => true,
        () => false,
      );
      return { title: document.title, sent };
    });
    expect(result.sent).toBe(false);
    expect(result.title).not.toBe("broken into");
    expect(site.unexpected).toEqual([]); // refused by the browser before it was ever sent
  });
});

test("every page offers a way to report a bug or an idea", async ({ page }) => {
  for (const path of ["/", "/cards/", "/sign_in/"]) {
    await page.goto(path);
    const report = page.getByRole("contentinfo").getByRole("link", { name: "Report a bug or idea" });
    await expect(report).toHaveAttribute("href", /^https:\/\/github\.com\/dwtang612\/mtg_deckbuilder\/issues\/new\?/);
  }
});

test("a shared link shows our own picture, not a card", async ({ page }) => {
  for (const [path, title] of [["/", "Deckwright"], ["/cards/", "Cards | Deckwright"]] as const) {
    await page.goto(path);
    const tag = (name: string) => page.locator(`meta[property="${name}"], meta[name="${name}"]`);
    await expect(tag("og:title")).toHaveAttribute("content", title);
    await expect(tag("og:image")).toHaveAttribute("content", "https://mtgdeckwright.com/link_preview.png");
    await expect(tag("twitter:image")).toHaveAttribute("content", "https://mtgdeckwright.com/link_preview.png");
    await expect(tag("twitter:card")).toHaveAttribute("content", "summary_large_image");
  }
  const picture = await page.request.get("/link_preview.png");
  expect(picture.headers()["content-type"]).toBe("image/png");
  const bytes = await picture.body();
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
});

test("every page names the site's version, and leads to its release notes", async ({ page }) => {
  await page.goto("/cards/");
  await page.getByRole("contentinfo").getByRole("link", { name: `Version ${VERSION}: Release Notes` }).click();
  await expect(page).toHaveURL("/updates/");
  await expect(page).toHaveTitle("Release Notes | Deckwright");
  const newest = page.getByRole("main").getByRole("region").first();
  await expect(newest).toHaveAccessibleName(RELEASES[0].title);
  await expect(newest).toContainText(`Version ${VERSION},`);
  const opening = page.getByRole("region", { name: "Open to everyone" });
  await expect(opening.getByRole("heading", { level: 3 })).toHaveText(["New", "Improved", "Fixed"]);
});

test("the logo is in the browser tab, and in the header without crowding it", async ({ page }) => {
  await signIn(page);
  const icon = await page.locator('link[rel="icon"]').getAttribute("href");
  const picture = await page.request.get(icon ?? "missing");
  expect(picture.headers()["content-type"]).toBe("image/svg+xml");
  const nav = page.getByRole("navigation", { name: "Main" });
  const logo = nav.getByRole("link", { name: "Deckwright" });
  for (const width of [320, 360, 390, 480, 639, 640, 767, 768, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await expectFits(page, `at ${width}`);
    // No two parts of the menu stand on each other, on one line or on two.
    const crowded = () =>
      nav.evaluate((menu) => {
        const boxes = [...menu.querySelectorAll("a, button")].map((e) => e.getBoundingClientRect()).filter((b) => b.width);
        return boxes.filter((a, i) =>
          boxes.slice(i + 1).some((b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5),
        ).length;
      });
    await expect(logo).toBeVisible();
    await expect.poll(crowded, `crowded at ${width}`).toBe(0);
  }
});

test("the header and the page stand in the same place everywhere", async ({ page, site }) => {
  site.own(0, 0);
  await signIn(page);
  await page.setViewportSize({ width: 1800, height: 900 });
  const edges = async () => {
    const [bar, main] = [await page.getByRole("navigation", { name: "Main" }).boundingBox(), await page.getByRole("main").boundingBox()];
    return [bar!.x, bar!.width, main!.x, main!.width];
  };
  await page.goto("/cards/");
  const first = await edges();
  for (const [path, title] of [["/", "Welcome back"], ["/dashboard/", "Dashboard"], ["/collection/", "Collection"], ["/account/", "Card_Shark7"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    expect(await edges(), path).toEqual(first);
  }
});

test("a page arrives part by part, and so do its cards; going back only fades", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    addEventListener("animationstart", (e) => {
      const { tagName, parentElement } = e.target as HTMLElement;
      seen.push(`${e.animationName} ${tagName} in ${parentElement?.tagName}`);
    });
  });
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen.splice(0));
  await page.goto("/updates/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await seen()).toEqual([]); // the first page is simply there
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Cards" }).click();
  await expect(page.getByRole("button", { name: /^Test Ring/ })).toBeVisible();
  const arrived: string[] = [];
  await expect.poll(async () => arrived.push(...(await seen())) && arrived).toEqual(
    expect.arrayContaining(["drop H1 in DIV", "drop LI in UL"]),
  );
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Release Notes" })).toBeVisible();
  await expect.poll(seen).toContain("fade DIV in MAIN");
  await page.goto("/"); // except the home page, which arrives in parts even as the first
  arrived.length = 0;
  await expect.poll(async () => arrived.push(...(await seen())) && arrived).toEqual(
    expect.arrayContaining(["drop H1 in DIV", "drop P in DIV", "drop SECTION in DIV"]),
  );
});

test("turning the phone while the page is fading is not an error", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/cards/");
  await page.getByRole("button", { name: /^Test Ring/ }).waitFor();
  for (const width of [900, 700, 900, 700]) {
    await page.evaluate(() => document.querySelector<HTMLButtonElement>('[aria-label^="Switch between"]')!.click());
    await page.setViewportSize({ width, height: 740 });
  }
});

test("the home page shows cards to turn through, and lists to open them from", async ({ page, site }) => {
  site.bans = [
    { oracle_id: "1", name: "Test Bolt", format: "modern", old_status: "legal", new_status: "banned", changed_at: "2026-12-20T10:00:00+00:00" },
    { oracle_id: "2", name: "Rotated Away", format: "standard", old_status: "legal", new_status: "not_legal", changed_at: "2026-12-20T10:00:00+00:00" },
  ];
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Know what is in your boxes, and what it is worth.");
  const featured = page.getByRole("region", { name: "Most played spells" });
  await expect(featured.getByRole("heading", { level: 3 })).toHaveText("Test Ring");
  await featured.getByRole("button", { name: "Next card" }).click();
  await expect(featured.getByRole("heading", { level: 3 })).toHaveText("Test Bolt");
  await featured.getByRole("button", { name: "Show Test Ring" }).click();
  await featured.getByRole("button", { name: "Previous card" }).click(); // round to the last
  await expect(featured.getByRole("heading", { level: 3 })).toHaveText("Test Bolt");
  await featured.getByRole("button", { name: "See card" }).click();
  await expect(page.getByRole("dialog", { name: "Test Bolt" })).toBeVisible();
  await page.keyboard.press("Escape");

  const lists = page.getByRole("region", { name: "Lists of cards" });
  await lists.getByRole("button", { name: "New printings" }).click();
  await lists.getByRole("button", { name: /^Test Ring/ }).click();
  await expect(page.getByRole("dialog", { name: "Test Ring" })).toBeVisible();
  await page.keyboard.press("Escape");
  await lists.getByRole("button", { name: "Bans and unbans" }).click();
  await expect(lists.getByRole("listitem")).toHaveCount(1); // a rotation is no ban
  await expect(lists.getByText("Banned in Modern")).toBeVisible();
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await expectFits(page, `at ${width}`);
  }
});

const released = (code: string, name: string, released_at: string, cards: PrintingRow[] = []): SetRelease => ({
  code, name, released_at, icon: null, known: cards.length && cards.length + 20, cards,
});

test("the timeline opens on the next set, and shows any other when its name is pressed", async ({ page, site }) => {
  site.sets = [
    released("OLD", "Set with quite a long name", "2026-11-20", [rowOf(0, 1)]),
    released("NEW", "Newest Set", "2026-12-22", [rowOf(0, 0), rowOf(1, 0)]),
    released("NXT", "Next Set", "2027-02-05", [rowOf(1, 0)]),
    released("FAR", "Far Set", "2027-04-09"),
  ];
  await page.goto("/");
  const timeline = page.getByRole("region", { name: "Set releases" });
  const name = timeline.getByRole("heading", { level: 2 });
  await expect(name).toHaveText("Next Set");
  await expect(timeline.getByRole("time")).toHaveText("Feb 5");
  await expect(timeline).toContainText("Out in 44 days, 21 cards shown so far");
  await timeline.getByRole("button", { name: /^Far Set/ }).click();
  await expect(timeline).toContainText("Out in 107 days, no cards shown yet");
  await expect(timeline.getByRole("link")).toHaveCount(0);
  await timeline.getByRole("button", { name: "Set with quite a long name (Nov 20, 2026)" }).click();
  await expect(timeline).toContainText("Out for 33 days, 21 cards");
  await timeline.getByRole("button", { name: /^Newest Set/ }).click();
  await expect(timeline).toContainText("Out for 1 day, 22 cards");
  await timeline.getByRole("list", { name: "Cards of Newest Set" }).getByRole("button", { name: "Test Bolt" }).click();
  await expect(page.getByRole("dialog", { name: "Test Bolt" })).toBeVisible();
  await page.keyboard.press("Escape");
  for (const width of [360, 768, 1280, 1800]) {
    await page.setViewportSize({ width, height: 900 });
    await expectFits(page, `at ${width}`);
  }
  await timeline.getByRole("link", { name: "All cards of this set" }).click();
  await expect(page).toHaveURL("/cards/?set=NEW&view=printings");
  await expect(page.getByRole("textbox", { name: "Set code", exact: true })).toHaveValue("NEW");
  await expect(page.getByRole("status")).toHaveText("3 printings"); // not OLD 7
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(page.getByRole("status")).toHaveText("4 printings");
});

test("the timeline's cards end level with the page, on a whole card", async ({ page, site }) => {
  site.own(0, 0);
  site.sets = [released("NXT", "Next Set", "2027-02-05", Array.from({ length: 9 }, (_, i) => ({ ...rowOf(0, 0), scryfall_id: `card-${i}` })))];
  await signIn(page);
  await page.goto("/");
  const right = (locator: Locator) => locator.evaluate((e) => Math.round(e.getBoundingClientRect().right));
  const cards = page.getByRole("list", { name: "Cards of Next Set" });
  for (const width of [640, 1024, 1280, 1800]) {
    await page.setViewportSize({ width, height: 900 });
    const edge = await right(page.getByRole("region", { name: "Your pages" }));
    expect(Math.abs((await right(cards)) - edge), `row at ${width}`).toBeLessThanOrEqual(1);
    expect(Math.abs((await right(cards.getByRole("listitem").nth(3))) - edge), `card at ${width}`).toBeLessThanOrEqual(1);
  }
});

test("arrows slide the timeline's cards, and are only there when some are out of view", async ({ page, site }) => {
  const cardsOf = (n: number) => Array.from({ length: n }, (_, i) => ({ ...rowOf(0, 0), scryfall_id: `card-${i}` }));
  site.sets = [released("FEW", "Small Set", "2026-11-20", cardsOf(4)), released("NXT", "Next Set", "2027-02-05", cardsOf(9))];
  await page.goto("/");
  const cards = page.getByRole("list", { name: "Cards of Next Set" }).getByRole("listitem");
  const [back, on] = [page.getByRole("button", { name: "Previous cards" }), page.getByRole("button", { name: "More cards" })];
  await expect(back).toBeDisabled();
  await on.click();
  await expect(cards.nth(4)).toBeInViewport({ ratio: 0.99 });
  await expect(cards.nth(0)).not.toBeInViewport();
  await expect(back).toBeEnabled();
  await on.click();
  await expect(cards.nth(8)).toBeInViewport({ ratio: 0.99 });
  await expect(on).toBeDisabled();
  await back.click();
  await expect(on).toBeEnabled();
  await page.getByRole("button", { name: /^Small Set/ }).click();
  await expect(page.getByRole("list", { name: "Cards of Small Set" })).toBeVisible();
  await expect(on).toHaveCount(0);
  await page.getByRole("button", { name: /^Next Set/ }).click();
  await expect(on).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(on).toBeHidden();
});

test("a phone's timeline begins at the next set", async ({ page, site }) => {
  site.sets = [released("OLD", "Old Set", "2026-10-02"), released("NXT", "Next Set", "2027-06-05")];
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  const next = page.getByRole("button", { name: /^Next Set/ });
  const old = page.getByRole("button", { name: /^Old Set/ });
  await next.evaluate((e) => e.scrollIntoView({ block: "center", inline: "nearest" })); // down, not sideways
  await expect(next.getByText("Next Set")).toBeInViewport({ ratio: 1 });
  await expect(old.getByText("Old Set")).not.toBeInViewport();
});

test("the home page goes on without a timeline", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Most played spells" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Set releases" })).toHaveCount(0);
});

test("a search typed before the page has started is not lost", async ({ page }) => {
  let start = () => {};
  const started = new Promise<void>((done) => (start = done));
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    await started;
    await route.fallback();
  });
  await page.goto("/updates/", { waitUntil: "commit" });
  const box = page.getByLabel("Find any card");
  await box.fill("bol");
  start();
  await expect(page.getByTestId("rest")).toHaveText("bol  →  Test Bolt");
  await box.press("Tab");
  await expect(page).toHaveURL("/cards/?q=Test+Bolt");
});

test("the search under the menu works from any page", async ({ page }) => {
  await page.goto("/updates/");
  const box = page.getByLabel("Find any card");
  await box.fill("bol");
  await expect(page.getByTestId("rest")).toHaveText("bol  →  Test Bolt");
  await box.press("Tab");
  await expect(page).toHaveURL("/cards/?q=Test+Bolt");
  await expect(page.getByLabel("Card name or set code")).toHaveValue("Test Bolt");
  await expect(box).toHaveCount(0); // the page's own search is enough
  await page.goto("/updates/");
  await box.fill("ring");
  await box.press("Enter"); // the text as typed
  await expect(page).toHaveURL("/cards/?q=ring");
  await page.goto("/updates/");
  await page.getByRole("navigation", { name: "Browse" }).getByRole("link", { name: "New printings" }).click();
  await expect(page).toHaveURL("/cards/?sort=newest&view=printings");
  await expect(page.getByLabel("Order")).toHaveValue("newest");
});

test("visits are counted by page, without searches or sign-in codes", async ({ page, site }) => {
  await page.goto("/cards/?q=ring");
  await expect.poll(() => site.visits).toContain(`${SITE}/cards/`);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Decks" }).click();
  await expect.poll(() => site.visits).toContain(`${SITE}/decks/`);
  await page.goto("/decks/?deck=new&code=one_time_code#part");
  await expect.poll(() => site.visits.length).toBeGreaterThan(2);
  expect(site.visits.join()).not.toMatch(/[?#]|ring|code/);
  await expect(page.getByText("Vercel counts visits for us, without cookies")).toBeVisible();
});
