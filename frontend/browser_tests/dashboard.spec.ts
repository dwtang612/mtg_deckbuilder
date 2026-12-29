import type { DayValue, Holding, Mover } from "@/lib/api";
import { expect, expectFits, PLAYER, signIn, signOut, test } from "./stand_ins";

const date = (daysAgo: number) => new Date(Date.UTC(2026, 11, 23 - daysAgo)).toISOString().slice(0, 10);
const day = (daysAgo: number, value_usd: number, paid_usd = 1000): DayValue => ({
  day: date(daysAgo), value_usd, paid_usd, copies: 10,
});
const mover = (name: string, before_usd: number, price_usd: number, change: Partial<Mover> = {}): Mover => ({
  scryfall_id: name, name, code: "NEW 12", finish: "nonfoil", copies: 1, since: "2026-12-14",
  before_usd, price_usd, change_usd: price_usd - before_usd, ...change,
});

test("signing in leads to the dashboard, and the menu back to it", async ({ page, site }) => {
  site.own(0, 0, { quantity: 3, paid_each: "1.00" });
  await page.goto("/");
  const promise = page.getByRole("heading", { level: 1, name: /^Know what is in your boxes/ });
  await expect(promise).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "Dashboard" })).toHaveCount(0);
  await page.getByRole("link", { name: "Sign in to start" }).click();
  await page.getByLabel("Email").fill(PLAYER.email);
  await page.getByLabel("Password").fill(PLAYER.password);
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/dashboard/");
  await expect(page).toHaveTitle("Dashboard | Deckwright");
  const title = page.getByRole("heading", { level: 1, name: "Dashboard" });
  await expect(title).toBeVisible();
  await expect(page.getByRole("main")).toContainText("$4.50");
  await expect(page.getByRole("main")).toContainText("+$1.50");

  await menu.getByRole("link", { name: "Home" }).click(); // the same page as everyone's, but for its top
  await expect(page.getByRole("heading", { level: 1, name: "Welcome back, Card_Shark7" })).toBeVisible();
  await expect(promise).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Most played spells" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "With a free account" })).toHaveCount(0);
  await page.getByRole("link", { name: "Open dashboard" }).click();
  await expect(title).toBeVisible();
  await menu.getByRole("link", { name: "Home" }).click();
  await menu.getByRole("link", { name: "Dashboard" }).click();
  await expect(title).toBeVisible();

  await signOut(page);
  await expect(promise).toBeVisible();
  await page.goto("/dashboard/");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in first" })).toBeVisible();
});

test("a returning player never sees the visitors' page first", async ({ page, site }) => {
  site.own(0, 0);
  await signIn(page);
  // With the site's own files made empty, only the page itself runs: what is painted first.
  await page.route("**/*.js", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  const promise = page.getByRole("heading", { level: 1, name: /^Know what is in your boxes/ });
  const welcome = page.getByRole("heading", { level: 1, name: "Welcome back" });
  await page.goto("/", { waitUntil: "load" });
  await expect(welcome).toBeVisible();
  await expect(promise).toBeHidden();
  await page.evaluate(() => localStorage.clear());
  await page.goto("/", { waitUntil: "load" });
  await expect(promise).toBeVisible();
  await expect(welcome).toBeHidden();
});

test("the first days say what is still to come, instead of an empty chart", async ({ page, site }) => {
  await signIn(page);
  const main = page.getByRole("main");
  await page.goto("/dashboard/");
  await expect(main.getByRole("link", { name: "Import a collection" })).toBeVisible();
  site.own(0, 0);
  await page.reload();
  await expect(main).toContainText("The first day appears here after the next daily update.");
  await expect(main).toContainText("We save the prices of your cards once a week");
  await expect(main).toContainText("every other counts as $0.40, from a pack");
  site.history = [day(0, 12.5)];
  site.movers["7"] = { days: 7, first_day: "2026-12-23", gainers: [], losers: [] };
  await page.reload();
  await expect(main).toContainText("Recording began on Dec 23, 2026, at $12.50.");
  await expect(main).toContainText("so this comparison starts on Dec 30, 2026.");
  await expect(main).toContainText("Needs two recorded days");
  await expect(main.getByRole("slider", { name: /^Value by day/ })).toHaveCount(0);
});

test("the chart is read by pointer, by keyboard and as a table", async ({ page, site }) => {
  site.own(0, 0);
  site.history = [day(200, 900, 800), day(3, 1000), day(2, 1100), day(0, 1250.5)];
  await signIn(page);
  await page.goto("/dashboard/");
  // Opens on the longest period the history fills: 200 days fill three months, not a year.
  await expect(page.getByRole("button", { name: "3M" })).toHaveAttribute("aria-pressed", "true");
  const chart = page.getByRole("slider", { name: /^Value by day/ });
  await expect(chart).toHaveAttribute("aria-valuetext", "Dec 23, 2026: worth $1,250.50, paid $1,000.00");
  await expect(page.getByText("+25.1% since Dec 20")).toBeVisible();
  await chart.scrollIntoViewIfNeeded();
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + 50);
  await expect(page.getByTestId("day")).toContainText("Dec 20, 2026");
  await page.mouse.move(0, 0);
  await expect(page.getByTestId("day")).toHaveCount(0);
  await page.getByRole("button", { name: "1Y" }).click();
  await expect(page.getByText("+$200.00 in what you paid")).toBeVisible(); // cards bought, not a gain
  await chart.press("Home");
  await expect(chart).toHaveAttribute("aria-valuetext", /^Jun 6, 2026: worth \$900/);
  await chart.press("ArrowRight");
  await expect(page.getByTestId("day")).toContainText("$1,000.00");
  await page.getByText("Show as a table").click();
  await expect(page.locator("details").getByRole("row")).toHaveCount(5);
});

