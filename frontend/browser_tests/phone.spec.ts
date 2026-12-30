import type { Page } from "@playwright/test";
import { expect, expectFits, signIn, test } from "./stand_ins";

test.use({ viewport: { width: 390, height: 844 } });

const since = "2026-12-23";
const box = async (page: Page, name: string | RegExp, role: "button" | "link" = "button") =>
  (await page.getByRole(role, { name, exact: true }).boundingBox())!;

test("a player's places are a bar at the bottom, large enough for a thumb", async ({ page, site }) => {
  site.own(0, 0);
  await signIn(page);
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of ["Dashboard", "Collection", "Cards", "Decks", "Friends"]) {
    const place = (await nav.getByRole(name === "Friends" ? "button" : "link", { name }).boundingBox())!;
    expect(place.y, name).toBeGreaterThan(844 - 61);
    expect(Math.min(place.height, place.width), name).toBeGreaterThanOrEqual(44);
  }
  // The end of the page clears the bar.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const end = (await page.getByRole("contentinfo").boundingBox())!;
  expect(end.y + end.height).toBeLessThanOrEqual(844 - 60);
  await nav.getByRole("link", { name: "Decks" }).click();
  await expect(page).toHaveURL("/decks/");
  await expect(nav.getByRole("link", { name: "Decks" })).toHaveAttribute("aria-current", "page");
});

test("a collection opens in rows, the first of them in view under every filter", async ({ page, site }) => {
  site.own(0, 0, { quantity: 3 });
  site.own(1, 0);
  await signIn(page);
  const main = page.getByRole("main");
  const rows = main.getByRole("listitem");
  await expect(rows.first()).toContainText("×3");
  expect((await rows.first().boundingBox())!.y).toBeLessThan(560);
  await expect(page.getByLabel("Find any card")).toBeHidden(); // one search on the page, not two
  await expect(main.getByRole("button", { name: "Import" })).toBeHidden();
  await main.getByRole("button", { name: "Manage" }).click();
  for (const name of ["Import", "Export", "Delete all"])
    await expect(main.getByRole("button", { name })).toBeVisible();
  await expectFits(page, "with the buttons out");
  await main.getByLabel("Order").selectOption("Value, high to low");
  await expect(page).toHaveURL(/sort=value_desc/);
  await main.getByLabel("Order").selectOption("Paid each, low to high");

  await rows.last().getByRole("button").click();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await main.getByRole("button", { name: "Select", exact: true }).click();
  await rows.first().getByRole("button").click();
  await expect(rows.first().getByRole("button")).toHaveAttribute("aria-pressed", "true");
  await main.getByRole("button", { name: "Cancel" }).click();

  await main.getByRole("button", { name: "Wall" }).click();
  await page.goto("/collection/"); // the choice is remembered
  await expect(main.getByRole("button", { name: "Wall" })).toHaveAttribute("aria-pressed", "true");
});

test("cards are a wall or rows, and the page remembers which", async ({ page }) => {
  await page.goto("/cards/");
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "Wall" })).toHaveAttribute("aria-pressed", "true");
  const first = main.getByRole("listitem").first();
  await expect.poll(async () => (await first.boundingBox())!.height).toBeGreaterThan(300);
  await main.getByRole("button", { name: "Rows" }).click();
  await expect.poll(async () => (await first.boundingBox())!.height).toBeLessThan(130);
  await page.goto("/cards/");
  await expect(main.getByRole("button", { name: "Rows" })).toHaveAttribute("aria-pressed", "true");
  await main.getByRole("button", { name: "Every printing" }).click();
  await expect(main.getByRole("columnheader").first()).toBeVisible();
  await expectFits(page, "every printing");
});

test("a card slides up from the bottom with its button in reach", async ({ page, site }) => {
  await signIn(page);
  await page.goto("/cards/");
  await page.getByRole("button", { name: /^Test Ring/ }).click();
  const dialog = page.getByRole("dialog", { name: "Test Ring" });
  const add = dialog.getByRole("button", { name: "Add to collection" });
  await expect(add).toBeInViewport({ ratio: 1 });
  const sheet = (await dialog.boundingBox())!;
  // As wide as the page itself, which leaves room for a scrollbar on Linux (scrollbar-gutter in
  // globals.css). clientWidth would not do: it counts that room while no scrollbar is drawn.
  const width = await page.evaluate(() => Math.round(document.documentElement.getBoundingClientRect().width));
  expect([Math.round(sheet.x), Math.round(sheet.width), Math.round(sheet.y + sheet.height)]).toEqual([0, width, 844]);
  await add.click();
  await expect(dialog.getByText("Added 1 copy. You now own 1 of this version.")).toBeInViewport();
  expect(site.owned).toHaveLength(1);
});

test("a trade is built one side at a time, its balance always in view", async ({ page, site }) => {
  site.own(0, 0, { quantity: 3 });
  site.friendCards = [site.own(1, 0)];
  site.owned = site.owned.slice(0, 1);
  site.friends.friends = [{ username: "Ann", since }];
  site.trades = [];
  await signIn(page);
  await page.goto("/trades/offer/?player=Ann");
  const give = page.getByRole("button", { name: /^You give/ });
  const get = page.getByRole("button", { name: /^You get/ });
  await page.getByRole("button", { name: /^Add Test Ring/ }).click();
  await expect(give).toContainText("$1.50");
  const send = page.getByRole("button", { name: "Send offer" });
  const bar = page.getByRole("group", { name: "Balance and cash" });
  await expect(bar).toContainText("Ann gets $1.50 more");
  await expect(bar).toBeInViewport({ ratio: 1 });
  const [below, above] = [await box(page, "Dashboard", "link"), (await bar.boundingBox())!];
  expect(above.y + above.height).toBeLessThanOrEqual(below.y + 1);
  await get.click();
  await expect(page.getByRole("group", { name: "Copies of Test Ring" })).toBeHidden();
  await page.getByRole("button", { name: /^Add Test Bolt/ }).click();
  await bar.getByLabel("Cash in dollars").fill("0.80");
  await bar.getByLabel("Who pays the cash").selectOption("from Ann");
  await expect(bar).toContainText("Even");
  await expectFits(page, "the offer");
  await send.click();
  await expect(page).toHaveURL("/trades/");
  expect(site.trades).toHaveLength(1);
});