const holding = (name: string, change: Partial<Holding>): Holding => ({
  scryfall_id: name, name, code: "NEW 12", finish: "nonfoil", condition: "NM", language: "en",
  copies: 1, price_usd: 10, value_usd: 10, paid_each_usd: null, gain_usd: null, ...change,
});

test("everything is on one page: movers, buys, top cards and every division", async ({ page, site }) => {
  site.own(0, 0, { quantity: 2 });
  site.history = [day(95, 2), day(94, 2), day(6, 3), day(0, 3)];
  site.movers["90"] = { days: 90, first_day: "2026-09-01", gainers: [], losers: [] };
  site.movers["7"] = {
    days: 7, first_day: "2026-12-01",
    gainers: [mover("Test Ring", 1, 1.5, { copies: 2, change_usd: 1 })],
    losers: [mover("Test Bolt", 0.7, 0.5, { finish: "foil" })],
  };
  site.dashboard = {
    top_cards: [holding("Test Tower", { value_usd: 3 })],
    best_buys: [holding("Test Bargain", { paid_each_usd: 4, gain_usd: 6 })],
    worst_buys: [holding("Test Regret", { paid_each_usd: 12, gain_usd: -2 })],
    concentration: Array.from({ length: 51 }, (_, i) => Math.sqrt(i / 50)),
  };
  await signIn(page);
  await page.goto("/dashboard/");
  await page.getByRole("button", { name: "1W" }).click();
  const row = (text: string) => page.getByRole("row").filter({ hasText: text });
  await expect(row("Test Ring")).toHaveText("Test Ring NEW 12 x2$1.00$1.50+$1.00");
  await expect(row("Test Bolt")).toHaveText("Test Bolt NEW 12 foil$0.70$0.50-$0.20");
  await expect(row("Test Bargain")).toContainText("+$6.00");
  await expect(row("Test Regret")).toContainText("-$2.00");
  await expect(row("Test Tower")).toContainText("Unknown$3.00100%Unknown");
  for (const part of ["set", "color", "type", "rarity", "finish", "condition"])
    await expect(page.getByRole("table", { name: `Value by ${part}` }).getByRole("row")).toHaveCount(2);
  await expect(page.getByRole("table", { name: "Copies and value by price" })).toContainText("$1 to $5");
  await expect(page.getByText("2026: 2 copies, $3.00")).toBeVisible();
  await expect(page.getByText("The dearest 10% of your copies hold 32% of the value.")).toBeVisible();
  await page.getByRole("slider", { name: /^How concentrated/ }).press("End");
  await expect(page.getByText("The dearest 100% of your copies hold 100% of the value.")).toBeVisible();
  await page.getByRole("button", { name: "1Y" }).click(); // one choice moves chart and movers together
  await expect(page.getByRole("region", { name: "Price changes, 1Y" })).toContainText("We save the prices");
  await page.getByRole("link", { name: "Test Tower" }).click();
  await expect(page).toHaveURL(/\/cards\/\?q=Test/);
  await expect(page.getByLabel("Card name or set code")).toHaveValue("Test Tower");
});

test("a period is offered once there is history for it, and the one chosen is remembered", async ({ page, site }) => {
  site.own(0, 0);
  site.history = [day(6, 900), day(0, 1000)];
  await signIn(page);
  await page.goto("/dashboard/");
  const periods = page.getByRole("group", { name: "Period" });
  await expect(page.getByText("Longer periods appear as your history grows")).toBeVisible();
  await expect(periods).toHaveCount(0); // a month would show the same days as the week
  site.history = [day(20, 500), ...site.history];
  await page.reload();
  await expect(periods.getByRole("button")).toHaveText(["1W", "1M"]);
  await expect(page.getByText("+11.1% since Dec 17")).toBeVisible();
  await periods.getByRole("button", { name: "1M" }).click();
  await expect(page.getByText("+100.0% since Dec 3")).toBeVisible();
  await page.reload();
  await expect(periods.getByRole("button", { name: "1M" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("+100.0% since Dec 3")).toBeVisible();
  site.history = [day(6, 900), day(0, 1000)]; // the one chosen no longer shows anything more
  await page.reload();
  await expect(page.getByText("+11.1% since Dec 17")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 } });
  test("everything fits", async ({ page, site }) => {
    site.own(0, 0, { quantity: 100_000 });
    site.history = Array.from({ length: 60 }, (_, i) => day(59 - i, 123_456 + i * 100, 98_765));
    site.movers["7"] = { days: 7, first_day: "2026-12-01", gainers: [mover("A card with a very long name // And a second face", 1000, 2500)], losers: [] };
    await signIn(page);
    await page.goto("/dashboard/");
    await expect(page.getByRole("slider", { name: /^Value by day/ })).toBeVisible();
    await expectFits(page);
    await page.getByText("Show as a table").click();
    await expectFits(page);
  });
});

test("a server that does not answer is said plainly, and can be tried again", async ({ page, site }) => {
  site.own(0, 0);
  await signIn(page);
  site.apiIsDown = true;
  await page.goto("/dashboard/");
  await expect(page.getByText("The server could not be reached.")).toBeVisible();
  site.apiIsDown = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Value against what you paid" })).toBeVisible();
});
